import numpy as np

from app.audio import SAMPLE_RATE

FRAME_S = 0.05  # frame length for measuring which side is talking
ACTIVE_DB = 25.0  # a frame is active when within this of the loud frames (95th percentile)
IDLE_SHARE = 0.02  # a side active in less than this share of all active frames is idle
SAME_CORR = 0.95  # |correlation| at or above this, at a similar level, means one signal on both sides
SAME_LEVEL_DB = 3.0  # level gap allowed for two channels to count as the same signal
DOMINANT_DB = 15.0  # an active frame belongs to one side when that side is this much louder
ONE_SIDED_SHARE = 0.7  # share of active frames that must be one-sided for split
MIN_SIDE_SHARE = 0.05  # share of one-sided frames each side must have for split
SPLIT_MAX_CORR = 0.3  # |correlation| must stay below this for split
NARROW_HZ = 3800.0  # phone audio carries almost nothing above this
SPEECH_BAND_HZ = (300.0, 3400.0)
NARROW_DB = 25.0  # speech band this far above NARROW_HZ means narrowband; wideband speech is ~13
SPECTRUM_FRAME = SAMPLE_RATE  # samples per frame of the narrowband test; a shorter tail is left out
SPECTRUM_BLOCK = 64  # frames transformed together, which bounds that test's memory on a long file

_EPS = 1e-10


def _db(power: float | np.ndarray) -> float | np.ndarray:
    return 10 * np.log10(np.asarray(power, dtype=np.float64) + _EPS)


def _frame_db(samples: np.ndarray) -> np.ndarray:
    size = round(SAMPLE_RATE * FRAME_S)
    n = len(samples) // size
    frames = samples[: n * size].astype(np.float64).reshape(n, size)
    return _db(np.mean(frames**2, axis=1))


def _level_db(samples: np.ndarray) -> float:
    return float(_db(np.mean(samples.astype(np.float64) ** 2)))


def _result(layout: str, use: str, reason: str) -> dict:
    return {"layout": layout, "use": use, "reason": reason}


def classify(left: np.ndarray, right: np.ndarray) -> dict:
    fl, fr = _frame_db(left), _frame_db(right)
    if len(fl) == 0:
        return _result(
            "mixed", "both", "The file is too short to tell the channels apart, so they are mixed down."
        )
    if np.std(left) == 0 and np.std(right) == 0:
        return _result("mono", "left", "The file is silent, so the left channel is used.")

    loud = np.maximum(fl, fr)
    threshold = np.percentile(loud, 95) - ACTIVE_DB
    active = loud > threshold
    if np.sum(fr > threshold) < IDLE_SHARE * active.sum():
        return _result("mono", "left", "Nobody speaks on the right channel, so the left one is used.")
    if np.sum(fl > threshold) < IDLE_SHARE * active.sum():
        return _result("mono", "right", "Nobody speaks on the left channel, so the right one is used.")

    flat = np.std(left) == 0 or np.std(right) == 0
    corr = 0.0 if flat else abs(float(np.corrcoef(left, right)[0, 1]))
    if corr >= SAME_CORR and abs(_level_db(left) - _level_db(right)) < SAME_LEVEL_DB:
        return _result("mono", "left", "Both channels carry the same sound, so one is used.")

    gap = (fl - fr)[active]
    only_left = int(np.sum(gap > DOMINANT_DB))
    only_right = int(np.sum(gap < -DOMINANT_DB))
    one_sided = only_left + only_right
    if (
        one_sided >= ONE_SIDED_SHARE * active.sum()
        and min(only_left, only_right) >= MIN_SIDE_SHARE * one_sided
        and corr < SPLIT_MAX_CORR
    ):
        return _result("split", "both", "Speech alternates between the left and right channels.")
    return _result("mixed", "both", "Both channels carry a mix of voices, so they are mixed down.")


def is_narrowband(samples: np.ndarray) -> bool:
    if len(samples) == 0:
        return False
    # Band power summed over one-second frames, a block at a time, so a long file needs no file-long FFT.
    size = min(len(samples), SPECTRUM_FRAME)
    n = len(samples) // size
    freqs = np.fft.rfftfreq(size, 1 / SAMPLE_RATE)
    in_speech = (freqs >= SPEECH_BAND_HZ[0]) & (freqs < SPEECH_BAND_HZ[1])
    in_high = freqs >= NARROW_HZ
    speech = high = 0.0
    for lo in range(0, n, SPECTRUM_BLOCK):
        hi = min(n, lo + SPECTRUM_BLOCK)
        frames = samples[lo * size : hi * size].astype(np.float64).reshape(-1, size)
        power = np.abs(np.fft.rfft(frames, axis=1)) ** 2
        speech += float(np.sum(power[:, in_speech]))
        high += float(np.sum(power[:, in_high]))
    return bool(_db(speech) - _db(high) > NARROW_DB)
