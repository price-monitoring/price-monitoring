---
title: "Data Normalization & Promo Parsing Pipelines"
description: "A production runbook for turning raw, locale-specific scraped prices into a normalized, promo-resolved, analytics-ready baseline for competitive price monitoring."
slug: data-normalization-promo-parsing-pipelines
type: overview
breadcrumb: Data Normalization & Promo Parsing
datePublished: 2025-09-12
dateModified: 2026-06-27
pageTitle: Data Normalization and Promo Parsing Pipelines
---
# Data Normalization & Promo Parsing Pipelines

This guide is the reference architecture for the stage of a price monitoring system that sits between raw collection and analytics: taking the messy, locale-specific, promotion-laden output of a scraper and turning it into a clean, comparable, deterministic price baseline. It is written for the Python engineers who build these transforms and the pricing analysts who consume them — people who need landed-cost accuracy, audit trails, and reproducibility, not a generic ETL explainer. Raw collection is covered separately in the [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) guide, and identity resolution lives in [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/); this page assumes those upstream stages exist and focuses on everything that happens to a price *after* it has been extracted and matched to a known product. Start from the [price monitoring home](https://www.price-monitoring.org/) for the full system map.

Normalization is where competitive intelligence is won or lost. A price index built on un-normalized data — mixing tax-inclusive EU prices with pre-tax US listings, or treating a per-pack price as a per-unit price — is not merely noisy, it is mathematically invalid, and every downstream repricing decision — the subject of [Competitive Price Intelligence & Repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/) — inherits the error. The sections below walk the full transformation runbook: the stage topology and data-flow contract, the canonical price record and its coercion rules, the core normalization and promotional-resolution mechanics, the patterns that keep it fast at millions of records per day, the failure modes that silently corrupt indices, the compliance guardrails that keep collection defensible, and a deployment checklist for shipping it to production.

## 1. Pipeline Architecture Overview

The normalization layer is a deterministic, idempotent transform graph. It must decouple ingestion from transformation so that a parser change, an FX feed outage, or a retailer DOM mutation fails in isolation rather than corrupting the warehouse. The canonical topology is a staged sequence — raw capture → structural extraction → normalization → promotional resolution → validation → analytical storage — where each stage is an independent micro-batch or streaming consumer that communicates through immutable event payloads governed by explicit JSON Schema contracts.

<figure class="diagram">
<svg viewBox="0 0 880 290" role="img" aria-label="Normalization pipeline stage topology: raw capture flows through extraction, normalization and promotional resolution into validation gates, which route passing records to the analytical warehouse and failing records to a dead-letter queue." xmlns="http://www.w3.org/2000/svg">
<title>Normalization pipeline stage topology</title>
<desc>A left-to-right transform graph: raw capture, structural extraction, normalization, and promotional resolution feed a validation gate; passing records reach the analytical warehouse while failing records are routed to a dead-letter queue.</desc>
<defs>
<marker id="pipe-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="20" y="60" width="120" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="80" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Raw capture</text>
<text x="80" y="118" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">HTML · JSON-LD</text>
<rect x="160" y="60" width="120" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="220" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Extraction</text>
<text x="220" y="118" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">typed fields</text>
<rect x="300" y="60" width="120" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="360" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Normalize</text>
<text x="360" y="118" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">FX · UOM · tax</text>
<rect x="440" y="60" width="120" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="500" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Promo</text>
<text x="500" y="118" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">resolution</text>
<polygon points="640,52 700,102 640,152 580,102" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></polygon>
<text x="640" y="99" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Validate</text>
<text x="640" y="116" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">gates</text>
<rect x="740" y="60" width="120" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="800" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Warehouse</text>
<text x="800" y="118" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">analytics-ready</text>
<rect x="565" y="210" width="150" height="60" rx="10" fill="#d97706" fill-opacity="0.08" stroke="#d97706" stroke-width="1.6"></rect>
<text x="640" y="237" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Dead-letter</text>
<text x="640" y="256" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity="0.8">queue · replay</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="140" y1="102" x2="156" y2="102" marker-end="url(#pipe-arrow)"></line>
<line x1="280" y1="102" x2="296" y2="102" marker-end="url(#pipe-arrow)"></line>
<line x1="420" y1="102" x2="436" y2="102" marker-end="url(#pipe-arrow)"></line>
<line x1="560" y1="102" x2="576" y2="102" marker-end="url(#pipe-arrow)"></line>
<line x1="700" y1="102" x2="736" y2="102" marker-end="url(#pipe-arrow)"></line>
<line x1="640" y1="152" x2="640" y2="206" marker-end="url(#pipe-arrow)"></line>
</g>
<text x="718" y="94" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">pass</text>
<text x="656" y="183" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">fail</text>
</g>
</svg>
<figcaption>The staged transform graph. Each stage is an independent, replayable consumer; the validation gate routes rejects to a dead-letter queue instead of corrupting the warehouse.</figcaption>
</figure>

**Stage responsibilities.** The *structural extraction* stage pulls typed fields out of the raw payload (price string, currency hint, UOM text, strikethrough markers) and attaches provenance. *Normalization* aligns currency, tax treatment, shipping, and unit-of-measure to a single reporting basis. *Promotional resolution* computes the effective price after the retailer's discount logic, covered in depth by [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/). *Validation* applies schema and statistical gates before anything reaches the warehouse, with rejects routed to a dead-letter queue for replay. Each stage is replayable from the immutable raw layer, so a fixed transform can be re-run over history without re-scraping.

**The data-flow contract.** Stages do not share mutable state; they pass versioned event payloads. Every payload carries the join keys that bind a price to a known product — a normalized SKU, a GTIN/UPC, or a canonical URL hash — so that downstream aggregation never fragments. The contract pins, at minimum: the schema version, the transform code version, the source URL hash, the extraction timestamp, and the reporting currency. Because the contract is explicit, a consumer can reject a payload it does not understand instead of silently mis-parsing it. The async mechanics that move these payloads between stages — broker choice, backpressure, idempotent consumers — are detailed in [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/).

```python
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal

SCHEMA_VERSION = "price.normalized.v3"

@dataclass(frozen=True)
class StageEnvelope:
    """Immutable payload passed between pipeline stages."""
    schema_version: str          # e.g. "price.normalized.v3"
    transform_version: str       # git SHA of the transform that produced this
    source_url_hash: str         # sha256 of the canonical source URL
    captured_at: datetime        # extraction timestamp (UTC)
    reporting_currency: str      # ISO 4217 target, e.g. "USD"
    payload: dict = field(default_factory=dict)

    def __post_init__(self):
        if self.captured_at.tzinfo is None:
            raise ValueError("captured_at must be timezone-aware (UTC)")
        if self.schema_version != SCHEMA_VERSION:
            raise ValueError(f"unknown schema {self.schema_version!r}")
```

<figure class="diagram">
<svg viewBox="0 0 880 320" role="img" aria-label="Replay from the immutable raw layer: every stage appends versioned event payloads to an immutable raw layer, and a fixed transform can be replayed from that layer back into the normalization stage without re-scraping." xmlns="http://www.w3.org/2000/svg">
<title>The data-flow contract and replay from the immutable raw layer</title>
<desc>Five stages — capture, extract, normalize, promo, validate — pass versioned event envelopes left to right. Capture appends raw payloads down into an immutable raw layer, and a replay arrow runs a corrected transform from that layer back up into normalization. The envelope pins schema version, transform version, source URL hash, capture timestamp, and reporting currency.</desc>
<defs>
<marker id="replay-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="24" y="64" width="150" height="58" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="99" y="98" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Capture</text>
<rect x="194" y="64" width="150" height="58" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="269" y="98" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Extract</text>
<rect x="364" y="64" width="150" height="58" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="439" y="98" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Normalize</text>
<rect x="534" y="64" width="150" height="58" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="609" y="98" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Promo</text>
<rect x="704" y="64" width="150" height="58" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="779" y="98" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Validate</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="174" y1="93" x2="190" y2="93" marker-end="url(#replay-arrow)"></line>
<line x1="344" y1="93" x2="360" y2="93" marker-end="url(#replay-arrow)"></line>
<line x1="514" y1="93" x2="530" y2="93" marker-end="url(#replay-arrow)"></line>
<line x1="684" y1="93" x2="700" y2="93" marker-end="url(#replay-arrow)"></line>
</g>
<rect x="24" y="200" width="830" height="56" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.6"></rect>
<text x="439" y="227" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Immutable raw layer</text>
<text x="439" y="245" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">original payload · source URL hash · HTTP status · render version</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="99" y1="122" x2="99" y2="196" marker-end="url(#replay-arrow)"></line>
<line x1="439" y1="200" x2="439" y2="126" marker-end="url(#replay-arrow)"></line>
</g>
<text x="111" y="166" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">append</text>
<text x="451" y="166" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">replay</text>
<rect x="140" y="276" width="600" height="32" rx="7" fill="none" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.3" stroke-dasharray="5 4"></rect>
<text x="440" y="296" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.85">envelope: schema_version · transform_version · source_url_hash · captured_at · reporting_currency</text>
</g>
</svg>
<figcaption>Stages share no mutable state — they pass versioned envelopes. Capture appends to the immutable raw layer, so a corrected transform can be replayed over history without re-scraping.</figcaption>
</figure>

## 2. Canonical Data Modeling

Before any price can be compared, every retailer's idiosyncratic representation must converge on one internal record. The canonical price record separates immutable identity (what the product *is*) from volatile commercial state (what it *costs right now*). This mirrors the schema discipline in [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/), but the normalization record adds the monetary, tax, and provenance fields that pricing analytics depend on.

**Core fields and types.** A normalized price record carries identity keys (`gtin`, `mpn`, `canonical_sku`), monetary fields stored as fixed-point decimals (`base_price`, `effective_price`, `unit_price`), the currency and tax basis (`currency`, `tax_inclusive`, `tax_rate`), the unit-of-measure triple (`uom_quantity`, `uom_unit`, `uom_canonical`), availability, and a provenance block. Every monetary value is a `Decimal` — never a float — and is paired with its currency; a bare number is meaningless.

**Type coercion rules.** Raw extraction yields strings: `"€1.299,00"`, `"$19.99"`, `"1,299 руб."`. Coercion must be locale-aware and deterministic. The rule set strips currency symbols, resolves the thousands/decimal separator convention from the source locale (never by guessing), and parses into a `Decimal` quantized to the currency's minor-unit precision per [ISO 4217](https://www.iso.org/iso-4217-currency-codes.html). Failed coercions are *errors*, not silent zeros — a price that will not parse is routed to the dead-letter queue, never defaulted.

```python
from decimal import Decimal, InvalidOperation
import re

# Decimal/thousands separator conventions keyed by source locale.
SEPARATORS = {
    "en-US": (",", "."),   # 1,299.00
    "de-DE": (".", ","),   # 1.299,00
    "fr-FR": (" ", ","),   # 1 299,00
}

def coerce_price(raw: str, locale: str) -> Decimal:
    thousands, decimal = SEPARATORS[locale]
    cleaned = re.sub(r"[^\d.,\s]", "", raw).strip()      # drop currency symbols
    cleaned = cleaned.replace(thousands, "").replace(decimal, ".")
    try:
        return Decimal(cleaned)
    except InvalidOperation as exc:
        raise ValueError(f"unparseable price {raw!r} for {locale}") from exc
```

**Variant flattening.** A single listing URL often exposes a matrix of variants (size, colour, pack count, subscription tier), each with its own price. The record model must flatten this matrix into one row per priced variant, with a stable `variant_key`, so that a 3-pack is never compared against a single unit of the same parent SKU. Pack-count is the most dangerous axis: it feeds directly into unit-pricing, covered by [Standardizing Unit Pricing Across Marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/).

**Identifier governance.** GTIN/UPC/EAN are the strongest cross-retailer join keys, but they are also frequently absent, mistyped, or recycled. Governance rules: validate the GTIN check digit on ingest, normalize to GTIN-14 internally, and never trust a GTIN as unique without corroborating brand + MPN. When the identifier is missing entirely, fall back to the matching strategies in [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) rather than minting a synthetic key that will collide later.

| Field | Type | Coercion / governance rule |
| --- | --- | --- |
| `gtin` | string(14) | Validate check digit; normalize to GTIN-14; null if invalid |
| `base_price` | Decimal | Quantize to ISO 4217 minor unit; never float |
| `currency` | string(3) | ISO 4217 uppercase; reject unknown codes |
| `tax_inclusive` | bool | Resolved from source locale + retailer policy, not guessed |
| `uom_canonical` | Decimal | Price per canonical unit (e.g. per litre, per 100 g) |
| `variant_key` | string | Stable hash of normalized variant attributes |
| `captured_at` | datetime | Timezone-aware UTC; required for FX and validity windows |

## 3. Core Processing Mechanics: Normalization & Promotional Resolution

Normalization and promotional resolution are the two transforms that define this domain. Normalization makes prices *comparable*; promotional resolution makes them *true*.

### 3.1 Currency & exchange alignment

Multi-market feeds must anchor every price to a single reporting currency using deterministic, versioned exchange rates. The pipeline never converts with a live spot call inside the transform — that would make a re-run non-reproducible. Instead it snapshots daily or intraday mid-market rates from an audited source, stores the snapshot keyed by date, and joins each price to the rate that was in effect at its `captured_at`. This makes period-over-period margin analysis valid: a converted price from last March reflects last March's FX, not today's. The full rate-sourcing, fallback, and rounding logic lives in [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/), and a worked end-to-end conversion is in [Converting Multi-Currency Prices to a Base Currency](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/converting-multi-currency-prices-to-base-currency/). All arithmetic uses `Decimal` with explicit rounding (`ROUND_HALF_UP`) to avoid floating-point drift accumulating across millions of conversions.

### 3.2 Tax & shipping normalization

A displayed price is not a landed cost. The pipeline must determine whether the figure is inclusive or exclusive of VAT/GST/sales tax and normalize to one consistent basis — typically pre-tax for B2B comparison, post-tax for B2C — then layer shipping. Shipping normalization distinguishes free-threshold promotions, flat-rate logistics, and dynamic carrier quotes, and records the *eligibility condition* rather than a single number. Schema patterns for tax-inclusive flags, shipping eligibility matrices, and regional surcharge maps are specified in [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/). Jurisdictional routing — mapping a checkout address to an origin- or destination-based tax zone — is what keeps cross-border competitor prices from showing phantom margin gaps.

```python
from decimal import Decimal, ROUND_HALF_UP

def to_pretax(price: Decimal, tax_inclusive: bool, tax_rate: Decimal) -> Decimal:
    """Normalize any displayed price to a pre-tax basis."""
    if not tax_inclusive:
        return price
    pretax = price / (Decimal(1) + tax_rate)
    return pretax.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

# A €119.00 VAT-inclusive price at 19% normalizes to €100.00 pre-tax.
assert to_pretax(Decimal("119.00"), True, Decimal("0.19")) == Decimal("100.00")
```

### 3.3 Unit-of-measure standardization

Comparability collapses without a common unit. A 750 ml bottle at $12 and a 1 L bottle at $15 are only comparable once both express price-per-litre. The UOM transform parses the quantity and unit from often-unreliable text (`"6 x 330ml"`, `"Pack of 12"`, `"500g"`), converts to a canonical SI unit, and computes `uom_canonical`. This is also a primary outlier source — a misread pack count produces a price that is off by an integer factor — which is why unit pricing and outlier detection are tightly coupled.

### 3.4 Promotional resolution

Promotional parsing is the highest-failure-surface transform in the entire system. Retailers stack percentage markdowns, fixed-amount coupons, tiered volume breaks, BOGO triggers, and cart-value thresholds, and they rarely expose these in structured payloads — they surface as DOM overlays, session cookies, or checkout-state math. The resolution engine extracts the visible signals (strikethrough nodes, `data-promo` attributes, banner text), classifies each promotion, and runs a deterministic precedence engine to compute the single effective price when discounts stack or conflict. The conditional-logic, validity-window, and user-tier methodology is detailed in [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/), and the specific case of multi-item offers is in [Handling BOGO & Bundle Pricing in Scraped Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/handling-bogo-and-bundle-pricing-in-scraped-data/). The cardinal rule: a *conditional* discount (activates only after adding complementary items, or only for members) is never folded into the baseline — it is flagged as conditional so it cannot pollute the headline index.

```python
from decimal import Decimal

def effective_price(base: Decimal, promos: list[dict]) -> tuple[Decimal, str]:
    """Resolve stacked promotions deterministically by precedence.

    Returns the effective unconditional price and the winning promo id.
    Conditional offers (require_addon / member_only) are excluded here.
    """
    PRECEDENCE = ("clearance", "coupon", "percentage", "threshold")
    unconditional = [p for p in promos
                     if not p.get("require_addon") and not p.get("member_only")]
    best, winner = base, "none"
    for kind in PRECEDENCE:
        for p in (x for x in unconditional if x["kind"] == kind):
            candidate = base - p["amount"] if p["mode"] == "fixed" \
                else base * (Decimal(1) - p["rate"])
            if candidate < best:
                best, winner = candidate, p["id"]
    return max(best, Decimal("0.00")), winner
```

<figure class="diagram">
<svg viewBox="0 0 900 540" role="img" aria-label="Promotional precedence resolution: a base price is classified, conditional offers are flagged and excluded from the baseline, and unconditional offers run through a precedence ladder — clearance, coupon, percentage, threshold — to yield a single effective price." xmlns="http://www.w3.org/2000/svg">
<title>Promotional precedence resolution</title>
<desc>The base price is classified into conditional and unconditional offers. Conditional offers (member-only, add-on, geo-fenced) are flagged and excluded from the baseline. Unconditional offers pass through a precedence ladder — clearance, coupon, percentage, threshold — and the lowest valid price becomes the effective price.</desc>
<defs>
<marker id="promo-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="360" y="44" width="180" height="46" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="450" y="72" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Base price</text>
<rect x="325" y="118" width="250" height="48" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="450" y="147" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Classify each promo signal</text>
<rect x="145" y="210" width="210" height="50" rx="9" fill="#0e9aa7" fill-opacity="0.08" stroke="#0e9aa7" stroke-width="1.6"></rect>
<text x="250" y="241" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Unconditional offers</text>
<rect x="545" y="210" width="210" height="50" rx="9" fill="#d97706" fill-opacity="0.08" stroke="#d97706" stroke-width="1.6"></rect>
<text x="650" y="234" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Conditional offers</text>
<text x="650" y="251" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">member · add-on · geo</text>
<rect x="120" y="300" width="260" height="168" rx="9" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="250" y="324" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">Precedence — lowest valid wins</text>
<rect x="140" y="336" width="220" height="28" rx="6" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.2"></rect>
<text x="250" y="355" text-anchor="middle" font-size="11.5" fill="currentColor">1 · clearance</text>
<rect x="140" y="370" width="220" height="28" rx="6" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.2"></rect>
<text x="250" y="389" text-anchor="middle" font-size="11.5" fill="currentColor">2 · coupon</text>
<rect x="140" y="404" width="220" height="28" rx="6" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.2"></rect>
<text x="250" y="423" text-anchor="middle" font-size="11.5" fill="currentColor">3 · percentage</text>
<rect x="140" y="438" width="220" height="28" rx="6" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.2"></rect>
<text x="250" y="457" text-anchor="middle" font-size="11.5" fill="currentColor">4 · threshold</text>
<rect x="535" y="300" width="230" height="80" rx="9" fill="#d97706" fill-opacity="0.08" stroke="#d97706" stroke-width="1.6"></rect>
<text x="650" y="336" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Flagged conditional</text>
<text x="650" y="358" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.85">excluded from baseline</text>
<rect x="140" y="494" width="220" height="44" rx="9" fill="#047857" fill-opacity="0.09" stroke="#047857" stroke-width="1.8"></rect>
<text x="250" y="522" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Effective price</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="450" y1="90" x2="450" y2="114" marker-end="url(#promo-arrow)"></line>
<line x1="420" y1="166" x2="270" y2="206" marker-end="url(#promo-arrow)"></line>
<line x1="480" y1="166" x2="630" y2="206" marker-end="url(#promo-arrow)"></line>
<line x1="250" y1="260" x2="250" y2="296" marker-end="url(#promo-arrow)"></line>
<line x1="650" y1="260" x2="650" y2="296" marker-end="url(#promo-arrow)"></line>
<line x1="250" y1="468" x2="250" y2="490" marker-end="url(#promo-arrow)"></line>
</g>
</g>
</svg>
<figcaption>Conditional discounts never reach the baseline. Only unconditional offers run the precedence ladder, and the lowest valid candidate becomes the single effective price.</figcaption>
</figure>

## 4. Scaling & Performance Patterns

Normalization runs over every captured price on every cycle — easily tens of millions of records per day for a broad monitoring footprint — so the transform must be cheap and embarrassingly parallel.

**Batching and micro-batches.** Process in bounded micro-batches (e.g. 5–10k records) rather than per-record round-trips. Batch the expensive lookups: load the day's FX snapshot once per batch, not once per row; resolve tax zones from an in-memory map; vectorize coercion where the locale is homogeneous. A batch is the unit of idempotency — re-running a batch must produce byte-identical output.

**Concurrency model.** The transform is CPU-light and I/O-light once reference data is cached, so it scales horizontally by partitioning on a stable key (retailer + GTIN prefix) across worker processes. Partitioning on a stable key also guarantees that all variants of one product land on the same worker, which keeps unit-price and outlier logic local. Throughput targets in the same range as the ingestion benchmarks in [Optimizing Scrapy for 10k SKUs per Hour](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/optimizing-scrapy-for-10k-skus-per-hour/) are realistic per worker.

**Memory governance.** Reference data (FX snapshot, tax tables, UOM conversion factors) is small and should be loaded once and shared, not re-fetched per batch. Stream records through the transform rather than materializing the full day in memory; back-pressure from the validation stage prevents the normalizer from outrunning the warehouse writer.

| Setting | Typical value | Tune up when… | Tune down when… |
| --- | --- | --- | --- |
| Micro-batch size | 5,000–10,000 rows | Reference-data load dominates | Latency SLA is tight / memory pressure |
| Worker concurrency | 1 × CPU cores | CPU under-utilized | Downstream writer is the bottleneck |
| FX snapshot cache TTL | 24 h (daily) / 1 h (intraday) | Volatile currencies tracked | Reproducibility over freshness |
| DLQ replay batch | 1,000 rows | Large backlog after an outage | Manual triage of each reject |

## 5. Failure Modes & Edge Cases

These are the named scenarios that silently corrupt a price index. Each has a concrete mitigation.

- **Separator inversion.** A `de-DE` price `1.299,00` parsed with `en-US` rules becomes `1.299` — a 1000× error. *Mitigation:* drive separator choice from the source locale recorded at capture, never from heuristics, and gate any conversion factor >100× through validation.
- **Pack-count drift.** `"6 x 330ml"` read as a single 330 ml unit understates unit-price 6×. *Mitigation:* require an explicit pack multiplier in UOM parsing and cross-check `uom_canonical` against the product's historical band.
- **Fake "sale" prices.** A retailer inflates the strikethrough "was" price so the "now" looks like a discount. *Mitigation:* validate the reference price against the historical average per [Filtering Fake Sale Prices Using Historical Averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/) before trusting any advertised markdown.
- **Flash sales & countdown timers.** Prices valid only in a narrow window produce stale signals if polled slowly. *Mitigation:* anchor every price to `captured_at` and tag time-boxed promotions with their validity window so analytics can exclude expired offers.
- **Geo-fenced & member-only pricing.** Regional or logged-in prices leak into a national index. *Mitigation:* tag geographic and tier constraints on the record and exclude conditional prices from the baseline.
- **FX feed outage.** The rate source is unavailable mid-cycle. *Mitigation:* fall back to the last known-good snapshot, flag affected records as `fx_stale`, and alert — never convert with a zero or a guessed rate.
- **Zero-price & encoding artifacts.** A `$0.00` or a mojibake currency symbol from a broken render. *Mitigation:* statistical gates route these to the dead-letter queue; the broader anomaly framework is [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/).
- **Schema/DOM drift.** A retailer restructures its markup and extraction silently degrades. *Mitigation:* the immutable raw layer plus per-source extraction-success metrics surface drift before it reaches the warehouse; pair with the rendering strategies in [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/).

Validation is where these are caught. Beyond schema checks (type safety, required fields, enum compliance), statistical gates flag deviations using a rolling Median Absolute Deviation (MAD) against each product's recent history, with calendar-aware whitelisting so a legitimate Black Friday drop is not rejected. Threshold tuning and false-positive suppression are covered in [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/).

## 6. Compliance & Audit Guardrails

Normalization inherits the legal posture of collection and adds its own audit obligations. The raw-capture layer is the evidentiary backbone: it preserves the original payload, the source URL hash, the HTTP status, the rendering engine version, and any anti-bot challenge flags, so that any normalized figure can be traced back to exactly what was on the page. This provenance is what lets an analyst distinguish a genuine market move from a scraping artifact or an A/B-test variant.

- **Collection boundaries.** Respect `robots.txt` (the [Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309)), honour `Cache-Control`, throttle requests, and rotate user agents within good-faith limits — the upstream detail is in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/).
- **PII handling.** Price pages frequently embed reviews and seller details containing personal data. The normalization schema must exclude PII by construction; any incidental capture is redacted before storage, and review/Q&A regions are never persisted to the priced record.
- **Audit trail.** Every transformation is logged immutably: the FX rate source and snapshot date, the tax jurisdiction mapping applied, the promo-resolution decision and winning promotion id, and the transform code version. These logs satisfy internal governance and external review, and they make a disputed price defensible.
- **Reproducibility as compliance.** Because rates and tax tables are versioned and the raw layer is immutable, any historical figure can be regenerated exactly — a stronger guarantee than "we logged it," and the foundation of an auditable price index.

## 7. Production Deployment Checklist

- [ ] FX snapshots are versioned by date and joined on `captured_at`, with a documented stale-rate fallback and alert.
- [ ] All monetary fields use `Decimal` with explicit `ROUND_HALF_UP`; no float arithmetic anywhere in the transform.
- [ ] Locale-driven separator rules are pinned per source; >100× conversion factors are gated through validation.
- [ ] Tax basis (`tax_inclusive`) and shipping eligibility are resolved from policy, not guessed, and normalized to one reporting basis.
- [ ] UOM parsing requires an explicit pack multiplier and emits `uom_canonical` for every priced variant.
- [ ] Promotional resolution flags conditional (member-only / add-on / geo-fenced) offers and excludes them from the baseline.
- [ ] Validation runs schema gates plus a rolling-MAD statistical gate with calendar-aware whitelisting; rejects go to the DLQ.
- [ ] Every stage is idempotent and replayable from the immutable raw layer; transform version is stamped on each record.
- [ ] Provenance (source URL hash, capture timestamp, render version, anti-bot flags) is persisted with each normalized record.
- [ ] Observability exposes extraction-success rate, normalization pass-through, promo-resolution confidence, and outlier-rejection rate.
- [ ] PII is excluded by schema; FX source, tax mapping, and promo decisions are written to an immutable audit log.

## Related

- [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) — versioned rate sourcing, fallback, and rounding for the currency-alignment step.
- [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) — schema for tax-inclusive flags, shipping eligibility, and jurisdictional routing.
- [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) — the precedence engine for stacked and conditional discounts.
- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — the validation gate that catches separator inversions, fake sales, and zero-price artifacts.
- [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) — the upstream identity-resolution layer that supplies the join keys this guide normalizes against.
- [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — the collection layer that produces the raw payloads entering this pipeline.
- [Competitive Price Intelligence & Repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/) — the analytics and repricing layer that consumes the normalized, comparable prices this pipeline emits.
