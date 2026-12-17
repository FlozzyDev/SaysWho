"""Measure the diarizer at several streaming settings: memory, time, speaker error and a swap check.

Run inside the engine container:
  docker compose run --rm -v ./scripts:/scripts:ro -e PYTHONPATH=/app engine \
    python /scripts/testset/diarize_long.py [--recordings long60,call_a] [--settings today,p340]
"""

import argparse
import itertools
import json
import time
from pathlib import Path

import numpy as np
from app.diarize import ONE_PASS

TESTSET = Path(__file__).resolve().parents[2] / "data" / "testset"
RECORDINGS = {
    "talk20": "long/talk20/mixed.wav",
    "panel30": "long/panel30/mixed.wav",
    "long60": "long/long60/mixed.wav",
    "meeting10": "long/meeting10/audio.wav",
    "call_a": "phone/call_a/mixed.wav",
    "ES2002a": "ami/ES2002a/audio.wav",
    "ES2002b": "ami/ES2002b/audio.wav",
}
P340 = {
    "chunk_len": 340,
    "chunk_right_context": 40,
    "fifo_len": 40,
    "spkcache_update_period": 300,
    "spkcache_len": 188,
}
P124 = {
    "chunk_len": 124,
    "chunk_right_context": 1,
    "fifo_len": 124,
    "spkcache_update_period": 124,
    "spkcache_len": 188,
}
SETTINGS = {
    "today": ONE_PASS,
    "p340": P340,
    "p124": P124,
    "s1500": {**P340, "chunk_len": 1500},
    "s3000": {**P340, "chunk_len": 3000},
}
FRAME_S = 0.01  # scoring resolution
COLLAR_S = 0.25  # time either side of a true speaker change that is not scored
WINDOW_S = 600.0  # swap check: a speaker's voice in each window of this length
WINDOW_MIN_S = (
    10.0  # a speaker with less solo speech than this in a window is not checked there
)
EMBED_MAX_S = 60.0  # speech per embedding, spread across the stretch it describes
EMBED_BLOCK_S = 2.0  # spread speech is taken in pieces this long


def masks(timeline: list[dict], ids: list[str], length: int) -> np.ndarray:
    out = np.zeros((len(ids), length), dtype=bool)
    for seg in timeline:
        lo, hi = round(seg["start"] / FRAME_S), round(seg["end"] / FRAME_S)
        out[ids.index(seg["speaker"]), lo:hi] = True
    return out


def scored_frames(truth_masks: np.ndarray, collar: float) -> np.ndarray:
    length = truth_masks.shape[1]
    keep = np.ones(length, dtype=bool)
    reach = round(collar / FRAME_S)
    for row in truth_masks:
        edges = np.flatnonzero(
            np.diff(np.concatenate(([False], row, [False])).astype(np.int8))
        )
        for edge in edges:
            keep[max(0, edge - reach) : edge + reach] = False
    return keep


def best_mapping(overlap: np.ndarray) -> tuple[dict[int, int], float]:
    n_true, n_found = overlap.shape
    size = max(n_true, n_found)
    square = np.zeros((size, size))
    square[:n_true, :n_found] = overlap
    best, best_order = -1.0, ()
    for order in itertools.permutations(range(size)):
        total = sum(square[t, f] for f, t in enumerate(order))
        if total > best:
            best, best_order = total, order
    pairs = {
        f: t
        for f, t in enumerate(best_order)
        if f < n_found and t < n_true and overlap[t, f] > 0
    }
    return pairs, float(sum(overlap[t, f] for f, t in pairs.items()))


def speaker_error(
    truth: list[dict], found: list[dict], collar: float = COLLAR_S
) -> dict:
    """Share of true speech time given to the wrong speaker or to nobody, under the best one-to-one mapping."""
    true_ids = sorted({s["speaker"] for s in truth})
    found_ids = sorted({s["speaker"] for s in found})
    length = round(max(s["end"] for s in truth + found) / FRAME_S) + 1
    want = masks(truth, true_ids, length)
    got = masks(found, found_ids, length)
    keep = scored_frames(want, collar)
    want, got = want[:, keep].astype(np.float32), got[:, keep].astype(np.float32)
    total = float(want.sum())
    pairs, matched = best_mapping(want @ got.T)
    missed = float(np.maximum(want.sum(axis=0) - got.sum(axis=0), 0).sum())
    return {
        "error": 1.0 - matched / total if total else 0.0,
        "missed": missed / total if total else 0.0,
        "mapping": {found_ids[f]: true_ids[t] for f, t in pairs.items()},
    }


def solo(timeline: list[dict], speaker: str) -> list[tuple[float, float]]:
    """The speaker's time with everyone else's time cut out."""
    others = sorted((s["start"], s["end"]) for s in timeline if s["speaker"] != speaker)
    out = []
    for seg in sorted(
        (s for s in timeline if s["speaker"] == speaker), key=lambda s: s["start"]
    ):
        pieces = [(seg["start"], seg["end"])]
        for lo, hi in others:
            if hi <= seg["start"] or lo >= seg["end"]:
                continue
            pieces = [
                p
                for a, b in pieces
                for p in ((a, min(b, lo)), (max(a, hi), b))
                if p[1] > p[0]
            ]
        out.extend(pieces)
    return out


