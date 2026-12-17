import numpy as np
import pytest

from app.audio import SAMPLE_RATE
from app.channels import NARROW_DB, NARROW_HZ, SPEECH_BAND_HZ, classify, is_narrowband

RNG = np.random.default_rng(7)
BURST = SAMPLE_RATE // 2


def noise(n: int, level: float = 0.3) -> np.ndarray:
    return (RNG.standard_normal(n) * level).astype(np.float32)


def alternating(n_bursts: int = 20) -> tuple[np.ndarray, np.ndarray]:
    left = np.zeros(n_bursts * BURST, dtype=np.float32)
    right = np.zeros_like(left)
    for i in range(n_bursts):
        side = left if i % 2 == 0 else right
        side[i * BURST : (i + 1) * BURST] = noise(BURST)
    return left, right


def bursts(n_bursts: int = 20) -> np.ndarray:
    out = np.zeros(n_bursts * BURST, dtype=np.float32)
    for i in range(0, n_bursts, 2):
        out[i * BURST : (i + 1) * BURST] = noise(BURST)
    return out


def lowpass(samples: np.ndarray, cutoff: float) -> np.ndarray:
    spectrum = np.fft.rfft(samples)
    spectrum[np.fft.rfftfreq(len(samples), 1 / SAMPLE_RATE) > cutoff] = 0
    return np.fft.irfft(spectrum, len(samples)).astype(np.float32)


def test_alternating_bursts_are_split():
    left, right = alternating()
    r = classify(left, right)
    assert (r["layout"], r["use"]) == ("split", "both")
    assert r["reason"]


def test_split_survives_quiet_crosstalk():
    left, right = alternating()
    r = classify(left + 0.03 * right, right + 0.03 * left)
    assert r["layout"] == "split"


def test_ninety_ten_talk_share_is_split():
    left, right = alternating()
    left[: 18 * BURST] = noise(18 * BURST)
    right[: 18 * BURST] = 0
    assert classify(left, right)["layout"] == "split"


def test_side_with_too_small_a_share_is_not_split():
    left = noise(40 * BURST)
    right = np.zeros_like(left)
    left[-BURST:] = 0
    right[-BURST:] = noise(BURST)
    assert classify(left, right)["layout"] == "mixed"


def test_hiss_and_no_bursts_is_mono_with_the_other_side():
    right = bursts()
    left = noise(len(right), 0.003)
    r = classify(left, right)
    assert (r["layout"], r["use"]) == ("mono", "right")


def test_side_silent_only_at_the_start_is_not_dropped():
    left, right = alternating(240)
    right[: 120 * BURST] = 0
    assert classify(left, right)["layout"] == "split"


def test_correlated_split_is_not_split():
    left, right = alternating(41)
    shared = noise(BURST, 3.0)
    left[:BURST] = shared
    right[:BURST] = shared
    assert classify(left, right)["layout"] == "mixed"


def test_same_signal_on_both_is_mono_left():
    s = bursts()
    r = classify(s, s.copy())
    assert (r["layout"], r["use"]) == ("mono", "left")


def test_inverted_copy_is_mono_left():
    s = bursts()
    r = classify(s, -s)
    assert (r["layout"], r["use"]) == ("mono", "left")


def test_same_signal_at_different_levels_is_not_mono():
    s = bursts()
    assert classify(s, s * 0.3)["layout"] == "mixed"


@pytest.mark.parametrize("silent, use", [("left", "right"), ("right", "left")])
def test_one_side_zero_is_mono_with_the_live_side(silent, use):
    s = bursts()
    zero = np.zeros_like(s)
    left, right = (zero, s) if silent == "left" else (s, zero)
    r = classify(left, right)
    assert (r["layout"], r["use"]) == ("mono", use)


def test_quiet_but_not_silent_side_is_not_dropped():
    left, right = alternating()
    assert classify(left, right * 0.1)["layout"] == "split"


def test_shared_bursts_with_independent_noise_are_mixed():
    s = bursts()
    r = classify(s + noise(len(s), 0.15), s + noise(len(s), 0.15))
    assert (r["layout"], r["use"]) == ("mixed", "both")


def test_lowpassed_noise_is_narrowband():
    assert is_narrowband(lowpass(noise(SAMPLE_RATE * 2), 3400))


def test_white_noise_is_not_narrowband():
    assert not is_narrowband(noise(SAMPLE_RATE * 2))


def test_noise_cut_well_above_phone_band_is_not_narrowband():
    assert not is_narrowband(lowpass(noise(SAMPLE_RATE * 2), NARROW_HZ + 1000))


@pytest.mark.parametrize("n", [160, 0])
def test_too_short_is_mixed(n):
    r = classify(noise(n), noise(n))
    assert (r["layout"], r["use"]) == ("mixed", "both")
    assert "short" in r["reason"]


@pytest.mark.filterwarnings("error")
def test_silent_file_is_mono():
    r = classify(np.zeros(SAMPLE_RATE, np.float32), np.zeros(SAMPLE_RATE, np.float32))
    assert (r["layout"], r["use"]) == ("mono", "left")
    assert "silent" in r["reason"]


def _whole_file_narrowband(samples: np.ndarray) -> bool:
    power = np.abs(np.fft.rfft(samples.astype(np.float64))) ** 2
    freqs = np.fft.rfftfreq(len(samples), 1 / SAMPLE_RATE)
    speech = np.sum(power[(freqs >= SPEECH_BAND_HZ[0]) & (freqs < SPEECH_BAND_HZ[1])])
    high = np.sum(power[freqs >= NARROW_HZ])
    return 10 * np.log10(speech) - 10 * np.log10(high) > NARROW_DB


@pytest.mark.parametrize("gap_db", [NARROW_DB - 1.5, NARROW_DB + 1.5])
def test_framed_test_agrees_with_one_transform_of_the_whole_file_near_the_threshold(gap_db):
    n = SAMPLE_RATE * 150 + 1234
    low, top = noise(n), noise(n)
    band = lowpass(low, SPEECH_BAND_HZ[1]) - lowpass(low, SPEECH_BAND_HZ[0])
    high = top - lowpass(top, NARROW_HZ)
    power = lambda x: np.mean(x.astype(np.float64) ** 2)  # noqa: E731
    scale = np.sqrt(power(band) / power(high) / 10 ** (gap_db / 10))
    samples = (band + high * scale).astype(np.float32)
    assert is_narrowband(samples) == _whole_file_narrowband(samples) == (gap_db > NARROW_DB)


def test_a_file_shorter_than_a_frame_is_still_judged():
    assert is_narrowband(lowpass(noise(SAMPLE_RATE // 3), 3400))
    assert not is_narrowband(noise(SAMPLE_RATE // 3))


def test_empty_is_not_narrowband():
    assert is_narrowband(np.zeros(0, np.float32)) is False
