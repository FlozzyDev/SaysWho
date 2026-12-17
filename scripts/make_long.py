"""Build long test recordings with exact truth from audio already on disk.

Run inside the engine container (pnpm testset:long): the phone recording needs ffmpeg.
LibriSpeech test-clean gives about eight minutes per voice, so the longer recordings reuse
each voice's utterances; the voice's enrolment clip is held out of the recording.
"""

import json
import math
import random
from itertools import combinations
from pathlib import Path

import numpy as np
from long_chapters import print_chapter_table, survey_reader
from long_meeting import make_meeting, speech_share
from make_fixtures import (
    DOWNLOADS,
    ENROLL_SECONDS,
    GAP_RANGE,
    MAX_UTTERANCE_SECONDS,
    ROOT,
    SR,
    choose_pieces,
    make_enrollment,
    read_chapter,
    speaker_ids,
    write_wav,
)
from make_phone_calls import (
    PEAK,
    line,
    telephone,
    to_phone_band,
    trim,
    word_times,
    write_phone,
)

OUT = ROOT / "testset" / "long"
BASE_SEED = 8800
OVERLAP_CHANCE = (
    0.1  # share of speaker changes where the new turn starts over the old one
)
OVERLAP_RANGE = (0.2, 0.8)  # seconds a new turn starts before the previous one ends
QUIET_SHARE = 0.05  # the quiet speaker's speech, over recording length
QUIET_LIMIT = 0.08  # the quiet speaker must stay under this share of all speech
QUIET_FREE = 600.0  # seconds before the quiet speaker may speak
QUIET_MARGIN = 30.0  # slack on the estimate of when a turn lands
LENGTH_TRIES = 4  # attempts at landing within the tolerance of the wanted length
LENGTH_TOLERANCE = 8.0  # seconds
POOL_SLACK = (
    1.3  # a voice's utterances are repeated until they cover this times its need
)
MIN_POOL_SECONDS = 120.0  # distinct speech a voice needs besides its enrolment clip
PROFILE_FRAME = (
    512  # samples per frame of the long-term spectrum used to compare voices
)

# name -> (speakers, seconds, phone line, which speaker is quiet)
RECORDINGS = {
    "talk20": (2, 1200.0, True, False),
    "panel30": (4, 1800.0, False, True),
    "long60": (3, 3600.0, False, False),
}


def read_sexes(corpus: Path) -> dict[str, str]:
    sexes = {}
    for line_ in (corpus / "SPEAKERS.TXT").read_text().splitlines():
        fields = [f.strip() for f in line_.split("|")]
        if not line_.startswith(";") and len(fields) > 2:
            sexes[fields[0]] = fields[1]
    return sexes


def all_utterances(
    corpus: Path, speaker: str, chapters: list[str]
) -> list[tuple[np.ndarray, str]]:
    return [u for c in chapters for u in read_chapter(corpus, speaker, c)]


def hold_out(utterances: list, seconds: float = ENROLL_SECONDS) -> tuple[list, list]:
    """Split off the last utterances, enough to fill an enrolment clip. Returns (rest, held out)."""
    total, cut = 0.0, len(utterances)
    while cut > 1 and total < seconds + 1.0:
        cut -= 1
        total += len(utterances[cut][0]) / SR
    return utterances[:cut], utterances[cut:]


def voice_profile(audio: np.ndarray) -> np.ndarray:
    """Average log spectrum of the louder half of the frames, centred."""
    n = len(audio) // PROFILE_FRAME
    frames = audio[: n * PROFILE_FRAME].reshape(n, PROFILE_FRAME) * np.hanning(
        PROFILE_FRAME
    )
    power = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    energy = power.sum(axis=1)
    mean = np.log(power[energy > np.median(energy)] + 1e-10).mean(axis=0)
    return mean - mean.mean()


def closest_pair(profiles: dict[str, np.ndarray]) -> tuple[str, str]:
    return min(
        combinations(sorted(profiles), 2),
        key=lambda p: float(np.linalg.norm(profiles[p[0]] - profiles[p[1]])),
    )


def used_sources() -> set[str]:
    taken = set(
        json.loads((ROOT / "fixtures" / "manifest.json").read_text())["enrollment"]
    )
    phone = json.loads((ROOT / "testset" / "phone" / "manifest.json").read_text())
    return taken | {s for entry in phone.values() for s in entry["sources"]}


def free_readers(corpus: Path) -> list[str]:
    taken = used_sources()
    readers = sorted(
        (p.name for p in (corpus / "test-clean").iterdir() if p.is_dir()),
        key=int,
    )
    return [s for s in readers if s not in taken]


