"""Fetch two 5 minute stretches of AMI meeting audio and their word annotations.

Standard library only. Every request goes to the corpus's own host over https and
asks for a byte range: the audio and the annotation archive are never fetched whole.
"""

import hashlib
import struct
import time
import urllib.error
import urllib.request
import zlib
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse

HOST = "groups.inf.ed.ac.uk"
AUDIO_URL = "https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/{m}/audio/{m}.Mix-Headset.wav"
ANNOTATIONS_URL = (
    "https://groups.inf.ed.ac.uk/ami/AMICorpusAnnotations/ami_public_manual_1.6.2.zip"
)
OUT = Path(__file__).resolve().parents[2] / "data" / "downloads" / "ami"

# meeting -> start of the stretch in seconds, chosen from the word annotations
STRETCHES = {"ES2002a": 70.0, "ES2002b": 1120.0}
STRETCH_SECONDS = 300.0
ENTRIES = [f"words/{m}.{s}.words.xml" for m in STRETCHES for s in "ABCD"] + [
    "corpusResources/meetings.xml"
]

HEADER_BYTES = 4096  # enough to hold the RIFF, fmt and the start of the data chunk
STRETCH_CAP = 15_000_000  # bytes per audio stretch
TOTAL_CAP = 60_000_000  # bytes fetched in all, headers and directories included
ZIP_TAIL = 65_557  # end-of-directory record (22 bytes) plus the longest comment
LOCAL_SLACK = (
    1024  # room for a local header's extra field, which can differ from the central one
)
RETRIES = 6  # tries per request when the server answers 502, 503 or 504
RETRY_WAIT = 10  # seconds, times the attempt number
PAUSE = 2  # seconds between requests, to go easy on the host
KEEP = {
    ".wav",
    ".flac",
    ".mp3",
    ".sph",
    ".txt",
    ".json",
    ".xml",
    ".rttm",
    ".csv",
    ".textgrid",
}


class Budget:
    def __init__(self, cap: int):
        self.cap = cap
        self.used = 0

    def take(self, n: int) -> None:
        if self.used + n > self.cap:
            raise SystemExit(
                f"refused: {self.used + n} bytes would pass the {self.cap} byte cap"
            )
        self.used += n


def check_url(url: str) -> None:
    parts = urlparse(url)
    if parts.scheme != "https" or parts.hostname != HOST:
        raise SystemExit(f"refused: {url} is not https on {HOST}")


def parse_content_range(value: str | None) -> tuple[int, int, int]:
    """'bytes 0-0/1234' -> (0, 0, 1234)."""
    if not value or not value.startswith("bytes ") or "/" not in value:
        raise ValueError(f"no usable Content-Range: {value!r}")
    span, total = value[6:].split("/")
    first, last = span.split("-")
    return int(first), int(last), int(total)


def open_range(
    url: str, first: int, last: int, budget: Budget
) -> tuple[int, str | None, bytes, str]:
    """GET one byte range; retries when the server is briefly unavailable."""
    check_url(url)
    budget.take(last - first + 1)
    request = urllib.request.Request(
        url, headers={"Range": f"bytes={first}-{last}", "User-Agent": "testset-fetch"}
    )
    for attempt in range(RETRIES):
        time.sleep(PAUSE)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                body = response.read(last - first + 2)
                return (
                    response.status,
                    response.headers.get("Content-Range"),
                    body,
                    response.geturl(),
                )
        except urllib.error.HTTPError as error:
            if error.code not in (502, 503, 504) or attempt == RETRIES - 1:
                raise SystemExit(f"blocked: {url} answered {error.code}") from error
            print(f"  {error.code}, retrying in {RETRY_WAIT * (attempt + 1)} s")
            time.sleep(RETRY_WAIT * (attempt + 1))
    raise AssertionError("unreachable")


def get_range(url: str, first: int, last: int, budget: Budget) -> bytes:
    status, content_range, body, final = open_range(url, first, last, budget)
    if status != 206 or urlparse(final).hostname != HOST:
        raise SystemExit(f"blocked: {url} answered {status} from {final}")
    got = parse_content_range(content_range)
    if got[:2] != (first, last):
        raise SystemExit(f"blocked: asked for {first}-{last}, got {got}")
    if len(body) != last - first + 1:
        raise SystemExit(f"blocked: {url} sent {len(body)} bytes for {first}-{last}")
    return body


def probe(url: str, budget: Budget) -> int:
    """One-byte range request: proves ranges are honoured and gives the size."""
    status, content_range, _, _ = open_range(url, 0, 0, budget)
    if status != 206:
        raise SystemExit(f"blocked: {url} does not honour ranges (status {status})")
    size = parse_content_range(content_range)[2]
    print(f"{HOST}  {url}  probe bytes=0-0  size {size}")
    return size


