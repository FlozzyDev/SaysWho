import logging
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from app import audio, diarize, embed, gpu, llm, paths, probe, score, speakers, split, transcribe

log = logging.getLogger(__name__)
app = FastAPI()
gpu_lock = threading.Lock()

SpeakerCount = Annotated[int, Field(ge=1, le=speakers.MAX_SPEAKERS)]
SpeakerName = Annotated[str, Field(pattern=f"^speaker_[1-{speakers.MAX_SPEAKERS}]$")]
MAX_NEW_TOKENS = 2048  # longest answer a caller may ask the language model for
SIDES = {"speech": (diarize, transcribe, embed), "llm": (llm,)}


class Span(BaseModel):
    start: float
    end: float


class Segment(Span):
    speaker: SpeakerName


class Word(BaseModel):
    model_config = ConfigDict(extra="allow")
    w: str


class SpeakerWord(Word):
    speaker: str


class ProbeBody(BaseModel):
    path: str
    force: Literal[probe.FORCED] | None = None


class DiarizeBody(BaseModel):
    path: str
    max_speakers: SpeakerCount = 4
    exact: SpeakerCount | None = None


class SplitBody(BaseModel):
    path: str
    timeline: list[Segment]
    out_dir: str


class PathBody(BaseModel):
    path: str


class EmbedBody(BaseModel):
    path: str
    exclude: list[Span] | None = None


class WerBody(BaseModel):
    reference: list[Word]
    hypothesis: list[Word]


class CpwerBody(BaseModel):
    reference: list[SpeakerWord]
    hypothesis: list[SpeakerWord]


class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class LlmBody(BaseModel):
    messages: list[Message] = Field(min_length=1)
    max_tokens: Annotated[int, Field(ge=1, le=MAX_NEW_TOKENS)] = llm.DEFAULT_NEW_TOKENS


def _error(status: int, exc: Exception) -> JSONResponse:
    return JSONResponse({"error": str(exc)}, status_code=status)


@app.exception_handler(ValueError)
def bad_request(_: Request, exc: ValueError) -> JSONResponse:
    return _error(400, exc)


@app.exception_handler(FileNotFoundError)
def not_found(_: Request, exc: FileNotFoundError) -> JSONResponse:
    return _error(404, exc)


@app.exception_handler(Exception)
def server_error(request: Request, exc: Exception) -> JSONResponse:
    log.error("%s %s failed", request.method, request.url.path, exc_info=exc)
    return JSONResponse({"error": "internal error"}, status_code=500)


def _input(relative: str) -> Path:
    full = paths.resolve(relative)
    if not full.is_file():
        raise FileNotFoundError(f"no such file: {relative}")
    return full


def _dicts(items: list[BaseModel] | None) -> list[dict] | None:
    return None if items is None else [item.model_dump() for item in items]


def _loaded() -> str | None:
    return next((side for side, modules in SIDES.items() if any(m._cache for m in modules)), None)


@contextmanager
def _gpu(side: str) -> Iterator[None]:
    with gpu_lock:
        freed = [m.unload() for other, modules in SIDES.items() if other != side for m in modules]
        if any(freed):
            gpu.free()
        yield


@app.get("/health")
def health() -> dict:
    return {"ok": True, **gpu.status(), "loaded": _loaded()}


@app.post("/probe")
def probe_route(body: ProbeBody) -> dict:
    full = _input(body.path)
    with gpu_lock:
        return probe.normalize(full, paths.resolve("audio"), body.force)


@app.post("/diarize")
def diarize_route(body: DiarizeBody) -> dict:
    full = _input(body.path)
    with _gpu("speech"):
        return diarize.diarize(full, body.max_speakers, body.exact)


@app.post("/split")
def split_route(body: SplitBody) -> dict:
    samples = audio.load(_input(body.path))
    tracks = {}
    for speaker, track in split.split(samples, _dicts(body.timeline)).items():
        out = paths.resolve(f"{body.out_dir}/{speaker}.wav")
        audio.save(out, track)
        tracks[speaker] = paths.relative(out)
    return {"tracks": tracks}


@app.post("/transcribe")
def transcribe_route(body: PathBody) -> dict:
    full = _input(body.path)
    with _gpu("speech"):
        return transcribe.transcribe(full)


@app.post("/embed")
def embed_route(body: EmbedBody) -> dict:
    full = _input(body.path)
    with _gpu("speech"):
        return embed.embed(full, _dicts(body.exclude))


@app.post("/score/wer")
def wer_route(body: WerBody) -> dict:
    return score.wer(_dicts(body.reference), _dicts(body.hypothesis))


@app.post("/score/cpwer")
def cpwer_route(body: CpwerBody) -> dict:
    return score.cpwer(_dicts(body.reference), _dicts(body.hypothesis))


@app.post("/llm")
def llm_route(body: LlmBody) -> dict:
    with _gpu("llm"):
        return llm.generate(_dicts(body.messages), body.max_tokens)
