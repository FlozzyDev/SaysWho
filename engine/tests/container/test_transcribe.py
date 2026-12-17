import json
import os
from pathlib import Path

import jiwer
import pytest
import soundfile as sf

from app.score import normalize
from app.transcribe import transcribe

FIXTURES = Path(os.environ.get("DATA_DIR", "/data")) / "fixtures"


@pytest.mark.parametrize("name", ["two", "solo"])
def test_transcribes_fixture(name):
    wav = FIXTURES / name / "mixed.wav"
    truth = json.loads((FIXTURES / name / "truth.json").read_text())
    reference = " ".join(" ".join(normalize(t["text"])) for t in truth["turns"])

    result = transcribe(wav)
    words = result["words"]
    length = sf.info(wav).duration

    assert jiwer.wer(reference, " ".join(normalize(result["text"]))) < 0.08
    assert words
    assert all(0 <= w["start"] <= w["end"] <= length for w in words)
    starts = [w["start"] for w in words]
    assert starts == sorted(starts)
