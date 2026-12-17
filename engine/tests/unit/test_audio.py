import numpy as np
import pytest
import soundfile as sf

from app import audio


def test_save_then_load_round_trips(tmp_path):
    samples = np.linspace(-0.5, 0.5, 1000, dtype=np.float32)
    path = tmp_path / "deep" / "a.wav"
    audio.save(path, samples)
    loaded = audio.load(path)
    assert loaded.dtype == np.float32
    assert loaded.shape == (1000,)
    assert np.allclose(loaded, samples, atol=1 / 32768)
    assert sf.info(path).subtype == "PCM_16"


def test_load_rejects_wrong_rate(tmp_path):
    path = tmp_path / "a.wav"
    sf.write(path, np.zeros(100, dtype=np.float32), 44100)
    with pytest.raises(ValueError):
        audio.load(path)


def test_load_rejects_stereo(tmp_path):
    path = tmp_path / "a.wav"
    sf.write(path, np.zeros((100, 2), dtype=np.float32), 16000)
    with pytest.raises(ValueError):
        audio.load(path)


def test_duration_reads_the_header(tmp_path):
    path = tmp_path / "a.wav"
    audio.save(path, np.zeros(24000, dtype=np.float32))
    assert audio.duration(path) == pytest.approx(1.5)


def test_duration_rejects_wrong_rate(tmp_path):
    path = tmp_path / "a.wav"
    sf.write(path, np.zeros(100, dtype=np.float32), 44100)
    with pytest.raises(ValueError):
        audio.duration(path)
