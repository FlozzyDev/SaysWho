from pathlib import Path

MODEL_SIZE = "large-v3"
SILENCE_SKIP_SECONDS = 2.0  # skip hallucinated text next to silences at least this long
TEMPERATURES = [0.0, 0.2, 0.4]  # no hotter fallbacks, they invent text on noise
VAD_THRESHOLD = 0.2  # least speech probability the VAD keeps; 0.5 cut whole stretches of GSM speech

_cache: dict = {}


def _model():
    if "model" not in _cache:
        import torch
        from faster_whisper import WhisperModel

        cuda = torch.cuda.is_available()
        _cache["model"] = WhisperModel(
            MODEL_SIZE, device="cuda" if cuda else "cpu", compute_type="float16" if cuda else "int8"
        )
    return _cache["model"]


def unload() -> bool:
    loaded = bool(_cache)
    _cache.clear()
    return loaded


def flatten(segments) -> list[dict]:
    words = []
    for segment in segments:
        for word in segment.words or []:
            text = word.word.strip()
            if not text:
                continue
            words.append(
                {
                    "w": text,
                    "start": round(word.start, 3),
                    "end": round(word.end, 3),
                    "p": round(float(word.probability), 3),
                }
            )
    return words


def transcribe(path: Path) -> dict:
    segments, _ = _model().transcribe(
        str(path),
        language="en",
        vad_filter=True,  # tracks are mostly silence and Whisper hallucinates on silence
        vad_parameters={"threshold": VAD_THRESHOLD},
        word_timestamps=True,
        condition_on_previous_text=False,  # stops hallucination loops compounding
        beam_size=5,
        hallucination_silence_threshold=SILENCE_SKIP_SECONDS,
        temperature=TEMPERATURES,
    )
    words = flatten(segments)
    return {"words": words, "text": " ".join(w["w"] for w in words)}
