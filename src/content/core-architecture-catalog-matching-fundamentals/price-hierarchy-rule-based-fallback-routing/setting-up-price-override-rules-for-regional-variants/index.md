---
title: "Setting Up Price Override Rules for Regional Variants"
description: "A step-by-step guide to building deterministic, audit-ready regional price override rules — schema-validated rule sets, a stateless Python evaluator, priority precedence, fallback chains, threshold tables, and unit tests for an e-commerce price monitoring pipeline."
slug: setting-up-price-override-rules-for-regional-variants
type: article
breadcrumb: Regional Price Override Rules
datePublished: 2025-09-24
dateModified: 2026-06-27
pageTitle: Price Override Rules for Regional Variants
---

# Setting Up Price Override Rules for Regional Variants

Regional pricing needs deterministic override logic that respects localized market rules — VAT handling, Minimum Advertised Price (MAP) floors, geo-specific competitor sources — while preserving global margin guardrails. This guide implements that logic as a single, testable stage inside the [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) router. The sequence is strict: a competitor reading is first resolved to a master entity through [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/), then evaluated against an ordered rule set, then routed to a fallback chain if nothing matches. Get the ordering wrong and overrides land on the wrong variant — `ABC-123-DE` priced against a US listing — eroding margin silently or breaching a regional MAP agreement.

The single problem this page solves: given one normalized competitor price for a regional variant, produce one explainable `PricingDecision` that is identical on every retry.