def parse_wav_header(data: bytes) -> dict:
    """Format and data chunk position of a PCM WAV from its first bytes."""
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("not a RIFF WAVE file")
    pos, fmt = 12, None
    while pos + 8 <= len(data):
        chunk, size = (
            data[pos : pos + 4],
            struct.unpack("<I", data[pos + 4 : pos + 8])[0],
        )
        if chunk == b"fmt ":
            tag, channels, rate, _, align, bits = struct.unpack(
                "<HHIIHH", data[pos + 8 : pos + 24]
            )
            fmt = {
                "tag": tag,
                "channels": channels,
                "rate": rate,
                "align": align,
                "bits": bits,
            }
        elif chunk == b"data":
            if fmt is None:
                raise ValueError("data chunk before fmt chunk")
            if fmt["tag"] != 1:
                raise ValueError(f"not PCM (format {fmt['tag']})")
            return {**fmt, "data_offset": pos + 8, "data_size": size}
        pos += 8 + size + size % 2
    raise ValueError("no data chunk in the header bytes")


def stretch_range(
    header: dict, start: float, seconds: float, file_size: int
) -> tuple[int, int]:
    """First and last byte of the file holding `seconds` of audio from `start`, whole frames only."""
    per_second = header["rate"] * header["align"]
    data_end = min(header["data_offset"] + header["data_size"], file_size)
    first = header["data_offset"] + round(start * header["rate"]) * header["align"]
    count = round(seconds * header["rate"]) * header["align"]
    last = (
        min(
            first + count,
            data_end - (data_end - header["data_offset"]) % header["align"],
        )
        - 1
    )
    if first >= data_end or last < first or per_second <= 0:
        raise ValueError(f"stretch {start}+{seconds} s lies outside the audio")
    return first, last


def wav_header(header: dict, n_bytes: int) -> bytes:
    h = header
    return (
        b"RIFF"
        + struct.pack("<I", 36 + n_bytes)
        + b"WAVEfmt "
        + struct.pack(
            "<IHHIIHH",
            16,
            1,
            h["channels"],
            h["rate"],
            h["rate"] * h["align"],
            h["align"],
            h["bits"],
        )
        + b"data"
        + struct.pack("<I", n_bytes)
    )


def find_directory(tail: bytes, tail_offset: int) -> tuple[int, int]:
    """Offset and size of a zip's central directory from the last bytes of the file."""
    at = tail.rfind(b"PK\x05\x06")
    if at < 0 or at + 22 > len(tail):
        raise ValueError("no end-of-directory record")
    disk, cd_disk, _, total, size, offset = struct.unpack(
        "<HHHHII", tail[at + 4 : at + 20]
    )
    if disk or cd_disk or offset == 0xFFFFFFFF or total == 0xFFFF:
        raise ValueError("multi-disk or zip64 archives are not read")
    if offset + size > tail_offset + at:
        raise ValueError("central directory runs past its end record")
    return offset, size


def read_directory(data: bytes) -> list[dict]:
    entries, pos = [], 0
    while pos + 46 <= len(data):
        if data[pos : pos + 4] != b"PK\x01\x02":
            raise ValueError(f"bad central directory record at {pos}")
        fields = struct.unpack("<HHHHHHIIIHHHHHII", data[pos + 4 : pos + 46])
        flags, method, crc, csize, usize = (
            fields[2],
            fields[3],
            fields[6],
            fields[7],
            fields[8],
        )
        name_len, extra_len, comment_len = fields[9], fields[10], fields[11]
        name = data[pos + 46 : pos + 46 + name_len].decode(
            "utf-8" if flags & 0x800 else "cp437"
        )
        entries.append(
            {
                "name": name,
                "flags": flags,
                "method": method,
                "crc": crc,
                "csize": csize,
                "usize": usize,
                "mode": fields[14] >> 16,
                "offset": fields[15],
            }
        )
        pos += 46 + name_len + extra_len + comment_len
    return entries


def entry_problem(entry: dict) -> str | None:
    """Why an archive entry may not be written out, or None."""
    name = entry["name"]
    parts = PurePosixPath(name).parts
    if (
        name.startswith(("/", "\\"))
        or "\\" in name
        or (len(name) > 1 and name[1] == ":")
    ):
        return "absolute path"
    if ".." in parts:
        return "path with .."
    if entry["mode"] & 0o170000 == 0o120000:
        return "link"
    if entry["flags"] & 1:
        return "encrypted"
    if name.endswith("/"):
        return None
    if PurePosixPath(name).suffix.lower() not in KEEP:
        return "type not kept"
    return None


