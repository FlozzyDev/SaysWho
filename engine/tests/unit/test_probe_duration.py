import numpy as np
import pytest

from app import audio, probe


@pytest.fixture
def data_root(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    return tmp_path


def _fake_file(monkeypatch, duration, seconds):
    report = {"sha256": "f00d", "container": "aac", "codec": "aac", "channels": 1}
    report |= {"sample_rate": 44100, "bit_rate": None, "duration": duration}
    samples = np.zeros((int(seconds * audio.SAMPLE_RATE), 1), dtype=np.float32)
    monkeypatch.setattr(probe, "inspect", lambda _: dict(report))
    monkeypatch.setattr(probe, "_decode", lambda _full, _channels: samples)


def test_missing_duration_comes_from_the_decoded_samples(data_root, monkeypatch):
    _fake_file(monkeypatch, None, 2.5)
    out = probe.normalize(data_root / "in.aac", data_root / "audio")
    assert out["duration"] == pytest.approx(2.5)


def test_reported_duration_is_kept(data_root, monkeypatch):
    _fake_file(monkeypatch, 3.0, 2.5)
    out = probe.normalize(data_root / "in.aac", data_root / "audio")
    assert out["duration"] == 3.0
