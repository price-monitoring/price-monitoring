---
title: Fuzzy Matching Algorithms for SKU Alignment
pageTitle: Fuzzy Matching Algorithms for SKU Alignment
description: Production fuzzy matching for SKU alignment — hybrid string metrics, blocking and LSH candidate generation, threshold tuning, failure handling, and audit trails.
slug: fuzzy-matching-algorithms-for-sku-alignment
type: guide
breadcrumb: Fuzzy Matching for SKU Alignment
datePublished: 2025-09-18
dateModified: 2026-06-27
---

# Fuzzy Matching Algorithms for SKU Alignment

In competitive price intelligence, raw scraped product titles rarely map one-to-one to an internal master catalog. Fuzzy matching bridges that gap by quantifying string similarity across vendor-specific naming conventions, structural noise, and typographical drift, so a listing on one retailer can be tied to the same physical product on another. This guide details production-ready implementations for aligning competitor SKUs to internal identifiers, emphasizing strict pipeline-stage isolation, deterministic error handling, and compute that stays feasible at millions of comparisons. It sits under [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/), consumes records that have already passed through [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/), and feeds resolved candidates into the [unified product catalog schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) and [price hierarchy routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) downstream.

<svg viewBox="0 0 900 430" role="img" aria-labelledby="casc-t casc-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="casc-t">SKU alignment decision cascade from scraped listing to match tier</title>
  <desc id="casc-d">A normalized scraped listing first hits exact-identifier matching on GTIN or MPN; a validated identifier short-circuits straight to auto-accept with confidence one. When no identifier is present, the record flows through candidate generation (blocking and LSH), then hybrid similarity scoring blending token, character and brand signals, into a threshold gate that branches into three tiers: auto-accept above the cutoff, human review inside the band, and auto-reject below the low cutoff.</desc>
  <defs>
    <marker id="casc-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/></marker>
    <marker id="casc-arr-teal" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-teal)"/></marker>
    <marker id="casc-arr-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-amber)"/></marker>
    <marker id="casc-arr-rose" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/></marker>
  </defs>
  <!-- express lane: validated identifier short-circuit -->
  <path d="M242 184 L242 30 L833 30 L833 38" fill="none" stroke="var(--c-accent-teal)" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#casc-arr-teal)"/>
  <text x="537" y="23" text-anchor="middle" font-size="11.5" fill="var(--c-accent-teal-ink)" font-weight="600">validated GTIN / MPN · short-circuit → confidence 1.0</text>
  <!-- main spine connectors -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="148" y1="230" x2="176" y2="230" marker-end="url(#casc-arr)"/>
    <line x1="308" y1="230" x2="336" y2="230" marker-end="url(#casc-arr)"/>
    <line x1="468" y1="230" x2="496" y2="230" marker-end="url(#casc-arr)"/>
    <line x1="628" y1="230" x2="658" y2="230" marker-end="url(#casc-arr)"/>
  </g>
  <text x="322" y="220" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">no id</text>
  <!-- stage boxes -->
  <g>
    <rect x="16" y="184" width="132" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="16" y="184" width="6" height="92" rx="3" fill="var(--c-accent-indigo)"/>
    <text x="82" y="226" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">Scraped listing</text>
    <text x="82" y="246" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">normalized record</text>
    <rect x="176" y="184" width="132" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <rect x="176" y="184" width="6" height="92" rx="3" fill="var(--c-accent-teal)"/>
    <text x="242" y="222" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">Exact-ID match</text>
    <text x="242" y="240" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">GTIN · MPN · EAN</text>
    <text x="242" y="258" text-anchor="middle" font-size="10" fill="var(--c-accent-teal-ink)" font-weight="600">hit → accept</text>
    <rect x="336" y="184" width="132" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="336" y="184" width="6" height="92" rx="3" fill="var(--c-accent-indigo)"/>
    <text x="402" y="226" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">Candidate gen</text>
    <text x="402" y="246" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">blocking · MinHash LSH</text>
    <rect x="496" y="184" width="132" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="496" y="184" width="6" height="92" rx="3" fill="var(--c-accent-indigo)"/>
    <text x="562" y="222" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">Hybrid scoring</text>
    <text x="562" y="240" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">token · char · brand</text>
    <text x="562" y="258" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">attr-conflict cap</text>
  </g>
  <!-- threshold gate -->
  <polygon points="700,188 742,230 700,272 658,230" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)" stroke-width="1.5"/>
  <text x="700" y="227" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--c-ink)">τ gate</text>
  <text x="700" y="241" text-anchor="middle" font-size="9" fill="var(--c-ink-soft)">per cat.</text>
  <!-- branches from gate -->
  <path d="M700 188 L700 66 L772 66" fill="none" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#casc-arr-teal)"/>
  <line x1="742" y1="230" x2="772" y2="230" stroke="var(--c-accent-amber)" stroke-width="2" marker-end="url(#casc-arr-amber)"/>
  <path d="M700 272 L700 376 L772 376" fill="none" stroke="var(--c-accent-rose)" stroke-width="2" marker-end="url(#casc-arr-rose)"/>
  <text x="690" y="150" text-anchor="end" font-size="10.5" fill="var(--c-accent-teal-ink)" font-weight="600">≥ τ</text>
  <text x="757" y="221" text-anchor="middle" font-size="10.5" fill="var(--c-accent-amber-ink)" font-weight="600">band</text>
  <text x="690" y="330" text-anchor="end" font-size="10.5" fill="var(--c-accent-rose-ink)" font-weight="600">&lt; τ_low</text>
  <!-- terminals -->
  <rect x="772" y="38" width="122" height="56" rx="9" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
  <text x="833" y="64" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Auto-accept</text>
  <text x="833" y="82" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">resolve to catalog</text>
  <rect x="772" y="202" width="122" height="56" rx="9" fill="var(--c-accent-amber-50)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
  <text x="833" y="228" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Human review</text>
  <text x="833" y="246" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">fallback routing</text>
  <rect x="772" y="348" width="122" height="56" rx="9" fill="var(--c-accent-rose-50)" stroke="var(--c-accent-rose)" stroke-width="1.5"/>
  <text x="833" y="374" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Auto-reject</text>
  <text x="833" y="392" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">no match emitted</text>
