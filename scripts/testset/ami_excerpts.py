"""Cut the fetched AMI stretches into excerpts with word-level truth and enrolment clips.

Run inside the engine container (pnpm testset:ami): the audio is decoded by ffmpeg there.
"""

import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "data"
DOWNLOADS = DATA / "downloads" / "ami"
OUT = DATA / "testset" / "ami"
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "fetch"))

from ami import STRETCH_SECONDS, STRETCHES

SR = 16000
ENROLL_MEETING = (
    "ES2002a"  # voices are learned from this excerpt and recognised in the other
)
CUT_GAP = 0.4  # an excerpt starts and ends inside a silence at least this long
CUT_REACH = 10.0  # each end moves inward at most this far to reach a silence, else stays at the boundary
MERGE_GAP = (
    0.3  # one speaker's words this close together count as one stretch of speech
)
SOLO_PAD = 0.25  # keep this far from anyone else's sound when cutting enrolment pieces
SOLO_MIN = 1.0  # shortest piece worth adding to an enrolment clip
ENROLL_TARGET = (
    15.0,
    20.0,
)  # enrolment clip length: stop once past the first, cut at the second
ENROLL_GAP = 0.4  # silence laid between enrolment pieces
DROPPED_ATTRS = ("punc", "trunc")  # punctuation tokens and cut-off words are not words


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def read_words(xml: bytes, agent: str) -> tuple[list[dict], list[tuple[float, float]]]:
    """Words of one speaker's file, and every timed sound in it (words, laughter, noises)."""
    if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        raise ValueError("refused: XML with a document type or entities")
    words, sounds = [], []
    for el in ET.fromstring(xml):
        if el.get("starttime") is None or el.get("endtime") is None:
            continue
        start, end = float(el.get("starttime")), float(el.get("endtime"))
        sounds.append((start, end))
        if local(el.tag) != "w" or any(el.get(a) == "true" for a in DROPPED_ATTRS):
            continue
        w = re.sub(r"[^a-z0-9'\-]", "", (el.text or "").lower()).strip("'-")
        if w and end > start:
            words.append({"w": w, "agent": agent, "start": start, "end": end})
    return words, sounds


def silent_cuts(
    sounds: list[tuple[float, float]], lo: float, hi: float, gap: float
) -> tuple[float, float]:
    """Start and end inside [lo, hi], each in a silence of at least `gap` seconds within reach of its boundary."""
    edges = sorted((max(a, lo), min(b, hi)) for a, b in sounds if b > lo and a < hi)
    silences, cursor = [], lo
    for a, b in edges:
        if a - cursor >= gap:
            silences.append((cursor, a))
        cursor = max(cursor, b)
    if hi - cursor >= gap:
        silences.append((cursor, hi))
    cuts = [lo if a == lo else hi if b == hi else (a + b) / 2 for a, b in silences]
    start = next((c for c in cuts if c - lo <= CUT_REACH), lo)
    end = next((c for c in reversed(cuts) if hi - c <= CUT_REACH and c > start), hi)
    return start, end


def speaker_map(words: list[dict]) -> dict[str, str]:
    """Corpus speaker letter -> speaker_N, in order of first word."""
    ids: dict[str, str] = {}
    for w in sorted(words, key=lambda w: w["start"]):
        ids.setdefault(w["agent"], f"speaker_{len(ids) + 1}")
    return ids


def merge(
    spans: list[tuple[float, float]], gap: float = 0.0
) -> list[tuple[float, float]]:
    out: list[list[float]] = []
    for a, b in sorted(spans):
        if out and a - out[-1][1] <= gap:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(a, b) for a, b in out]


def overlaps(a: tuple[float, float], spans: list[tuple[float, float]]) -> bool:
    return any(s < a[1] and e > a[0] for s, e in spans)


def excerpt_truth(
    words: list[dict], start: float, end: float, agents: dict[str, str]
) -> dict:
    """Truth for the excerpt [start, end): times from its start, speakers mapped, overlap marked."""
    inside = sorted(
        (w for w in words if w["start"] >= start and w["end"] <= end),
        key=lambda w: w["start"],
    )
    ids = speaker_map(inside)
    by_speaker = {
        a: merge([(w["start"], w["end"]) for w in inside if w["agent"] == a])
        for a in ids
    }
    out = []
    for w in inside:
        others = [
            s for a, spans in by_speaker.items() if a != w["agent"] for s in spans
        ]
        out.append(
            {
                "w": w["w"],
                "speaker": ids[w["agent"]],
                "start": round(w["start"] - start, 3),
                "end": round(w["end"] - start, 3),
                "overlap": overlaps((w["start"], w["end"]), others),
            }
        )
    return {
        "speakers": [
            {"id": i, "source": agents[a], "agent": a} for a, i in ids.items()
        ],
        "turns": turns(out),
        "words": out,
        "overlap_share": round(
            overlap_seconds(list(by_speaker.values())) / (end - start), 4
        ),
    }


def turns(words: list[dict]) -> list[dict]:
    out: list[dict] = []
    for w in words:
        if out and out[-1]["speaker"] == w["speaker"]:
            out[-1]["end"] = max(out[-1]["end"], w["end"])
            out[-1]["text"] += " " + w["w"]
        else:
            out.append(
                {
                    "speaker": w["speaker"],
                    "start": w["start"],
                    "end": w["end"],
                    "text": w["w"],
                }
            )
    return out


