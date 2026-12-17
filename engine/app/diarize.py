from pathlib import Path

from app import audio, speakers

MODEL_ID = "nvidia/diar_streaming_sortformer_4spk-v2"
# Settings are in 80 ms encoder frames, set on model.sortformer_modules before each run. Each names every
# value the other changes, so nothing carries over on the shared model.
# One step over the whole file, with the model's own values otherwise: about 2 points of WER better than
# STREAM on short meetings, but 7.2 GB at 420 s and out of memory near 600 s.
ONE_PASS = {
    "chunk_len": 7500,
    "chunk_right_context": 1,
    "fifo_len": 188,
    "spkcache_update_period": 188,
    "spkcache_len": 188,
}
# A 120 s step with the model card's 340-frame preset otherwise: 3.4 GB at an hour, 6.6 GB at two
# (measured with scripts/testset/diarize_long.py).
STREAM = {
    "chunk_len": 1500,
    "chunk_right_context": 40,
    "fifo_len": 40,
    "spkcache_update_period": 300,
    "spkcache_len": 188,
}
ONE_PASS_MAX_S = 420.0  # longest recording given ONE_PASS: the old length limit, 7.2 GB here

_cache: dict = {}


def _model():
    if "model" not in _cache:
        import torch
        from nemo.collections.asr.models import SortformerEncLabelModel

        model = SortformerEncLabelModel.from_pretrained(MODEL_ID)
        model.eval()
        if torch.cuda.is_available():
            model = model.cuda()
        _cache["model"] = model
    return _cache["model"]


def unload() -> bool:
    loaded = bool(_cache)
    _cache.clear()
    return loaded


def _parse(raw: list) -> list[dict]:
    # NeMo returns one list of "start end label" strings per file.
    lines = raw[0] if raw and isinstance(raw[0], list) else raw
    timeline = []
    for line in lines:
        start, end, label = line.split()
        timeline.append({"speaker": label, "start": float(start), "end": float(end)})
    return timeline


def raw_timeline(path: Path, setting: dict) -> list[dict]:
    model = _model()
    for name, value in setting.items():
        setattr(model.sortformer_modules, name, value)
    return _parse(model.diarize(audio=[str(path)], batch_size=1, verbose=False))


def setting_for(duration: float) -> dict:
    return ONE_PASS if duration <= ONE_PASS_MAX_S else STREAM


def diarize(path: Path, max_speakers: int = 4, exact: int | None = None) -> dict:
    duration = audio.duration(path)
    result = speakers.keep(raw_timeline(path, setting_for(duration)), max_speakers, exact)
    result["duration"] = duration
    result["overlaps"] = speakers.overlaps(result["timeline"])
    return result
