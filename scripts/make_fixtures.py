"""Build fixture conversations with exact truth from LibriSpeech test-clean."""

import json
import random
import tarfile
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf

URL = "https://www.openslr.org/resources/12/test-clean.tar.gz"
ROOT = Path(__file__).resolve().parent.parent / "data"
DOWNLOADS = ROOT / "downloads"
OUT = ROOT / "fixtures"
SR = 16000
PEAK_DB = -3.0
SEED = 20240611
ENROLL_SECONDS = 20.0
GAP_RANGE = (0.3, 0.8)
MAX_UTTERANCE_SECONDS = 15.0
SCENARIOS = {
    "solo": (1, 30.0),
    "two": (2, 60.0),
    "three": (3, 90.0),
    "four": (4, 120.0),
}


def fetch_corpus() -> Path:
    corpus = DOWNLOADS / "LibriSpeech"
    if (corpus / "test-clean").is_dir():
        return corpus
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    archive = DOWNLOADS / "test-clean.tar.gz"
    if not archive.exists():
        part = archive.with_suffix(".part")
        print(f"downloading {URL}")
        urllib.request.urlretrieve(URL, part)
        part.rename(archive)
    print("extracting")
    with tarfile.open(archive) as tar:
        tar.extractall(DOWNLOADS, filter="data")
    return corpus


def pick_speakers(corpus: Path) -> list[tuple[str, str]]:
    present = {p.name for p in (corpus / "test-clean").iterdir() if p.is_dir()}
    sexes: dict[str, list[str]] = {"F": [], "M": []}
    for line in (corpus / "SPEAKERS.TXT").read_text().splitlines():
        if line.startswith(";"):
            continue
        fields = [f.strip() for f in line.split("|")]
        if len(fields) > 2 and fields[0] in present and fields[1] in sexes:
            sexes[fields[1]].append(fields[0])
    female = sorted(sexes["F"], key=int)[:3]
    male = sorted(sexes["M"], key=int)[:3]
    return [(s, "F") for s in female] + [(s, "M") for s in male]


def read_chapter(
    corpus: Path, speaker: str, chapter: str
) -> list[tuple[np.ndarray, str]]:
    folder = corpus / "test-clean" / speaker / chapter
    lines = (folder / f"{speaker}-{chapter}.trans.txt").read_text().splitlines()
    items = []
    for line in sorted(lines, key=lambda s: int(s.split()[0].rsplit("-", 1)[1])):
        name, text = line.split(" ", 1)
        audio, rate = sf.read(folder / f"{name}.flac", dtype="float32")
        assert rate == SR and audio.ndim == 1
        items.append((audio, text.lower()))
    return items


def split_utterances(corpus: Path, speaker: str):
    """Return (conversation utterances, enrollment utterances) for one speaker."""
    chapters = sorted(
        p.name for p in (corpus / "test-clean" / speaker).iterdir() if p.is_dir()
    )
    first = read_chapter(corpus, speaker, chapters[0])
    if len(chapters) > 1:
        return first, read_chapter(corpus, speaker, chapters[1])
    cut = len(first) * 2 // 3
    return first[:cut], first[cut:]


def normalize(audio: np.ndarray) -> np.ndarray:
    peak = float(np.abs(audio).max())
    return audio * (10 ** (PEAK_DB / 20) / peak) if peak else audio