def overlap_seconds(per_speaker: list[list[tuple[float, float]]]) -> float:
    """Time during which two or more speakers are talking."""
    points = sorted(
        (t, d) for spans in per_speaker for a, b in spans for t, d in ((a, 1), (b, -1))
    )
    total, active, last = 0.0, 0, 0.0
    for t, d in points:
        if active >= 2:
            total += t - last
        active, last = active + d, t
    return total


def solo_pieces(
    words: list[dict], sounds: dict[str, list], agent: str, start: float, end: float
):
    """Stretches inside [start, end) where only `agent` makes any sound, longest first."""
    own = merge(
        [
            (w["start"], w["end"])
            for w in words
            if w["agent"] == agent and start <= w["start"] < end
        ],
        MERGE_GAP,
    )
    others = merge(
        [
            (a - SOLO_PAD, b + SOLO_PAD)
            for g, spans in sounds.items()
            if g != agent
            for a, b in spans
        ]
    )
    pieces = []
    for a, b in own:
        cursor = a
        for s, e in others:
            if e <= cursor or s >= b:
                continue
            if s - cursor >= SOLO_MIN:
                pieces.append((cursor, s))
            cursor = max(cursor, e)
        if b - cursor >= SOLO_MIN:
            pieces.append((cursor, b))
    pieces = [(max(a, start), min(b, end)) for a, b in pieces]
    return sorted(
        (p for p in pieces if p[1] - p[0] >= SOLO_MIN), key=lambda p: p[0] - p[1]
    )


def enrolment_plan(pieces: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Pieces to join, in time order, reaching the target length without passing its cap."""
    chosen, total = [], 0.0
    for a, b in pieces:
        if total >= ENROLL_TARGET[0]:
            break
        b = min(b, a + ENROLL_TARGET[1] - total)
        chosen.append((a, b))
        total += b - a + ENROLL_GAP
    return sorted(chosen)


def load_meeting(meeting: str) -> tuple[list[dict], dict[str, list], dict[str, str]]:
    root = DOWNLOADS / "annotations"
    meetings = ET.fromstring((root / "corpusResources" / "meetings.xml").read_bytes())
    node = next(m for m in meetings if m.get("observation") == meeting)
    agents = {s.get("nxt_agent"): s.get("global_name") for s in node}
    words, sounds = [], {}
    for agent in sorted(agents):
        w, s = read_words(
            (root / "words" / f"{meeting}.{agent}.words.xml").read_bytes(), agent
        )
        words += w
        sounds[agent] = s
    return words, sounds, agents


def decode(path: Path, start: float, end: float):
    import numpy as np

    raw = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(path),
            "-ss",
            f"{start:.3f}",
            "-to",
            f"{end:.3f}",
        ]
        + ["-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def main() -> None:
    import numpy as np
    import soundfile as sf

    manifest, enrolment = {}, {}
    for meeting, offset in STRETCHES.items():
        words, sounds, agents = load_meeting(meeting)
        all_sounds = [s for spans in sounds.values() for s in spans]
        start, end = silent_cuts(all_sounds, offset, offset + STRETCH_SECONDS, CUT_GAP)
        audio = decode(
            DOWNLOADS / f"{meeting}.Mix-Headset.{int(offset)}s.wav",
            start - offset,
            end - offset,
        )
        truth = excerpt_truth(words, start, end, agents)
        truth["source"] = {
            "meeting": meeting,
            "start": round(start, 3),
            "end": round(end, 3),
        }
        folder = OUT / meeting
        folder.mkdir(parents=True, exist_ok=True)
        sf.write(folder / "audio.wav", audio, SR, subtype="PCM_16")
        if meeting == ENROLL_MEETING:
            gap = np.zeros(round(ENROLL_GAP * SR), dtype=np.float32)
            for agent, person in agents.items():
                plan = enrolment_plan(solo_pieces(words, sounds, agent, start, end))
                parts = [
                    audio[round((a - start) * SR) : round((b - start) * SR)]
                    for a, b in plan
                ]
                clip = np.concatenate([x for p in parts for x in (p, gap)][:-1])
                sf.write(folder / f"enroll_{person}.wav", clip, SR, subtype="PCM_16")
                enrolment[person] = f"{meeting}/enroll_{person}.wav"
                print(
                    f"  enrol {person} ({agent}): {len(clip) / SR:.1f} s from {len(plan)} pieces"
                )
        manifest[meeting] = {
            "dir": meeting,
            "sources": [s["source"] for s in truth["speakers"]],
            "truth": truth,
        }
        print(
            f"{meeting}: {start:.2f}-{end:.2f} s ({len(audio) / SR:.1f} s), {len(truth['words'])} words, "
            f"speakers {[s['source'] for s in truth['speakers']]}, overlap {truth['overlap_share']:.3f}"
        )
    for meeting, entry in manifest.items():
        truth = entry.pop("truth")
        truth["enrollment"] = enrolment
        entry["enrollment"] = enrolment
        (OUT / meeting / "truth.json").write_text(json.dumps(truth, indent=2) + "\n")
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
