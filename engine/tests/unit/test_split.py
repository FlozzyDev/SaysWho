import numpy as np

from app.audio import SAMPLE_RATE as SR
from app.split import masks, split

PAD = round(SR * 0.075)
LEAD = round(SR * 0.25)
FADE = round(SR * 0.010)
N = SR * 10


def seg(speaker, start, end):
    return {"speaker": speaker, "start": start, "end": end}


def test_inside_segment_is_exact_and_far_outside_is_zero():
    samples = np.random.default_rng(0).uniform(0.1, 1, N).astype(np.float32)
    out = split(samples, [seg("speaker_1", 4.0, 5.0)])["speaker_1"]
    lo, hi = 4 * SR, 5 * SR
    assert np.array_equal(out[lo:hi], samples[lo:hi])
    assert np.all(out[: lo - LEAD] == 0)
    assert np.all(out[hi + PAD :] == 0)


def test_fades_are_monotonic_and_span_the_padding_edge():
    m = masks([seg("speaker_1", 4.0, 5.0)], N)["speaker_1"]
    start = 4 * SR - LEAD
    rise = m[start : start + FADE]
    assert rise[0] == 0.0
    assert np.all(np.diff(rise) > 0)
    assert np.all(m[start + FADE : 5 * SR + PAD - FADE] == 1.0)
    fall = m[5 * SR + PAD - FADE : 5 * SR + PAD]
    assert fall[-1] == 0.0
    assert np.all(np.diff(fall) < 0)


def test_overlap_is_in_both_tracks():
    samples = np.ones(N, dtype=np.float32)
    out = split(samples, [seg("speaker_1", 2.0, 4.0), seg("speaker_2", 3.0, 5.0)])
    both = slice(3 * SR, 4 * SR)
    assert np.all(out["speaker_1"][both] == 1.0)
    assert np.all(out["speaker_2"][both] == 1.0)
    assert np.all(out["speaker_1"][5 * SR :] == 0.0)
    assert np.all(out["speaker_2"][: 2 * SR - LEAD] == 0.0)


def test_back_to_back_segments_leave_no_dip():
    m = masks([seg("speaker_1", 2.0, 3.0), seg("speaker_1", 3.0, 4.0)], N)["speaker_1"]
    assert np.all(m[2 * SR - LEAD + FADE : 4 * SR + PAD - FADE] == 1.0)


def test_empty_timeline_gives_empty_dict():
    assert split(np.ones(100, dtype=np.float32), []) == {}


def test_segment_past_the_end_is_clipped():
    samples = np.ones(SR, dtype=np.float32)
    out = split(samples, [seg("speaker_1", 0.5, 3.0)])["speaker_1"]
    assert out.shape == (SR,)
    assert np.all(out[SR // 2 :] == 1.0)
    assert out[SR // 2 - LEAD - 1] == 0.0


def test_a_segment_opens_earlier_than_it_closes_late():
    samples = np.ones(N, dtype=np.float32)
    out = split(samples, [seg("speaker_1", 4.0, 5.0)])["speaker_1"]
    assert np.all(out[4 * SR - LEAD + FADE : 4 * SR] == 1.0)
    assert out[4 * SR - LEAD - 1] == 0.0
    assert out[5 * SR + PAD] == 0.0
    assert np.all(out[5 * SR + PAD + 1 :] == 0.0)