</svg>

## Problem Framing & Prerequisites

Without a dedicated alignment stage, a price feed silently degrades: the same product appears under several internal IDs, competitor prices attach to the wrong catalog entry, and automated repricing acts on phantom comparisons. SKU alignment is the component that prevents identity fragmentation, and it can only do its job if the records reaching it are already clean.

Three upstream contracts are non-negotiable. First, ingestion must deliver immutable, source-tagged payloads — covered in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — so that every match decision can be traced back to a URL and scrape timestamp. Second, normalization must have stripped formatting artifacts, expanded units, and reconciled currency before scoring; a title still carrying `&amp;` entities or mixed-locale decimal separators will inflate edit distance and poison thresholds. Third, the matcher must be treated as a **stateless transformation layer** with an explicit input/output contract, decoupled from scraping, HTML parsing, and price normalization. It consumes normalized records and emits ranked candidates with confidence scores; downstream systems read those asynchronously via a message queue or batched endpoint. Isolation guarantees that a matcher latency spike never blocks ingestion and that the scoring core can scale independently during peak competitor-update cycles.

The minimal input contract for a record entering the matcher:

```python
from pydantic import BaseModel, Field
from typing import Optional

class NormalizedListing(BaseModel):
    source_platform: str          # e.g. "amazon", "shopify_x"
    raw_sku: str                  # vendor SKU as scraped
    title: str                    # normalized title (lowercased, unit-expanded)
    brand: Optional[str] = None
    gtin: Optional[str] = None    # GTIN/UPC/EAN if present, already validated
    mpn: Optional[str] = None     # manufacturer part number
    attributes: dict = Field(default_factory=dict)  # color, capacity, pack size
    scrape_timestamp: str         # ISO-8601, for audit lineage
```

Validating against this schema before the matching engine runs ensures malformed titles, missing attributes, or encoding artifacts never cascade into the algorithmic core. Anything that fails validation goes to a dead-letter queue rather than into the scorer.

## Algorithm or Architecture Detail

Fuzzy matching for e-commerce requires a hybrid approach. Exact string equality fails against variations like `Apple iPhone 15 Pro 256GB Space Black` versus `iPhone 15 Pro (256 GB, Space Black)`. Character-level metrics catch minor deviations; token-based metrics handle structural reordering and synonym substitution. Neither alone is sufficient, so production matchers combine several and reconcile their scores.