<svg viewBox="0 0 900 600" role="img" aria-labelledby="ovr-t ovr-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="ovr-t">Deterministic regional override evaluation for one normalized payload</title>
  <desc id="ovr-d">One normalized CompetitorPricePayload enters the evaluator, which sorts override rules by priority and scans them top-down, first match wins. For an example German gross-price reading, the priority-5 NA_MAP_ENFORCEMENT rule is skipped because its region condition US or CA does not match DE; the priority-10 EU_DE_VAT_OVERRIDE rule matches and fires the apply_margin_floor action, computing final price as base times one plus the floor percentage, quantized to two decimals. Lower-priority rules are short-circuited and never evaluated. The alternate dashed branch shows that when no rule matches, the highest-priority rule's first fallback_chain entry is used with fallback_used set true and applied_rule_id null. Both paths emit a single explainable PricingDecision that is identical on every retry.</desc>
  <defs>
    <marker id="ovr-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/></marker>
    <marker id="ovr-arr-teal" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-teal)"/></marker>
    <marker id="ovr-arr-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-amber)"/></marker>
  </defs>
  <!-- input payload -->
  <rect x="205" y="16" width="490" height="48" rx="9" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)"/>
  <text x="450" y="37" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">CompetitorPricePayload — normalized &amp; typed</text>
  <text x="450" y="54" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">master_id · region_code=DE · currency_iso=EUR · source=retailer_de · price_type=gross</text>
  <line x1="450" y1="64" x2="450" y2="92" stroke="var(--c-border-strong)" stroke-width="2" marker-end="url(#ovr-arr)"/>
  <!-- evaluator label -->
  <text x="58" y="88" font-size="11.5" font-weight="700" fill="var(--c-ink-soft)">evaluate_override() — ordered = sorted(rules, key=priority)</text>
  <!-- precedence spine -->
  <line x1="40" y1="104" x2="40" y2="296" stroke="var(--c-border)" stroke-width="1.5" stroke-dasharray="3 4"/>
  <text x="30" y="200" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--c-ink-soft)" transform="rotate(-90 30 200)">scan ↓ · first match wins</text>
  <!-- rule rows -->
  <g>
    <!-- priority 5: skipped -->
    <rect x="58" y="104" width="468" height="58" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <circle cx="86" cy="133" r="12" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)"/>
    <text x="86" y="137" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">5</text>
    <text x="108" y="129" font-size="12.5" font-weight="700" fill="var(--c-ink)">NA_MAP_ENFORCEMENT</text>
    <text x="108" y="147" font-size="10" fill="var(--c-ink-soft)">region ∈ {US, CA} · USD · electronics → cap_at_map</text>
    <text x="514" y="138" text-anchor="end" font-size="10" font-weight="700" fill="var(--c-accent-rose-ink)">✗ region=DE</text>
    <!-- priority 10: match -->
    <rect x="58" y="178" width="468" height="58" rx="9" fill="var(--c-surface-2)" stroke="var(--c-accent-teal)" stroke-width="2"/>
    <rect x="58" y="178" width="6" height="58" rx="3" fill="var(--c-accent-teal)"/>
    <circle cx="86" cy="207" r="12" fill="var(--c-accent-teal-50, var(--c-surface-tint))" stroke="var(--c-accent-teal)"/>
    <text x="86" y="211" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">10</text>
    <text x="108" y="203" font-size="12.5" font-weight="700" fill="var(--c-ink)">EU_DE_VAT_OVERRIDE</text>
    <text x="108" y="221" font-size="10" fill="var(--c-ink-soft)">region ∈ {DE, AT} · EUR · source=retailer_de</text>
    <text x="514" y="212" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--c-accent-teal-ink)">✓ MATCH</text>
    <!-- lower priority: never reached -->
    <rect x="58" y="252" width="468" height="44" rx="9" fill="var(--c-surface)" stroke="var(--c-border)" stroke-dasharray="4 4"/>
    <text x="108" y="279" font-size="11" font-weight="600" fill="var(--c-ink-soft)">priority 20, 30, … — short-circuited, never evaluated</text>
    <text x="514" y="279" text-anchor="end" font-size="11" fill="var(--c-ink-soft)">—</text>
  </g>
  <!-- match branch to action -->
  <line x1="526" y1="207" x2="578" y2="207" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#ovr-arr-teal)"/>
  <rect x="580" y="178" width="300" height="58" rx="9" fill="var(--c-surface-tint)" stroke="var(--c-accent-teal)"/>
  <text x="600" y="203" font-size="12" font-weight="700" fill="var(--c-ink)">action: apply_margin_floor</text>
  <text x="600" y="221" font-size="10" fill="var(--c-ink-soft)">final = base × (1 + 12.5%) → quantize(0.01)</text>
  <!-- no-match fallback branch (alternate path) -->
  <path d="M40 296 L40 364 L56 364" fill="none" stroke="var(--c-accent-amber)" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#ovr-arr-amber)"/>
  <rect x="58" y="336" width="468" height="56" rx="9" fill="var(--c-surface)" stroke="var(--c-accent-amber)" stroke-dasharray="6 4"/>
  <text x="78" y="360" font-size="12" font-weight="700" fill="var(--c-ink)">no rule matched → fallback_chain[0]</text>
  <text x="78" y="378" font-size="10" fill="var(--c-ink-soft)">GLOBAL_EUR_DEFAULT · fallback_used=True · applied_rule_id=None</text>
  <!-- converge to decision -->
  <path d="M730 236 L730 432 L452 432 L452 466" fill="none" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#ovr-arr-teal)"/>
  <path d="M292 392 L292 432 L448 432 L448 466" fill="none" stroke="var(--c-accent-amber)" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#ovr-arr-amber)"/>
  <!-- output decision -->
  <rect x="266" y="470" width="368" height="86" rx="9" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)" stroke-width="1.5"/>
  <text x="450" y="492" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">PricingDecision</text>
  <text x="450" y="511" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">final_price=90.00 · applied_rule_id='EU_DE_VAT_OVERRIDE'</text>
  <text x="450" y="527" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">action_type=APPLY_MARGIN_FLOOR · fallback_used=False</text>
  <text x="450" y="547" text-anchor="middle" font-size="10" font-weight="600" fill="var(--c-accent-teal-ink)">same input → identical decision on every retry</text>
</svg>

## Prerequisites & Input Contract

