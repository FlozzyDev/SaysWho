import hashlib
import json
import shutil
import time

import pytest
from fastapi.testclient import TestClient

from app import paths, server


@pytest.fixture
def client():
    return TestClient(server.app)


def post(client: TestClient, route: str, body: dict) -> dict:
    response = client.post(route, json=body)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("name, count, limit", [("two", 2, 0.15), ("three", 3, 0.20)])
def test_recording_through_every_route(client, name, count, limit):
    started = time.monotonic()
    work = f"tmp/flow-{name}"
    paths.resolve(work).mkdir(parents=True, exist_ok=True)
    source = paths.resolve(f"fixtures/{name}/mixed.wav")
    shutil.copy(source, paths.resolve(f"{work}/mixed.wav"))
    store = paths.resolve("audio")
    probe_out = store / hashlib.sha256(source.read_bytes()).hexdigest()
    try:
        probed = post(client, "/probe", {"path": f"{work}/mixed.wav"})
        mix = probed["files"]["mix"]
        assert paths.resolve(mix).parent == probe_out
        diarized = post(client, "/diarize", {"path": mix})
        assert len(diarized["speakers"]) == count
        split = post(client, "/split", {"path": mix, "timeline": diarized["timeline"], "out_dir": work})
        tracks = split["tracks"]
        assert len(tracks) == count

        hypothesis = []
        for speaker, track in tracks.items():
            words = post(client, "/transcribe", {"path": track})["words"]
            hypothesis += [{**w, "speaker": speaker} for w in words]
            assert len(post(client, "/embed", {"path": track})["vector"]) == 192
        hypothesis.sort(key=lambda w: w["start"])

        truth = json.loads(paths.resolve(f"fixtures/{name}/truth.json").read_text())
        reference = [
            {"w": word, "speaker": turn["speaker"]}
            for turn in truth["turns"]
            for word in turn["text"].split()
        ]
        result = post(client, "/score/cpwer", {"reference": reference, "hypothesis": hypothesis})
        print(f"{name}: cpwer {result['cpwer']:.4f} in {time.monotonic() - started:.1f} s")
        assert result["cpwer"] < limit
    finally:
        shutil.rmtree(paths.resolve(work))
        shutil.rmtree(probe_out, ignore_errors=True)
        if store.is_dir() and not any(store.iterdir()):
            store.rmdir()
