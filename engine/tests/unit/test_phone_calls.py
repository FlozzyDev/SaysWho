import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts"))

import make_phone_calls as calls  # noqa: E402

SR = calls.SR


def pools(seed: int) -> dict:
    rng = np.random.default_rng(seed)
    out = {}
    for speaker in ("a", "b"):
        items = []
        for i in range(60):
            seconds = 1.5 + (i % 3) * 0.5 if i % 2 else 4.0 + i % 5
            audio = (rng.standard_normal(round(seconds * SR)) * 0.1).astype(np.float32)
            items.append((audio, f"{speaker} word{i} and more words"))
        out[speaker] = items
    return out


def build(seed: int, overlap: bool = True):
    return calls.build_call(("a", "b"), 60.0, overlap, pools(1), seed)


def test_same_seed_same_audio_and_truth():
    t1, truth1 = build(5)
    t2, truth2 = build(5)
    assert truth1 == truth2
    assert all(np.array_equal(x, y) for x, y in zip(t1, t2, strict=True))
    assert build(6)[1] != truth1


def test_interjections_sit_inside_the_other_speakers_turn():
    _, truth = build(5)
    turns = truth["turns"]
    over = [t for t in turns if t.get("overlap")]
    assert over
    for t in over:
        hosts = [h for h in turns if not h.get("overlap") and h["speaker"] != t["speaker"]]
        assert any(h["start"] < t["start"] and t["end"] < h["end"] for h in hosts)
    assert 0.05 <= truth["overlap_share"] <= 0.10
    assert abs(truth["overlap_share"] - sum(t["end"] - t["start"] for t in over) / turns[-1]["end"]) < 0.01


def test_truth_times_match_the_audio():
    tracks, truth = build(5)
    for i, side in enumerate(tracks, start=1):
        covered = np.zeros(len(side), dtype=bool)
        for turn in truth["turns"]:
            if turn["speaker"] == f"speaker_{i}":
                a, b = round(turn["start"] * SR), round(turn["end"] * SR)
                assert calls.rms(side[a:b]) > 0.05
                covered[max(0, a - 16) : b + 16] = True  # truth is rounded to the millisecond
        assert not np.any(side[~covered])


def test_words_are_in_time_order_and_cover_both_speakers():
    _, truth = build(5)
    words = truth["words"]
    assert [w["start"] for w in words] == sorted(w["start"] for w in words)
    assert {w["speaker"] for w in words} == {"speaker_1", "speaker_2"}
    assert sum(w["overlap"] for w in words) > 0
    turn = truth["turns"][0]
    spread = [
        w for w in words if w["speaker"] == turn["speaker"] and turn["start"] <= w["start"] < turn["end"]
    ]
    assert spread[0]["start"] == turn["start"] and spread[-1]["end"] <= turn["end"]


def test_no_overlap_when_not_asked():
    _, truth = build(5, overlap=False)
    assert truth["overlap_share"] == 0.0
    assert not any(t.get("overlap") for t in truth["turns"])


def test_leakage_is_thirty_db_down():
    rng = np.random.default_rng(0)
    own = rng.standard_normal(8000).astype(np.float32)
    other = rng.standard_normal(8000).astype(np.float32)
    bled = calls.leak(own, other) - own
    assert abs(20 * np.log10(calls.rms(bled) / calls.rms(other)) + 30) < 0.01


def test_noise_level_and_band():
    rng = np.random.default_rng(0)
    speech = calls.bandpass(rng.standard_normal(80000).astype(np.float32), calls.PHONE_SR)
    noisy = calls.add_noise(speech, rng)
    gap = 20 * np.log10(calls.rms(speech) / calls.rms(noisy - speech))
    assert abs(gap - 25) < 0.5
    spectrum = np.abs(np.fft.rfft(noisy - speech))
    freqs = np.fft.rfftfreq(len(speech), 1 / calls.PHONE_SR)
    assert spectrum[freqs > 3700].max() < 0.01 * spectrum.max()


def test_mu_law_has_256_levels_and_keeps_the_signal():
    x = np.linspace(-1, 1, 5000).astype(np.float32)
    y = calls.mu_law(x)
    assert len(np.unique(y)) <= 256
    assert np.abs(x - y).max() < 0.05


def test_same_seed_same_telephone_bytes_without_codec():
    tracks, _ = build(5)
    m1, s1 = calls.telephone(tracks, 9, True, False)
    m2, s2 = calls.telephone(tracks, 9, True, False)
    assert np.array_equal(m1, m2) and np.array_equal(s1, s2)
    assert s1.shape == (len(m1), 2)
