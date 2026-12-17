import pytest

from app.score import cpwer


def spoken(*parts):
    return [{"w": w, "speaker": s} for s, text in parts for w in text.split()]


REF = spoken(("alice", "hello there how are you"), ("bob", "i am fine thanks"))


def test_cpwer_ignores_speaker_names():
    hyp = spoken(("speaker_1", "hello there how are you"), ("speaker_2", "i am fine thanks"))
    r = cpwer(REF, hyp)
    assert r["cpwer"] == 0.0
    assert r["assignment"] == {"speaker_1": "alice", "speaker_2": "bob"}


def test_cpwer_maps_swapped_names():
    hyp = spoken(("bob", "hello there how are you"), ("alice", "i am fine thanks"))
    r = cpwer(REF, hyp)
    assert r["cpwer"] == 0.0
    assert r["assignment"] == {"bob": "alice", "alice": "bob"}


def test_cpwer_counts_word_given_to_wrong_speaker():
    hyp = spoken(("speaker_1", "hello there how are"), ("speaker_2", "you i am fine thanks"))
    assert cpwer(REF, hyp)["cpwer"] == pytest.approx(2 / 9)


def test_cpwer_leaves_ignored_reference_words_out():
    ref = REF + [{"w": "mumble", "speaker": "bob", "ignore": True}]
    hyp = spoken(("speaker_1", "hello there how are you"), ("speaker_2", "i am fine thanks"))
    assert cpwer(ref, hyp)["cpwer"] == 0.0
