import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np

from app import audio, paths
from app.channels import classify, is_narrowband

FORCED = ("split", "mixed")


def _sha256(full: Path) -> str:
    digest = hashlib.sha256()
    with full.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _number(value, kind):
    return None if value in (None, "N/A") else kind(value)


def _run(args: list[str]) -> bytes:
    try:
        return subprocess.run(args, capture_output=True, check=True).stdout
    except subprocess.CalledProcessError as e:
        raise ValueError(f"{args[0]} failed: {e.stderr.decode(errors='replace').strip()}") from e


def inspect(full: Path) -> dict:
    info = json.loads(
        _run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(full)])
    )
    stream = next((s for s in info.get("streams", []) if s.get("codec_type") == "audio"), None)
    if stream is None:
        raise ValueError("no audio stream")
    fmt = info.get("format", {})
    return {
        "sha256": _sha256(full),
        "container": fmt.get("format_name"),
        "codec": stream.get("codec_name"),
        "channels": int(stream["channels"]),
        "sample_rate": int(stream["sample_rate"]),
        "bit_rate": _number(stream.get("bit_rate") or fmt.get("bit_rate"), int),
        "duration": _number(stream.get("duration") or fmt.get("duration"), float),
    }


def _decode(full: Path, channels: int) -> np.ndarray:
    raw = _run(
        ["ffmpeg", "-v", "error", "-i", str(full), "-map", "0:a:0", "-ar", str(audio.SAMPLE_RATE)]
        + ["-ac", str(channels), "-f", "f32le", "-acodec", "pcm_f32le", "pipe:1"]
    )
    samples = np.frombuffer(raw, dtype=np.float32).reshape(-1, channels)
    return np.clip(samples, -1.0, 1.0)


def _layout(samples: np.ndarray, force: str | None) -> tuple[str, str, np.ndarray]:
    n = samples.shape[1]
    if n == 1:
        return "mono", "The file has one channel.", samples[:, 0]
    if n > 2:
        return "mixed", f"The file has {n} channels, so they are mixed down.", samples.mean(axis=1)
    if force:
        return force, f"Treated as {force} because the user chose it.", samples.mean(axis=1)
    c = classify(samples[:, 0], samples[:, 1])
    mix = {"left": samples[:, 0], "right": samples[:, 1]}.get(c["use"], samples.mean(axis=1))
    return c["layout"], c["reason"], mix


def normalize(full: Path, out_root: Path, force: str | None = None) -> dict:
    if force not in (None, *FORCED):
        raise ValueError(f"force must be one of {FORCED}, got {force}")
    report = inspect(full)
    out_dir = out_root / report["sha256"]
    samples = _decode(full, report["channels"])
    if report["duration"] is None:
        report["duration"] = samples.shape[0] / audio.SAMPLE_RATE
    layout, reason, mix = _layout(samples, force)

    def write(name: str, data: np.ndarray) -> str:
        audio.save(out_dir / name, data)
        return paths.relative(out_dir / name)

    files = {"mix": write("mix.wav", mix), "channels": []}
    if layout == "split":
        files["channels"] = [write(f"ch{i + 1}.wav", samples[:, i]) for i in range(2)]
    return {**report, "layout": layout, "reason": reason, "narrowband": is_narrowband(mix), "files": files}