Override evaluation is the last hop in the router, so three upstream stages must already have run. Each variant must be mapped to its canonical node — voltage, packaging, language, and SKU-suffix differences resolved — using [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) and the confidence-scored joins from [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/). The monetary value must be on one base currency from [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/), and tax/shipping must already be reconciled per [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/). The evaluator never parses raw HTML — only a strictly typed payload.

Environment assumptions: Python `3.11+`, `pydantic>=2.5` for rule-set validation, and `PyYAML>=6.0` to load versioned rule files. No other runtime dependencies — the evaluator itself is standard library only, which keeps it trivially portable into a worker process or a serverless function.

| Field | Direction | Type | Notes |
| --- | --- | --- | --- |
| `master_id` | in | string | Resolved canonical product identity |
| `sku` | in | string | Retailer-specific SKU, retained for audit |
| `region_code` | in | string | ISO 3166-1 alpha-2 (`DE`, `US`, `CA`) |
| `currency_iso` | in | string | ISO 4217 alpha-3, base currency |
| `raw_price` | in | `Decimal` | Competitor value, already normalized |
| `price_type` | in | enum | `gross` / `net` / `promotional` |
| `source` | in | string | Provenance: scraper or marketplace id |
| `final_price` | out | `Decimal` | Result after the matched action |
| `applied_rule_id` | out | string \| null | Which rule fired, for the audit log |
| `fallback_used` | out | bool | True when no rule matched |

Use `decimal.Decimal`, never `float`, for money — binary floating point silently corrupts a `12.5%` margin floor over millions of rows.

## Step-by-Step Implementation

### Step 1 — Author the rule set as versioned config

Rules live in YAML under version control, never inline in code. Each rule declares a `priority` (lower integer = higher precedence), a `conditions` block (a missing key is a wildcard), an `action`, and a `fallback_chain`. This is the same precedence contract the [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) router enforces site-wide.

```yaml
# rules/regional_overrides.yaml  — version: 2026-06-27
override_rules:
  - id: "NA_MAP_ENFORCEMENT"
    priority: 5                       # evaluated before the EU VAT rule
    conditions:
      region: ["US", "CA"]
      currency: "USD"
      brand_category: ["electronics", "premium_appliances"]
    action:
      type: "cap_at_map"
      map_threshold_pct: 0.0          # cap exactly at the master MAP price
    fallback_chain: ["GLOBAL_USD_DEFAULT"]
  - id: "EU_DE_VAT_OVERRIDE"
    priority: 10
    conditions:
      region: ["DE", "AT"]
      currency: "EUR"
      competitor_price_source: ["retailer_de", "marketplace_eu"]
      price_type: "gross"
    action:
      type: "apply_margin_floor"
      floor_margin_pct: 12.5
    fallback_chain: ["GLOBAL_EUR_DEFAULT", "USD_CONVERSION_FALLBACK"]
```

### Step 2 — Validate the rule set at load time

A malformed rule must fail loudly at deploy, not silently at scrape time. Validate the file against a `pydantic` model before the evaluator ever sees it.

```python
from decimal import Decimal
from enum import Enum
from typing import Optional
import yaml
from pydantic import BaseModel, Field, field_validator


class PriceActionType(str, Enum):
    APPLY_MARGIN_FLOOR = "apply_margin_floor"
    CAP_AT_MAP = "cap_at_map"
    FALLBACK_TO_BASE = "fallback_to_base"


class RuleAction(BaseModel):
    type: PriceActionType
    floor_margin_pct: Optional[Decimal] = None
    map_threshold_pct: Optional[Decimal] = None


class OverrideRule(BaseModel):
    id: str
    priority: int = Field(ge=0)
    conditions: dict
    action: RuleAction
    fallback_chain: list[str] = []


def load_rules(path: str) -> list[OverrideRule]:
    """Parse and validate the YAML rule set; raises on any schema violation."""
    raw = yaml.safe_load(open(path, encoding="utf-8"))
    rules = [OverrideRule(**r) for r in raw["override_rules"]]
    ids = [r.id for r in rules]
    if len(ids) != len(set(ids)):                 # duplicate ids break the audit trail
        raise ValueError(f"Duplicate rule ids: {ids}")
    return rules
```

