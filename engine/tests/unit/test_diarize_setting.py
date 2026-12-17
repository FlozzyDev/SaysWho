from app import diarize


def test_one_pass_up_to_the_limit():
    assert diarize.setting_for(60.0) is diarize.ONE_PASS
    assert diarize.setting_for(420.0) is diarize.ONE_PASS


def test_streams_just_past_the_limit():
    assert diarize.setting_for(420.01) is diarize.STREAM
    assert diarize.setting_for(7200.0) is diarize.STREAM


def test_both_settings_set_the_same_values():
    # Each run sets every value, so nothing from the other setting is left on the shared model.
    assert diarize.ONE_PASS.keys() == diarize.STREAM.keys()
    assert diarize.ONE_PASS["chunk_len"] == 7500 and diarize.ONE_PASS["fifo_len"] == 188
