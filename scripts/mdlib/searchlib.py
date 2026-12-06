"""Tokenisation + stemming-lite shared (by contract) with assets/search.js.

The JS implementation in assets/search.js MUST behave identically; both are tested
against tests/fixtures/stem_vectors.json.
"""
from __future__ import annotations

import re

STOPWORDS = frozenset("""a an and are as at be but by for from has have in is it its of on or that the their there these this to was were with which while
 appears appear appearing seems image picture view shows show showing looks look visible""".split())

_VOWELS = "aeiou"


def stem(word: str) -> str:
    w = word.lower()
    if len(w) <= 3:
        return w
    if w.endswith("ies") and len(w) > 4:
        w = w[:-3] + "y"
    elif w.endswith("sses"):
        w = w[:-2]
    elif w.endswith(("ches", "shes", "xes", "zes")):
        w = w[:-2]
    elif w.endswith("s") and not w.endswith(("ss", "us", "is")):
        w = w[:-1]
    if w.endswith("ing") and len(w) > 5:
        w = w[:-3]
        if len(w) > 2 and w[-1] == w[-2] and w[-1] not in "lsz" + _VOWELS:
            w = w[:-1]
    elif w.endswith("ed") and len(w) > 4:
        w = w[:-2]
        if len(w) > 2 and w[-1] == w[-2] and w[-1] not in "lsz" + _VOWELS:
            w = w[:-1]
    if w.endswith("e") and len(w) > 3:
        w = w[:-1]
    return w


def words(text: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9]+", (text or "").lower()) if t]


def tokenize(text: str) -> list[str]:
    """Lowercase, split, drop stopwords, stem. Order preserved, duplicates kept."""
    return [stem(w) for w in words(text) if w not in STOPWORDS and len(w) > 1]


def token_string(*texts: str) -> str:
    seen, out = set(), []
    for t in texts:
        for tok in tokenize(t):
            if tok not in seen:
                seen.add(tok)
                out.append(tok)
    return " ".join(out)
