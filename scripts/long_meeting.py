"""The 10 minute meeting recording: the two AMI excerpts already on disk, joined end to end."""

import json
import shutil
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 16000
MEETINGS = ("ES2002a", "ES2002b")


def speech_share(turns: list[dict]) -> dict[str, float]:
    seconds: dict[str, float] = {}
    for t in turns:
        seconds[t["speaker"]] = seconds.get(t["speaker"], 0.0) + t["end"] - t["start"]
    total = sum(seconds.values())
    return {s: round(v / total, 4) for s, v in sorted(seconds.items())}


def join_truth(first: dict, second: dict, first_seconds: float, second_seconds: float):
    """Truth of two excerpts played one after the other, speakers matched by who they are."""
    ids = {s["source"]: s["id"] for s in first["speakers"]}
    for s in second["speakers"]:
        ids.setdefault(s["source"], f"speaker_{len(ids) + 1}")
    rename = {s["id"]: ids[s["source"]] for s in second["speakers"]}

    def shifted(item: dict) -> dict:
        return {
            **item,
            "speaker": rename[item["speaker"]],
            "start": round(item["start"] + first_seconds, 3),
            "end": round(item["end"] + first_seconds, 3),
        }

    overlap = (
        first["overlap_share"] * first_seconds
        + second["overlap_share"] * second_seconds
    ) / (first_seconds + second_seconds)
    turns = first["turns"] + [shifted(t) for t in second["turns"]]
    return {
        "speakers": [{"id": sid, "source": src} for src, sid in ids.items()],
        "turns": turns,
        "speech_share": speech_share(turns),
        "words": first["words"] + [shifted(w) for w in second["words"]],
        "overlap_share": round(overlap, 4),
        "source": [first["source"], second["source"]],
    }


def make_meeting(testset: Path) -> tuple[dict, float]:
    ami, long = testset / "ami", testset / "long"
    parts = []
    for meeting in MEETINGS:
        audio, rate = sf.read(ami / meeting / "audio.wav", dtype="float32")
        assert rate == SR and audio.ndim == 1
        parts.append((audio, json.loads((ami / meeting / "truth.json").read_text())))
    (first, a), (second, b) = parts
    truth = join_truth(a, b, len(first) / SR, len(second) / SR)
    folder = long / "meeting10"
    folder.mkdir(parents=True, exist_ok=True)
    sf.write(
        folder / "audio.wav", np.concatenate([first, second]), SR, subtype="PCM_16"
    )
    enrolment = {}
    for person, name in a["enrollment"].items():
        enrolment[person] = f"meeting10/enroll_{person}.wav"
        shutil.copyfile(ami / name, long / enrolment[person])
    truth["enrollment"] = enrolment
    (folder / "truth.json").write_text(json.dumps(truth, indent=2) + "\n")
    return truth, (len(first) + len(second)) / SR
