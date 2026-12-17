import json
from itertools import permutations
from pathlib import Path

import pytest
import soundfile as sf

from app import diarize

FIXTURES = Path("/data/fixtures")
FRAME = 0.01
MIN_AGREEMENT = 0.95
MIN_COVERAGE = 0.60  # share of truth-turn frames where the model hears any speaker
MAX_SPILL = 0.05  # share of model-speech frames that fall outside every truth turn


def frames(turns: list[dict], length: int) -> dict[str, list[bool]]:
    out: dict[str, list[bool]] = {}
    for turn in turns:
        mask = out.setdefault(turn["speaker"], [False] * length)
        for i in range(int(turn["start"] / FRAME), min(length, int(turn["end"] / FRAME))):
            mask[i] = True
    return out


def coverage_and_spill(truth: list[dict], found: list[dict]) -> tuple[float, float]:
    length = int(max(t["end"] for t in truth + found) / FRAME) + 1
    said = [any(m[i] for m in frames(found, length).values()) for i in range(length)]
    inside = [any(m[i] for m in frames(truth, length).values()) for i in range(length)]
    in_turns = sum(inside)
    heard = sum(said)
    covered = sum(a and b for a, b in zip(said, inside, strict=True))
    return covered / in_turns, (heard - covered) / heard if heard else 0.0


# Truth turns span the pauses inside them, so only frames where the model hears speech are compared.
def agreement(truth: list[dict], found: list[dict]) -> float:
    length = int(max(t["end"] for t in truth + found) / FRAME) + 1
    want, got = frames(truth, length), frames(found, length)
    want_ids, got_ids = sorted(want), sorted(got)
    best = 0.0
    for order in permutations(want_ids, len(got_ids)):
        mapping = dict(zip(got_ids, order, strict=True))
        same = spoken = 0
        for i in range(length):
            found_now = {mapping[s] for s in got_ids if got[s][i]}
            if not found_now:
                continue
            spoken += 1
            same += found_now == {s for s in want_ids if want[s][i]}
        best = max(best, same / spoken)
    return best


@pytest.mark.parametrize("name,count", [("solo", 1), ("two", 2), ("three", 3), ("four", 4)])
def test_fixture(name, count):
    truth = json.loads((FIXTURES / name / "truth.json").read_text())
    assert len(truth["speakers"]) == count
    result = diarize.diarize(FIXTURES / name / "mixed.wav")
    assert len(result["speakers"]) == count
    assert result["dropped"] == []
    assert result["duration"] == pytest.approx(sf.info(FIXTURES / name / "mixed.wav").duration, abs=0.01)
    coverage, spill = coverage_and_spill(truth["turns"], result["timeline"])
    assert coverage >= MIN_COVERAGE, coverage
    assert spill <= MAX_SPILL, spill
    score = agreement(truth["turns"], result["timeline"])
    print(name, "coverage", round(coverage, 3), "spill", round(spill, 3), "agreement", round(score, 3))
    assert score >= MIN_AGREEMENT


TALK20 = Path("/data/testset/long/talk20/mixed.wav")
MEMORY_BOUND_GB = 12.0


def test_twenty_minutes_finds_both_speakers_inside_the_memory_bound():
    import torch

    from app import paths, probe

    mix = paths.resolve(probe.normalize(TALK20, paths.resolve("audio"))["files"]["mix"])
    diarize._model()
    torch.cuda.empty_cache()
    torch.cuda.reset_peak_memory_stats()
    result = diarize.diarize(mix)
    peak = torch.cuda.max_memory_reserved() / 2**30
    print("talk20 peak GB", round(peak, 2), "speakers", [s["seconds"] for s in result["speakers"]])
    assert len(result["speakers"]) == 2
    assert result["duration"] == pytest.approx(1198.6, abs=0.5)
    assert peak < MEMORY_BOUND_GB
