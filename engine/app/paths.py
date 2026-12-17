import os
from pathlib import Path


def _root() -> Path:
    return Path(os.environ.get("DATA_DIR", "/data")).resolve()


def resolve(relative: str) -> Path:
    root = _root()
    if Path(relative).is_absolute() or relative.startswith(("/", "\\")):
        raise ValueError(f"path must be relative to the data root: {relative}")
    full = (root / relative).resolve()
    if not full.is_relative_to(root):
        raise ValueError(f"path leaves the data root: {relative}")
    return full


def relative(full: Path) -> str:
    root = _root()
    resolved = Path(full).resolve()
    if not resolved.is_relative_to(root):
        raise ValueError(f"path is outside the data root: {full}")
    return resolved.relative_to(root).as_posix()