def choose_voices(
    corpus: Path, free: list[str], surveys: dict[str, dict]
) -> dict[str, list[str]]:
    """Recording name -> its speakers (the quiet one last). None of them are in the other sets.

    A reader whose largest chapter leaves too little speech is passed over.
    """
    sexes = read_sexes(corpus)
    free = [
        s for s in free if surveys[s]["seconds"] >= ENROLL_SECONDS + MIN_POOL_SECONDS
    ]
    profiles = {
        s: voice_profile(
            np.concatenate(
                [a for a, _ in all_utterances(corpus, s, [surveys[s]["chapter"]])]
            )
        )
        for s in free
    }
    pair = min(
        (
            closest_pair({s: profiles[s] for s in free if sexes[s] == sex})
            for sex in ("F", "M")
        ),
        key=lambda p: float(np.linalg.norm(profiles[p[0]] - profiles[p[1]])),
    )
    other = "M" if sexes[pair[0]] == "F" else "F"
    third = next(s for s in free if sexes[s] == other)
    long60 = [pair[0], third, pair[1]]
    rest = [s for s in free if s not in long60]
    female = [s for s in rest if sexes[s] == "F"]
    male = [s for s in rest if sexes[s] == "M"]
    return {
        "talk20": [female[0], male[0]],
        "panel30": [female[1], male[1], female[2], male[2]],
        "long60": long60,
    }


def cycled(pool: list, seconds: float, rng: random.Random) -> list:
    """The pool's usable utterances, shuffled and repeated until they hold `seconds` of speech."""
    pool = [u for u in pool if len(u[0]) <= MAX_UTTERANCE_SECONDS * SR]
    have = sum(len(a) for a, _ in pool) / SR
    out: list = []
    for _ in range(max(1, math.ceil(seconds / have))):
        copy = list(pool)
        rng.shuffle(copy)
        out += copy
    return out


def take_seconds(pool: list, seconds: float, speaker: str, rng: random.Random) -> list:
    usable = [u for u in pool if len(u[0]) <= MAX_UTTERANCE_SECONDS * SR]
    rng.shuffle(usable)
    out, total = [], 0.0
    for audio, text in usable:
        if total >= seconds:
            break
        out.append((speaker, audio, text))
        total += len(audio) / SR
    return out


def insert_quiet(pieces: list, quiet: list, earliest: float, rng: random.Random):
    """Spread the quiet speaker's pieces over the part of the recording after `earliest` seconds."""
    mean_gap = sum(GAP_RANGE) / 2
    clock, first = 0.0, len(pieces)
    for i, (_, audio, _) in enumerate(pieces):
        if clock >= earliest:
            first = i
            break
        clock += len(audio) / SR + mean_gap
    slots = sorted(rng.sample(range(first, len(pieces) + 1), len(quiet)))
    out = list(pieces)
    for offset, (slot, piece) in enumerate(zip(slots, quiet, strict=True)):
        out.insert(slot + offset, piece)
    return out


def lay_turns_overlapping(pieces: list, ids: dict[str, str], rng: random.Random):
    """Put the pieces in order; some speaker changes start over the previous turn.

    Returns (placed, turns, overlap regions in seconds, length in samples).
    """
    cursor, previous = 0, None
    placed, turns, regions = [], [], []
    for i, (speaker, audio, text) in enumerate(pieces):
        start = cursor
        overlapped = False
        if i:
            take = speaker != previous[0] and rng.random() < OVERLAP_CHANCE
            seconds = rng.uniform(*OVERLAP_RANGE) if take else 0.0
            if take and seconds <= 0.5 * min(previous[1], len(audio)) / SR:
                start = cursor - round(seconds * SR)
                regions.append((round(start / SR, 3), round(cursor / SR, 3)))
                overlapped = True
            else:
                start = cursor + round(rng.uniform(*GAP_RANGE) * SR)
        placed.append((start, speaker, audio))
        turn = {
            "speaker": ids[speaker],
            "start": round(start / SR, 3),
            "end": round((start + len(audio)) / SR, 3),
            "text": text,
        }
        if overlapped:
            turn["overlap"] = True
        turns.append(turn)
        cursor = start + len(audio)
        previous = (speaker, len(audio))
    return placed, turns, regions, cursor


def words_of(turns: list[dict], regions: list[tuple[float, float]]) -> list[dict]:
    words = [
        {
            "w": w,
            "speaker": t["speaker"],
            "start": a,
            "end": b,
            "overlap": any(a < hi and b > lo for lo, hi in regions),
        }
        for t in turns
        for w, a, b in word_times(t["text"], t["start"], t["end"])
    ]
    return sorted(words, key=lambda w: (w["start"], w["end"]))


def pick_pieces(
    speakers: list[str], ask: float, pools: dict, seed: int, quiet: str | None
):
    """Choose and order the pieces for a recording that should run about `ask` seconds."""
    rng = random.Random(seed)
    loud = [s for s in speakers if s != quiet]
    own = {s: cycled(pools[s], POOL_SLACK * ask / len(loud), rng) for s in loud}
    reserve = 0.0
    if quiet:
        extra = take_seconds(pools[quiet], QUIET_SHARE * ask, quiet, rng)
        reserve = (
            sum(len(a) for _, a, _ in extra) / SR + len(extra) * sum(GAP_RANGE) / 2
        )
    pieces = choose_pieces(loud, ask - reserve, own, rng)
    if quiet:
        pieces = insert_quiet(pieces, extra, QUIET_FREE + QUIET_MARGIN, rng)
    return pieces, rng


