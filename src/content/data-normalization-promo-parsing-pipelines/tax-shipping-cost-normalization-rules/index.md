---
title: "Tax & Shipping Cost Normalization Rules"
description: "A production-grade guide to normalizing scraped tax and shipping costs into deterministic, audit-ready landed-cost components — input contracts, fixed-point tax/freight logic, threshold tuning tables, failure handling, and a deployment checklist."
slug: tax-shipping-cost-normalization-rules
type: guide
breadcrumb: Tax & Shipping Normalization
datePublished: 2025-09-24
dateModified: 2026-06-27
pageTitle: Tax and Shipping Cost Normalization Rules
---

# Tax & Shipping Cost Normalization Rules: Implementation Guide for Price Intelligence Pipelines

Raw scraped price data is fundamentally incomplete without deterministic normalization of ancillary costs. For e-commerce analysts, pricing strategists, and retail tech teams, unadjusted tax and shipping values introduce systematic bias into competitor benchmarking, margin forecasting, and dynamic pricing engines. This guide details a production-grade tax and shipping cost normalization stage, one component of the broader [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) runbook that it reports up to. It assumes its immediate upstream neighbour — the [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) stage — has already rendered every value in one base currency, and it hands off to the [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) stage that resolves discounts against the taxable base. The focus stays strictly on stage isolation, deterministic transformation logic, and enterprise-grade error handling.

<svg viewBox="0 0 900 360" role="img" aria-labelledby="ts-t ts-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="ts-t">Where tax and shipping normalization sits in the pipeline</title>
  <desc id="ts-d">Two in-memory snapshots — a jurisdiction rate table and a carrier surcharge table — feed down into the highlighted tax and shipping normalization stage. The main flow runs left to right: currency-converted payload, then the highlighted tax and shipping stage, then promotional decomposition, then landed-cost aggregation, then statistical outlier detection. Low-confidence and unparseable records branch off the tax and shipping stage to a dead-letter queue.</desc>
  <defs>
    <marker id="ts-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
    <marker id="ts-arr-i" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-indigo)"/>
    </marker>
    <marker id="ts-arr-r" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/>
    </marker>
  </defs>
  <!-- snapshot rate tables feeding the stage -->
  <g font-size="11" text-anchor="middle">
    <rect x="120" y="20" width="150" height="58" rx="10" fill="var(--c-surface-2)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <rect x="120" y="20" width="150" height="6" rx="3" fill="var(--c-accent-teal)"/>
    <text x="195" y="48" font-weight="700" fill="var(--c-ink)">Jurisdiction</text>
    <text x="195" y="64" fill="var(--c-ink-soft)">VAT / GST rate table</text>
    <rect x="290" y="20" width="150" height="58" rx="10" fill="var(--c-surface-2)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <rect x="290" y="20" width="150" height="6" rx="3" fill="var(--c-accent-teal)"/>
    <text x="365" y="48" font-weight="700" fill="var(--c-ink)">Carrier</text>
    <text x="365" y="64" fill="var(--c-ink-soft)">surcharge rate table</text>
  </g>
  <text x="455" y="50" font-size="10.5" text-anchor="start" fill="var(--c-ink-muted)">in-memory snapshots, bound per micro-batch</text>
  <g fill="none" stroke="var(--c-accent-teal)" stroke-width="1.6">
    <path d="M195 78 V120 H262 V196" marker-end="url(#ts-arr-i)"/>
    <path d="M365 78 V108 H278 V196" marker-end="url(#ts-arr-i)"/>
  </g>
  <!-- main left-to-right pipeline -->
  <g>
    <rect x="12" y="200" width="156" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="90" y="226" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">UPSTREAM</text>
    <text x="90" y="250" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">FX-converted</text>
    <text x="90" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">payload</text>
    <text x="90" y="284" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">one base currency</text>
    <rect x="192" y="200" width="156" height="92" rx="10" fill="var(--c-surface)" stroke="var(--c-accent-indigo)" stroke-width="2.5"/>
    <text x="270" y="226" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-accent-indigo-ink)">THIS GUIDE</text>
    <text x="270" y="250" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-accent-indigo-ink)">Tax &amp; shipping</text>
    <text x="270" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-accent-indigo-ink)">normalization</text>
    <text x="270" y="284" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">fixed-point, deterministic</text>
    <rect x="372" y="200" width="156" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="450" y="226" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">DOWNSTREAM</text>
    <text x="450" y="250" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Promo</text>
    <text x="450" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">decomposition</text>
    <text x="450" y="284" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">alters taxable base</text>
    <rect x="552" y="200" width="156" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="630" y="226" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">DOWNSTREAM</text>
    <text x="630" y="250" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Landed-cost</text>
    <text x="630" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">aggregation</text>
    <text x="630" y="284" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">base + tax + freight</text>
    <rect x="732" y="200" width="156" height="92" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="810" y="226" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">DOWNSTREAM</text>
    <text x="810" y="250" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Outlier</text>
    <text x="810" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">detection</text>
    <text x="810" y="284" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">anomaly flags</text>
  </g>
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="168" y1="246" x2="190" y2="246" marker-end="url(#ts-arr)"/>
    <line x1="348" y1="246" x2="370" y2="246" marker-end="url(#ts-arr)"/>
    <line x1="528" y1="246" x2="550" y2="246" marker-end="url(#ts-arr)"/>
    <line x1="708" y1="246" x2="730" y2="246" marker-end="url(#ts-arr)"/>
  </g>
  <!-- DLQ branch -->
  <path d="M270 292 V318" fill="none" stroke="var(--c-accent-rose)" stroke-width="1.6" marker-end="url(#ts-arr-r)"/>
  <rect x="180" y="320" width="180" height="32" rx="8" fill="var(--c-surface)" stroke="var(--c-accent-rose)" stroke-width="1.5" stroke-dasharray="5 4"/>
  <text x="270" y="340" text-anchor="middle" font-size="11" fill="var(--c-ink)">Dead-letter queue</text>
  <text x="370" y="312" text-anchor="start" font-size="10" fill="var(--c-ink-soft)">FAILED / low confidence</text>
  <text x="640" y="338" text-anchor="middle" font-size="11" fill="var(--c-ink-muted)">Run after currency conversion; emit one comparable landed cost downstream.</text>
