---
pageTitle: Unified Product Catalog Schema
description: Design a versioned, stage-isolated product catalog schema for price monitoring — canonical fields, idempotent contracts, entity resolution, and audit-ready data lineage.
---
# Building a Unified Product Catalog Schema

In competitive price monitoring and intelligence workflows, the unified product catalog is the deterministic backbone for margin analysis, dynamic repricing, and market positioning. This guide is for e-commerce analysts, pricing strategists, and Python scraping developers who need a schema that survives volatile competitor feeds without corrupting price baselines. It sits inside the broader [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) practice, which mandates that ingestion, normalization, resolution, and enrichment run as decoupled, observable stages rather than monolithic transformation scripts. Two adjacent components feed directly into the schema design here: category alignment from [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) and the candidate-pairing logic from [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/).

## Problem Framing & Prerequisites

Without a strictly contracted catalog schema, price monitoring degrades in predictable ways: duplicate scrapes inflate the count of "competitors" for a SKU, currency drift makes a EUR list price look like a USD undercut, and a single DOM change silently nulls a price column that downstream repricing reads as zero. The schema is the contract that prevents each of these from propagating.

This component assumes three upstream stages already exist. First, a raw acquisition layer — covered in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — that lands untouched payloads. Second, a normalization stage from [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) that strips tax and shipping, resolves promotions, and coerces units. Third, identifier validation: GTINs, UPCs, and EANs checked against [GS1 standards](https://www.gs1.org/standards/id-keys/gtin) before they are ever trusted as match keys.

The schema consumes the output of those stages and exposes exactly one stable surface — the resolved layer — to pricing engines. The input contract for the normalization-to-resolution boundary is a flat record with these canonical fields:

```python
from pydantic import BaseModel, field_validator
from datetime import datetime
from decimal import Decimal

class NormalizedRecord(BaseModel):
    source_platform: str          # e.g. "amazon_de", "shopify_acme"
    raw_sku: str                  # vendor identifier, unmodified
    gtin: str | None              # validated GTIN-13/14, else None
    mpn: str | None               # manufacturer part number
    brand: str
    title: str
    category_path: str            # canonical path, not source path
    list_price: Decimal | None
    sale_price: Decimal | None
    currency: str                 # ISO 4217, already base-converted upstream
    availability: str             # enum: in_stock|out_of_stock|preorder
    scrape_timestamp: datetime
    source_url: str

    @field_validator("currency")
    @classmethod
    def _iso_4217(cls, v: str) -> str:
        if len(v) != 3 or not v.isalpha():
            raise ValueError(f"non-ISO currency: {v!r}")
        return v.upper()
```

Any record that fails this contract is routed to a dead-letter queue, never silently dropped. That single rule is what keeps the resolved layer query-stable.

<svg viewBox="0 0 900 392" role="img" aria-labelledby="iso-t iso-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="iso-t">Stage-isolated catalog schema with validation gates feeding a dead-letter queue</title>
  <desc id="iso-d">Four persisted stages run left to right — raw ingestion of untouched payloads, normalization to the NormalizedRecord shape, resolution to a canonical product_id, and enrichment with attributes and embeddings. A validation gate guards each boundary and routes any rejected record down into a shared dead-letter queue rather than dropping it. Only the resolved layer is exposed upward to the pricing engine; raw, normalized and enriched layers stay internal.</desc>
  <defs>
    <marker id="iso-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
    <marker id="iso-arr-r" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/>
    </marker>
    <marker id="iso-arr-p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-primary)"/>
    </marker>
  </defs>
  <!-- pricing engine (exposed consumer) -->
  <rect x="440" y="16" width="220" height="50" rx="10" fill="var(--c-surface)" stroke="var(--c-primary)" stroke-width="1.5"/>
  <text x="550" y="38" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">Pricing engine</text>
  <text x="550" y="55" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">repricing · margin · BI dashboards</text>
  <g fill="none" stroke="var(--c-primary)" stroke-width="2">
    <line x1="550" y1="120" x2="550" y2="70" marker-end="url(#iso-arr-p)"/>
  </g>
  <text x="566" y="98" text-anchor="start" font-size="11" fill="var(--c-primary)">only the resolved layer is exposed</text>
  <!-- flow between stages + validation gates -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="200" y1="158" x2="240" y2="158" marker-end="url(#iso-arr)"/>
    <line x1="420" y1="158" x2="460" y2="158" marker-end="url(#iso-arr)"/>
    <line x1="640" y1="158" x2="680" y2="158" marker-end="url(#iso-arr)"/>
  </g>
  <!-- stages -->
  <!-- 1 Raw -->
  <rect x="20" y="120" width="180" height="76" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
  <rect x="20" y="120" width="180" height="30" rx="10" fill="var(--c-primary)"/>
  <rect x="20" y="136" width="180" height="14" fill="var(--c-primary)"/>
  <rect x="20" y="120" width="6" height="30" fill="var(--c-accent-indigo)"/>
  <text x="110" y="140" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">1 · Raw ingestion</text>
  <text x="110" y="170" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">untouched payloads</text>
  <text x="110" y="186" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">forensic traceability</text>
  <!-- 2 Normalized -->
  <rect x="240" y="120" width="180" height="76" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
  <rect x="240" y="120" width="180" height="30" rx="10" fill="var(--c-primary)"/>
  <rect x="240" y="136" width="180" height="14" fill="var(--c-primary)"/>
  <rect x="240" y="120" width="6" height="30" fill="var(--c-accent-teal)"/>
  <text x="330" y="140" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">2 · Normalization</text>
  <text x="330" y="170" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">NormalizedRecord shape</text>
  <text x="330" y="186" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">idempotent upsert</text>
  <!-- 3 Resolved (exposed) -->
  <rect x="460" y="120" width="180" height="76" rx="10" fill="var(--c-surface-2)" stroke="var(--c-primary)" stroke-width="1.5"/>
  <rect x="460" y="120" width="180" height="30" rx="10" fill="var(--c-primary)"/>
  <rect x="460" y="136" width="180" height="14" fill="var(--c-primary)"/>
  <rect x="460" y="120" width="6" height="30" fill="var(--c-accent-amber)"/>
  <text x="550" y="140" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">3 · Resolution</text>
  <text x="550" y="170" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">canonical product_id</text>
  <text x="550" y="186" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">tier + confidence</text>
  <!-- 4 Enriched -->
  <rect x="680" y="120" width="180" height="76" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
  <rect x="680" y="120" width="180" height="30" rx="10" fill="var(--c-primary)"/>
  <rect x="680" y="136" width="180" height="14" fill="var(--c-primary)"/>
  <rect x="680" y="120" width="6" height="30" fill="var(--c-accent-rose)"/>
  <text x="770" y="140" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">4 · Enrichment</text>
  <text x="770" y="170" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">attributes · embeddings</text>
  <text x="770" y="186" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">ML candidate ranking</text>
  <!-- validation gates on each boundary -->
  <g>
    <path d="M220 145 L233 158 L220 171 L207 158 Z" fill="var(--c-surface)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <path d="M440 145 L453 158 L440 171 L427 158 Z" fill="var(--c-surface)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <path d="M660 145 L673 158 L660 171 L647 158 Z" fill="var(--c-surface)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
  </g>
  <text x="220" y="115" text-anchor="middle" font-size="10" fill="var(--c-ink-muted)">validate</text>
  <text x="440" y="115" text-anchor="middle" font-size="10" fill="var(--c-ink-muted)">validate</text>
  <text x="660" y="115" text-anchor="middle" font-size="10" fill="var(--c-ink-muted)">validate</text>
  <!-- reject paths to DLQ -->
  <g fill="none" stroke="var(--c-accent-rose)" stroke-width="1.75" stroke-dasharray="5 4">
    <line x1="220" y1="171" x2="220" y2="296" marker-end="url(#iso-arr-r)"/>
    <line x1="440" y1="171" x2="440" y2="296" marker-end="url(#iso-arr-r)"/>
    <line x1="660" y1="171" x2="660" y2="296" marker-end="url(#iso-arr-r)"/>
  </g>
  <text x="455" y="250" text-anchor="start" font-size="11" fill="var(--c-accent-rose-ink)">reject</text>
  <!-- dead-letter queue -->
  <rect x="20" y="298" width="840" height="46" rx="9" fill="var(--c-surface)" stroke="var(--c-accent-rose)" stroke-width="1.5" stroke-dasharray="6 4"/>
  <text x="440" y="326" text-anchor="middle" font-size="12" fill="var(--c-ink)">Dead-letter queue — schema-rejected records, replayable, never silently dropped</text>
  <text x="440" y="376" text-anchor="middle" font-size="11" fill="var(--c-ink-muted)">Each boundary persists to an isolated table and is guarded by its own contract — corruption never crosses a stage.</text>
</svg>

## Schema Architecture & Data Contracts

A production catalog schema enforces rigid boundaries between three persisted states: raw, normalized, and resolved. Each state writes to isolated tables or partitions, and each boundary is guarded by schema validation. The raw layer captures platform-specific payloads (HTML, JSON, CSV) without mutation, preserving forensic traceability for compliance audits. The normalized layer holds the `NormalizedRecord` shape above. The resolved layer collapses many normalized rows into one canonical product entity with a stable internal `product_id`.

Idempotency is the load-bearing property. A composite natural key prevents duplicate scrapes, partial network drops, and retry storms from ever corrupting canonical state:

```python
import hashlib

def ingestion_key(rec: NormalizedRecord) -> str:
    """Deterministic key: identical scrapes collapse to one row."""
    scrape_date = rec.scrape_timestamp.date().isoformat()
    parts = (rec.source_platform, rec.raw_sku, scrape_date)
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()
```

Writing to the normalized layer is an upsert keyed on `ingestion_key`, so re-running a scrape window is a no-op rather than a duplication event. The resolved layer then maps each `(source_platform, raw_sku)` to a canonical entity. SKU alignment is the most frequent point of failure here — vendor prefixes, case variation, whitespace, and platform suffixes all break naive equality — so resolution runs in tiers: validated identifiers first, deterministic exact match second, and only then the probabilistic stage. For the character-level scoring inside that probabilistic tier, [Implementing Levenshtein Distance for Product Matching](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/implementing-levenshtein-distance-for-product-matching/) gives the optimized edit-distance baseline.

```python
def resolve_tier(rec: NormalizedRecord, index) -> tuple[str, str]:
    """Return (product_id, resolution_tier) — never raises on a miss."""
    if rec.gtin and (hit := index.by_gtin(rec.gtin)):
        return hit, "gtin"
    if rec.mpn and rec.brand and (hit := index.by_mpn(rec.brand, rec.mpn)):
        return hit, "mpn"
    if hit := index.exact(rec.source_platform, rec.raw_sku):
        return hit, "exact_sku"
    return index.allocate_provisional(rec), "provisional"
```

A `provisional` entity is real but flagged: it can hold prices, but the audit tier travels with every downstream read so a pricing engine knows not to trust it blindly. The trade-off is increased storage and an extra join, both non-negotiable for defensible pricing audit trails.

## Candidate Generation & Compute Optimization

The probabilistic tier cannot run pairwise across millions of competitor and internal SKUs — that is $O(n^2)$ and infeasible. Production resolution restricts the search space with blocking before any expensive similarity function executes. The catalog schema should carry a precomputed blocking key column so candidate generation is a cheap equi-join rather than a scan:

```python
import re

_TOKEN = re.compile(r"[a-z0-9]+")

def blocking_key(rec: NormalizedRecord) -> str:
    """Coarse bucket: brand + first high-signal token + price band."""
    brand = rec.brand.lower().strip()
    title_tokens = _TOKEN.findall(rec.title.lower())
    anchor = next((t for t in title_tokens if len(t) >= 4), "")
    price = rec.sale_price or rec.list_price or Decimal(0)
    band = int(price // 50)  # 50-unit price bands
    return f"{brand}:{anchor}:{band}"
```

Records only compare within a shared blocking key, which collapses the comparison count by orders of magnitude. For high-cardinality categories where brand alone over-partitions, layer in MinHash plus Locality-Sensitive Hashing (LSH) on character n-grams of the title so structurally similar names land in the same bucket without an exact token overlap. Inside each bucket, score with vectorized operations — `polars` or `pandas` for batch column math, and `rapidfuzz` for C-optimized string distance — and stream competitor feeds in micro-batches so intermediate similarity matrices never have to fit in memory at once. The deeper treatment of blocking, LSH bucketing, and recall/precision tuning lives in [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/); the schema's only job is to persist the blocking key and the resulting confidence score.

## Configuration & Threshold Tuning

Resolution thresholds are category-specific. High-margin electronics tolerate almost no false merges, because a single bad merge corrupts a competitor baseline and triggers an erroneous reprice; commoditized consumables can run looser to maximize match coverage. Calibrate every cutoff against a manually labelled ground-truth sample per category, and version the values so a backtest can reproduce any historical pricing decision.

| Parameter | Electronics | Apparel | Consumables | Notes |
| --- | --- | --- | --- | --- |
| `auto_merge_threshold` | 0.95 | 0.90 | 0.85 | Similarity at/above this auto-resolves |
| `review_band_low` | 0.80 | 0.75 | 0.70 | Below this → no match, allocate provisional |
| `review_band_high` | 0.95 | 0.90 | 0.85 | Band between low/high → human queue |
| `price_band_width` | 50 | 25 | 10 | Blocking band size in base currency |
| `gtin_required_for_auto` | true | false | false | Block auto-merge without a valid GTIN |
| `provisional_ttl_days` | 7 | 14 | 30 | Auto-expire stale unresolved entities |

The review band is the safety valve: any match scoring between `review_band_low` and `review_band_high` is parked in a human-in-the-loop queue rather than auto-merged. Tighten `auto_merge_threshold` whenever the false-merge rate in audit logs climbs, and relax it only after the ground-truth sample confirms recall is the binding constraint, not precision.

```python
def route_match(score: float, has_gtin: bool, cfg: dict) -> str:
    if has_gtin and score >= cfg["auto_merge_threshold"]:
        return "auto_merge"
    if cfg["review_band_low"] <= score <= cfg["review_band_high"]:
        return "human_review"
    if score < cfg["review_band_low"]:
        return "provisional"
    return "auto_merge" if not cfg["gtin_required_for_auto"] else "human_review"
```

## Failure Modes & Mitigations

Four failure modes recur in production catalog schemas, each with a concrete mitigation baked into the data contract.

**GTIN collisions.** Vendors reuse or mistype GTINs, so two genuinely different products can claim the same key. Mitigation: treat the GTIN index as many-to-one with a guard — if a GTIN already maps to an entity whose brand disagrees, demote the match to the probabilistic tier instead of trusting the identifier.

```python
def safe_gtin_lookup(rec, index):
    hit = index.by_gtin(rec.gtin)
    if hit and index.brand_of(hit).lower() != rec.brand.lower():
        return None  # collision: fall through to fuzzy resolution
    return hit
```

**Currency drift.** A competitor switches a storefront from one currency to another mid-feed and prices appear to crash. Mitigation: the schema rejects any record whose `currency` was not base-converted upstream, and flags resolved entities where consecutive scrapes change currency. Base conversion itself belongs in [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/), and landed-cost adjustments in [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/).

**DOM mutations nulling prices.** A layout change makes a selector return nothing, and a null price reads downstream as a free product. Mitigation: never persist a null price as `0`; the `Decimal | None` type forces an explicit null, and a stage-level rule routes records with a missing price-on-an-in-stock product to the dead-letter queue. Impossibly large day-over-day swings should also be caught by [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) before they reach repricing.

**Missing identifiers.** When GTINs and EANs are simply absent, resolution must degrade gracefully rather than fail. The fallback chain — MPN, then composite `brand + title + core_attributes`, then perceptual image hashing — is detailed in [How to Handle Missing UPCs in Competitor Feeds](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/how-to-handle-missing-upcs-in-competitor-feeds/). Each fallback tier writes its confidence score into the resolved row so pricing teams never run automated rules on a low-confidence resolution without an explicit approval threshold.

For price extraction itself, the schema records a deterministic hierarchy — `sale_price` → `promotional_price` → `list_price` → `msrp` — but the routing logic that selects among them lives in [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/).

## Compliance & Auditability

A unified catalog schema is only as defensible as its lineage. Every resolved price must trace back to its source URL, scrape timestamp, extraction-rule version, resolution tier, and confidence score — stored as columns, not reconstructed after the fact. This lineage is what substantiates a pricing decision in a regulatory inquiry and what protects a dynamic repricing system from accusations of algorithmic collusion.

Operationally, enforce data-quality SLAs at each boundary: schema-validation failure rate, dead-letter-queue volume, resolution-confidence distribution, and price-extraction latency, all emitted as structured logs with payload hashes for deterministic debugging. Version every threshold change so a match decision is reproducible across model iterations. Hash or redact any PII that rides along in scraped payloads. And keep the acquisition side honest: respect `robots.txt`, rate-limit politely, and do not circumvent technical access controls — the schema retains raw payloads for a defined audit window precisely so those decisions remain auditable rather than circumventing the controls that produced them. Align canonical attributes with open standards such as [Schema.org Product](https://schema.org/Product) so the audit surface stays interoperable across vendor feeds and any downstream machine-learning scorer trained on this data inherits a clean, labelled lineage.

Machine learning, when added, stays subordinate: transformer embeddings (e.g. Sentence-BERT fine-tuned on retail catalogs) rank candidates for the deterministic validator, they never replace the idempotent contract or the threshold gates above.

## Deployment Checklist

- [ ] Pydantic/JSON Schema contracts enforced on every normalized record, with a dead-letter queue on each boundary
- [ ] Composite idempotency key (`source_platform`, `raw_sku`, `scrape_date`) backing an upsert, verified against a replayed scrape window
- [ ] GTIN/UPC/EAN validation against GS1 with a collision guard before identifier-based merge
- [ ] Category-specific thresholds loaded from versioned config, calibrated against a labelled ground-truth sample
- [ ] Human-review queue wired for the `review_band` and for all `provisional` entities
- [ ] Null prices preserved as explicit nulls — never coerced to `0` — with in-stock-but-priceless records dead-lettered
- [ ] Lineage columns (source URL, timestamp, rule version, resolution tier, confidence) populated on every resolved row
- [ ] Data-quality SLAs and confidence-distribution dashboards live before the schema feeds any repricing engine

By treating the unified product catalog as a versioned, observable, strictly contracted data product, retail tech teams scale competitor intelligence without sacrificing accuracy, compliance, or pricing agility.

## Related

- [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) — the parent practice this schema plugs into.
- [How to Handle Missing UPCs in Competitor Feeds](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/how-to-handle-missing-upcs-in-competitor-feeds/) — fallback identifier chains when GTINs are absent.
- [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) — the probabilistic resolution tier and its blocking strategies.
- [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) — how canonical `category_path` values are produced.
- [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) — selecting the authoritative price among competing fields.
