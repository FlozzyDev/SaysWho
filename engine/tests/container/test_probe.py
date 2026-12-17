import hashlib
import shutil
import subprocess

import numpy as np
import pytest
import soundfile as sf

from app import audio, paths
from app.probe import inspect, normalize

TMP = paths.resolve("tmp/probe")
MIXED = paths.resolve("fixtures/two/mixed.wav")
SPLIT = paths.resolve("fixtures/two/split.wav")

MAKE = {
    "a.mp3": [MIXED, []],
    "a.m4a": [MIXED, ["-c:a", "aac"]],
    "a.opus": [MIXED, ["-c:a", "libopus"]],
    "split.flac": [SPLIT, []],
    "phone8k.wav": [MIXED, ["-ar", "8000"]],
    "dup.wav": [MIXED, ["-af", "pan=stereo|c0=c0|c1=c0"]],
    "three.wav": [MIXED, ["-ac", "3"]],
}


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


@pytest.fixture(scope="module")
def inputs():
    if not MIXED.exists() or not SPLIT.exists():
        pytest.fail("run pnpm fixtures")
    root = TMP
    root.mkdir(parents=True, exist_ok=True)
    for name, (src, opts) in MAKE.items():
        ffmpeg("-i", str(src), *opts, str(root / name))
    ffmpeg("-i", str(root / "phone8k.wav"), "-ar", "44100", str(root / "phone44k.wav"))
    video = ["-f", "lavfi", "-i", "color=c=black:s=64x64:r=5:d=62", "-c:v", "mpeg4"]
    ffmpeg("-i", str(MIXED), *video, "-c:a", "aac", "-shortest", str(root / "clip.mp4"))
    ffmpeg(*video, str(root / "silent.mp4"))
    (root / "notes.mp3").write_text("not audio at all\n")
    yield root
    shutil.rmtree(root)


def load(relative: str) -> np.ndarray:
    return audio.load(paths.resolve(relative))


@pytest.mark.parametrize(
    "name, container, codec, channels, rate, layout, narrowband",
    [
        ("a.mp3", "mp3", "mp3", 1, 16000, "mono", False),
        ("a.m4a", "mov,mp4,m4a,3gp,3g2,mj2", "aac", 1, 16000, "mono", False),
        ("a.opus", "ogg", "opus", 1, 48000, "mono", False),
        ("split.flac", "flac", "flac", 2, 16000, "split", False),
        ("phone8k.wav", "wav", "pcm_s16le", 1, 8000, "mono", True),
        ("phone44k.wav", "wav", "pcm_s16le", 1, 44100, "mono", True),
        ("dup.wav", "wav", "pcm_s16le", 2, 16000, "mono", False),
        ("three.wav", "wav", "pcm_s16le", 3, 16000, "mixed", False),
        ("clip.mp4", "mov,mp4,m4a,3gp,3g2,mj2", "aac", 1, 16000, "mono", False),
    ],
)
def test_normalize_converted_files(inputs, name, container, codec, channels, rate, layout, narrowband):
    r = normalize(TMP / name, TMP / f"out-{name}")
    assert (r["container"], r["codec"], r["channels"], r["sample_rate"]) == (container, codec, channels, rate)
    assert r["duration"] == pytest.approx(61.78, abs=0.2)
    assert r["bit_rate"] > 0
    assert len(r["sha256"]) == 64
    assert (r["layout"], r["narrowband"]) == (layout, narrowband)
    assert r["reason"]
    mix = load(r["files"]["mix"])
    assert len(mix) / audio.SAMPLE_RATE == pytest.approx(61.78, abs=0.2)
    assert np.abs(mix).max() > 0.05
    assert len(r["files"]["channels"]) == (2 if layout == "split" else 0)


def test_hash_is_of_the_file_bytes(inputs):
    expected = hashlib.sha256(MIXED.read_bytes()).hexdigest()
    assert inspect(MIXED)["sha256"] == expected


def test_split_channels_match_the_original(inputs):
    r = normalize(SPLIT, TMP / "split")
    assert r["layout"] == "split"
    out = f"tmp/probe/split/{r['sha256']}"
    assert r["files"] == {"mix": f"{out}/mix.wav", "channels": [f"{out}/ch1.wav", f"{out}/ch2.wav"]}
    original, _ = sf.read(SPLIT, dtype="float32")
    for i, rel in enumerate(r["files"]["channels"]):
        assert np.allclose(load(rel), original[:, i], atol=2 / 32768)
    assert np.allclose(load(r["files"]["mix"]), original.mean(axis=1), atol=2 / 32768)


def test_duplicated_mono_uses_one_channel(inputs):
    r = normalize(TMP / "dup.wav", TMP / "dup")
    assert np.allclose(load(r["files"]["mix"]), audio.load(MIXED), atol=2 / 32768)


def test_force_overrides_the_decision(inputs):
    mixed = normalize(SPLIT, TMP / "forced-mixed", force="mixed")
    assert mixed["layout"] == "mixed"
    assert "user" in mixed["reason"]
    assert mixed["files"]["channels"] == []
    split = normalize(TMP / "dup.wav", TMP / "forced-split", force="split")
    assert split["layout"] == "split"
    assert len(split["files"]["channels"]) == 2


def test_bad_force_is_refused(inputs):
    with pytest.raises(ValueError):
        normalize(SPLIT, TMP / "bad", force="mono")


def test_no_audio_stream(inputs):
    with pytest.raises(ValueError, match="no audio stream"):
        inspect(TMP / "silent.mp4")
    with pytest.raises(ValueError, match="no audio stream"):
        normalize(TMP / "silent.mp4", TMP / "silent")


def test_unreadable_file_is_refused(inputs):
    with pytest.raises(ValueError, match="ffprobe failed: .+"):
        inspect(TMP / "notes.mp3")