The architecture is a cascade, not a single function. Exact identifier matching runs first and short-circuits everything else when a validated GTIN or MPN is present. Only when standardized identifiers are absent, malformed, or deliberately obfuscated does probabilistic scoring engage. The scoring layer itself blends three complementary signals:

- **Character edit distance** for typos and minor punctuation drift. The baseline implementation — dynamic-programming edit distance with early-exit pruning — is detailed in [Implementing Levenshtein Distance for Product Matching](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/implementing-levenshtein-distance-for-product-matching/).
- **Jaro-Winkler** for short identifiers and prefix-weighted similarity, where shared leading characters (brand prefixes, model stems) matter more than tail edits.
- **Token-set / TF-IDF cosine** for reordered attributes and synonym substitution, weighting rare discriminative tokens (model numbers, capacity specs, GTIN fragments) above generic stop words. Using TF-IDF for semantic product title matching keeps `case`, `cover`, and `the` from dominating the score while `a2890` or `256gb` carries real weight.

A practical scorer reconciles these into a single confidence value using `rapidfuzz` for the C-optimized string distances:

```python
from rapidfuzz import fuzz
from rapidfuzz.distance import JaroWinkler

def hybrid_score(a: NormalizedListing, b: NormalizedListing) -> float:
    """Blend character, prefix, and token signals into one [0,1] confidence.

    Deterministic identifier matches short-circuit before this is ever called;
    this function only runs on the probabilistic path.
    """
    title_token = fuzz.token_set_ratio(a.title, b.title) / 100.0   # reorder-robust
    title_char = fuzz.ratio(a.title, b.title) / 100.0              # typo-sensitive
    brand_jw = (
        JaroWinkler.similarity(a.brand or "", b.brand or "")
        if a.brand and b.brand else 0.0
    )
    # Weight token agreement highest; it survives attribute reordering.
    score = 0.55 * title_token + 0.25 * title_char + 0.20 * brand_jw
    # Hard attribute disagreement (e.g. 128GB vs 256GB) caps the score.
    if _attribute_conflict(a.attributes, b.attributes):
        score = min(score, 0.60)
    return round(score, 4)
```

The data-structure choice matters as much as the metric. Edit distance is `O(m·n)` per pair in time and `O(min(m,n))` in space with a rolling row; token-set ratio sorts and dedupes tokens before comparison, trading a small preprocessing cost for reorder robustness. The `_attribute_conflict` guard is the cheapest high-value rule in the whole stage: two listings that agree on title but disagree on a hard variant axis (capacity, color, pack size) must never auto-resolve, regardless of string similarity. Apparel benefits from different tokenization than consumer electronics, so the weights above are a starting point to be calibrated per vertical, not a universal constant.

## Candidate Generation & Compute Optimization

Blind pairwise comparison across millions of competitor and internal SKUs is computationally prohibitive — it is `O(n²)` and collapses long before catalog scale. Production pipelines restrict the search space with candidate generation (blocking) before any expensive similarity function runs. Common strategies:

- **Prefix/suffix blocking** — index on standardized prefixes (brand, manufacturer part number) or suffixes (`gb`, `ml`, `pack`), comparing only within a block.
- **MinHash + Locality-Sensitive Hashing (LSH)** — generate probabilistic signatures that bucket structurally similar titles together, reducing `O(n²)` toward near-linear time.
- **Inverted index with TF-IDF thresholds** — pre-filter candidates by requiring a minimum overlap of high-IDF tokens before invoking character-level metrics.

LSH is the workhorse at scale. It produces candidate pairs that share enough shingles to be worth scoring, and only those pairs reach `hybrid_score`:

```python
from datasketch import MinHash, MinHashLSH

def build_lsh(records: list[NormalizedListing], threshold: float = 0.5):
    lsh = MinHashLSH(threshold=threshold, num_perm=128)
    minhashes = {}
    for rec in records:
        m = MinHash(num_perm=128)
        for token in set(rec.title.split()):
            m.update(token.encode("utf8"))
        lsh.insert(rec.raw_sku, m)
        minhashes[rec.raw_sku] = m
    return lsh, minhashes

def candidate_pairs(query: NormalizedListing, lsh, minhashes):
    """Return only the SKUs that share enough shingles to be worth scoring."""
    return lsh.query(minhashes[query.raw_sku])
```

