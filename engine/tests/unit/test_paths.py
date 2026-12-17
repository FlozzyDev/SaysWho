from pathlib import Path

import pytest

from app.paths import relative, resolve


def test_resolves_inside_root(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    assert resolve("audio/a.wav") == tmp_path.resolve() / "audio" / "a.wav"


def test_default_root_is_data(monkeypatch):
    monkeypatch.delenv("DATA_DIR", raising=False)
    assert resolve("x.wav") == Path("/data").resolve() / "x.wav"


@pytest.mark.parametrize("bad", ["/etc/passwd", "../outside.wav", "a/../../outside.wav"])
def test_refuses_escape(tmp_path, monkeypatch, bad):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    with pytest.raises(ValueError):
        resolve(bad)


def test_relative_round_trips(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    assert relative(resolve("runs/1/mix.wav")) == "runs/1/mix.wav"


def test_relative_refuses_outside(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    with pytest.raises(ValueError):
        relative(tmp_path / "other" / "a.wav")
