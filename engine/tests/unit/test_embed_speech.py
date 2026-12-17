import numpy as np

from app.audio import SAMPLE_RATE as SR
from app.embed import MAX_SECONDS, speech


def voiced(seconds, value=0.5):
    return np.full(round(seconds * SR), value, dtype=np.float32)


def zeros(seconds):
    return np.zeros(round(seconds * SR), dtype=np.float32)


def test_long_silence_is_removed_and_short_kept():
    samples = np.concatenate([voiced(1), zeros(0.25), voiced(1), zeros(0.1), voiced(1)])
    out = speech(samples)
    assert len(out) == round(3.1 * SR)
    assert np.count_nonzero(out == 0) == round(0.1 * SR)


def test_silence_at_both_ends_is_removed():
    out = speech(np.concatenate([zeros(0.5), voiced(1), zeros(0.5)]))
    assert len(out) == SR
    assert np.all(out == 0.5)


def test_excluded_region_is_removed():
    ramp = np.arange(1, 4 * SR + 1, dtype=np.float32)
    out = speech(ramp, [{"start": 1.0, "end": 2.0}])
    assert len(out) == 3 * SR
    assert np.array_equal(out[:SR], ramp[:SR])
    assert np.array_equal(out[SR:], ramp[2 * SR :])


def test_cap_applies():
    out = speech(voiced(MAX_SECONDS + 10))
    assert len(out) == round(MAX_SECONDS * SR)


def test_all_zero_gives_empty():
    assert len(speech(zeros(3))) == 0