def build_recording(
    speakers: list[str], target: float, pools: dict, seed: int, quiet: str | None
):
    """Lay out one recording. Returns (placed, length in samples, speaker ids, truth)."""
    ask = target
    for _ in range(LENGTH_TRIES):
        pieces, rng = pick_pieces(speakers, ask, pools, seed, quiet)
        ids = speaker_ids(pieces)
        placed, turns, regions, length = lay_turns_overlapping(pieces, ids, rng)
        if abs(length / SR - target) <= LENGTH_TOLERANCE:
            break
        ask += target - length / SR  # overlaps use up time the choosing did not count
    share = speech_share(turns)
    if quiet:
        first = min(t["start"] for t in turns if t["speaker"] == ids[quiet])
        if first < QUIET_FREE or share[ids[quiet]] >= QUIET_LIMIT:
            raise ValueError(
                f"quiet speaker starts at {first} s with share {share[ids[quiet]]}"
            )
    truth = {
        "speakers": [{"id": sid, "source": src} for src, sid in ids.items()],
        "turns": turns,
        "words": words_of(turns, regions),
        "overlap_share": round(sum(b - a for a, b in regions) / (length / SR), 4),
        "speech_share": share,
    }
    return placed, length, ids, truth


def render(placed: list, length: int, ids: dict[str, str], split: bool):
    """Mix the pieces. With `split`, also return one track per speaker in id order."""
    mixed = np.zeros(length, dtype=np.float32)
    tracks = {s: np.zeros(length, dtype=np.float32) for s in ids} if split else {}
    for start, speaker, audio in placed:
        mixed[start : start + len(audio)] += audio
        if split:
            tracks[speaker][start : start + len(audio)] += audio
    return mixed, [tracks[s] for s in ids if split]


def describe(name: str, truth: dict, seconds: float) -> None:
    folder = OUT / name
    shares = ", ".join(f"{k} {v:.1%}" for k, v in truth["speech_share"].items())
    print(
        f"{name}: {seconds:.1f} s, {len(truth['speakers'])} speakers, {len(truth['words'])} words"
    )
    print(f"  speech share: {shares}")
    print(f"  overlap share: {truth['overlap_share']:.3f}")
    for f in sorted(folder.iterdir()):
        print(f"  {f.name}  {f.stat().st_size / 1e6:.2f} MB")


def main() -> None:
    corpus = DOWNLOADS / "LibriSpeech"
    if not (corpus / "test-clean").is_dir():
        raise SystemExit("LibriSpeech test-clean is not under data/downloads")
    free = free_readers(corpus)
    surveys = {s: survey_reader(corpus, s) for s in free}
    voices = choose_voices(corpus, free, surveys)
    print_chapter_table(voices, surveys)
    manifest = {}
    for index, (name, (_, target, phone, has_quiet)) in enumerate(RECORDINGS.items()):
        speakers = voices[name]
        seed = BASE_SEED + index
        pools, enrolment = {}, {}
        for s in speakers:
            rest, held = hold_out(all_utterances(corpus, s, [surveys[s]["chapter"]]))
            if phone:
                rest = [(trim(a), t) for a, t in rest]
                held = [(trim(a), t) for a, t in held]
            pools[s] = rest
            enrolment[s] = f"{name}/enroll_{s}.wav"
            clip = make_enrollment(held)
            if phone:
                band = to_phone_band(clip)
                rng = np.random.default_rng(seed)
                write_phone(
                    OUT / enrolment[s],
                    line(band * PEAK / np.abs(band).max(), rng, False),
                )
            else:
                write_wav(OUT / enrolment[s], clip)
        quiet = speakers[-1] if has_quiet else None
        placed, length, ids, truth = build_recording(
            speakers, target, pools, seed, quiet
        )
        mixed, tracks = render(placed, length, ids, phone)
        del pools
        if phone:
            mixed, split = telephone(tracks, seed, False, True)
            write_phone(OUT / name / "mixed.wav", mixed)
            write_phone(OUT / name / "split.wav", split)
            truth["treatment"] = {"leakage_db": None, "codec": "gsm"}
        else:
            write_wav(OUT / name / "mixed.wav", mixed)
        del mixed, tracks
        truth["enrollment"] = enrolment
        (OUT / name / "truth.json").write_text(json.dumps(truth, indent=2) + "\n")
        manifest[name] = {"dir": name, "sources": list(ids), "enrollment": enrolment}
        describe(name, truth, length / SR)
    truth, seconds = make_meeting(ROOT / "testset")
    manifest["meeting10"] = {
        "dir": "meeting10",
        "sources": [s["source"] for s in truth["speakers"]],
        "enrollment": truth["enrollment"],
    }
    describe("meeting10", truth, seconds)
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
