from pathlib import Path

import numpy as np
import soundfile as sf

SAMPLE_RATE = 16000


def _check(path: Path, rate: int, channels: int) -> None:
    if rate != SAMPLE_RATE or channels != 1:
        raise ValueError(f"{path} must be {SAMPLE_RATE} Hz mono, got {rate} Hz, {channels} ch")


def load(path: Path) -> np.ndarray:
    samples, rate = sf.read(path, dtype="float32", always_2d=True)
    _check(path, rate, samples.shape[1])
    return samples[:, 0]


def duration(path: Path) -> float:
    """Length in seconds, from the file header alone."""
    info = sf.info(path)
    _check(path, info.samplerate, info.channels)
    return info.frames / SAMPLE_RATE


def save(path: Path, samples: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(path, samples, SAMPLE_RATE, subtype="PCM_16")
