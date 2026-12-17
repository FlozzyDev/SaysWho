import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts"))

import long_chapters  # noqa: E402
import long_meeting  # noqa: E402
import make_long as long  # noqa: E402

SR = long.SR


def piece(speaker: str, seconds: float, text: str = "one two three"):
    return (speaker, np.full(round(seconds * SR), 0.1, dtype=np.float32), text)


def alternating(n: int):
    return [piece("a" if i % 2 == 0 else "b", 3.0 + i % 3) for i in range(n)]


def test_about_one_change_in_ten_overlaps_by_the_stated_amount():
    pieces = alternating(400)
    ids = {"a": "speaker_1", "b": "speaker_2"}
    placed, turns, regions, length = long.lay_turns_overlapping(pieces, ids, random.Random(1))
    assert 0.06 < len(regions) / (len(pieces) - 1) < 0.14
    assert all(0.2 - 0.002 <= hi - lo <= 0.8 + 0.002 for lo, hi in regions)
    assert sum(1 for t in turns if t.get("overlap")) == len(regions)
    for (start, _, audio), turn in zip(placed, turns, strict=True):
        assert turn["start"] == round(start / SR, 3)
        assert turn["end"] == round((start + len(audio)) / SR, 3)
    assert length == max(s + len(a) for s, _, a in placed)


def test_overlap_marks_only_words_inside_a_region():
    turns = [
        {"speaker": "speaker_1", "start": 0.0, "end": 2.0, "text": "aa bb"},
        {"speaker": "speaker_2", "start": 1.5, "end": 4.0, "text": "cc dd"},
    ]
    words = long.words_of(turns, [(1.5, 2.0)])
    assert [(w["w"], w["overlap"]) for w in words] == [
        ("aa", False),
        ("bb", True),
        ("cc", True),
        ("dd", False),
    ]


def test_quiet_speaker_is_absent_early_and_small():
    pools = {
        s: [(np.full(round(4.0 * SR), 0.1, dtype=np.float32), f"{s} said this") for _ in range(40)]
        for s in "abcd"
    }
    _, _, ids, truth = long.build_recording(list(pools), 1800.0, pools, 5, "d")
    mine = [t for t in truth["turns"] if t["speaker"] == ids["d"]]
    assert mine and min(t["start"] for t in mine) >= long.QUIET_FREE
    assert truth["speech_share"][ids["d"]] < long.QUIET_LIMIT
    assert len(truth["speech_share"]) == 4


def test_insert_quiet_keeps_every_piece_after_the_cut():
    pieces = alternating(100)
    quiet = [piece("q", 2.0, f"q{i}") for i in range(5)]
    out = long.insert_quiet(pieces, quiet, 100.0, random.Random(2))
    assert len(out) == 105
    where = [i for i, p in enumerate(out) if p[0] == "q"]
    assert len(where) == 5
    before = sum(len(p[1]) / SR + 0.55 for p in out[: where[0]])
    assert before >= 100.0 - 5 * 2.0
    assert [p for p in out if p[0] != "q"] == pieces


def test_same_seed_same_recording():
    pools = {
        s: [(np.full(round(3.0 * SR), 0.1, dtype=np.float32), f"{s} word{i}") for i in range(20)]
        for s in "ab"
    }
    one = long.build_recording(["a", "b"], 120.0, pools, 7, None)[3]
    two = long.build_recording(["a", "b"], 120.0, pools, 7, None)[3]
    assert one == two
    assert long.build_recording(["a", "b"], 120.0, pools, 8, None)[3] != one
    assert one["words"][0]["start"] == one["turns"][0]["start"]


def test_joined_truth_shifts_the_second_stretch_and_matches_people():
    def part(order: list[str], text: str, overlap: float):
        ids = {src: f"speaker_{i + 1}" for i, src in enumerate(order)}
        turn = {"speaker": ids["X"], "start": 1.0, "end": 2.0, "text": text}
        word = {"w": text, "speaker": ids["X"], "start": 1.0, "end": 2.0, "overlap": False}
        return {
            "speakers": [{"id": i, "source": s} for s, i in ids.items()],
            "turns": [turn],
            "words": [word],
            "overlap_share": overlap,
            "source": {"meeting": text},
        }

    first = part(["X", "Y"], "one", 0.1)
    second = part(["Y", "X", "Z"], "two", 0.4)
    joined = long_meeting.join_truth(first, second, 300.0, 100.0)
    assert [(t["speaker"], t["start"], t["end"]) for t in joined["turns"]] == [
        ("speaker_1", 1.0, 2.0),
        ("speaker_1", 301.0, 302.0),
    ]
    assert joined["words"][1]["start"] == 301.0 and joined["words"][1]["w"] == "two"
    assert [s["source"] for s in joined["speakers"]] == ["X", "Y", "Z"]
    assert joined["overlap_share"] == 0.175
    assert joined["speech_share"] == {"speaker_1": 1.0}


def test_closest_pair_is_the_nearest_profiles():
    profiles = {
        "a": np.array([0.0, 0.0]),
        "b": np.array([5.0, 5.0]),
        "c": np.array([0.2, 0.1]),
    }
    assert long.closest_pair(profiles) == ("a", "c")


def test_hold_out_takes_the_tail_for_an_enrolment_clip():
    utts = [(np.zeros(SR * 5, dtype=np.float32), str(i)) for i in range(10)]
    rest, held = long.hold_out(utts)
    assert [t for _, t in held] == ["5", "6", "7", "8", "9"]
    assert rest == utts[:5]


def test_reader_uses_its_largest_chapter():
    assert long_chapters.largest_chapter({"a": 100.0, "b": 300.0, "c": 50.0}) == "b"
    assert long_chapters.largest_chapter({"a": 100.0, "b": 100.0}) == "b"
