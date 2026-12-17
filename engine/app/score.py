import unicodedata


def normalize(text: str) -> list[str]:
    out = []
    for ch in unicodedata.normalize("NFD", text):
        if unicodedata.combining(ch):
            continue
        out.append(ch.lower() if ch == "'" or unicodedata.category(ch)[0] in ("L", "N") else " ")
    return "".join(out).split()


def unit(text: str) -> str:
    """One scoring unit per word: its normalised tokens joined, so "well-known" stays one word."""
    return "".join(normalize(text))


def _units(words: list[dict]) -> tuple[list[str], list[int], list[int]]:
    units, at, skipped = [], [], []
    for i, word in enumerate(words):
        u = unit(word["w"])
        if u:
            units.append(u)
            at.append(i)
        else:
            skipped.append(i)
    return units, at, skipped


def _cell(kind: str, ref: int | None, hyp: int | None, ignored: bool) -> dict:
    cell = {"type": kind, "ref": ref, "hyp": hyp}
    if ignored:
        cell["ignored"] = True
    return cell


def wer(reference: list[dict], hypothesis: list[dict]) -> dict:
    """Word error rate and the alignment it came from.

    Each input word is one unit; a word that normalises to nothing is left out and listed in `skipped`.
    Alignment indexes point at the input lists. Cells against an ignored reference word, and insertions
    right after one, are marked `ignored` and count for nothing.
    """
    ref, ref_at, ref_skipped = _units(reference)
    hyp, hyp_at, hyp_skipped = _units(hypothesis)
    ignored = [bool(reference[i].get("ignore")) for i in ref_at]
    m, n = len(ref), len(hyp)
    reference_length = ignored.count(False)

    cost = [list(range(n + 1))] + [[0] * (n + 1) for _ in range(m)]
    for i in range(1, m + 1):
        pen = 0 if ignored[i - 1] else 1
        cost[i][0] = cost[i - 1][0] + pen
        for j in range(1, n + 1):
            sub = 0 if ref[i - 1] == hyp[j - 1] else pen
            cost[i][j] = min(cost[i - 1][j - 1] + sub, cost[i - 1][j] + pen, cost[i][j - 1] + pen)

    cells = []
    i, j = m, n
    while i > 0 or j > 0:
        free = i > 0 and ignored[i - 1]
        pen = 0 if free else 1
        if i > 0 and j > 0:
            same = ref[i - 1] == hyp[j - 1]
            if cost[i][j] == cost[i - 1][j - 1] + (0 if same else pen):
                cells.append(_cell("same" if same else "wrong", ref_at[i - 1], hyp_at[j - 1], free))
                i, j = i - 1, j - 1
                continue
        if i > 0 and cost[i][j] == cost[i - 1][j] + pen:
            cells.append(_cell("missed", ref_at[i - 1], None, free))
            i -= 1
        else:
            cells.append(_cell("extra", None, hyp_at[j - 1], free))
            j -= 1
    cells.reverse()

    def count(kind: str) -> int:
        return sum(1 for c in cells if c["type"] == kind and not c.get("ignored"))

    substitutions, deletions, insertions = count("wrong"), count("missed"), count("extra")
    errors = substitutions + deletions + insertions
    if reference_length:
        rate = errors / reference_length
    elif ref:
        rate = 0.0
    else:
        rate = 0.0 if not hyp else 1.0
    return {
        "wer": rate,
        "hits": count("same"),
        "substitutions": substitutions,
        "deletions": deletions,
        "insertions": insertions,
        "reference_length": reference_length,
        "alignment": cells,
        "skipped": {"reference": ref_skipped, "hypothesis": hyp_skipped},
    }


def _by_speaker(words: list[dict], skip_ignored: bool) -> dict[str, str]:
    grouped: dict[str, list[str]] = {}
    for word in words:
        if skip_ignored and word.get("ignore"):
            continue
        u = unit(word["w"])
        if u:
            grouped.setdefault(word["speaker"], []).append(u)
    return {speaker: " ".join(tokens) for speaker, tokens in grouped.items()}


def cpwer(reference: list[dict], hypothesis: list[dict]) -> dict:
    import meeteval

    ref = _by_speaker(reference, skip_ignored=True)
    hyp = _by_speaker(hypothesis, skip_ignored=False)
    if not ref:
        return {"cpwer": 0.0 if not hyp else 1.0, "assignment": {}}
    if not hyp:
        return {"cpwer": 1.0, "assignment": {}}
    result = meeteval.wer.cp_word_error_rate(reference=ref, hypothesis=hyp)
    assignment = {h: r for r, h in (result.assignment or []) if r is not None and h is not None}
    return {"cpwer": result.error_rate or 0.0, "assignment": assignment}