Batch scoring should use vectorized operations via `polars` or `pandas`, with `rapidfuzz.process.cdist` to compute a full block's similarity matrix in one C-level call rather than a Python loop. Memory constraints usually dictate a streaming architecture: process competitor feeds in micro-batches, materialize intermediate scores in a key-value store such as Redis, and flush resolved matches to the catalog database. The same async patterns that drive ingestion — see [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/) — apply here: the matcher is just another consumer on the broker, scaling its worker pool against queue depth.

## Configuration & Threshold Tuning

Thresholds are the single most consequential knob in the stage, and they are category-specific. High-margin electronics tolerate almost no false positives, so they demand a tight cutoff and a wide review band; commoditized consumables can relax matching to protect recall. The recall/precision trade-off is managed per category, validated against a manually labeled ground-truth sample of at least a few hundred pairs per vertical and re-checked whenever a vendor changes its title format.

| Category | Auto-accept (`≥`) | Review band | Auto-reject (`<`) | Blocking key | LSH threshold | Notes |
|---|---|---|---|---|---|---|
| Consumer electronics | 0.92 | 0.80–0.92 | 0.80 | brand + model stem | 0.6 | Capacity/color conflict hard-caps score |
| Apparel & footwear | 0.85 | 0.72–0.85 | 0.72 | brand + size token | 0.5 | Size/colorway are mandatory attribute gates |
| Grocery & consumables | 0.88 | 0.78–0.88 | 0.78 | GTIN prefix + pack size | 0.55 | Unit-price normalization required upstream |
| Home & furniture | 0.86 | 0.74–0.86 | 0.74 | brand + dimension | 0.5 | Bundle/set configuration must agree |
| Media & books | 0.95 | 0.90–0.95 | 0.90 | ISBN/EAN | 0.7 | Prefer exact identifier; fuzzy is fallback only |

Calibrate by sweeping the cutoff over the labeled set and reading the precision/recall curve rather than guessing a round number. A simple sweep that picks the lowest threshold meeting a precision floor:

```python
def calibrate_threshold(scored_pairs, labels, min_precision=0.98):
    """scored_pairs: list[float] confidences; labels: list[bool] true-match."""
    best = 1.0
    for cut in [c / 100 for c in range(70, 100)]:
        tp = sum(1 for s, y in zip(scored_pairs, labels) if s >= cut and y)
        fp = sum(1 for s, y in zip(scored_pairs, labels) if s >= cut and not y)
        precision = tp / (tp + fp) if (tp + fp) else 1.0
        if precision >= min_precision:
            best = min(best, cut)
    return best
```

Store the resolved cutoffs as versioned configuration, not inline constants. When a threshold changes, the version bump must propagate into the audit log so a later investigation can reconstruct exactly which cutoff produced a given match. Currency-sensitive verticals should also confirm that price-side normalization — [currency conversion and exchange-rate sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) and [unit-price standardization](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/) — has run before the attribute gates above are trusted.

## Failure Modes & Mitigations

Fuzzy matching fails in characteristic, repeatable ways. Each has a concrete mitigation that belongs in code, not in a runbook footnote.

