import subprocess

import pytest
from fastapi.testclient import TestClient

from app import diarize, embed, gpu, llm, server, transcribe

MB = 1024**2
GB = 1024**3
MESSAGES = [
    {"role": "system", "content": "Answer in one short sentence."},
    {"role": "user", "content": "Speaker 1 said: 'Meet me at the library at noon.' Where will they meet?"},
]


@pytest.fixture
def client():
    return TestClient(server.app)


def post(client: TestClient, route: str, body: dict) -> dict:
    response = client.post(route, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def device_used() -> int:
    # nvidia-smi, device-wide: it counts ctranslate2's memory, which torch's allocator never sees.
    # torch.cuda.mem_get_info is not used: under WSL it counted twice what the model allocated.
    out = subprocess.run(
        ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return int(out.split()[0]) * MB


def test_language_model_swaps_with_the_speech_models(client):
    fixture = {"path": "fixtures/solo/mixed.wav"}
    for module in (diarize, transcribe, embed, llm):
        module.unload()
    gpu.free()
    empty = device_used()
    post(client, "/transcribe", fixture)
    before = device_used()
    assert before - empty > GB

    first = post(client, "/llm", {"messages": MESSAGES, "max_tokens": 40})
    second = post(client, "/llm", {"messages": MESSAGES, "max_tokens": 40})
    assert first["text"]
    assert "library" in first["text"].lower()
    assert second == first
    assert first["model"] == llm.MODEL_ID
    assert 0 < first["tokens"] <= 40
    assert first["prompt_tokens"] > 20

    assert device_used() - empty > 5 * GB
    assert client.get("/health").json()["loaded"] == "llm"
    assert not diarize._cache and not transcribe._cache and not embed._cache

    words = post(client, "/transcribe", fixture)["words"]
    assert words
    assert client.get("/health").json()["loaded"] == "speech"
    assert not llm._cache
    assert abs(device_used() - before) < GB
