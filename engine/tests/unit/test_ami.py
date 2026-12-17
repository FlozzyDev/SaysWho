import io
import struct
import sys
import zipfile
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[3] / "scripts"
sys.path.insert(0, str(SCRIPTS / "fetch"))
sys.path.insert(0, str(SCRIPTS / "testset"))

import ami  # noqa: E402
import ami_excerpts as ex  # noqa: E402

FMT = {"channels": 1, "rate": 16000, "align": 2, "bits": 16}


def test_header_round_trip_with_a_chunk_before_the_data():
    plain = ami.wav_header(FMT, 3200)
    extra = b"LIST" + struct.pack("<I", 5) + b"abcde\x00"
    padded = plain[:36] + extra + plain[36:]
    for data, offset in ((plain, 44), (padded, 44 + len(extra))):
        h = ami.parse_wav_header(data + b"\x00" * 10)
        assert (h["rate"], h["channels"], h["bits"], h["align"]) == (16000, 1, 16, 2)
        assert (h["data_offset"], h["data_size"]) == (offset, 3200)


def test_header_refuses_compressed_audio():
    data = bytearray(ami.wav_header(FMT, 100))
    data[20:22] = struct.pack("<H", 3)
    with pytest.raises(ValueError, match="not PCM"):
        ami.parse_wav_header(bytes(data))


def test_stretch_range_counts_whole_frames_and_stops_at_the_data_end():
    h = {**FMT, "data_offset": 44, "data_size": 16000 * 2 * 10}
    assert ami.stretch_range(h, 1.0, 0.5, 44 + 320000) == (44 + 32000, 44 + 32000 + 16000 - 1)
    first, last = ami.stretch_range(h, 9.0, 5.0, 44 + 320000)
    assert (first, last) == (44 + 288000, 44 + 320000 - 1)
    with pytest.raises(ValueError):
        ami.stretch_range(h, 11.0, 1.0, 44 + 320000)


def test_content_range():
    assert ami.parse_content_range("bytes 10-19/1234") == (10, 19, 1234)
    with pytest.raises(ValueError):
        ami.parse_content_range(None)


def test_only_https_on_the_corpus_host():
    ami.check_url("https://groups.inf.ed.ac.uk/ami/x.zip")
    for url in ("http://groups.inf.ed.ac.uk/ami/x.zip", "https://example.org/ami/x.zip"):
        with pytest.raises(SystemExit):
            ami.check_url(url)


def test_budget_refuses_past_its_cap():
    budget = ami.Budget(100)
    budget.take(60)
    with pytest.raises(SystemExit):
        budget.take(41)
    assert budget.used == 60


def small_zip() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        z.writestr("words/m.A.words.xml", "<a>" + "word " * 200 + "</a>", zipfile.ZIP_DEFLATED)
        z.writestr("notes.txt", "plain", zipfile.ZIP_STORED)
        link = zipfile.ZipInfo("words/link.xml")
        link.external_attr = 0o120777 << 16
        z.writestr(link, "target")
        z.writestr("../up.xml", "x")
        z.writestr("tool.exe", "x")
    return buffer.getvalue()


def test_zip_directory_and_entries_read_by_range():
    data = small_zip()
    tail_offset = max(0, len(data) - 100)
    offset, size = ami.find_directory(data[tail_offset:], tail_offset)
    entries = {e["name"]: e for e in ami.read_directory(data[offset : offset + size])}
    assert list(entries) == ["words/m.A.words.xml", "notes.txt", "words/link.xml", "../up.xml", "tool.exe"]
    words = entries["words/m.A.words.xml"]
    assert words["method"] == 8
    chunk = data[words["offset"] : words["offset"] + 30 + 19 + 64 + words["csize"]]
    assert ami.entry_bytes(words, chunk) == ("<a>" + "word " * 200 + "</a>").encode()
    stored = entries["notes.txt"]
    assert ami.entry_bytes(stored, data[stored["offset"] :]) == b"plain"
    problems = {name: ami.entry_problem(e) for name, e in entries.items()}
    assert problems == {
        "words/m.A.words.xml": None,
        "notes.txt": None,
        "words/link.xml": "link",
        "../up.xml": "path with ..",
        "tool.exe": "type not kept",
    }


def test_entry_bytes_catches_a_wrong_crc():
    data = small_zip()
    offset, size = ami.find_directory(data, 0)
    entry = ami.read_directory(data[offset : offset + size])[1]
    with pytest.raises(ValueError, match="crc"):
        ami.entry_bytes({**entry, "crc": entry["crc"] ^ 1}, data[entry["offset"] :])


def test_absolute_names_are_refused():
    base = {"mode": 0, "flags": 0}
    for name in ("/etc/x.xml", "C:/x.xml", "a\\b.xml"):
        assert ami.entry_problem({**base, "name": name}) == "absolute path"