def entry_bytes(entry: dict, chunk: bytes) -> bytes:
    """Unpack one entry from bytes read from its local header onwards."""
    if chunk[:4] != b"PK\x03\x04":
        raise ValueError(f"no local header for {entry['name']}")
    name_len, extra_len = struct.unpack("<HH", chunk[26:30])
    start = 30 + name_len + extra_len
    packed = chunk[start : start + entry["csize"]]
    if len(packed) != entry["csize"]:
        raise ValueError(f"short read for {entry['name']}")
    if entry["method"] == 0:
        data = packed
    elif entry["method"] == 8:
        data = zlib.decompress(packed, -15)
    else:
        raise ValueError(f"compression method {entry['method']} not read")
    if len(data) != entry["usize"] or zlib.crc32(data) != entry["crc"]:
        raise ValueError(f"size or crc mismatch for {entry['name']}")
    return data


def save(path: Path, data: bytes, sums: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    sums[path.relative_to(OUT).as_posix()] = hashlib.sha256(data).hexdigest()
    print(
        f"  wrote {path.relative_to(OUT).as_posix()}  {len(data)} bytes  sha256 {sums[path.relative_to(OUT).as_posix()]}"
    )


def fetch_annotations(budget: Budget, sums: dict) -> None:
    targets = [OUT / "annotations" / name for name in ENTRIES]
    if all(t.exists() for t in targets):
        return
    size = probe(ANNOTATIONS_URL, budget)
    first = max(0, size - ZIP_TAIL)
    print(f"{HOST}  {ANNOTATIONS_URL}  bytes={first}-{size - 1}  (end of directory)")
    offset, cd_size = find_directory(
        get_range(ANNOTATIONS_URL, first, size - 1, budget), first
    )
    print(
        f"{HOST}  {ANNOTATIONS_URL}  bytes={offset}-{offset + cd_size - 1}  (central directory)"
    )
    entries = read_directory(
        get_range(ANNOTATIONS_URL, offset, offset + cd_size - 1, budget)
    )
    bad = [
        (e["name"], p)
        for e in entries
        if (p := entry_problem(e)) in ("absolute path", "path with ..", "link")
    ]
    if bad:
        raise SystemExit(f"refused: archive has unsafe entries {bad[:5]}")
    print(
        f"  {len(entries)} entries listed, none with an absolute path, '..' or a link"
    )
    by_name = {e["name"]: e for e in entries}
    for name, target in zip(ENTRIES, targets, strict=True):
        entry = by_name.get(name)
        if entry is None:
            raise SystemExit(f"blocked: {name} is not in the archive")
        if problem := entry_problem(entry):
            raise SystemExit(f"refused: {name}: {problem}")
        last = min(
            size - 1,
            entry["offset"] + 30 + len(name.encode()) + LOCAL_SLACK + entry["csize"],
        )
        print(f"{HOST}  {ANNOTATIONS_URL}  bytes={entry['offset']}-{last}  ({name})")
        save(
            target,
            entry_bytes(
                entry, get_range(ANNOTATIONS_URL, entry["offset"], last, budget)
            ),
            sums,
        )


def fetch_stretch(meeting: str, start: float, budget: Budget, sums: dict) -> None:
    target = OUT / f"{meeting}.Mix-Headset.{int(start)}s.wav"
    if target.exists():
        return
    url = AUDIO_URL.format(m=meeting)
    size = probe(url, budget)
    print(f"{HOST}  {url}  bytes=0-{HEADER_BYTES - 1}  (header)")
    header = parse_wav_header(get_range(url, 0, HEADER_BYTES - 1, budget))
    first, last = stretch_range(header, start, STRETCH_SECONDS, size)
    if last - first + 1 > STRETCH_CAP:
        raise SystemExit(f"refused: stretch of {last - first + 1} bytes passes the cap")
    print(
        f"{HOST}  {url}  bytes={first}-{last}  ({start:.0f} s + {STRETCH_SECONDS:.0f} s of {size} bytes)"
    )
    pcm = get_range(url, first, last, budget)
    save(target, wav_header(header, len(pcm)) + pcm, sums)


def write_checksums(sums: dict) -> None:
    path = OUT / "checksums.txt"
    known = {}
    if path.exists():
        for line in path.read_text().splitlines():
            digest, name = line.split("  ", 1)
            known[name] = digest
    known.update(sums)
    path.write_text("".join(f"{d}  {n}\n" for n, d in sorted(known.items())))


def main() -> None:
    budget, sums = Budget(TOTAL_CAP), {}
    try:
        fetch_annotations(budget, sums)
        for meeting, start in STRETCHES.items():
            fetch_stretch(meeting, start, budget, sums)
    finally:
        write_checksums(sums)
        print(f"fetched {budget.used} bytes")


if __name__ == "__main__":
    main()
