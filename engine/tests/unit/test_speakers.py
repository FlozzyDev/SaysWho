from app.speakers import keep, overlaps


def seg(label, start, end):
    return {"speaker": label, "start": start, "end": end}


def test_one_speaker():
    out = keep([seg("a", 0, 10)])
    assert out["timeline"] == [seg("speaker_1", 0, 10)]
    assert out["speakers"] == [{"id": "speaker_1", "seconds": 10.0, "share": 1.0}]
    assert out["dropped"] == []


def test_two_equal_speakers_both_stay():
    out = keep([seg("a", 0, 10), seg("b", 10, 20)])
    assert [s["id"] for s in out["speakers"]] == ["speaker_1", "speaker_2"]
    assert [s["share"] for s in out["speakers"]] == [0.5, 0.5]
    assert out["dropped"] == []


def test_phantom_second_speaker_is_dropped_and_reported():
    out = keep([seg("a", 0, 18), seg("b", 18, 20)])
    assert [s["id"] for s in out["speakers"]] == ["speaker_1"]
    assert out["timeline"] == [seg("speaker_1", 0, 18)]
    assert out["dropped"] == [{"seconds": 2.0, "segments": [{"start": 18, "end": 20}]}]


def test_dropped_segments_are_only_the_dropped_labels_and_sorted():
    timeline = [seg("b", 30, 31), seg("a", 0, 20), seg("b", 5, 6), seg("a", 21, 40)]
    out = keep(timeline)
    assert out["dropped"] == [
        {"seconds": 2.0, "segments": [{"start": 5, "end": 6}, {"start": 30, "end": 31}]}
    ]
    assert all(s["speaker"] == "speaker_1" for s in out["timeline"])
    assert len(out["timeline"]) == 2


def test_second_speaker_needs_share_as_well_as_seconds():
    out = keep([seg("a", 0, 100), seg("b", 100, 104)])
    assert len(out["speakers"]) == 1
    assert out["dropped"] == [{"seconds": 4.0, "segments": [{"start": 100, "end": 104}]}]


def test_third_speaker_under_three_seconds_is_dropped():
    out = keep([seg("a", 0, 30), seg("b", 30, 50), seg("c", 50, 52.9)])
    assert len(out["speakers"]) == 2
    assert out["dropped"] == [{"seconds": 2.9, "segments": [{"start": 50, "end": 52.9}]}]


def test_third_speaker_at_three_seconds_and_five_percent_is_kept():
    out = keep([seg("a", 0, 30), seg("b", 30, 57), seg("c", 57, 60)])
    assert [s["seconds"] for s in out["speakers"]] == [30.0, 27.0, 3.0]
    assert out["speakers"][2]["share"] == 0.05
    assert out["dropped"] == []


def test_third_speaker_over_seconds_floor_but_under_share_floor_is_dropped():
    out = keep([seg("a", 0, 100), seg("b", 100, 200), seg("c", 200, 209)])
    assert len(out["speakers"]) == 2
    assert out["dropped"] == [{"seconds": 9.0, "segments": [{"start": 200, "end": 209}]}]


def test_fourth_speaker_has_the_same_floor():
    base = [seg("a", 0, 40), seg("b", 40, 80), seg("c", 80, 110)]
    assert len(keep(base + [seg("d", 110, 115)])["speakers"]) == 3
    assert len(keep(base + [seg("d", 110, 117)])["speakers"]) == 4


def test_max_speakers_caps():
    timeline = [seg("a", 0, 30), seg("b", 30, 60), seg("c", 60, 90)]
    assert len(keep(timeline, max_speakers=2)["speakers"]) == 2
    assert keep(timeline, max_speakers=2)["dropped"] == [
        {"seconds": 30.0, "segments": [{"start": 60, "end": 90}]}
    ]
    assert len(keep(timeline, max_speakers=9)["speakers"]) == 3


def test_exact_keeps_that_many_when_they_clear_three_seconds():
    timeline = [seg("a", 0, 100), seg("b", 100, 104), seg("c", 104, 108)]
    out = keep(timeline, exact=3)
    assert [s["seconds"] for s in out["speakers"]] == [100.0, 4.0, 4.0]


def test_exact_keeps_fewer_when_they_do_not_clear():
    timeline = [seg("a", 0, 100), seg("b", 100, 104), seg("c", 104, 106)]
    out = keep(timeline, exact=3)
    assert len(out["speakers"]) == 2
    assert out["dropped"] == [{"seconds": 2.0, "segments": [{"start": 104, "end": 106}]}]
    assert len(keep(timeline, exact=1)["speakers"]) == 1


def test_exact_one_gives_every_segment_to_one_speaker():
    timeline = [seg("b", 5, 8), seg("a", 0, 3), seg("b", 3, 4), seg("a", 7.5, 9), seg("c", 12, 14)]
    out = keep(timeline, exact=1)
    assert out["timeline"] == [seg("speaker_1", 0, 4), seg("speaker_1", 5, 9), seg("speaker_1", 12, 14)]
    assert out["speakers"] == [{"id": "speaker_1", "seconds": 10.0, "share": 1.0}]
    assert out["dropped"] == []


def test_exact_keeps_the_top_speaker_even_under_three_seconds():
    out = keep([seg("a", 0, 2), seg("b", 2, 3)], exact=2)
    assert [s["seconds"] for s in out["speakers"]] == [2.0]
    assert out["dropped"] == [{"seconds": 1.0, "segments": [{"start": 2, "end": 3}]}]


def test_never_more_than_four_speakers():
    timeline = [seg(label, i * 30, i * 30 + 30) for i, label in enumerate("abcde")]
    assert len(keep(timeline, max_speakers=9)["speakers"]) == 4
    assert len(keep(timeline)["speakers"]) == 4
    assert keep(timeline)["dropped"] == [{"seconds": 30.0, "segments": [{"start": 120, "end": 150}]}]


def test_names_follow_first_appearance_not_talk_time():
    out = keep([seg("quiet", 0, 5), seg("loud", 5, 40)])
    assert out["timeline"] == [seg("speaker_1", 0, 5), seg("speaker_2", 5, 40)]
    assert [s["seconds"] for s in out["speakers"]] == [5.0, 35.0]


def test_empty_timeline():
    assert keep([]) == {"timeline": [], "speakers": [], "dropped": []}
    assert overlaps([]) == []


def test_overlap_of_two_speakers():
    timeline = [seg("speaker_1", 0, 5), seg("speaker_2", 4, 8)]
    assert overlaps(timeline) == [{"start": 4, "end": 5, "speakers": ["speaker_1", "speaker_2"]}]


def test_overlap_of_three_speakers_splits_by_who_is_talking():
    timeline = [seg("speaker_1", 0, 10), seg("speaker_2", 2, 8), seg("speaker_3", 4, 6)]
    assert overlaps(timeline) == [
        {"start": 2, "end": 4, "speakers": ["speaker_1", "speaker_2"]},
        {"start": 4, "end": 6, "speakers": ["speaker_1", "speaker_2", "speaker_3"]},
        {"start": 6, "end": 8, "speakers": ["speaker_1", "speaker_2"]},
    ]


def test_no_overlap_when_turns_touch():
    assert overlaps([seg("speaker_1", 0, 5), seg("speaker_2", 5, 9)]) == []