</svg>

## Problem Framing & Prerequisites

Without a dedicated tax and shipping stage, a price index silently compares incomparable numbers. A tax-inclusive EU listing of `€119` (VAT baked in) and a pre-tax US listing of `$119` describe completely different economic positions for the same item, and any repricing decision that treats them as equal inherits the error. The two failure shapes are *base-line skew* — mixing tax-inclusive and tax-exclusive prices in one series — and *phantom margin*, where free-shipping thresholds or hidden freight surcharges make an item look cheaper or dearer than its true landed cost.

This stage has hard upstream prerequisites. It must run **after** currency conversion, because applying a percentage VAT rate to a foreign-denominated value produces a number in the wrong principal. It must run **before** promotional decomposition only for the base-price normalization; the actual tax application is sequenced *after* promo deduction in most jurisdictions (covered below). Its input is the converted, schema-validated payload emitted by the conversion stage. The module operates as a stateless transformer with strict schema validation: inputs are raw scraped fields containing a base price, raw tax strings, shipping descriptors, and geo-context; outputs are standardized decimal values with explicit normalization flags and confidence scores.

```python
from pydantic import BaseModel, Field
from decimal import Decimal
from typing import Optional, Literal

class RawScrapedPayload(BaseModel):
    sku: str
    base_price_raw: str            # already FX-converted to base currency upstream
    tax_raw: Optional[str] = None
    shipping_raw: Optional[str] = None
    jurisdiction_code: Optional[str] = None   # ISO 3166 region or postal zone
    currency_iso: str = "USD"

class NormalizedCostRecord(BaseModel):
    sku: str
    base_price: Decimal
    tax_amount: Decimal
    shipping_amount: Decimal
    landed_cost: Decimal
    tax_inclusive: bool
    shipping_threshold_met: bool
    normalization_status: Literal["COMPLETE", "FALLBACK", "FAILED"]
    confidence_score: float = Field(ge=0.0, le=1.0)
```

