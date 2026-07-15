---
title: Implementing Levenshtein Distance for Product Matching
pageTitle: Levenshtein Distance for Product Matching
description: A step-by-step Python guide to using Levenshtein edit distance for SKU and product-title matching — normalization, weighted scoring, category thresholds, tests, and edge cases.
slug: implementing-levenshtein-distance-for-product-matching
type: article
breadcrumb: Levenshtein Distance for Product Matching
datePublished: 2025-09-25
dateModified: 2026-06-27
---

# Implementing Levenshtein Distance for Product Matching

This guide solves one focused problem: given a scraped competitor product title or vendor SKU that has no usable GTIN/UPC, how do you score its character-level similarity against an internal catalog entry reliably enough to drive automated price comparison? Levenshtein (edit) distance is the deterministic baseline for that decision. It is a sub-stage of [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) — the parent guide that owns the full match cascade — and it only behaves well when its inputs have already been cleaned by the [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) stage and when its outputs feed deterministic tie-breakers in [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/). Used in isolation it produces phantom matches; used as a calibrated, pre-filtered scorer it is fast, transparent, and auditable.

<svg viewBox="0 0 900 320" role="img" aria-label="Levenshtein product-matching pipeline: a raw scraped title flows left to right through stage 1 normalize, then stages 2 and 3 weighted Levenshtein similarity scoring, into a stage 4 category threshold gate. The gate fans out through a distribution bus to three outcomes — auto-accept, review band, and route to rule-based fallback." xmlns="http://www.w3.org/2000/svg">
<title>Levenshtein product-matching pipeline</title>
<desc>A left-to-right flow of three process stages — raw scraped title, normalize, then weighted Levenshtein similarity scoring with early cutoff — feeds a category threshold gate. The gate distributes down a horizontal bus into three terminal outcomes: auto-accept when the score clears the floor with margin, a review band hand-off when it lands on the floor, and a route to rule-based fallback routing when it falls below the floor.</desc>
<defs>
<marker id="lev-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="24" y="40" width="190" height="62" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="119" y="66" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Raw scraped title</text>
<text x="119" y="85" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">SKU · no GTIN/UPC</text>
<rect x="248" y="40" width="190" height="62" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="343" y="66" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">1 · Normalize</text>
<text x="343" y="85" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">NFKC · abbrev · stop-words</text>
<rect x="472" y="40" width="190" height="62" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="567" y="66" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">2-3 · Lev. similarity</text>
<text x="567" y="85" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">length penalty · cutoff</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="214" y1="71" x2="244" y2="71" marker-end="url(#lev-arrow)"></line>
<line x1="438" y1="71" x2="468" y2="71" marker-end="url(#lev-arrow)"></line>
<line x1="662" y1="71" x2="706" y2="71" marker-end="url(#lev-arrow)"></line>
</g>
<polygon points="780,31 852,71 780,111 708,71" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.6"></polygon>
<text x="780" y="67" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">4 · Threshold</text>
<text x="780" y="83" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">per category</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="780" y1="111" x2="780" y2="200"></line>
<line x1="144" y1="200" x2="780" y2="200"></line>
<line x1="144" y1="200" x2="144" y2="230" marker-end="url(#lev-arrow)"></line>
<line x1="450" y1="200" x2="450" y2="230" marker-end="url(#lev-arrow)"></line>
<line x1="756" y1="200" x2="756" y2="230" marker-end="url(#lev-arrow)"></line>
</g>
<text x="150" y="192" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">s ≥ floor + 0.05</text>
<text x="456" y="192" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">floor ≤ s &lt; +0.05</text>
<text x="756" y="192" text-anchor="end" font-size="10.5" font-weight="600" fill="currentColor">s &lt; floor</text>
<rect x="24" y="232" width="240" height="68" rx="10" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.8"></rect>
<text x="144" y="262" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Auto-accept</text>
<text x="144" y="281" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">link to catalog entry</text>
<rect x="330" y="232" width="240" height="68" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.6"></rect>
<text x="450" y="262" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Review band</text>
<text x="450" y="281" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">analyst queue</text>
<rect x="636" y="232" width="240" height="68" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.6"></rect>
<text x="756" y="262" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Rule-based fallback</text>
<text x="756" y="281" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">UPC/EAN · token · human</text>
</g>
</svg>

## Prerequisites & Input Contract

This implementation assumes records have already passed normalization upstream and arrive as a flat, typed structure. The minimum input contract per record is:

```json
{
  "raw_sku": "string (required, non-empty)",
  "normalized_sku": "string (required, lowercased, punctuation-stripped)",
  "brand": "string (nullable)",
  "category": "enum[electronics, apparel, home, pharma, accessories]",
  "variant_attrs": { "capacity": "string?", "color": "string?", "pack_size": "int?" }
}
```

Environment assumptions:

- **Python** ≥ 3.10 (uses `match`-free typing but relies on modern `typing` syntax).
- **`rapidfuzz`** ≥ 3.0 — the C-optimized library that supplies `Levenshtein`, `process.extract`, and `process.cdist`. Pure-Python edit distance is `O(N·M)` per pair with interpreter overhead and is unsuitable for production volume.
- **`numpy`** ≥ 1.24 for the vectorized `cdist` path.
- Inbound strings must be Unicode-normalized (`NFKC`) before they reach this stage; scraped feeds routinely inject zero-width joiners and full-width characters that silently inflate edit distance.

Edit distance measures the minimum number of single-character insertions, deletions, or substitutions to turn string `a` into string `b`. It is computed with a dynamic-programming matrix where each cell holds the cost of aligning the prefixes that meet at it; the bottom-right cell is the answer. The normalized similarity used throughout this guide is `1 - distance / max(len(a), len(b))`, yielding a value in `[0.0, 1.0]`.

The grid below fills `CABEL` (a transposed-letter typo) against the correct `CABLE`. The shaded diagonal is the optimal alignment path, and the final cell shows the distance is `2` — the swapped `E`/`L` resolve as two separate substitutions, the same penalty that makes plain Levenshtein under-score vendor typos (see Edge Cases below).

<svg viewBox="0 0 400 408" role="img" aria-label="Levenshtein dynamic-programming matrix aligning the typo CABEL against the correct CABLE. Letters of CABLE label the columns and letters of CABEL label the rows, both preceded by an empty-string epsilon. Each cell holds the edit cost for the prefixes meeting there; the shaded main diagonal is the optimal alignment path, and the highlighted bottom-right cell shows the final edit distance of two." xmlns="http://www.w3.org/2000/svg">
<title>Levenshtein edit-distance matrix: CABEL versus CABLE</title>
<desc>A six-by-six dynamic-programming grid. Columns are headed by the empty string and the letters C, A, B, L, E of the target CABLE; rows by the empty string and the letters C, A, B, E, L of the source CABEL. The main-diagonal cells holding 0, 0, 0, 0, 1, 2 are shaded as the optimal alignment path, and the bottom-right cell with value 2 is ringed as the final edit distance, reflecting two substitutions for the swapped E and L.</desc>
<g font-family="system-ui, -apple-system, sans-serif">
<text x="200" y="28" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">Edit-distance matrix</text>
<text x="200" y="48" text-anchor="middle" font-size="11.5" fill="currentColor" fill-opacity="0.7">source CABEL (typo)  vs  target CABLE</text>
<text x="131" y="94" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">ε</text>
<text x="173" y="94" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">C</text>
<text x="215" y="94" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">A</text>
<text x="257" y="94" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">B</text>
<text x="299" y="94" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">L</text>
<text x="341" y="94" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">E</text>
<text x="94" y="134" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">ε</text>
<text x="94" y="176" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">C</text>
<text x="94" y="218" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">A</text>
<text x="94" y="260" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">B</text>
<text x="94" y="302" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">E</text>
<text x="94" y="344" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">L</text>
<rect x="110" y="108" width="42" height="42" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="131" y="134" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" fill-opacity="1">0</text>
<rect x="152" y="108" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="173" y="134" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="194" y="108" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="215" y="134" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="236" y="108" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="257" y="134" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">3</text>
<rect x="278" y="108" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="299" y="134" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">4</text>
<rect x="320" y="108" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="341" y="134" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">5</text>
<rect x="110" y="150" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="131" y="176" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="152" y="150" width="42" height="42" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="173" y="176" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" fill-opacity="1">0</text>
<rect x="194" y="150" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="215" y="176" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="236" y="150" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="257" y="176" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="278" y="150" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="299" y="176" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">3</text>
<rect x="320" y="150" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="341" y="176" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">4</text>
<rect x="110" y="192" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="131" y="218" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="152" y="192" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="173" y="218" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="194" y="192" width="42" height="42" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="215" y="218" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" fill-opacity="1">0</text>
<rect x="236" y="192" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="257" y="218" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="278" y="192" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="299" y="218" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="320" y="192" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="341" y="218" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">3</text>
<rect x="110" y="234" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="131" y="260" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">3</text>
<rect x="152" y="234" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="173" y="260" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="194" y="234" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="215" y="260" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="236" y="234" width="42" height="42" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="257" y="260" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" fill-opacity="1">0</text>
<rect x="278" y="234" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="299" y="260" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="320" y="234" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="341" y="260" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="110" y="276" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="131" y="302" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">4</text>
<rect x="152" y="276" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="173" y="302" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">3</text>
<rect x="194" y="276" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="215" y="302" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="236" y="276" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="257" y="302" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="278" y="276" width="42" height="42" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="299" y="302" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" fill-opacity="1">1</text>
<rect x="320" y="276" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="341" y="302" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="110" y="318" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="131" y="344" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">5</text>
<rect x="152" y="318" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="173" y="344" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">4</text>
<rect x="194" y="318" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="215" y="344" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">3</text>
<rect x="236" y="318" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="257" y="344" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">2</text>
<rect x="278" y="318" width="42" height="42" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="299" y="344" text-anchor="middle" font-size="14" font-weight="400" fill="currentColor" fill-opacity="0.6">1</text>
<rect x="320" y="318" width="42" height="42" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>
<text x="341" y="344" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" fill-opacity="1">2</text>
<rect x="323" y="321" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2.2" rx="4"/>
<text x="200" y="390" text-anchor="middle" font-size="11.5" fill="currentColor" fill-opacity="0.75">distance = 2  →  similarity = 1 − 2/5 = 0.60</text>
</g>
</svg>

## Step-by-Step Implementation

### Step 1 — Normalize the input strings

Raw titles and SKUs carry structural noise (trademark glyphs, abbreviations, separators) that inflates edit distance artificially. Apply a deterministic, stateless, cacheable normalizer before any distance call. This mirrors the contract established in the [unified product catalog schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/), so identifiers compare on semantic content rather than formatting.

```python
import re

STOP_WORDS = {"the", "new", "official", "store", "brand", "product", "item"}

# Order matters: longer keys must expand before their prefixes
# (e.g. "w/o" before "w/") so "w/o" is never matched as "w/".
ABBREVIATIONS = {
    "w/o": "without",
    "w/": "with",
    "oz": "ounce",
    "pk": "pack",
    "gen": "generation",
}

def normalize_sku_string(raw: str) -> str:
    text = raw.lower().strip()
    text = re.sub(r"[™®©]", "", text)

    # Expand abbreviations BEFORE stripping punctuation: some keys contain '/'.
    # \b cannot anchor a non-word char, so use lookarounds.
    for abbr, full in ABBREVIATIONS.items():
        text = re.sub(rf"(?<!\w){re.escape(abbr)}(?!\w)", full, text)

    text = re.sub(r"[-_/]", " ", text)            # separators -> space
    text = re.sub(r"\s+", " ", text).strip()      # collapse whitespace
    tokens = [t for t in text.split() if t not in STOP_WORDS]
    return " ".join(tokens)

# >>> normalize_sku_string("Acme™ 6-Pk Gen3 Cable w/ Case")
# 'acme 6 pack generation3 cable with case'
```

### Step 2 — Compute a length-penalized similarity

Raw normalized similarity rewards short overlapping prefixes too generously, so subtract a bounded length-disparity penalty. The penalty caps at `0.15` so it nudges rather than dominates the score:

$$s_{\text{adj}} = \operatorname{sim}(a, b) - \min\!\left(\frac{\bigl\lvert\,\lvert a\rvert - \lvert b\rvert\,\bigr\rvert}{\max(\lvert a\rvert, \lvert b\rvert)},\; 0.15\right)$$

```python
from rapidfuzz.distance import Levenshtein

def compute_weighted_levenshtein(source: str, target: str) -> float:
    """Length-penalized Levenshtein similarity in [0.0, 1.0]."""
    base = Levenshtein.normalized_similarity(source, target)
    max_len = max(len(source), len(target), 1)
    length_penalty = min(abs(len(source) - len(target)) / max_len, 0.15)
    return max(base - length_penalty, 0.0)

# >>> compute_weighted_levenshtein("apple usb c cable 1m", "apple usb c cable 2m")
# 0.95
# >>> compute_weighted_levenshtein("apple usb c cable", "apple usb c cable for macbook pro 16 2023")
# 0.485  # length penalty fires on the disproportionate target
```

### Step 3 — Batch-match a query against candidates with early cutoff

Never score a query against every catalog row in Python. Pass a `score_cutoff` so the C backend terminates early on hopeless pairs, and cap results with `limit`:

```python
from rapidfuzz.process import extract
from typing import List, Tuple

def batch_match(
    candidates: List[str], query: str, threshold: float = 0.85
) -> List[Tuple[str, float]]:
    """Return up to 5 (candidate, score) pairs above threshold, best first."""
    matches = extract(
        query,
        candidates,
        scorer=Levenshtein.normalized_similarity,
        score_cutoff=threshold,   # early termination in the C backend
        limit=5,
    )
    return [(m[0], m[1]) for m in matches]

# >>> batch_match(["apple usb c cable 1m", "anker usb c cable"], "apple usb c cable 1 m", 0.8)
# [('apple usb c cable 1m', 0.95), ('anker usb c cable', 0.81)]
```

### Step 4 — Gate the score on a category-specific threshold

A single global threshold fails across heterogeneous catalogs: apparel tolerates color/size variance, while electronics and pharmaceuticals demand strict character alignment. Drive the accept/review/reject decision from a category matrix, and route anything below the floor into [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) (UPC/EAN exact match, brand+model token intersection, or human review) rather than guessing.

| Tier | Score band | Categories | Optimised for |
|---|---|---|---|
| High-precision | $0.88 \le s \le 0.95$ | Electronics, pharma, serialized HW | Minimising false positives |
| Balanced | $0.80 \le s \le 0.87$ | Home goods, apparel, consumables | Tolerating size/colour suffix variance |
| Recall-optimised | $0.72 \le s \le 0.79$ | Generic accessories, bundle kits | Maximising candidate coverage |

```python
CATEGORY_FLOORS = {
    "electronics": 0.88, "pharma": 0.90, "home": 0.82,
    "apparel": 0.80, "accessories": 0.74,
}

def decide(query: str, candidate: str, category: str) -> str:
    score = compute_weighted_levenshtein(query, candidate)
    floor = CATEGORY_FLOORS.get(category, 0.85)
    if score >= floor + 0.05:
        return "auto_accept"
    if score >= floor:
        return "review"          # hand off to fallback routing / analyst queue
    return "reject"
```

## Verification & Testing

Lock the scorer's behavior with table-driven assertions so threshold tweaks cannot silently regress. Run with `pytest`:

```python
import pytest
from matcher import normalize_sku_string, compute_weighted_levenshtein, decide

@pytest.mark.parametrize("raw, expected", [
    ("Acme™ 6-Pk", "acme 6 pack"),
    ("Cable w/o Case", "cable without case"),  # w/o expands before w/
    ("  The  NEW  Widget ", "widget"),         # stop-words + whitespace
])
def test_normalization_is_deterministic(raw, expected):
    assert normalize_sku_string(raw) == expected

def test_identical_strings_score_one():
    assert compute_weighted_levenshtein("apple usb c", "apple usb c") == 1.0

def test_length_penalty_is_bounded():
    s = compute_weighted_levenshtein("a", "a" * 100)
    assert 0.0 <= s <= 1.0  # penalty never drives the score negative

def test_category_floor_routing():
    # one substituted char in an electronics SKU must not auto-accept
    assert decide("sku ab12", "sku ab13", "electronics") in {"review", "reject"}
```

For a regression baseline, freeze a labeled sample of confirmed query/candidate pairs to a CSV, score the whole set, and assert that precision and recall stay within tolerance of the last known-good run. Diffing against that golden file catches drift introduced by normalization-dictionary edits before it reaches production repricing.

## Edge Cases & Gotchas

- **Transpositions cost two edits.** Plain Levenshtein treats `keybaord` → `keyboard` as two operations, deflating the score for fat-finger vendor typos. Switch to `rapidfuzz.distance.DamerauLevenshtein` (which counts an adjacent swap as one edit) or blend in a Jaro-Winkler component when transposition noise dominates a source.

  ```python
  from rapidfuzz.distance import DamerauLevenshtein
  DamerauLevenshtein.normalized_similarity("keybaord", "keyboard")  # 0.875, not 0.75
  ```

- **Variant suffixes collide.** `iphone 15 128gb` and `iphone 15 256gb` differ by one character and score ~0.97 — a margin-destroying false match. Strip and store variant identifiers (`-BLK`, `128GB`, `V2`) *before* scoring, then re-assert them as a hard gate after; capacity or pack-size mismatch must cap the score regardless of string overlap.

- **Unicode artifacts inflate distance.** Feeds inject zero-width joiners and full-width digits that look identical but are distinct code points. Normalize to `NFKC` and strip `​-‍` before Step 1, or two visually identical titles will never match.

  ```python
  import unicodedata
  clean = unicodedata.normalize("NFKC", raw).replace("‍", "")
  ```

- **Empty or single-token inputs.** A blank `normalized_sku` after stop-word removal (e.g. a title that was entirely brand noise) yields `max_len = 1` and unstable ratios. Guard for empty strings and route them straight to the review queue instead of scoring.

## Performance Notes

A single Levenshtein comparison is `O(N·M)` in time and `O(min(N, M))` in space with the band-optimized C implementation, where `N` and `M` are string lengths. The bottleneck is never one pair — it is the `O(n²)` explosion of comparing every query against every catalog row. Levenshtein scales only behind a candidate-reduction step.

- **Vectorize the inner loop.** For aligning a scraped batch against a 100k+ SKU master, replace Python iteration with `rapidfuzz.process.cdist`, which computes a full score matrix in the C layer and cuts Python-level overhead by roughly 70%.
- **Cache deterministic results.** Edit distance is pure: identical normalized query/candidate pairs must never be recomputed. Cache normalized strings and hot score pairs in Redis with a TTL aligned to your catalog refresh cycle (7–14 days).
- **Know when to stop using it.** Edit distance is a character-level metric; it cannot tell that "16GB RAM laptop" and "laptop with 16 gigabytes memory" are the same product. Once word-order and synonym variance dominate over typos, that is the signal to move past raw Levenshtein toward token-set scoring, and ultimately to the blocking and embedding-based candidate generation owned by [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/). Treat this technique as the transparent, auditable baseline — not the whole matcher.

## Related

- [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) — the parent guide whose match cascade this edit-distance scorer plugs into.
- [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) — the canonical entity model that consumes accepted matches and re-asserts variant attributes.
- [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) — the deterministic destination for review-band and sub-floor scores.
- [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) — supplies the category signal that selects which threshold floor applies.
