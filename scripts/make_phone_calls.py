"""Build simulated phone calls with exact truth from LibriSpeech test-clean.

Run inside the engine container (pnpm testset:phone): the codec step needs ffmpeg.
"""

import json
import random
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from make_fixtures import (
    DOWNLOADS,
    ROOT,
    SR,
    choose_pieces,
    lay_turns,
    make_enrollment,
    speaker_ids,
    split_utterances,
)

OUT = ROOT / "testset" / "phone"
PHONE_SR = 8000
BAND_HZ = (300.0, 3400.0)
EDGE_HZ = 100.0  # width of the cosine slope at each band edge
NOISE_DB = -25.0  # noise level relative to the speech level
LEAK_DB = -30.0  # level of the other speaker's channel bleeding into a channel
PEAK = 0.7
SHORT_SECONDS = 3.0  # utterances up to this long can be interjections
OVERLAP_SHARE = (0.06, 0.09)  # overlapped time over call length
INTERJECTION_MARGIN = (
    0.4,
    0.3,
)  # keep an interjection this far inside the turn it lands on
TRIM_LEVEL = 0.02  # trim lead and tail silence below this fraction of the peak
BASE_SEED = 7700
CODEC = "gsm"

# name -> (speaker pair, target seconds, overlap, leakage, codec round trip)
CALLS = {
    "call_a": (("1284", "1320"), 150.0, False, False, False),
    "call_b": (("1580", "1188"), 170.0, True, False, True),
    "call_c": (("1995", "2300"), 200.0, True, True, False),
    "call_d": (("2094", "1089"), 230.0, False, True, True),
}


def db_gain(db: float) -> float:
    return 10 ** (db / 20)


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(x.astype(np.float64) ** 2))) if len(x) else 0.0


def bandpass(x: np.ndarray, rate: int) -> np.ndarray:
    """Zero everything outside the telephone band, with raised-cosine edges."""
    freqs = np.fft.rfftfreq(len(x), 1 / rate)
    lo, hi = BAND_HZ
    gain = np.clip((freqs - (lo - EDGE_HZ / 2)) / EDGE_HZ, 0, 1) * np.clip(
        ((hi + EDGE_HZ / 2) - freqs) / EDGE_HZ, 0, 1
    )
    gain = 0.5 - 0.5 * np.cos(np.pi * gain)
    return np.fft.irfft(np.fft.rfft(x) * gain, len(x)).astype(np.float32)


