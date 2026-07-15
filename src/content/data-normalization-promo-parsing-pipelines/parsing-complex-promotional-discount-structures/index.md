---
title: Parsing Complex Promotional Discount Structures
pageTitle: Parsing Promo Discount Structures
description: Production parsing for tiered, conditional, and obfuscated retail promotions — a deterministic multi-pass parser, candidate extraction, threshold tuning, failure handling, and audit trails.
slug: parsing-complex-promotional-discount-structures
type: guide
breadcrumb: Parsing Promo Discount Structures
datePublished: 2025-09-15
dateModified: 2026-06-27
---

# Parsing Complex Promotional Discount Structures

Modern retail pricing rarely arrives as a flat percentage off. A single product page can stack a tiered threshold discount, a capped coupon, a category exclusion, and a loyalty-tier deduction — and a price index that collapses all of that into one scalar is mathematically wrong before any analyst ever looks at it. This guide covers the stage that turns promotional prose and payloads into structured, machine-readable discount records: a deterministic multi-pass parser that captures `discount_type`, thresholds, caps, exclusions, and validity windows without leaking ambiguity downstream. It sits under [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/), consumes the locale-resolved output that [currency conversion and exchange-rate sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) and [tax and shipping cost normalization](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) depend on, and feeds clean discount records into the analytics layer that [statistical outlier detection](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) guards.

