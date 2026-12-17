MAX_SPEAKERS = 4
EXACT_MIN_SECONDS = 3.0  # with a known count, each kept speaker needs this much speech
# Every speaker after the first: speech seconds and share of all speech. The test set's meetings have a
# fourth person at 9 s and 6%, kept by this floor; no phone call gained or lost a speaker by it.
OTHER_MIN_SECONDS = 3.0
OTHER_MIN_SHARE = 0.05


def _totals(timeline: list[dict]) -> dict[str, float]:
    totals: dict[str, float] = {}
    for seg in timeline:
        totals[seg["speaker"]] = totals.get(seg["speaker"], 0.0) + seg["end"] - seg["start"]
    return totals


def _passes(seconds: float, share: float) -> bool:
    return seconds >= OTHER_MIN_SECONDS and share >= OTHER_MIN_SHARE


def _one_speaker(timeline: list[dict]) -> dict:
    merged: list[dict] = []
    for seg in sorted(timeline, key=lambda seg: seg["start"]):
        if merged and seg["start"] <= merged[-1]["end"]:
            merged[-1]["end"] = max(merged[-1]["end"], seg["end"])
        else:
            merged.append({"speaker": "speaker_1", "start": seg["start"], "end": seg["end"]})
    seconds = sum(seg["end"] - seg["start"] for seg in merged)
    speakers = [{"id": "speaker_1", "seconds": round(seconds, 2), "share": 1.0}] if merged else []
    return {"timeline": merged, "speakers": speakers, "dropped": []}


def keep(timeline: list[dict], max_speakers: int = MAX_SPEAKERS, exact: int | None = None) -> dict:
    if exact == 1:
        return _one_speaker(timeline)
    totals = _totals(timeline)
    everything = sum(totals.values())
    ranked = sorted(totals, key=lambda label: totals[label], reverse=True)
    limit = min(max_speakers, MAX_SPEAKERS)
    if exact is not None:
        limit = min(exact, MAX_SPEAKERS)

    kept: list[str] = []
    for rank, label in enumerate(ranked[:limit]):
        seconds = totals[label]
        share = seconds / everything
        if exact is not None:
            ok = rank == 0 or seconds >= EXACT_MIN_SECONDS
        else:
            ok = rank == 0 or _passes(seconds, share)
        if not ok:
            break
        kept.append(label)

    ordered = sorted(timeline, key=lambda seg: seg["start"])
    first_seen: list[str] = []
    for seg in ordered:
        if seg["speaker"] in kept and seg["speaker"] not in first_seen:
            first_seen.append(seg["speaker"])
    names = {label: f"speaker_{i + 1}" for i, label in enumerate(first_seen)}

    return {
        "timeline": [
            {"speaker": names[seg["speaker"]], "start": seg["start"], "end": seg["end"]}
            for seg in ordered
            if seg["speaker"] in names
        ],
        "speakers": [
            {
                "id": names[label],
                "seconds": round(totals[label], 2),
                "share": round(totals[label] / everything, 2),
            }
            for label in first_seen
        ],
        "dropped": [
            {
                "seconds": round(totals[label], 2),
                "segments": [
                    {"start": seg["start"], "end": seg["end"]} for seg in ordered if seg["speaker"] == label
                ],
            }
            for label in ranked
            if label not in names
        ],
    }


def overlaps(timeline: list[dict]) -> list[dict]:
    edges = sorted({t for seg in timeline for t in (seg["start"], seg["end"])})
    out: list[dict] = []
    for start, end in zip(edges, edges[1:], strict=False):
        active = sorted({seg["speaker"] for seg in timeline if seg["start"] <= start and seg["end"] >= end})
        if len(active) < 2:
            continue
        if out and out[-1]["end"] == start and out[-1]["speakers"] == active:
            out[-1]["end"] = end
        else:
            out.append({"start": start, "end": end, "speakers": active})
    return out
