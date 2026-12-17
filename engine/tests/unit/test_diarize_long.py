import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts" / "testset"))

import diarize_long as dl  # noqa: E402


def seg(speaker, start, end):
    return {"speaker": speaker, "start": start, "end": end}


TRUTH = [seg("speaker_1", 0.0, 10.0), seg("speaker_2", 10.0, 20.0)]


def test_perfect_answer_with_other_labels_scores_zero():
    found = [seg("x", 0.0, 10.0), seg("y", 10.0, 20.0)]
    out = dl.speaker_error(TRUTH, found)
    assert out["error"] == pytest.approx(0.0)
    assert out["mapping"] == {"x": "speaker_1", "y": "speaker_2"}


def test_wrong_speaker_counts_as_error_outside_the_collar():
    # The last 4 s of speaker_2 go to speaker_1. The collars at 0, 10 and 20 s leave 19 s scored.
    found = [seg("a", 0.0, 10.0), seg("b", 10.0, 16.0), seg("a", 16.0, 20.0)]
    out = dl.speaker_error(TRUTH, found)
    scored = 20.0 - 0.25 - 0.5 - 0.25
    assert out["error"] == pytest.approx((4.0 - 0.25) / scored, abs=0.002)
    assert out["missed"] == pytest.approx(0.0)


def test_speech_given_to_nobody_is_missed():
    found = [seg("a", 0.0, 10.0)]
    out = dl.speaker_error(TRUTH, found)
    assert out["error"] == pytest.approx(9.5 / 19.0, abs=0.002)
    assert out["missed"] == pytest.approx(9.5 / 19.0, abs=0.002)


def test_collar_hides_a_late_boundary():
    found = [seg("a", 0.0, 10.2), seg("b", 10.2, 20.0)]
    assert dl.speaker_error(TRUTH, found)["error"] == pytest.approx(0.0)
    assert dl.speaker_error(TRUTH, found, collar=0.0)["error"] == pytest.approx(0.2 / 20.0, abs=0.001)


def test_one_found_speaker_for_two_true_maps_to_the_bigger():
    truth = [seg("speaker_1", 0.0, 15.0), seg("speaker_2", 15.0, 20.0)]
    out = dl.speaker_error(truth, [seg("a", 0.0, 20.0)])
    assert out["mapping"] == {"a": "speaker_1"}
    assert out["error"] == pytest.approx(4.5 / 19.0, abs=0.002)


def test_extra_found_speaker_is_left_unmapped():
    found = [seg("a", 0.0, 10.0), seg("b", 10.0, 20.0), seg("c", 30.0, 31.0)]
    out = dl.speaker_error(TRUTH, found)
    assert out["error"] == pytest.approx(0.0)
    assert "c" not in out["mapping"]


def test_overlap_needs_both_speakers():
    truth = [seg("speaker_1", 0.0, 10.0), seg("speaker_2", 5.0, 10.0)]
    found = [seg("a", 0.0, 10.0)]
    out = dl.speaker_error(truth, found)
    # Collars at 0, 5 and 10 s leave 9 s of speaker_1 and 4.5 s of speaker_2, all of it missed.
    assert out["error"] == pytest.approx(4.5 / 13.5, abs=0.002)
    assert out["missed"] == pytest.approx(out["error"])


def test_solo_cuts_out_everyone_else():
    timeline = [seg("a", 0.0, 10.0), seg("b", 2.0, 3.0), seg("b", 8.0, 12.0), seg("a", 15.0, 16.0)]
    assert dl.solo(timeline, "a") == [(0.0, 2.0), (3.0, 8.0), (15.0, 16.0)]
    assert dl.solo(timeline, "b") == [(10.0, 12.0)]


def test_clip_keeps_only_the_window():
    assert dl.clip([(0.0, 5.0), (8.0, 12.0), (20.0, 21.0)], 4.0, 10.0) == [(4.0, 5.0), (8.0, 10.0)]


def test_spread_takes_blocks_from_start_to_end():
    x = np.arange(100, dtype=np.float32)
    out = dl.spread(x, 20, 5)
    assert len(out) == 20
    assert out[0] == 0 and out[-1] == 99
    assert np.array_equal(dl.spread(x[:10], 20, 5), x[:10])


def test_swap_check_flags_a_window_that_sounds_like_another_speaker():
    rate = 10
    voice = {"a": np.array([1.0, 0.0]), "b": np.array([0.0, 1.0])}
    samples = np.zeros(int(1800 * rate), dtype=np.float32)
    timeline = []
    # a speaks in every window; in the second window "a" is really b's voice (marked by value 2).
    for k in range(3):
        lo = k * 600.0
        timeline += [seg("a", lo, lo + 100.0), seg("b", lo + 200.0, lo + 300.0)]
        samples[int(lo * rate) : int((lo + 100) * rate)] = 2.0 if k == 1 else 1.0
        samples[int((lo + 200) * rate) : int((lo + 300) * rate)] = 2.0

    def vector(part):
        share = float(np.mean(part == 2.0))
        v = (1 - share) * voice["a"] + share * voice["b"]
        return v / np.linalg.norm(v)

    check = dl.swap_check(samples, rate, timeline, vector)
    flagged = [w["window"] for w in check["a"] if w["other"] >= w["self"]]
    assert flagged == [1]
    assert dl.summary(check)["closer_to_other"] == 1
