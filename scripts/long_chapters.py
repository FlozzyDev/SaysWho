"""Which chapter of a LibriSpeech reader a voice is built from: the largest, so the voice stays one recording session."""

from pathlib import Path

from make_fixtures import SR, read_chapter


def chapter_names(corpus: Path, speaker: str) -> list[str]:
    return sorted(
        p.name for p in (corpus / "test-clean" / speaker).iterdir() if p.is_dir()
    )


def largest_chapter(seconds: dict[str, float]) -> str:
    return max(seconds, key=lambda c: (seconds[c], c))


def survey_reader(corpus: Path, speaker: str) -> dict:
    """The reader's largest chapter and the seconds of speech in it."""
    seconds = {
        chapter: sum(len(a) for a, _ in read_chapter(corpus, speaker, chapter)) / SR
        for chapter in chapter_names(corpus, speaker)
    }
    chapter = largest_chapter(seconds)
    return {"chapter": chapter, "seconds": seconds[chapter]}


def print_chapter_table(voices: dict[str, list[str]], surveys: dict[str, dict]):
    print("reader  chapter  speech used (s)")
    for name, speakers in voices.items():
        for s in speakers:
            r = surveys[s]
            print(f"{s:>6}  {r['chapter']:>7}  {r['seconds']:>15.0f}  ({name})")
