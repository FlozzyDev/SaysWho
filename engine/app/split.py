import numpy as np

from app.audio import SAMPLE_RATE

PAD_S = 0.075  # padding added after a segment
LEAD_S = 0.25  # real audio let in before a segment, so Whisper hears the run-up to its first word
FADE_S = 0.010  # linear ramp at the edges of a run of speech


def masks(timeline: list[dict], n_samples: int) -> dict[str, np.ndarray]:
    pad = round(SAMPLE_RATE * PAD_S)
    lead = round(SAMPLE_RATE * LEAD_S)
    fade = round(SAMPLE_RATE * FADE_S)
    out = {}
    for speaker in sorted({seg["speaker"] for seg in timeline}):
        active = np.zeros(n_samples, dtype=bool)
        for seg in timeline:
            if seg["speaker"] == speaker:
                lo = max(0, round(seg["start"] * SAMPLE_RATE) - lead)
                hi = min(n_samples, round(seg["end"] * SAMPLE_RATE) + pad)
                active[lo:hi] = True
        mask = active.astype(np.float32)
        for e in np.flatnonzero(np.diff(active.astype(np.int8))):
            if active[e + 1]:
                lo = e + 1
                hi = min(n_samples, lo + fade)
                ramp = np.linspace(0.0, 1.0, hi - lo, dtype=np.float32)
            else:
                hi = e + 1
                lo = max(0, hi - fade)
                ramp = np.linspace(1.0, 0.0, hi - lo, dtype=np.float32)
            mask[lo:hi] = np.minimum(mask[lo:hi], ramp)
        out[speaker] = mask
    return out


def split(samples: np.ndarray, timeline: list[dict]) -> dict[str, np.ndarray]:
    return {speaker: samples * mask for speaker, mask in masks(timeline, len(samples)).items()}
