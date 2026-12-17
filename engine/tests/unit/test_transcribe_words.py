from types import SimpleNamespace as NS

from app.transcribe import flatten


def word(text, start, end, p=0.9):
    return NS(word=text, start=start, end=end, probability=p)


def test_strips_spaces_and_keeps_order():
    segments = [
        NS(words=[word(" Hello", 0.0, 0.31, 0.98), word(" there ", 0.31, 0.6)]),
        NS(words=[word(" friend", 1.0, 1.4)]),
    ]
    assert flatten(segments) == [
        {"w": "Hello", "start": 0.0, "end": 0.31, "p": 0.98},
        {"w": "there", "start": 0.31, "end": 0.6, "p": 0.9},
        {"w": "friend", "start": 1.0, "end": 1.4, "p": 0.9},
    ]


def test_skips_empty_words():
    segments = [NS(words=[word(" ", 0.0, 0.1), word("", 0.1, 0.2), word(" ok", 0.2, 0.5)])]
    assert [w["w"] for w in flatten(segments)] == ["ok"]


def test_segment_without_words_gives_none():
    segments = [NS(words=None), NS(words=[]), NS(words=[word(" a", 0.0, 0.1)])]
    assert [w["w"] for w in flatten(segments)] == ["a"]
    assert flatten([NS(words=None)]) == []