def to_phone_band(x: np.ndarray) -> np.ndarray:
    """16 kHz speech to 8 kHz, limited to 300 to 3400 Hz."""
    return bandpass(x, SR)[:: SR // PHONE_SR]


def add_noise(x: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    noise = bandpass(rng.standard_normal(len(x)).astype(np.float32), PHONE_SR)
    return x + noise * (rms(x) * db_gain(NOISE_DB) / rms(noise))


def mu_law(x: np.ndarray) -> np.ndarray:
    """Compand to 8 bits and back."""
    mu = 255.0
    x = np.clip(x, -1.0, 1.0)
    squeezed = np.sign(x) * np.log1p(mu * np.abs(x)) / np.log1p(mu)
    code = np.round((squeezed + 1) / 2 * 255)
    squeezed = code / 255 * 2 - 1
    return (np.sign(squeezed) * np.expm1(np.abs(squeezed) * np.log1p(mu)) / mu).astype(
        np.float32
    )


def codec_round_trip(x: np.ndarray) -> np.ndarray:
    pcm = np.round(np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    args = ["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(PHONE_SR), "-ac", "1"]
    coded = subprocess.run(
        args + ["-i", "pipe:0", "-c:a", "libgsm", "-f", CODEC, "pipe:1"],
        input=pcm,
        capture_output=True,
        check=True,
    ).stdout
    raw = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            CODEC,
            "-ar",
            str(PHONE_SR),
            "-ac",
            "1",
            "-i",
            "pipe:0",
        ]
        + ["-f", "s16le", "pipe:1"],
        input=coded,
        capture_output=True,
        check=True,
    ).stdout
    out = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32767
    return np.pad(out, (0, max(0, len(x) - len(out))))[: len(x)]


def leak(own: np.ndarray, other: np.ndarray) -> np.ndarray:
    return own + other * db_gain(LEAK_DB)


def line(x: np.ndarray, rng: np.random.Generator, codec: bool) -> np.ndarray:
    """What one telephone line carries: noise, mu-law, optionally a low-bitrate codec."""
    x = mu_law(add_noise(x, rng))
    return codec_round_trip(x) if codec else x


def trim(audio: np.ndarray) -> np.ndarray:
    loud = np.flatnonzero(np.abs(audio) > TRIM_LEVEL * np.abs(audio).max())
    return audio[loud[0] : loud[-1] + 1]


def word_times(text: str, start: float, end: float) -> list[tuple[str, float, float]]:
    """Spread the words over the turn in proportion to their letters."""
    words = text.split()
    weights = np.cumsum([0] + [len(w) for w in words]) / sum(len(w) for w in words)
    edges = [round(start + (end - start) * float(f), 3) for f in weights]
    return [(w, edges[i], edges[i + 1]) for i, w in enumerate(words)]


def add_interjections(placed, turns, ids, short, rng: random.Random):
    """Lay short utterances over the other speaker's turns until the overlap share is reached."""
    length = max(t["end"] for t in turns)
    goal = rng.uniform(*OVERLAP_SHARE) * length
    hosts = list(range(len(turns)))
    rng.shuffle(hosts)
    overlapped = 0.0
    for host in hosts:
        if overlapped >= goal:
            break
        other = next(s for s in short if ids[s] != turns[host]["speaker"])
        span = turns[host]["end"] - turns[host]["start"]
        fits = [
            u for u in short[other] if len(u[0]) / SR + sum(INTERJECTION_MARGIN) <= span
        ]
        if not fits or overlapped + len(fits[-1][0]) / SR > goal * 1.2:
            continue
        audio, text = fits[-1]
        short[other].pop(next(i for i, u in enumerate(short[other]) if u is fits[-1]))
        seconds = len(audio) / SR
        start = turns[host]["start"] + rng.uniform(
            INTERJECTION_MARGIN[0], span - seconds - INTERJECTION_MARGIN[1]
        )
        sample = round(start * SR)
        placed.append((sample, other, audio))
        turns.append(
            {
                "speaker": ids[other],
                "start": round(sample / SR, 3),
                "end": round((sample + len(audio)) / SR, 3),
                "text": text,
                "overlap": True,
            }
        )
        overlapped += seconds
    turns.sort(key=lambda t: t["start"])
    return overlapped / length


def build_call(
    speakers: tuple[str, str], target: float, overlap: bool, pools: dict, seed: int
):
    """Lay out one call. Returns (tracks per speaker at 16 kHz, truth)."""
    rng = random.Random(seed)
    short = {
        s: [u for u in pools[s] if len(u[0]) / SR <= SHORT_SECONDS] for s in speakers
    }
    main = {
        s: [u for u in pools[s] if len(u[0]) / SR > SHORT_SECONDS] for s in speakers
    }
    pieces = choose_pieces(list(speakers), target, main, rng)
    ids = speaker_ids(pieces)
    placed, turns, length = lay_turns(pieces, ids, rng)
    share = add_interjections(placed, turns, ids, short, rng) if overlap else 0.0
    tracks = {s: np.zeros(length, dtype=np.float32) for s in speakers}
    for start, speaker, audio in placed:
        tracks[speaker][start : start + len(audio)] += audio
    words = sorted(
        (
            {
                "w": w,
                "speaker": t["speaker"],
                "start": a,
                "end": b,
                "overlap": bool(t.get("overlap")),
            }
            for t in turns
            for w, a, b in word_times(t["text"], t["start"], t["end"])
        ),
        key=lambda w: (w["start"], w["end"]),
    )
    truth = {
        "speakers": [{"id": sid, "source": src} for src, sid in ids.items()],
        "turns": turns,
        "words": words,
        "overlap_share": round(share, 4),
    }
    return [tracks[s] for s in ids], truth


def telephone(tracks: list[np.ndarray], seed: int, leakage: bool, codec: bool):
    """Return (mixed, split) at 8 kHz. Both come from the same band-limited speech."""
    rng = np.random.default_rng(seed)
    band = [to_phone_band(t) for t in tracks]
    scale = PEAK / max(
        float(np.abs(sum(band)).max()), max(float(np.abs(b).max()) for b in band)
    )
    band = [b * scale for b in band]
    mixed = line(sum(band), rng, codec)
    sides = [leak(band[0], band[1]), leak(band[1], band[0])] if leakage else band
    split = np.stack([line(s, rng, codec) for s in sides], axis=1)
    return mixed, split


def write_phone(path: Path, audio: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(path, np.clip(audio, -1, 1), PHONE_SR, subtype="PCM_16")


def main() -> None:
    corpus = DOWNLOADS / "LibriSpeech"
    if not (corpus / "test-clean").is_dir():
        raise SystemExit("LibriSpeech test-clean is not under data/downloads")
    manifest = {}
    for index, (name, (pair, target, overlap, leakage, codec)) in enumerate(
        CALLS.items()
    ):
        pools, enrolment = {}, {}
        for speaker in pair:
            conversation, enrol = split_utterances(corpus, speaker)
            pools[speaker] = [(trim(a), t) for a, t in conversation]
            band = to_phone_band(make_enrollment([(trim(a), t) for a, t in enrol]))
            enrolment[speaker] = f"{name}/enroll_{speaker}.wav"
            rng = np.random.default_rng(BASE_SEED + index)
            write_phone(
                OUT / enrolment[speaker],
                line(band * PEAK / np.abs(band).max(), rng, False),
            )
        tracks, truth = build_call(pair, target, overlap, pools, BASE_SEED + index)
        mixed, split = telephone(tracks, BASE_SEED + index, leakage, codec)
        write_phone(OUT / name / "mixed.wav", mixed)
        write_phone(OUT / name / "split.wav", split)
        truth["treatment"] = {
            "leakage_db": LEAK_DB if leakage else None,
            "codec": CODEC if codec else None,
        }
        truth["enrollment"] = enrolment
        (OUT / name / "truth.json").write_text(json.dumps(truth, indent=2) + "\n")
        manifest[name] = {"dir": name, "sources": list(pair), "enrollment": enrolment}
        print(
            f"{name}: {len(mixed) / PHONE_SR:.1f} s, overlap {truth['overlap_share']:.3f}"
        )
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
