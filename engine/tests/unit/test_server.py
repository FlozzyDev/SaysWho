import threading
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import audio, diarize, embed, gpu, llm, paths, probe, score, server, transcribe


def test_health_reports_gpu_status(monkeypatch):
    monkeypatch.setattr(gpu, "status", lambda: {"cuda": True, "gpu": "Test GPU"})
    response = TestClient(server.app).get("/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "cuda": True, "gpu": "Test GPU", "loaded": None}


@pytest.mark.parametrize("module, side", [(transcribe, "speech"), (embed, "speech"), (llm, "llm")])
def test_health_reports_which_side_is_loaded(monkeypatch, module, side):
    monkeypatch.setattr(gpu, "status", lambda: {"cuda": True, "gpu": "Test GPU"})
    monkeypatch.setitem(module._cache, "model", object())
    assert TestClient(server.app).get("/health").json()["loaded"] == side


@pytest.fixture
def root(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    (tmp_path / "in").mkdir()
    (tmp_path / "in/a.wav").write_bytes(b"abc")
    return tmp_path


@pytest.fixture
def client(root):
    return TestClient(server.app, raise_server_exceptions=False)


def record(monkeypatch, module, name, result):
    calls = []

    def fake(*args):
        calls.append(args)
        return result

    monkeypatch.setattr(module, name, fake)
    return calls


def test_probe_writes_under_the_audio_folder(client, root, monkeypatch):
    calls = record(monkeypatch, probe, "normalize", {"layout": "mono"})
    response = client.post("/probe", json={"path": "in/a.wav", "force": "split"})
    assert response.status_code == 200
    assert response.json() == {"layout": "mono"}
    assert calls == [(root / "in/a.wav", root / "audio", "split")]


def test_diarize_passes_counts(client, root, monkeypatch):
    calls = record(monkeypatch, diarize, "diarize", {"timeline": []})
    response = client.post("/diarize", json={"path": "in/a.wav", "max_speakers": 3, "exact": 2})
    assert response.json() == {"timeline": []}
    assert calls == [(root / "in/a.wav", 3, 2)]
    client.post("/diarize", json={"path": "in/a.wav"})
    assert calls[1] == (root / "in/a.wav", 4, None)


def test_transcribe_passes_the_path(client, root, monkeypatch):
    calls = record(monkeypatch, transcribe, "transcribe", {"words": [], "text": ""})
    response = client.post("/transcribe", json={"path": "in/a.wav"})
    assert response.json() == {"words": [], "text": ""}
    assert calls == [(root / "in/a.wav",)]


def test_embed_passes_exclusions(client, root, monkeypatch):
    calls = record(monkeypatch, embed, "embed", {"vector": [1.0], "seconds": 2.0})
    response = client.post("/embed", json={"path": "in/a.wav", "exclude": [{"start": 1, "end": 2}]})
    assert response.json() == {"vector": [1.0], "seconds": 2.0}
    assert calls == [(root / "in/a.wav", [{"start": 1.0, "end": 2.0}])]
    client.post("/embed", json={"path": "in/a.wav"})
    assert calls[1] == (root / "in/a.wav", None)


def test_scores_pass_words(client, monkeypatch):
    wer_calls = record(monkeypatch, score, "wer", {"wer": 0.5})
    cp_calls = record(monkeypatch, score, "cpwer", {"cpwer": 0.25})
    ref = [{"w": "hi", "speaker": "speaker_1", "ignore": True}]
    hyp = [{"w": "ho", "speaker": "speaker_2", "start": 0.1}]
    assert client.post("/score/wer", json={"reference": ref, "hypothesis": hyp}).json() == {"wer": 0.5}
    assert client.post("/score/cpwer", json={"reference": ref, "hypothesis": hyp}).json() == {"cpwer": 0.25}
    assert wer_calls == [(ref, hyp)]
    assert cp_calls == [(ref, hyp)]


def test_split_saves_one_track_per_speaker(client, root):
    samples = np.full(audio.SAMPLE_RATE * 2, 0.5, dtype=np.float32)
    audio.save(root / "in/mix.wav", samples)
    timeline = [
        {"speaker": "speaker_1", "start": 0.0, "end": 0.5},
        {"speaker": "speaker_2", "start": 1.0, "end": 2.0},
    ]
    response = client.post("/split", json={"path": "in/mix.wav", "timeline": timeline, "out_dir": "t/r1"})
    assert response.status_code == 200
    tracks = {"speaker_1": "t/r1/speaker_1.wav", "speaker_2": "t/r1/speaker_2.wav"}
    assert response.json() == {"tracks": tracks}
    one = audio.load(paths.resolve("t/r1/speaker_1.wav"))
    two = audio.load(paths.resolve("t/r1/speaker_2.wav"))
    assert len(one) == len(samples)
    assert one[2000] == pytest.approx(0.5, abs=1e-3) and one[20000] == 0
    assert two[2000] == 0 and two[20000] == pytest.approx(0.5, abs=1e-3)


@pytest.mark.parametrize(
    "route, body",
    [
        ("/probe", {"path": "in/a.wav", "force": "mono"}),
        ("/diarize", {"path": "in/a.wav", "max_speakers": 5}),
        ("/diarize", {"path": "in/a.wav", "exact": 0}),
        ("/split", {"path": "in/a.wav", "timeline": [{"speaker": "speaker_1"}], "out_dir": "t"}),
        ("/transcribe", {}),
        ("/embed", {"path": "in/a.wav", "exclude": [{"start": 1}]}),
        ("/score/cpwer", {"reference": [{"w": "hi"}], "hypothesis": []}),
    ],
)
def test_bad_body_is_422(client, route, body):
    assert client.post(route, json=body).status_code == 422


def test_value_error_is_400(client, monkeypatch):
    def fail(*_):
        raise ValueError("too little speech")

    monkeypatch.setattr(embed, "embed", fail)
    response = client.post("/embed", json={"path": "in/a.wav"})
    assert response.status_code == 400
    assert response.json() == {"error": "too little speech"}


def test_missing_file_is_404(client):
    response = client.post("/transcribe", json={"path": "in/none.wav"})
    assert response.status_code == 404
    assert response.json() == {"error": "no such file: in/none.wav"}


@pytest.mark.parametrize("path", ["/etc/passwd", "../outside.wav", "in/../../outside.wav"])
def test_path_outside_the_root_is_400(client, path):
    response = client.post("/transcribe", json={"path": path})
    assert response.status_code == 400
    assert "data root" in response.json()["error"]


def test_other_errors_are_500_and_logged(client, monkeypatch, caplog):
    def fail(*_):
        raise RuntimeError("cuda gone at /app/secret.py")

    monkeypatch.setattr(transcribe, "transcribe", fail)
    response = client.post("/transcribe", json={"path": "in/a.wav"})
    assert response.status_code == 500
    assert response.json() == {"error": "internal error"}
    record = next(r for r in caplog.records if r.name == "app.server")
    assert record.exc_info[1].args == ("cuda gone at /app/secret.py",)
    assert "/transcribe" in record.getMessage()


def test_locked_route_runs_one_at_a_time(client, monkeypatch):
    running, peak = [0], [0]
    guard = threading.Lock()

    def slow(*_):
        with guard:
            running[0] += 1
            peak[0] = max(peak[0], running[0])
        time.sleep(0.2)
        with guard:
            running[0] -= 1
        return {"timeline": []}

    monkeypatch.setattr(diarize, "diarize", slow)
    statuses = []

    def call():
        statuses.append(client.post("/diarize", json={"path": "in/a.wav"}).status_code)

    threads = [threading.Thread(target=call) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert statuses == [200, 200]
    assert peak[0] == 1


def written(root):
    return sorted(p.name for p in root.parent.rglob("*.wav") if not p.is_relative_to(root))


def test_split_escaping_out_dir_is_400(client, root):
    audio.save(root / "in/mix.wav", np.zeros(audio.SAMPLE_RATE, dtype=np.float32))
    before = written(root)
    timeline = [{"speaker": "speaker_1", "start": 0.0, "end": 0.5}]
    response = client.post("/split", json={"path": "in/mix.wav", "timeline": timeline, "out_dir": "../out"})
    assert response.status_code == 400
    assert "data root" in response.json()["error"]
    assert written(root) == before


def test_split_escaping_speaker_is_refused(client, root):
    audio.save(root / "in/mix.wav", np.zeros(audio.SAMPLE_RATE, dtype=np.float32))
    before = written(root)
    timeline = [{"speaker": "../../x", "start": 0.0, "end": 0.5}]
    response = client.post("/split", json={"path": "in/mix.wav", "timeline": timeline, "out_dir": "t"})
    assert response.status_code == 422
    assert written(root) == before
    assert not (root / "t").exists()


MESSAGES = [{"role": "system", "content": "Be brief."}, {"role": "user", "content": "What was said?"}]
ANSWER = {"text": "Plans for the weekend.", "model": llm.MODEL_ID, "prompt_tokens": 20, "tokens": 6}


def watch_swaps(monkeypatch, loaded):
    unloaded, freed = [], []
    for module in (diarize, transcribe, embed, llm):

        def unload(name=module.__name__):
            unloaded.append(name)
            return name in loaded

        monkeypatch.setattr(module, "unload", unload)
    monkeypatch.setattr(gpu, "free", lambda: freed.append(True))
    return unloaded, freed


def test_llm_route_unloads_the_speech_models(client, monkeypatch):
    unloaded, freed = watch_swaps(monkeypatch, {"app.transcribe"})
    calls = record(monkeypatch, llm, "generate", ANSWER)
    response = client.post("/llm", json={"messages": MESSAGES, "max_tokens": 300})
    assert response.status_code == 200
    assert response.json() == ANSWER
    assert calls == [(MESSAGES, 300)]
    assert sorted(unloaded) == ["app.diarize", "app.embed", "app.transcribe"]
    assert freed == [True]
    client.post("/llm", json={"messages": MESSAGES})
    assert calls[1] == (MESSAGES, llm.DEFAULT_NEW_TOKENS)


@pytest.mark.parametrize(
    "route, body",
    [
        ("/transcribe", {"path": "in/a.wav"}),
        ("/diarize", {"path": "in/a.wav"}),
        ("/embed", {"path": "in/a.wav"}),
    ],
)
def test_speech_routes_unload_the_language_model(client, monkeypatch, route, body):
    unloaded, freed = watch_swaps(monkeypatch, {"app.llm"})
    for module, name in ((transcribe, "transcribe"), (diarize, "diarize"), (embed, "embed")):
        record(monkeypatch, module, name, {})
    assert client.post(route, json=body).status_code == 200
    assert unloaded == ["app.llm"]
    assert freed == [True]


def test_nothing_loaded_frees_nothing(client, monkeypatch):
    unloaded, freed = watch_swaps(monkeypatch, set())
    record(monkeypatch, llm, "generate", ANSWER)
    record(monkeypatch, transcribe, "transcribe", {})
    assert client.post("/llm", json={"messages": MESSAGES}).status_code == 200
    assert client.post("/transcribe", json={"path": "in/a.wav"}).status_code == 200
    assert len(unloaded) == 4
    assert freed == []


def test_swap_on_the_host_imports_nothing_heavy(client, monkeypatch):
    record(monkeypatch, llm, "generate", ANSWER)
    assert client.post("/llm", json={"messages": MESSAGES}).status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {"messages": [{"role": "tool", "content": "hi"}]},
        {"messages": [{"role": "user"}]},
        {"messages": []},
        {"messages": MESSAGES, "max_tokens": 0},
        {"messages": MESSAGES, "max_tokens": 2049},
    ],
)
def test_bad_llm_body_is_422(client, monkeypatch, body):
    calls = record(monkeypatch, llm, "generate", ANSWER)
    assert client.post("/llm", json=body).status_code == 422
    assert calls == []


def test_too_long_prompt_is_400(client, monkeypatch):
    monkeypatch.setattr(llm, "generate", lambda *_: llm.check_length(llm.MAX_PROMPT_TOKENS + 1))
    response = client.post("/llm", json={"messages": MESSAGES})
    assert response.status_code == 400
    assert response.json() == {"error": "the prompt is 12001 tokens; the limit is 12000"}


def test_prompt_at_the_limit_is_accepted():
    assert llm.check_length(llm.MAX_PROMPT_TOKENS) is None
