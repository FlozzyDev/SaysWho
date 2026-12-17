from pathlib import Path

import numpy as np

from app import audio
from app.audio import SAMPLE_RATE

MAX_SECONDS = 60.0  # speech beyond this is dropped before embedding
MIN_SECONDS = 1.0  # less speech than this is too little to describe a voice
MIN_SILENCE_S = 0.2  # a run of exact zeros this long is a gap in a split track

_cache: dict = {}


def speech(samples: np.ndarray, exclude: list[dict] | None = None) -> np.ndarray:
    keep = np.ones(len(samples), dtype=bool)
    for region in exclude or []:
        lo = max(0, round(region["start"] * SAMPLE_RATE))
        hi = max(0, round(region["end"] * SAMPLE_RATE))
        keep[lo:hi] = False
    edges = np.flatnonzero(np.diff(np.concatenate(([0], samples == 0, [0])).astype(np.int8)))
    for lo, hi in zip(edges[::2], edges[1::2], strict=True):
        if hi - lo >= MIN_SILENCE_S * SAMPLE_RATE:
            keep[lo:hi] = False
    return samples[keep][: round(MAX_SECONDS * SAMPLE_RATE)]


def _model():
    if "model" not in _cache:
        import torch
        from speechbrain.inference.speaker import EncoderClassifier

        _cache["model"] = EncoderClassifier.from_hparams(
            source="speechbrain/spkrec-ecapa-voxceleb",
            run_opts={"device": "cuda" if torch.cuda.is_available() else "cpu"},
            savedir="/root/.cache/speechbrain-ecapa",
        )
    return _cache["model"]


def unload() -> bool:
    loaded = bool(_cache)
    _cache.clear()
    return loaded


def vector(samples: np.ndarray) -> np.ndarray:
    import torch

    with torch.no_grad():
        out = _model().encode_batch(torch.from_numpy(samples).unsqueeze(0)).squeeze().cpu().numpy()
    return out / (np.linalg.norm(out) + 1e-9)


def embed(path: Path, exclude: list[dict] | None = None) -> dict:
    voiced = speech(audio.load(path), exclude)
    seconds = len(voiced) / SAMPLE_RATE
    if seconds < MIN_SECONDS:
        raise ValueError(f"{seconds:.2f} s of speech in {path}, need {MIN_SECONDS}")
    return {"vector": vector(voiced).tolist(), "seconds": seconds}