def write_wav(path: Path, audio: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(path, normalize(audio), SR, subtype="PCM_16")
    print(f"{path.relative_to(ROOT.parent).as_posix()}  {len(audio) / SR:.1f} s")


def make_enrollment(utterances: list[tuple[np.ndarray, str]]) -> np.ndarray:
    gap = np.zeros(int(0.4 * SR), dtype=np.float32)
    parts: list[np.ndarray] = []
    for audio, _ in utterances:
        parts += [audio, gap]
        if sum(len(p) for p in parts) >= ENROLL_SECONDS * SR:
            break
    return np.concatenate(parts[:-1])


def choose_pieces(
    speakers: list[str], target: float, pools: dict, rng: random.Random
) -> list[tuple[str, np.ndarray, str]]:
    """Pick utterances until the target length is reached. Each turn goes to whoever has spoken least."""
    queues = {}
    for s in speakers:
        usable = [u for u in pools[s] if len(u[0]) <= MAX_UTTERANCE_SECONDS * SR]
        rng.shuffle(usable)
        queues[s] = usable
    spoken = {s: 0.0 for s in speakers}
    pieces: list[tuple[str, np.ndarray, str]] = []
    total = 0.0
    while total < target:
        least = min(spoken.values())
        speaker = rng.choice([s for s in speakers if spoken[s] == least])
        audio, text = queues[speaker].pop()
        pieces.append((speaker, audio, text))
        spoken[speaker] += len(audio) / SR
        total += len(audio) / SR
        if total < target:
            total += rng.uniform(*GAP_RANGE)
    return pieces


def lay_turns(
    pieces: list[tuple[str, np.ndarray, str]], ids: dict[str, str], rng: random.Random
):
    """Put the pieces one after another with gaps. Returns (placed, turns, length in samples)."""
    cursor = 0
    turns = []
    placed = []
    for i, (speaker, audio, text) in enumerate(pieces):
        if i:
            cursor += round(rng.uniform(*GAP_RANGE) * SR)
        placed.append((cursor, speaker, audio))
        turns.append(
            {
                "speaker": ids[speaker],
                "start": round(cursor / SR, 3),
                "end": round((cursor + len(audio)) / SR, 3),
                "text": text,
            }
        )
        cursor += len(audio)
    return placed, turns, cursor


def speaker_ids(pieces: list[tuple[str, np.ndarray, str]]) -> dict[str, str]:
    ids: dict[str, str] = {}
    for speaker, _, _ in pieces:
        ids.setdefault(speaker, f"speaker_{len(ids) + 1}")
    return ids


def make_scenario(
    name: str, speakers: list[str], target: float, pools: dict, rng: random.Random
):
    """Build one conversation."""
    pieces = choose_pieces(speakers, target, pools, rng)
    ids = speaker_ids(pieces)
    placed, turns, cursor = lay_turns(pieces, ids, rng)

    mixed = np.zeros(cursor, dtype=np.float32)
    split = np.zeros((cursor, 2), dtype=np.float32)
    for start, speaker, audio in placed:
        mixed[start : start + len(audio)] = audio
        channel = {"speaker_1": 0, "speaker_2": 1}.get(ids[speaker])
        if channel is not None:
            split[start : start + len(audio), channel] = audio

    truth = {
        "speakers": [{"id": sid, "source": src} for src, sid in ids.items()],
        "turns": turns,
    }
    folder = OUT / name
    write_wav(folder / "mixed.wav", mixed)
    if name == "two":
        write_wav(folder / "split.wav", split)
    (folder / "truth.json").write_text(json.dumps(truth, indent=2) + "\n")
    print(f"data/fixtures/{name}/truth.json  {len(turns)} turns")
    return truth


def main() -> None:
    corpus = fetch_corpus()
    speakers = pick_speakers(corpus)
    rng = random.Random(SEED)

    pools: dict[str, list] = {}
    enroll_files = {}
    for speaker, _ in speakers:
        conversation, enrollment = split_utterances(corpus, speaker)
        pools[speaker] = conversation
        write_wav(OUT / "enroll" / f"{speaker}.wav", make_enrollment(enrollment))
        enroll_files[speaker] = f"enroll/{speaker}.wav"

    # Alternate sexes so every scenario with two or more speakers is mixed.
    female = [s for s, sex in speakers if sex == "F"]
    male = [s for s, sex in speakers if sex == "M"]
    order = [x for pair in zip(female, male) for x in pair]

    manifest = {"enrollment": enroll_files, "scenarios": {}}
    for name, (count, target) in SCENARIOS.items():
        truth = make_scenario(name, order[:count], target, pools, rng)
        manifest["scenarios"][name] = {
            "dir": name,
            "sources": [s["source"] for s in truth["speakers"]],
        }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("data/fixtures/manifest.json")


if __name__ == "__main__":
    main()