### Step 3 — Implement the stateless evaluator

The evaluator sorts by priority once, returns on the first matching rule, and otherwise routes to the highest-priority rule's fallback chain. It holds no state between calls, so a retry yields a byte-identical result.

```python
from dataclasses import dataclass, field
from decimal import Decimal
import logging

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CompetitorPricePayload:
    master_id: str
    sku: str
    region_code: str
    currency_iso: str
    raw_price: Decimal
    price_type: str       # "gross" | "net" | "promotional"
    source: str


@dataclass
class PricingDecision:
    final_price: Decimal
    applied_rule_id: Optional[str]
    action_type: PriceActionType
    fallback_used: bool = False
    metadata: dict = field(default_factory=dict)


def _matches(value, allowed) -> bool:
    """A missing condition is a wildcard; lists test membership, scalars compare."""
    if allowed is None:
        return True
    if isinstance(allowed, (list, tuple, set)):
        return value in allowed
    return value == allowed


def evaluate_override(
    payload: CompetitorPricePayload,
    rules: list[OverrideRule],
    base_price: Decimal,
) -> PricingDecision:
    """Return one deterministic PricingDecision for a single regional variant."""
    ordered = sorted(rules, key=lambda r: r.priority)   # lower int = higher precedence

    for rule in ordered:
        c = rule.conditions
        if (
            _matches(payload.region_code, c.get("region"))
            and _matches(payload.currency_iso, c.get("currency"))
            and _matches(payload.source, c.get("competitor_price_source"))
            and _matches(payload.price_type, c.get("price_type"))
        ):
            act = rule.action
            if act.type is PriceActionType.APPLY_MARGIN_FLOOR:
                floor = (base_price * (1 + act.floor_margin_pct / 100)).quantize(Decimal("0.01"))
                return PricingDecision(floor, rule.id, act.type,
                                       metadata={"floor_margin_pct": str(act.floor_margin_pct)})
            if act.type is PriceActionType.CAP_AT_MAP:
                cap = (base_price * (1 + act.map_threshold_pct / 100)).quantize(Decimal("0.01"))
                return PricingDecision(min(payload.raw_price, cap), rule.id, act.type,
                                       metadata={"map_cap": str(cap)})

    chain = ordered[0].fallback_chain if ordered else []
    logger.info("No override matched sku=%s; fallback chain=%s", payload.sku, chain)
    return PricingDecision(base_price, None, PriceActionType.FALLBACK_TO_BASE,
                           fallback_used=True, metadata={"fallback_chain": chain})
```

Calling it on a German gross-price reading returns a margin-floored decision:

```python
rules = load_rules("rules/regional_overrides.yaml")
payload = CompetitorPricePayload(
    master_id="M-9001", sku="ABC-123-DE", region_code="DE",
    currency_iso="EUR", raw_price=Decimal("79.00"),
    price_type="gross", source="retailer_de",
)
print(evaluate_override(payload, rules, base_price=Decimal("80.00")))
# PricingDecision(final_price=Decimal('90.00'), applied_rule_id='EU_DE_VAT_OVERRIDE',
#                 action_type=<PriceActionType.APPLY_MARGIN_FLOOR>, fallback_used=False, ...)
```

## Verification & Testing

Correctness here means precedence, determinism, and explainability. Pin all three with assertions; precision bugs and rule-ordering regressions are otherwise invisible until margin reports drift.