- **GTIN collisions and reused identifiers.** Vendors occasionally recycle a UPC across a discontinued and a current product, or pad a short code with leading zeros inconsistently. Validate every identifier against [GS1 standards](https://www.gs1.org/standards/id-keys/gtin) — check digit and length — before trusting it as a primary key, and fall back to the probabilistic path on validation failure.
- **Attribute-blind high scores.** Two titles can score `0.96` on tokens while describing a 128 GB and a 256 GB variant. The `_attribute_conflict` cap shown earlier is the guard; never let any string metric override a hard variant disagreement.
- **DOM mutations and truncated titles.** A retailer template change can start truncating titles mid-token, silently lowering every score for that source. Monitor per-source score distributions; a sudden leftward shift signals a parser regression upstream, not a matching problem.
- **Synonym and translation drift.** `headphones` vs `over-ear` vs `casque` defeats character metrics. Maintain a curated synonym map applied during normalization and lean on token-set scoring rather than raw edit distance for these.

```python
def safe_match(query, candidate):
    if query.gtin and candidate.gtin and valid_gtin(query.gtin):
        if query.gtin == candidate.gtin:
            return {"decision": "exact", "confidence": 1.0}
    score = hybrid_score(query, candidate)
    if _attribute_conflict(query.attributes, candidate.attributes):
        return {"decision": "reject", "confidence": score, "reason": "attr_conflict"}
    return {"decision": "score", "confidence": score}
```

When confidence lands in the review band, the system must not guess. It routes to [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) for deterministic tie-breakers — vendor part-number crosswalks, historical price correlation, category-specific heuristics — or to a human-in-the-loop queue. Cross-platform identity edge cases, where the same product carries divergent category paths, are handled in concert with [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/). Machine-learning rerankers can sharpen candidate ordering, but they must stay subordinate to deterministic business rules to prevent silent drift in the competitive dataset.

## Compliance & Auditability

Price monitoring operates within legal and contractual boundaries, so every match decision must be reconstructable. The matcher writes a deterministic audit record for each resolution capturing the input strings, each component score, the applied threshold and its version, and the final decision tier. This is what defends a pricing strategy during a regulatory audit or a supplier dispute.

```python
audit_record = {
    "query_sku": query.raw_sku,
    "candidate_sku": candidate.raw_sku,
    "source_platform": query.source_platform,
    "component_scores": {"token": 0.94, "char": 0.88, "brand_jw": 0.97},
    "confidence": 0.93,
    "threshold_version": "electronics-v7",
    "threshold_applied": 0.92,
    "decision": "auto_accept",
    "scrape_timestamp": query.scrape_timestamp,
}
```

Identifier validation precedes scoring, and fuzzy algorithms engage only when standardized identifiers are absent or malformed. Scraping compliance — respecting `robots.txt`, rate limits, and data-use terms — is owned upstream in the ingestion stage, but the matcher inherits the obligation to preserve lineage: logs redact or hash any PII, and threshold configurations are version-controlled so a given match is reproducible across pricing-model iterations. Retain audit records for the full audit period defined by your jurisdiction, and tag every resolved price with the source URL, scrape timestamp, and threshold version that produced it.

## Deployment Checklist

- [ ] Enforce the `NormalizedListing` schema (Pydantic or JSON Schema) on all inbound records; route failures to a dead-letter queue.
- [ ] Validate every GTIN/UPC/EAN against GS1 check-digit rules before treating it as a primary key.
- [ ] Run exact-identifier matching first; engage probabilistic scoring only on the fallback path.
- [ ] Set category-specific auto-accept, review-band, and auto-reject thresholds, each calibrated against a labeled ground-truth sample.
- [ ] Apply blocking or LSH so no comparison reaches `O(n²)`; verify candidate-pair counts stay within the compute budget.
- [ ] Enforce hard attribute gates (capacity, color, pack size) that cap string-similarity scores.
- [ ] Emit a versioned audit record — component scores, threshold version, decision — for every resolution.
- [ ] Monitor per-source score distributions to catch DOM-mutation regressions; alert on sudden shifts.
- [ ] Guarantee idempotency: identical inputs must yield identical match outputs and never duplicate catalog entries.
- [ ] Route review-band confidences to fallback routing or human review — never auto-resolve ambiguous pairs.

Fuzzy matching for SKU alignment is a balancing act between computational efficiency, matching precision, and operational compliance. By isolating the scoring core, enforcing strict data contracts, blocking the search space, and routing outputs through deterministic resolution layers, retail tech teams keep high-fidelity competitive price feeds accurate at scale.

## Related

- [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) — the parent guide that frames how matched records become a comparable price feed.
- [Implementing Levenshtein Distance for Product Matching](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/implementing-levenshtein-distance-for-product-matching/) — the character-level edit-distance baseline this stage builds on.
- [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) — the canonical entity model that consumes resolved match candidates.
- [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) — deterministic tie-breakers for review-band confidences.
- [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) — reconciles divergent category paths for the same physical product.
- [TF-IDF vs. Transformer Embeddings for SKU Matching](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/tf-idf-vs-transformer-embeddings-for-sku-matching/) — when sparse lexical scoring beats dense semantic embeddings for title matching, and how to combine them.
