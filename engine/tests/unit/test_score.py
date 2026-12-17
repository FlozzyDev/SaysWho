import random

import jiwer
import pytest

from app.score import normalize, unit, wer


def words(text, **extra):
    return [{"w": t, **extra} for t in text.split()]


def test_normalize():
    assert normalize("Café, DON'T stop! 42%") == ["cafe", "don't", "stop", "42"]
    assert normalize("  ...  ") == []


def test_identical_scores_zero():
    r = wer(words("a b c"), words("a b c"))
    assert r["wer"] == 0.0 and r["hits"] == 3 and r["reference_length"] == 3


def test_each_error_kind_counted():
    sub = wer(words("a b c"), words("a x c"))
    assert (sub["substitutions"], sub["deletions"], sub["insertions"]) == (1, 0, 0)
    dele = wer(words("a b c"), words("a c"))
    assert (dele["substitutions"], dele["deletions"], dele["insertions"]) == (0, 1, 0)
    ins = wer(words("a c"), words("a b c"))
    assert (ins["substitutions"], ins["deletions"], ins["insertions"]) == (0, 0, 1)
    assert sub["wer"] == pytest.approx(1 / 3)


def test_error_on_ignored_word_is_free():
    ref = [{"w": "a"}, {"w": "b", "ignore": True}, {"w": "c"}]
    r = wer(ref, words("a x c"))
    assert r["wer"] == 0.0 and r["substitutions"] == 0
    r = wer(ref, words("a c"))
    assert r["wer"] == 0.0 and r["deletions"] == 0


def test_reference_length_excludes_ignored():
    ref = [{"w": "a"}, {"w": "b", "ignore": True}, {"w": "c"}]
    assert wer(ref, words("a b c"))["reference_length"] == 2


def test_each_word_is_one_unit_and_empty_reference():
    assert unit("Well-known,") == "wellknown"
    assert wer(words("well-known"), words("wellknown"))["wer"] == 0.0
    r = wer(words("well-known"), words("well known"))
    assert (r["substitutions"], r["insertions"]) == (1, 1)
    assert wer([], [])["wer"] == 0.0
    assert wer([], words("a"))["wer"] == 1.0


@pytest.mark.parametrize(
    "ref, hyp",
    [
        ("the cat sat on the mat", "the cat sat on a mat"),
        ("one two three four", "one three four five six"),
        ("a b c d e f g", "b c x e g"),
        ("a b c", "z a b c"),
        ("a", "x y a"),
    ],
)
def test_agrees_with_jiwer(ref, hyp):
    expected = jiwer.process_words(ref, hyp)
    got = wer(words(ref), words(hyp))
    assert got["wer"] == pytest.approx(expected.wer)
    assert got["substitutions"] == expected.substitutions
    assert got["deletions"] == expected.deletions
    assert got["insertions"] == expected.insertions
    assert got["hits"] == expected.hits


def test_random_pairs_agree_with_jiwer():
    rng = random.Random(7)
    vocab = ["a", "b", "c", "d", "e"]
    checked = 0
    while checked < 200:
        ref = [rng.choice(vocab) for _ in range(rng.randint(0, 8))]
        hyp = [rng.choice(vocab) for _ in range(rng.randint(0, 8))]
        if not ref:
            continue
        checked += 1
        got = wer(words(" ".join(ref)), words(" ".join(hyp)))
        expected = jiwer.process_words(" ".join(ref), " ".join(hyp) or "")
        assert got["wer"] == pytest.approx(expected.wer, abs=1e-9)
        assert got["hits"] + got["substitutions"] + got["deletions"] == len(ref)


def test_reference_of_only_ignored_words_scores_zero():
    ref = [{"w": "a", "ignore": True}, {"w": "b", "ignore": True}]
    r = wer(ref, words("x y"))
    assert r["wer"] == 0.0 and r["reference_length"] == 0


def cells(ref, hyp):
    return [(c["type"], c["ref"], c["hyp"]) for c in wer(ref, hyp)["alignment"]]


def test_alignment_indexes_point_at_input_words():
    assert cells(words("a b c"), words("a x c")) == [("same", 0, 0), ("wrong", 1, 1), ("same", 2, 2)]


def test_alignment_substitution_run():
    got = cells(words("a b c d"), words("a x y d"))
    assert got == [("same", 0, 0), ("wrong", 1, 1), ("wrong", 2, 2), ("same", 3, 3)]


def test_alignment_deleted_and_inserted_stretches():
    assert cells(words("a b c d e"), words("a e")) == [
        ("same", 0, 0),
        ("missed", 1, None),
        ("missed", 2, None),
        ("missed", 3, None),
        ("same", 4, 1),
    ]
    assert cells(words("a e"), words("a b c e")) == [
        ("same", 0, 0),
        ("extra", None, 1),
        ("extra", None, 2),
        ("same", 1, 3),
    ]


def test_alignment_repeated_words():
    got = cells(words("the the cat"), words("the cat"))
    assert sorted(t for t, _, _ in got) == ["missed", "same", "same"]
    assert ("same", 2, 1) in got


def test_alignment_empty_sides():
    assert cells([], words("a b")) == [("extra", None, 0), ("extra", None, 1)]
    assert cells(words("a b"), []) == [("missed", 0, None), ("missed", 1, None)]


def test_words_that_normalise_to_nothing_are_skipped():
    r = wer(words("a ... b"), words("-- a b !"))
    assert r["skipped"] == {"reference": [1], "hypothesis": [0, 3]}
    assert [(c["type"], c["ref"], c["hyp"]) for c in r["alignment"]] == [("same", 0, 1), ("same", 2, 2)]
    assert r["reference_length"] == 2 and r["wer"] == 0.0


def test_ignored_cells_are_marked_and_not_counted():
    ref = [{"w": "a"}, {"w": "b", "ignore": True}, {"w": "c"}]
    r = wer(ref, words("a x c"))
    assert r["alignment"][1] == {"type": "wrong", "ref": 1, "hyp": 1, "ignored": True}
    assert r["substitutions"] == 0 and r["hits"] == 2


def test_counts_come_from_the_alignment():
    rng = random.Random(11)
    vocab = ["a", "b", "c", "d"]
    for _ in range(200):
        ref = words(" ".join(rng.choice(vocab) for _ in range(rng.randint(0, 7))))
        hyp = words(" ".join(rng.choice(vocab) for _ in range(rng.randint(0, 7))))
        r = wer(ref, hyp)
        kinds = [c["type"] for c in r["alignment"]]
        assert kinds.count("same") == r["hits"] and kinds.count("wrong") == r["substitutions"]
        assert kinds.count("missed") == r["deletions"] and kinds.count("extra") == r["insertions"]
        assert sorted(c["ref"] for c in r["alignment"] if c["ref"] is not None) == list(range(len(ref)))
        assert sorted(c["hyp"] for c in r["alignment"] if c["hyp"] is not None) == list(range(len(hyp)))