WORDS_XML = b"""<?xml version="1.0" encoding="ISO-8859-1"?>
<nite:root xmlns:nite="http://nite.sourceforge.net/">
  <w nite:id="1" starttime="10.0" endtime="10.4">Okay</w>
  <w nite:id="2" starttime="10.4" endtime="10.4" punc="true">.</w>
  <vocalsound nite:id="3" starttime="10.5" endtime="11.0" type="laugh"/>
  <disfmarker nite:id="4" starttime="11.0" endtime="11.0"/>
  <w nite:id="5" starttime="11.1" endtime="11.2" trunc="true">th</w>
  <w nite:id="6" starttime="11.2" endtime="11.6">Kick-off</w>
  <w nite:id="7" starttime="11.6" endtime="11.9">we'll</w>
  <w nite:id="8">untimed</w>
</nite:root>"""


def test_read_words_keeps_only_timed_whole_words():
    words, sounds = ex.read_words(WORDS_XML, "B")
    assert [(w["w"], w["start"], w["end"]) for w in words] == [
        ("okay", 10.0, 10.4),
        ("kick-off", 11.2, 11.6),
        ("we'll", 11.6, 11.9),
    ]
    assert {w["agent"] for w in words} == {"B"}
    assert (10.5, 11.0) in sounds and len(sounds) == 7


def test_read_words_refuses_entities():
    with pytest.raises(ValueError):
        ex.read_words(b'<!DOCTYPE r [<!ENTITY a "x">]><r/>', "A")


def word(w, agent, start, end):
    return {"w": w, "agent": agent, "start": start, "end": end}


def test_truth_shifts_times_maps_speakers_and_marks_overlap():
    words = [
        word("early", "A", 99.0, 99.5),
        word("hello", "C", 100.5, 101.0),
        word("there", "C", 101.0, 101.5),
        word("yes", "A", 101.2, 101.6),
        word("later", "B", 104.0, 104.5),
        word("cut", "B", 109.8, 110.4),
    ]
    truth = ex.excerpt_truth(words, 100.0, 110.0, {"A": "MEE1", "B": "FEE2", "C": "MEE3"})
    assert truth["speakers"] == [
        {"id": "speaker_1", "source": "MEE3", "agent": "C"},
        {"id": "speaker_2", "source": "MEE1", "agent": "A"},
        {"id": "speaker_3", "source": "FEE2", "agent": "B"},
    ]
    assert [(w["w"], w["speaker"], w["start"], w["end"], w["overlap"]) for w in truth["words"]] == [
        ("hello", "speaker_1", 0.5, 1.0, False),
        ("there", "speaker_1", 1.0, 1.5, True),
        ("yes", "speaker_2", 1.2, 1.6, True),
        ("later", "speaker_3", 4.0, 4.5, False),
    ]
    assert truth["overlap_share"] == pytest.approx(0.3 / 10.0)
    assert [t["text"] for t in truth["turns"]] == ["hello there", "yes", "later"]


def test_overlap_seconds_counts_two_or_more_at_once():
    assert ex.overlap_seconds([[(0, 4)], [(1, 2), (3, 5)], [(1.5, 3.5)]]) == pytest.approx(3.0)


def test_cuts_fall_inside_silences():
    sounds = [(10.2, 12.0), (12.1, 15.0), (16.0, 19.5)]
    assert ex.silent_cuts(sounds, 10.0, 20.0, 0.4) == pytest.approx((15.5, 20.0))
    assert ex.silent_cuts([(9.0, 10.5), (11.5, 18.0), (19.0, 21.0)], 10.0, 20.0, 0.4) == pytest.approx(
        (11.0, 18.5)
    )


def test_cuts_move_at_most_the_reach_and_otherwise_keep_the_boundary():
    # busy talk: the only silences lie 22 s in and 202 s before the end of a 300 s stretch
    talk = [(1120.0 + 0.3 * i, 1120.0 + 0.3 * i + 0.35) for i in range(1000)]
    sounds = [t for t in talk if not (1141.6 < t[0] < 1142.6 or 1218.0 < t[0] < 1219.0)]
    assert ex.silent_cuts(sounds, 1120.0, 1420.0, 0.4) == (1120.0, 1420.0)
    near = [t for t in talk if not (1125.0 < t[0] < 1126.0 or 1414.0 < t[0] < 1415.0)]
    start, end = ex.silent_cuts(near, 1120.0, 1420.0, 0.4)
    assert 1125.0 < start < 1126.5 and 1414.0 < end < 1415.5
    words = [word("in", "A", 1130.0, 1130.5), word("over", "B", 1419.8, 1420.2)]
    truth = ex.excerpt_truth(words, 1120.0, 1420.0, {"A": "P1", "B": "P2"})
    assert [w["w"] for w in truth["words"]] == ["in"]


def test_solo_pieces_avoid_everyone_else_and_the_plan_stops_at_the_target():
    words = [word("a", "A", t, t + 0.5) for t in (0.0, 0.5, 1.0, 1.5, 2.0, 2.5)]
    words += [word("b", "A", 10.0, 13.0), word("c", "A", 20.0, 20.6)]
    sounds = {"A": [], "B": [(1.3, 1.5)]}
    pieces = ex.solo_pieces(words, sounds, "A", 0.0, 30.0)
    assert [(round(a, 3), round(b, 3)) for a, b in pieces] == [(10.0, 13.0), (1.75, 3.0), (0.0, 1.05)]
    assert ex.enrolment_plan([(0.0, 12.0), (20.0, 30.0)]) == [(0.0, 12.0), (20.0, 28.0 - ex.ENROLL_GAP)]