<figure class="diagram">
<svg viewBox="0 0 880 380" role="img" aria-label="Multi-pass promotional parser cascade: a raw promo payload passes through Pass 1 extraction, Pass 2 typed normalization, and Pass 3 precedence and stacking resolution into a validity and confidence gate, which routes the result to one of three outcomes — an accepted structured discount record, a quarantine queue for ambiguous parses, or a null-discount fallback when nothing resolves." xmlns="http://www.w3.org/2000/svg">
<title>Multi-pass promotional parser cascade</title>
<desc>A left-to-right cascade of four stages — raw promo payload, Pass 1 extraction, Pass 2 normalization, Pass 3 precedence resolution — feeds a validity and confidence gate. The gate fans out through a distribution bus to three terminal outcomes: an accepted structured discount record, a quarantine queue for parses inside the ambiguity band, and a null-discount fallback when nothing matches or confidence is below the floor.</desc>
<defs>
<marker id="promo-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="30" y="40" width="170" height="66" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="115" y="68" text-anchor="middle" font-size="13.5" font-weight="600" fill="currentColor">Raw promo payload</text>
<text x="115" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">banner · JSON · data-*</text>
<rect x="240" y="40" width="170" height="66" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="325" y="68" text-anchor="middle" font-size="13.5" font-weight="600" fill="currentColor">Pass 1 · Extract</text>
<text x="325" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">selectors · regex</text>
<rect x="450" y="40" width="170" height="66" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="535" y="68" text-anchor="middle" font-size="13.5" font-weight="600" fill="currentColor">Pass 2 · Normalize</text>
<text x="535" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">typed Discount fields</text>
<rect x="660" y="40" width="170" height="66" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="745" y="68" text-anchor="middle" font-size="13.5" font-weight="600" fill="currentColor">Pass 3 · Resolve</text>
<text x="745" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">precedence · stacking</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="200" y1="73" x2="236" y2="73" marker-end="url(#promo-arrow)"></line>
<line x1="410" y1="73" x2="446" y2="73" marker-end="url(#promo-arrow)"></line>
<line x1="620" y1="73" x2="656" y2="73" marker-end="url(#promo-arrow)"></line>
</g>
<polygon points="745,140 818,188 745,236 672,188" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.6"></polygon>
<text x="745" y="184" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Validity gate</text>
<text x="745" y="201" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">+ confidence floor</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="745" y1="106" x2="745" y2="136" marker-end="url(#promo-arrow)"></line>
<line x1="745" y1="236" x2="745" y2="270"></line>
<line x1="150" y1="270" x2="745" y2="270"></line>
<line x1="150" y1="270" x2="150" y2="296" marker-end="url(#promo-arrow)"></line>
<line x1="440" y1="270" x2="440" y2="296" marker-end="url(#promo-arrow)"></line>
<line x1="730" y1="270" x2="730" y2="296" marker-end="url(#promo-arrow)"></line>
</g>
<text x="160" y="262" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">accept</text>
<text x="450" y="262" text-anchor="start" font-size="10.5" font-weight="600" fill="currentColor">ambiguity band</text>
<text x="678" y="262" text-anchor="end" font-size="10.5" font-weight="600" fill="currentColor">no match / below floor</text>
<rect x="30" y="300" width="240" height="64" rx="10" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.8"></rect>
<text x="150" y="328" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Structured discount record</text>
<text x="150" y="347" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">type · threshold · cap · excludes</text>
<rect x="320" y="300" width="240" height="64" rx="10" fill="#d97706" fill-opacity="0.08" stroke="#d97706" stroke-width="1.7"></rect>
<text x="440" y="328" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Quarantine queue</text>
<text x="440" y="347" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.8">human review · no guessing</text>
<rect x="610" y="300" width="240" height="64" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="730" y="328" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Null-discount fallback</text>
<text x="730" y="347" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">safe default · audited</text>
</g>
</svg>
<figcaption>The deterministic cascade. Three ordered, independently testable passes feed a single gate that resolves the cheapest confident answer — accepting a typed record, quarantining anything inside the ambiguity band, and falling back to a null discount rather than inventing one.</figcaption>
</figure>

## Problem Framing & Prerequisites

Without a dedicated promotional-parsing stage, a price feed degrades in ways that are invisible until a repricing decision is already wrong. A `20% off orders over $150, max discount $50, excludes clearance` banner gets recorded as a flat 20% reduction; the threshold is ignored, the cap is ignored, and the excluded clearance lines are marked down when they were never eligible. The result is a competitor "price drop" that never happened, which then propagates into automated repricing and trend models. Promotional parsing is the component that prevents a conditional pricing *function* from being misread as a static *number*.

Three upstream contracts are non-negotiable. First, raw collection must deliver immutable, source-tagged payloads — owned by [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — so every parsed discount traces back to a URL and scrape timestamp. Second, when promotions are rendered client-side, a stabilized DOM snapshot or intercepted XHR response must reach this stage rather than a half-painted page; that capture belongs to [configuring headless browsers for dynamic pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/), not to the parser. Third, the parser must be a **stateless transformation layer** with an explicit input/output contract, decoupled from DOM traversal, currency conversion, and tax calculation. Mixing those concerns means an FX outage or a layout change corrupts promotional records too; isolation lets each fail alone.

The minimal input contract for a payload entering the parser:

```python
from pydantic import BaseModel, Field
from typing import Optional

class PromoPayload(BaseModel):
    source_platform: str              # e.g. "amazon", "shopify_x"
    product_sku: str                  # internal/resolved SKU
    raw_promo_text: list[str]         # banner, badge, cart-summary strings
    raw_attributes: dict = Field(default_factory=dict)  # data-* attrs, JSON blobs
    currency_code: str                # ISO-4217, already detected upstream
    list_price: Optional[float] = None
    scrape_timestamp: str             # ISO-8601, for audit lineage
```

Validating against this schema before the parser runs ensures malformed banners, missing prices, or encoding artifacts never cascade into the resolution core. Anything that fails validation goes to a dead-letter queue rather than into the parser, and anything the parser cannot resolve unambiguously is quarantined rather than guessed.

## Algorithm or Architecture Detail

Complex promotions are best modeled as a small, typed grammar resolved in deterministic passes, not as one heroic regular expression. The parser runs three ordered passes, and each pass is independently testable.

**Pass 1 — Raw text extraction.** Target promotional banners, cart-side summaries, and product-level badges using CSS or XPath selectors with regex fallbacks. Prefer structured sources — `data-` attributes and embedded JSON — over rendered copy, which is frequently truncated or A/B-tested. See the [MDN CSS Selectors specification](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Selectors) for attribute-matching patterns that survive minor frontend refactors.

**Pass 2 — Linguistic normalization.** Map each extracted string to typed parameters: `discount_type` (`percentage`, `fixed`, `tiered`, `bogo`), `threshold_value`, `cap_value`, `applicable_categories`, `exclusion_flags`, and `validity_window`. This is where free text becomes a structured `Discount`.

**Pass 3 — Precedence and stacking resolution.** Real carts apply multiple promotions, and whether they stack is itself a rule. A precedence step resolves overlapping offers deterministically before any value is computed downstream.

A typed model and a normalization pass keep the grammar explicit:

```python
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Optional
import re

@dataclass
class Discount:
    discount_type: str                 # percentage | fixed | tiered | bogo
    value: Decimal                     # 0.20 for 20%, or 50 for $50 off
    threshold: Optional[Decimal] = None  # min spend to qualify
    cap: Optional[Decimal] = None        # max absolute discount
    excludes: list[str] = field(default_factory=list)
    stackable: bool = False
    confidence: float = 0.0

PCT = re.compile(r"(\d{1,2})%\s*off", re.I)
OVER = re.compile(r"over\s*\$?(\d+(?:\.\d{2})?)", re.I)
CAP = re.compile(r"max(?:imum)?\s*(?:discount\s*)?\$?(\d+(?:\.\d{2})?)", re.I)
EXCL = re.compile(r"excludes?\s+([a-z ,/&-]+)", re.I)

def normalize_discount(text: str) -> Optional[Discount]:
    """Pass 2: map one promo string to a typed Discount, or None if no match."""
    pct = PCT.search(text)
    if not pct:
        return None
    over = OVER.search(text)
    cap = CAP.search(text)
    excl = EXCL.search(text)
    return Discount(
        discount_type="tiered" if over else "percentage",
        value=Decimal(pct.group(1)) / 100,
        threshold=Decimal(over.group(1)) if over else None,
        cap=Decimal(cap.group(1)) if cap else None,
        excludes=[c.strip() for c in excl.group(1).split(",")] if excl else [],
        confidence=0.9 if (pct and (over or cap)) else 0.6,
    )
```

The data-structure choice matters as much as the regexes. Modeling a discount as a typed record with explicit `threshold`, `cap`, and `excludes` fields means downstream code never re-parses prose — it reads structured values, and an absent field is `None` rather than an implied zero. All monetary fields use Python's `decimal.Decimal`, never `float`, because a cap of `$50` compared against a `float` discount silently drifts at the cent level and corrupts the index. Complexity is dominated by the regex pass — linear in text length per banner — so the expensive work is precedence resolution across the small set of offers attached to one product, not the extraction itself.

Multi-item promotions need their own decomposition logic to allocate a bundle discount across individual line items. That math — effective price per unit, stacking caps, BOGO step functions — is detailed in [Handling BOGO and Bundle Pricing in Scraped Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/handling-bogo-and-bundle-pricing-in-scraped-data/); a bundle parsed as a single scalar skews unit economics and triggers false positives in the [statistical outlier detection](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) stage.

## Candidate Generation & Compute Optimization

Promotional parsing is cheap per banner but expensive at fleet scale, because the costliest path — headless rendering to expose JavaScript-injected coupons — is orders of magnitude slower than static extraction. The optimization is a tiered routing layer that does the minimum work that still resolves a discount:

- **Tier 0 — structured payload.** If the offer is present in embedded JSON-LD, a `data-promo-*` attribute, or an intercepted cart/pricing API response, parse it directly. No regex pass, no rendering.
- **Tier 1 — static HTML.** Run the selector + regex passes against the static markup. This resolves the majority of percentage and fixed offers.
- **Tier 2 — headless render.** Only when static extraction returns low confidence or a known dynamic-coupon marker is present, escalate to a headless browser and re-feed a stabilized snapshot.

Routing is a guard, not a loop — each tier either returns a confident `Discount` or escalates exactly once:

```python
def route_promo(payload: PromoPayload) -> tuple[Optional[Discount], str]:
    """Return (discount, tier) using the cheapest path that clears confidence."""
    if struct := parse_structured(payload.raw_attributes):   # Tier 0
        return struct, "structured"
    for text in payload.raw_promo_text:                       # Tier 1
        d = normalize_discount(text)
        if d and d.confidence >= 0.85:
            return d, "static"
    if needs_render(payload):                                 # Tier 2 (expensive)
        snapshot = request_headless_snapshot(payload.product_sku)
        return normalize_discount(snapshot.promo_text), "headless"
    return None, "unresolved"
```

Cache aggressively: a parsed promotional state is stable for the life of the offer, so key successful parse trees by a hash of the raw promo block and reuse them for a configurable window (typically 6–24 hours) rather than re-rendering on every scrape. The same async patterns that drive ingestion — see [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/) — apply here: the parser is another consumer on the broker, and Tier 2 escalations go to a separate, smaller worker pool so headless cost never throttles the static fast path.

Coupon identifiers add a second extraction problem. Codes are rarely in plain text; they hide in `data-` attributes, JavaScript-injected nodes, or styling classes. When an identifier is tied to visual styling rather than a text node, pivot to class-name heuristics and attribute scanning that isolate the code without tripping anti-bot heuristics. When platforms encode discount payloads (commonly Base64) to shrink and obscure them, decode behind a strict validator: confirm the encoding and re-validate the decoded JSON against the schema before transformation, so a malformed or hostile payload cannot inject downstream.

## Configuration & Threshold Tuning

Two knobs govern this stage: the **confidence floor** at which a parse is accepted versus quarantined, and the **render-escalation trigger** that decides when an expensive headless pass is worth it. Both are category-specific, because promotional grammar differs sharply across verticals — apparel runs dense stacked coupons, grocery leans on threshold and multi-buy offers, electronics gates discounts behind cart-only logic. Calibrate against a manually labeled sample of at least a few hundred banners per vertical and re-check whenever a major retailer changes its promo template.

| Category | Accept confidence (`≥`) | Quarantine band | Render trigger | Parse-cache TTL | Notes |
|---|---|---|---|---|---|
| Apparel & footwear | 0.85 | 0.65–0.85 | stacked-coupon marker | 12 h | Multiple concurrent codes; resolve stacking first |
| Consumer electronics | 0.92 | 0.78–0.92 | cart-only discount | 6 h | Many offers render only after add-to-cart |
| Grocery & consumables | 0.88 | 0.70–0.88 | multi-buy badge | 24 h | Threshold/“buy N” dominate; unit-price normalize upstream |
| Home & furniture | 0.86 | 0.70–0.86 | bundle/set banner | 24 h | Bundle decomposition required before indexing |
| Marketplace (3P sellers) | 0.90 | 0.75–0.90 | seller-coupon overlay | 6 h | Per-seller coupons; tie discount to seller, not listing |

The accept floor trades coverage against correctness: raise it and more banners route to human review but fewer wrong discounts reach the index; lower it and the feed is more complete but noisier. Treat the resolved values as **versioned configuration**, never inline constants — when a floor or trigger changes, the version bump must propagate into the audit log so an investigation can reconstruct exactly which settings produced a given parse. Currency-sensitive verticals should also confirm that [currency conversion and exchange-rate sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) has run before any `cap` or `threshold` is compared against a price, so a `$50` cap is never measured against an unconverted local-currency total.

## Failure Modes & Mitigations

Promotional parsing fails in characteristic, repeatable ways. Each has a mitigation that belongs in code, not a runbook footnote.

- **Threshold and cap omission.** The most damaging failure: capturing the `20%` but dropping the `over $150` or `max $50`. The mitigation is structural — a percentage match with no threshold/cap context is recorded at low confidence (`0.6` above) and never auto-accepted in categories whose offers are typically conditional.
- **Stacking misresolution.** Two coupons that are mutually exclusive get applied together, doubling a discount that the cart would never grant. Resolve `stackable` explicitly in Pass 3 and default to non-stacking when the rule is unstated.
- **Exclusion blindness.** `excludes clearance` is parsed away, so excluded SKUs are marked down. Carry `excludes` as a first-class field and gate application on category membership before any value is computed.
- **DOM mutations and truncated banners.** A template change starts truncating promo copy mid-clause, silently lowering confidence across a source. Monitor per-source confidence distributions; a sudden leftward shift signals a parser regression upstream, not a promotion change.
- **Decode injection.** A malformed or hostile Base64 discount payload propagates invalid JSON. Validate encoding, then re-validate the decoded object against the schema before use.

A single guard keeps the whole stage honest — resolve the cheapest deterministic answer, quarantine ambiguity, and never invent a discount:

```python
def resolve_promo(payload: PromoPayload, floor: float) -> dict:
    discount, tier = route_promo(payload)
    if discount is None:
        return {"decision": "null_discount", "tier": tier}
    if discount.confidence < floor:
        return {"decision": "quarantine", "confidence": discount.confidence,
                "tier": tier, "reason": "below_confidence_floor"}
    if discount.discount_type == "tiered" and discount.threshold is None:
        return {"decision": "quarantine", "reason": "missing_threshold"}
    return {"decision": "accept", "discount": discount, "tier": tier}
```

When a parse lands in the quarantine band the system must not guess — it routes to a human-in-the-loop queue or defaults to a `null` discount state, exactly as bundle parsing defers ambiguous EPU derivation in [Handling BOGO and Bundle Pricing in Scraped Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/handling-bogo-and-bundle-pricing-in-scraped-data/).

## Compliance & Auditability

Price monitoring operates within legal and contractual boundaries, so every parsing decision must be reconstructable. The parser writes a deterministic audit record for each resolution capturing the raw input strings (hashed if they may contain anything sensitive), the resolved typed fields, the confidence, the tier that produced the parse, the applied floor and its version, and the final decision. This record is what defends a pricing strategy during a regulatory audit or a supplier dispute, and what lets an analyst explain why a competitor’s "30% off" never moved the index.

```python
audit_record = {
    "product_sku": payload.product_sku,
    "source_platform": payload.source_platform,
    "raw_promo_hash": sha256_hash(payload.raw_promo_text),
    "resolved": {"type": "tiered", "value": "0.20",
                 "threshold": "150", "cap": "50", "excludes": ["clearance"]},
    "confidence": 0.9,
    "tier": "static",
    "floor_version": "apparel-v4",
    "floor_applied": 0.85,
    "decision": "accept",
    "scrape_timestamp": payload.scrape_timestamp,
}
```

Collection compliance — honoring `robots.txt`, polite request throttling, and not bypassing authentication or CAPTCHA walls — is owned upstream in the ingestion stage, but the parser inherits the obligation to preserve lineage and to stay deterministic. Logs redact or hash any PII (loyalty IDs, account-gated coupon strings), floor configurations are version-controlled so a given parse is reproducible across model iterations, and decoded payloads are schema-validated so the stage cannot become an injection vector. Retain audit records for the full period defined by your jurisdiction, and tag every resolved discount with the source URL, scrape timestamp, and floor version that produced it.

## Deployment Checklist

- [ ] Enforce the `PromoPayload` schema (Pydantic or JSON Schema) on all inbound payloads; route failures to a dead-letter queue.
- [ ] Run the parser as a stateless service decoupled from DOM rendering, currency conversion, and tax normalization.
- [ ] Resolve discounts in ordered passes: text extraction → typed normalization → precedence/stacking resolution.
- [ ] Use `decimal.Decimal` for every monetary value; never compare a cap or threshold as a `float`.
- [ ] Route through the Tier 0→1→2 ladder; escalate to headless rendering only on low confidence or a known dynamic-coupon marker.
- [ ] Set category-specific accept floors and render triggers, each calibrated against a labeled ground-truth sample.
- [ ] Default unstated stacking to non-stacking; carry `excludes` as a first-class gate before computing any value.
- [ ] Validate encoding and re-validate decoded JSON against the schema before transforming any Base64 discount payload.
- [ ] Cache successful parse trees by raw-promo hash for the category TTL; flush on offer expiry.
- [ ] Emit a versioned audit record — resolved fields, confidence, tier, floor version, decision — for every resolution.
- [ ] Quarantine or null any parse below the floor; never auto-resolve a missing threshold, cap, or exclusion.

By isolating parsing logic, modeling promotions as a typed grammar, routing for the cheapest confident answer, and aligning resolved discounts with currency and tax normalization, engineering teams turn volatile promotional noise into audit-ready competitive intelligence — the foundation real-time repricing and margin protection depend on.

## Related

- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — the parent guide that frames how a parsed discount becomes a comparable price baseline.
- [Handling BOGO and Bundle Pricing in Scraped Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/handling-bogo-and-bundle-pricing-in-scraped-data/) — multi-item decomposition and effective-price-per-unit math for the offers this parser flags as bundles.
- [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) — converts caps and thresholds to a base currency before they are applied.
- [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) — strips jurisdictional levies and carrier fees so a parsed discount reflects true landed cost.
- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — catches the false price drops that mis-parsed promotions would otherwise inject.
- [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/) — supplies the stabilized DOM snapshots the Tier 2 render path consumes.
