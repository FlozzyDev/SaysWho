import json
from pathlib import Path

import numpy as np
import pytest

from app import audio
from app.embed import embed
from app.split import split

FIXTURES = Path("/data/fixtures")


def cosine(a, b):
    return float(np.dot(a, b))


@pytest.fixture(scope="module")
def tracks(tmp_path_factory):
    truth = json.loads((FIXTURES / "two/truth.json").read_text())
    samples = audio.load(FIXTURES / "two/mixed.wav")
    out = tmp_path_factory.mktemp("tracks")
    paths = {}
    for speaker, track in split(samples, truth["turns"]).items():
        paths[speaker] = out / f"{speaker}.wav"
        audio.save(paths[speaker], track)
    sources = {s["id"]: s["source"] for s in truth["speakers"]}
    return paths, sources


def test_tracks_match_their_own_enrollment_clip(tracks):
    paths, sources = tracks
    enrolled = {
        src: np.array(embed(FIXTURES / "enroll" / f"{src}.wav")["vector"]) for src in sources.values()
    }
    for speaker, path in paths.items():
        result = embed(path)
        vector = np.array(result["vector"])
        assert len(vector) == 192
        assert abs(np.linalg.norm(vector) - 1) < 1e-4
        assert result["seconds"] > 1
        own = cosine(vector, enrolled[sources[speaker]])
        other = max(cosine(vector, v) for src, v in enrolled.items() if src != sources[speaker])
        assert own > 0.5
        assert own >= other + 0.2


def test_track_with_little_speech_raises(tmp_path):
    short = np.zeros(160000, dtype=np.float32)
    short[:8000] = np.random.default_rng(0).uniform(-0.1, 0.1, 8000)
    audio.save(tmp_path / "short.wav", short)
    with pytest.raises(ValueError):
        embed(tmp_path / "short.wav")