Enforcing this contract at the stage boundary guarantees that downstream consumers never receive ambiguous string representations. Any payload failing validation is routed to a dead-letter queue (DLQ) with structured error metadata, preserving throughput. Schema evolution is managed via backward-compatible field additions; breaking changes require versioned payload migration so historical replays remain reproducible.

## Algorithm & Architecture Detail

Normalization resolves two independent sub-problems — tax and freight — then aggregates them into a single landed cost. Each sub-problem is deterministic and uses fixed-point arithmetic; floating-point math is strictly prohibited because `0.1 + 0.2 != 0.3` is unacceptable in a financial principal. All monetary operations leverage `decimal.Decimal` with explicit rounding contexts aligned to [ISO 4217 currency exponents](https://www.iso.org/iso-4217-currency-codes.html).

### Tax normalization logic

Tax normalization requires resolving three variables: jurisdictional rate, tax inclusivity, and exemption status. Scraped tax fields appear as percentages, flat fees, or embedded in a total-price string.

1. **Rate resolution.** When `tax_raw` carries a percentage, apply it to the relevant base using fixed-point arithmetic. When it carries a flat amount, validate it against the expected jurisdictional range before trusting it.
2. **Inclusivity detection.** Many international retailers display tax-inclusive pricing (VAT/GST). A `tax_inclusive` flag must be derived from DOM metadata, checkout-page inspection, or regional defaults. For a tax-inclusive value `T_incl`, the exclusive base is recovered as `base = T_incl / (1 + rate)` so that inclusive and exclusive listings land on a single comparable principal. When DOM signals are absent, fall back to the statutory default for the jurisdiction.
3. **Jurisdiction mapping.** Resolve postal codes or IP-derived locations into precise tax authorities using an authoritative rate table, cross-referencing scraped values against that table to catch stale or regionally misapplied percentages. Where the resolved DOM rate and the table rate disagree beyond tolerance, prefer the table and reduce the confidence score.

### Shipping normalization logic

Shipping normalization turns unstructured delivery descriptors into deterministic cost values. Retailers employ tiered shipping, free-shipping thresholds, and cart-level subsidies that obscure true item-level logistics cost.

- **Threshold detection.** Parse shipping strings for conditional logic (e.g. `"Free shipping over $50"`). Compare the normalized base price against the parsed threshold to set `shipping_threshold_met`. When met, set `shipping_amount` to `Decimal("0.00")` and flag the record.
- **Carrier surcharge & dimensional weight.** For heavy or oversized items, scraped shipping often hides dimensional-weight calculations. When explicit surcharge data is missing, apply a conservative fallback multiplier from a historical carrier rate table, tagged with a reduced `confidence_score` so downstream pricing models can weight it.
- **Cross-border freight.** International monitoring requires that foreign shipping fees were already rendered into the reporting currency by the upstream conversion stage; this stage assumes that handoff and never re-fetches an FX rate on the hot path.

A reference transformer for the core logic:

```python
import re
from decimal import Decimal, ROUND_HALF_UP, InvalidOperation

def _to_money(raw: str) -> Decimal:
    return Decimal(raw.replace(",", "")).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

def normalize_costs(payload: RawScrapedPayload, rate_table: dict) -> NormalizedCostRecord:
    try:
        base_price = _to_money(payload.base_price_raw)
    except (InvalidOperation, ValueError):
        raise ValueError("Invalid base_price_raw format")

    tax_amount = Decimal("0.00")
    tax_inclusive = False
    confidence = 1.0
    statutory_rate = rate_table.get(payload.jurisdiction_code, Decimal("0"))

    if payload.tax_raw:
        match_pct = re.search(r"(\d+(?:\.\d+)?)%", payload.tax_raw)
        match_flat = re.search(r"\$?(\d+(?:\.\d+)?)", payload.tax_raw)
        is_inclusive = any(t in payload.tax_raw.lower()
                           for t in ("incl", "inclusive", "vat", "gst"))

        if match_pct:
            rate = Decimal(match_pct.group(1)) / Decimal("100")
            if is_inclusive:
                # recover exclusive base from a tax-inclusive principal
                base_price = (base_price / (Decimal("1") + rate)).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP)
                tax_inclusive = True
            tax_amount = (base_price * rate).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP)
            confidence = 0.95
        elif match_flat:
            tax_amount = _to_money(match_flat.group(1))
            confidence = 0.85
    elif statutory_rate:
        # no scraped tax string: fall back to the jurisdiction's statutory rate
        tax_amount = (base_price * statutory_rate).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP)
        confidence = 0.70

    shipping_amount = Decimal("0.00")
    shipping_threshold_met = False
    if payload.shipping_raw:
        low = payload.shipping_raw.lower()
        thr = re.search(r"free.*?(?:over|above)\s*\$?(\d+(?:\.\d+)?)", low)
        if "free" in low and (not thr or base_price >= Decimal(thr.group(1))):
            shipping_threshold_met = True
            confidence = min(confidence, 0.90)
        else:
            ship = re.search(r"\$?(\d+(?:\.\d+)?)", payload.shipping_raw)
            if ship:
                shipping_amount = _to_money(ship.group(1))
                confidence = min(confidence, 0.88)

    landed_cost = base_price + tax_amount + shipping_amount
    return NormalizedCostRecord(
        sku=payload.sku, base_price=base_price, tax_amount=tax_amount,
        shipping_amount=shipping_amount, landed_cost=landed_cost,
        tax_inclusive=tax_inclusive, shipping_threshold_met=shipping_threshold_met,
        normalization_status="COMPLETE", confidence_score=confidence,
    )
```

The complexity is `O(1)` per record — a handful of regex scans and decimal operations — so the stage is bound by I/O against the rate tables, not CPU. That property is what makes the compute optimizations below worthwhile.

## Candidate Generation & Compute Optimization

The per-record arithmetic is cheap; the cost lives in resolving each record's jurisdiction and carrier rate. Naïvely calling a tax-jurisdiction lookup service per row turns an `O(1)` transform into a network-bound bottleneck and exposes the hot path to third-party latency and rate limits. Three optimizations keep the stage production-feasible at millions of records per day:

- **Snapshot binding, not per-row fetch.** Load the full jurisdiction rate table and carrier surcharge table into memory once per micro-batch (a versioned snapshot), then resolve every row against the in-process dict. This mirrors the batch FX-snapshot pattern used in the conversion stage and removes external calls from the hot path entirely.
- **Blocking by jurisdiction.** Group payloads by `jurisdiction_code` before processing so each rate-table region is touched once and cache locality stays high. Rows with a missing or unrecognized jurisdiction form their own block routed to fallback resolution rather than stalling the main path.
- **Memoized threshold parsing.** Free-shipping descriptors repeat heavily within a retailer (`"Free shipping over $50"` appears on thousands of SKUs). Compile the threshold regex once and memoize parsed `(predicate, threshold)` tuples keyed by the raw descriptor string, so identical strings parse only once per batch.

For external services that genuinely cannot be snapshotted, wrap the call in an async worker pool with a circuit breaker: on repeated timeouts the breaker opens, the stage degrades to statutory defaults with a reduced confidence score, and processing continues instead of halting.

## Configuration & Threshold Tuning

The stage's behaviour is governed by a small set of versioned parameters. Tighten them for high-velocity, high-margin SKUs where precision pays for itself; relax them for long-running catalogue sweeps where coverage matters more than per-row certainty. Calibrate every threshold against a ground-truth sample of real checkout totals before promoting a config change.

| Parameter | Default | Tighten when | Relax when |
|---|---|---|---|
| `RATE_DISAGREEMENT_PCT` | 1.0% | High-value SKUs; tax authority disputes the DOM rate | Low-value items where rounding noise dominates |
| `FLAT_TAX_SANITY_BAND` | 5%–40% of base | Jurisdictions with narrow statutory ranges | Mixed-tax carts where the band is genuinely wide |
| `DIM_WEIGHT_FALLBACK_MULT` | 1.15× base freight | Oversized / heavy categories (furniture, appliances) | Small parcels where dimensional weight rarely applies |
| `FREE_SHIP_THRESHOLD_TOLERANCE` | $0.00 | Exact-match retailers with published thresholds | Retailers that round or localize threshold copy |
| `MIN_CONFIDENCE_FOR_INDEX` | 0.85 | Feeding a live repricing engine | Building a coarse trend series |
| `STATUTORY_FALLBACK_CONFIDENCE` | 0.70 | Regulated pricing disclosures required | Internal exploratory analysis |

Confidence scores are the calibration dial that ties these together: a record built from a parsed percentage and a matched jurisdiction earns ~0.95, a flat-fee guess ~0.85, and a statutory fallback ~0.70. Downstream consumers filter on `MIN_CONFIDENCE_FOR_INDEX` so that low-certainty records inform trends without polluting precise repricing decisions.

## Promo interaction & landed-cost aggregation

Tax and shipping normalization cannot operate in isolation from promotional mechanics. Retailers apply discounts at the cart level, which alters both the taxable base and shipping eligibility, so the surrounding pipeline must sequence transformations correctly:

1. Normalize the (already FX-converted) base price first.
2. Resolve promotional deductions via the [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) stage.
3. Apply tax to the post-promo subtotal — unless the jurisdiction mandates pre-promo taxation.
4. Re-evaluate shipping thresholds against the discounted subtotal.

<svg viewBox="0 0 720 620" role="img" aria-labelledby="seq-t seq-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;max-width:620px;margin-inline:auto;display:block;color:var(--c-ink)">
  <title id="seq-t">Tax and shipping sequencing relative to promotional deductions</title>
  <desc id="seq-d">A vertical flow: the raw price string is normalized to a base price, promotional deductions are resolved into a post-promo subtotal, then a jurisdiction decision branches. The default branch applies tax to the discounted subtotal; the pre-promo branch (some EU jurisdictions) applies tax to the pre-promo base. Both branches merge into a shipping re-evaluation against the subtotal threshold, producing the final landed cost equal to base plus tax plus shipping.</desc>
  <defs>
    <marker id="seq-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
  </defs>
  <g text-anchor="middle" font-size="12.5">
    <!-- spine -->
    <rect x="230" y="20" width="260" height="46" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="360" y="48" fill="var(--c-ink)">Raw price string</text>
    <rect x="230" y="92" width="260" height="46" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="360" y="120" fill="var(--c-ink)">Normalize base price</text>
    <rect x="230" y="164" width="260" height="46" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="360" y="192" fill="var(--c-ink)">Resolve promo deductions</text>
    <rect x="230" y="236" width="260" height="46" rx="9" fill="var(--c-surface)" stroke="var(--c-accent-indigo)" stroke-width="1.5"/>
    <text x="360" y="264" fill="var(--c-ink)">Post-promo subtotal</text>
  </g>
  <!-- decision diamond -->
  <polygon points="360,294 478,340 360,386 242,340" fill="var(--c-surface-2)" stroke="var(--c-accent-amber)" stroke-width="1.8"/>
  <text x="360" y="336" text-anchor="middle" font-size="11.5" fill="var(--c-ink)">Pre-promo tax</text>
  <text x="360" y="352" text-anchor="middle" font-size="11.5" fill="var(--c-ink)">jurisdiction?</text>
  <!-- branch boxes -->
  <g text-anchor="middle" font-size="12">
    <rect x="40" y="414" width="300" height="50" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="190" y="436" fill="var(--c-ink)">Apply tax to</text>
    <text x="190" y="453" fill="var(--c-ink)">discounted subtotal</text>
    <rect x="380" y="414" width="300" height="50" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="530" y="436" fill="var(--c-ink)">Apply tax to</text>
    <text x="530" y="453" fill="var(--c-ink)">pre-promo base</text>
  </g>
  <!-- merge node -->
  <g text-anchor="middle" font-size="12">
    <rect x="200" y="510" width="320" height="50" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="360" y="532" fill="var(--c-ink)">Re-evaluate shipping</text>
    <text x="360" y="549" fill="var(--c-ink)">vs. subtotal threshold</text>
  </g>
  <!-- landed cost -->
  <rect x="190" y="582" width="340" height="34" rx="17" fill="var(--c-surface)" stroke="var(--c-accent-teal)" stroke-width="2"/>
  <text x="360" y="604" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Landed cost = base + tax + shipping</text>
  <!-- edges -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="1.8">
    <line x1="360" y1="66" x2="360" y2="90" marker-end="url(#seq-arr)"/>
    <line x1="360" y1="138" x2="360" y2="162" marker-end="url(#seq-arr)"/>
    <line x1="360" y1="210" x2="360" y2="234" marker-end="url(#seq-arr)"/>
    <line x1="360" y1="282" x2="360" y2="292" marker-end="url(#seq-arr)"/>
    <path d="M242 340 H190 V412" marker-end="url(#seq-arr)"/>
    <path d="M478 340 H530 V412" marker-end="url(#seq-arr)"/>
    <path d="M190 464 V488 H360 V508" marker-end="url(#seq-arr)"/>
    <path d="M530 464 V488 H360" />
    <line x1="360" y1="560" x2="360" y2="580" marker-end="url(#seq-arr)"/>
  </g>
  <!-- branch labels -->
  <g font-size="10.5" text-anchor="middle">
    <rect x="120" y="383" width="92" height="20" rx="5" fill="var(--c-surface)" stroke="var(--c-border)"/>
    <text x="166" y="397" fill="var(--c-ink-soft)">no — default</text>
    <rect x="486" y="383" width="118" height="20" rx="5" fill="var(--c-surface)" stroke="var(--c-border)"/>
    <text x="545" y="397" fill="var(--c-ink-soft)">yes — some EU</text>
  </g>
</svg>

This sequencing yields accurate landed-cost derivation. For global competitor intelligence, aggregating normalized base price, post-promo tax, and cross-border freight produces the true landed cost an international shopper actually pays — the metric that makes competitor comparison meaningful. Misordering these steps introduces compounding errors that distort margin analysis and price-elasticity modeling.

## Failure Modes & Mitigations

- **Inclusive/exclusive ambiguity.** A retailer shows `€119` with no inclusivity signal in the DOM. Treating it as tax-exclusive in a VAT region inflates landed cost by the full rate. Mitigation: default to the jurisdiction's statutory inclusivity convention, recover the exclusive base via `base = total / (1 + rate)`, and stamp the record with a reduced confidence so the guess is visible downstream.
- **Stale jurisdiction rate.** A statutory rate changed at quarter end but the rate-table snapshot is old. Mitigation: version every snapshot, assert its `effective_date` covers the scrape timestamp, and refuse to apply a rate whose validity window does not contain the observation.
- **DOM mutation breaks the tax selector.** A site redesign moves the tax string, so `tax_raw` arrives empty on rows that genuinely carry tax. Mitigation: when `tax_raw` is null in a taxed jurisdiction, fall back to the statutory rate at `STATUTORY_FALLBACK_CONFIDENCE` rather than recording zero tax, and alert when the null-rate ratio for a domain spikes.
- **Threshold false positive.** `"Free returns"` matches a naïve `"free"` test and zeroes a real shipping cost. Mitigation: require the threshold regex to anchor on shipping/delivery context and a numeric predicate; never zero freight on the bare token `free`.
- **Dimensional-weight blind spot.** A heavy item's scraped freight omits a carrier surcharge, understating landed cost. Mitigation: apply `DIM_WEIGHT_FALLBACK_MULT` for flagged oversized categories and tag the inferred surcharge with reduced confidence.
- **Hard parse failure.** A malformed `base_price_raw` cannot be coerced. Mitigation: route `ValidationError` and `InvalidOperation` to the DLQ with `sku`, `raw_field`, and `exception_trace`; set `normalization_status = FAILED` and never emit a guessed principal.

## Compliance & Auditability

Tax jurisdictions mandate transparent pricing disclosures, so this stage must preserve an immutable audit trail of raw inputs, the rate and inclusivity convention applied, the rate-table version, and the final outputs. Given the same input payload and the same recorded rate version, the engine must reproduce an identical landed cost — that determinism is what makes regulatory audits and internal pricing governance defensible, and it is the same reproducibility contract the [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) stage upholds for FX rates.

Store rate-table and carrier-table snapshots append-only and version the threshold configuration alongside them: if `DIM_WEIGHT_FALLBACK_MULT` changed last Tuesday, an auditor needs to see which value was live for any given record. Tax rates and shipping descriptors are not personal data, so this stage carries no PII burden of its own, but it must preserve the provenance fields downstream consumers depend on. Records that survive normalization but carry warped values — a mis-parsed surcharge or a bad inclusivity guess — are caught downstream by [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/), which only works because every landed cost reaching it already shares one currency, one tax convention, and one freight model.

## Deployment Checklist

- [ ] Stage runs strictly after currency conversion and before promotional decomposition of the taxable base
- [ ] Jurisdiction and carrier rate tables loaded as in-memory snapshots per micro-batch — no per-row external lookups on the hot path
- [ ] All monetary math uses `decimal.Decimal` with `ROUND_HALF_UP`; floating-point banned in the principal
- [ ] Tax-inclusive recovery (`base = total / (1 + rate)`) validated against known VAT/GST listings
- [ ] `RATE_DISAGREEMENT_PCT` and `FLAT_TAX_SANITY_BAND` calibrated against ground-truth checkout totals and wired to alerting
- [ ] Free-shipping threshold regex anchored on delivery context — no bare `free` false positives
- [ ] `DIM_WEIGHT_FALLBACK_MULT` applied only to flagged oversized categories, with reduced confidence
- [ ] Circuit breaker degrades to statutory defaults on external-service timeout instead of halting
- [ ] DLQ captures `sku`, `raw_field`, and `exception_trace`; `FAILED` records never emit a guessed principal
- [ ] Rate-table snapshots stored append-only; table version and threshold config versioned together
- [ ] Daily reconciliation compares normalized landed cost against captured checkout totals and tunes heuristic weights on drift

By enforcing strict contracts, deterministic arithmetic, and transparent confidence scoring, this normalization stage becomes a reliable foundation for competitive price intelligence, margin optimization, and dynamic pricing execution.

## Related

- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — the parent runbook this stage belongs to, with the full stage topology and data-flow contract.
- [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) — the immediate upstream stage that renders every value in one base currency before tax and freight are applied.
- [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) — resolves cart-level discounts that alter the taxable base and shipping eligibility.
- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — consumes the unified landed-cost stream to flag anomalies, including those from bad tax or freight inference.
- [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) — defines the canonical record that landed-cost components attach to upstream of normalization.
- [Calculating Landed Cost for Cross-Border Prices](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/calculating-landed-cost-for-cross-border-prices/) — the full duty + VAT + freight order-of-operations for comparable cross-border pricing.