```python
from decimal import Decimal


def test_priority_wins_when_two_rules_match():
    # A US electronics reading matches MAP enforcement (priority 5) before anything else.
    p = CompetitorPricePayload("M-1", "S-1", "US", "USD",
                               Decimal("120.00"), "gross", "retailer_us")
    rules = load_rules("rules/regional_overrides.yaml")
    d = evaluate_override(p, rules, base_price=Decimal("100.00"))
    assert d.applied_rule_id == "NA_MAP_ENFORCEMENT"
    assert d.final_price == Decimal("100.00")          # capped at MAP, not 120.00


def test_unmatched_payload_routes_to_fallback():
    p = CompetitorPricePayload("M-2", "S-2", "JP", "JPY",
                               Decimal("5000"), "net", "marketplace_jp")
    d = evaluate_override(p, load_rules("rules/regional_overrides.yaml"), Decimal("4800"))
    assert d.fallback_used is True
    assert d.applied_rule_id is None


def test_evaluation_is_idempotent():
    p = CompetitorPricePayload("M-3", "S-3", "DE", "EUR",
                               Decimal("79.00"), "gross", "retailer_de")
    rules = load_rules("rules/regional_overrides.yaml")
    first = evaluate_override(p, rules, Decimal("80.00"))
    second = evaluate_override(p, rules, Decimal("80.00"))
    assert first == second                              # retry-safe by construction
```

Run with `pytest -q`. For a fuller guard, snapshot a few hundred real payloads with analyst-approved outcomes and diff the evaluator's output against that golden file in CI — any precedence change then shows up as a failing assertion before it reaches production.

## Edge Cases & Gotchas

**Overlapping rules with equal priority.** Two rules at `priority: 10` make the winner depend on file order — non-deterministic in spirit even if `sorted` is stable. *Remediation:* reject duplicate priorities at load time, just as `load_rules` rejects duplicate ids:

```python
prios = [r.priority for r in rules]
if len(prios) != len(set(prios)):
    raise ValueError(f"Ambiguous precedence — duplicate priorities: {sorted(prios)}")
```

**`float` margin drift.** A `floor_margin_pct` of `12.5` applied with `float` yields `89.99999…`; over a catalog this rounds inconsistently. *Remediation:* keep money and percentages as `Decimal` and `quantize` to two places, as the evaluator does.

**Stale base price.** The override caps against `base_price`, but if the master MAP changed and the cache is stale, the cap is wrong. *Remediation:* tie an idempotency key to `master_id + region_code + rule_version` and invalidate on any version bump rather than on a TTL.

**Wildcard over-matching.** Omitting a condition makes it a wildcard, so a broad rule can swallow readings meant for a narrower one. *Remediation:* lint rule sets for rules with empty `conditions` and require at least `region` to be present.

## Performance Notes

Evaluation is `O(n)` in the number of rules per payload, and `n` is small (tens, not thousands), so the cost is dominated by the one-time `O(n log n)` sort. Hoist that sort out of the hot path: sort once at load and pass the ordered list in, turning per-payload work into a linear scan that runs in microseconds. Batch competitor feeds asynchronously — mirroring the broker patterns in [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/) — but keep rule evaluation synchronous per SKU so outcomes stay deterministic.

This linear approach holds until rule sets reach the high hundreds or conditions span many dimensions. At that point compile the rules into a decision tree or hand them to a dedicated engine such as [JSONLogic](https://jsonlogic.com/), cache the compiled graph, and invalidate it only on a version bump — the same trade-off the parent router documents for large precedence chains.

## Frequently Asked Questions

**Should regional overrides run before or after global price normalization?**
Before. A regional rule must intercept the base price first; global normalization is the fallback that runs only when no regional rule matches.

**How do I stop an override from landing on the wrong variant?**
Resolve every reading to a `master_id` through [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) first, and gate the evaluator behind a confidence threshold so low-confidence matches never trigger a price action.

**Can machine learning replace these rules?**
Predictive matching can flag anomalies and suggest new rules, but explicit override logic stays authoritative in production — MAP and tax obligations are legal constraints, not probabilistic ones.

## Related

- [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) — the parent router whose precedence and fallback contract this stage implements.
- [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) — resolves regional SKU suffixes to a master id so overrides target the right variant.
- [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) — supplies the `brand_category` values that MAP-enforcement conditions key on.
- [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) — reconciles gross/net prices so a VAT override compares like with like.
- [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) — guarantees every payload reaches the evaluator on one base currency.