def clip(
    regions: list[tuple[float, float]], lo: float, hi: float
) -> list[tuple[float, float]]:
    return [(max(a, lo), min(b, hi)) for a, b in regions if b > lo and a < hi]


def spread(samples: np.ndarray, max_len: int, block: int) -> np.ndarray:
    """At most max_len samples, taken as evenly spaced blocks so the whole stretch is represented."""
    if len(samples) <= max_len:
        return samples
    count = max_len // block
    starts = np.linspace(0, len(samples) - block, count).astype(int)
    return np.concatenate([samples[s : s + block] for s in starts])


def gather(
    samples: np.ndarray, regions: list[tuple[float, float]], rate: int
) -> np.ndarray:
    parts = [samples[round(a * rate) : round(b * rate)] for a, b in regions]
    return np.concatenate(parts) if parts else np.zeros(0, dtype=samples.dtype)


def swap_check(samples: np.ndarray, rate: int, timeline: list[dict], vector) -> dict:
    """Each speaker's voice per window against every speaker's voice over the whole file."""
    ids = sorted({s["speaker"] for s in timeline})
    duration = len(samples) / rate
    max_len, block = round(EMBED_MAX_S * rate), round(EMBED_BLOCK_S * rate)
    regions = {s: solo(timeline, s) for s in ids}
    whole = {
        s: vector(spread(gather(samples, regions[s], rate), max_len, block))
        for s in ids
    }
    out = {}
    for s in ids:
        windows = []
        for k, lo in enumerate(np.arange(0.0, duration, WINDOW_S)):
            part = gather(samples, clip(regions[s], lo, lo + WINDOW_S), rate)
            if len(part) < WINDOW_MIN_S * rate:
                continue
            v = vector(spread(part, max_len, block))
            sims = {o: float(np.dot(v, whole[o])) for o in ids}
            windows.append(
                {
                    "window": k,
                    "self": sims[s],
                    "other": max((sims[o] for o in ids if o != s), default=0),
                }
            )
        out[s] = windows
    return out


def summary(check: dict) -> dict:
    rows = [w for windows in check.values() for w in windows]
    if not rows:
        return {"min_self": None, "closer_to_other": 0}
    return {
        "min_self": round(min(w["self"] for w in rows), 3),
        "closer_to_other": sum(w["other"] >= w["self"] for w in rows),
    }


def model_input(relative: str) -> Path:
    import soundfile as sf
    from app import paths, probe

    full = TESTSET / relative
    info = sf.info(full)
    if info.samplerate == 16000 and info.channels == 1:
        return full
    return paths.resolve(probe.normalize(full, paths.resolve("audio"))["files"]["mix"])


def measure(name: str, setting_name: str) -> dict:
    import torch
    from app import audio, diarize, embed, speakers

    path = model_input(RECORDINGS[name])
    truth = json.loads(
        (TESTSET / RECORDINGS[name]).with_name("truth.json").read_text()
    )["turns"]
    row = {
        "recording": name,
        "setting": setting_name,
        "true_speakers": len({t["speaker"] for t in truth}),
    }
    diarize._model()
    torch.cuda.empty_cache()
    torch.cuda.reset_peak_memory_stats()
    began = time.perf_counter()
    try:
        raw = diarize.raw_timeline(path, SETTINGS[setting_name])
    except torch.OutOfMemoryError:
        torch.cuda.empty_cache()
        return {
            **row,
            "failed": "out of memory",
            "seconds": round(time.perf_counter() - began, 1),
        }
    except Exception as err:  # noqa: BLE001 - the report says how the model failed
        torch.cuda.empty_cache()
        return {**row, "failed": f"{type(err).__name__}: {err}"[:300]}
    row["seconds"] = round(time.perf_counter() - began, 1)
    row["peak_gb"] = round(torch.cuda.max_memory_reserved() / 2**30, 2)
    timeline = speakers.keep(raw, speakers.MAX_SPEAKERS)["timeline"]
    row["found_speakers"] = len({s["speaker"] for s in timeline})
    scored = speaker_error(truth, timeline)
    row["speaker_error"] = round(100 * scored["error"], 2)
    row["missed"] = round(100 * scored["missed"], 2)
    check = swap_check(audio.load(path), audio.SAMPLE_RATE, timeline, embed.vector)
    row["swap"] = summary(check)
    row["windows"] = {
        s: [(w["window"], round(w["self"], 2), round(w["other"], 2)) for w in ws]
        for s, ws in check.items()
    }
    return row


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--recordings", default=",".join(RECORDINGS))
    parser.add_argument("--settings", default=",".join(SETTINGS))
    args = parser.parse_args()
    for name in args.recordings.split(","):
        for setting in args.settings.split(","):
            print(json.dumps(measure(name, setting)), flush=True)


if __name__ == "__main__":
    main()
