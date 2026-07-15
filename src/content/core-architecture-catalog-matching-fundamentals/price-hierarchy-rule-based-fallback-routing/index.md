---
title: Price Hierarchy & Rule-Based Fallback Routing
pageTitle: Price Hierarchy and Fallback Routing
description: Build a deterministic price hierarchy and rule-based fallback router — precedence chains, compiled predicates, staleness decay, threshold tables, and audit trails.
slug: price-hierarchy-rule-based-fallback-routing
type: guide
breadcrumb: Price Hierarchy & Fallback Routing
datePublished: 2025-09-22
dateModified: 2026-06-27
---

# Price Hierarchy & Rule-Based Fallback Routing

Raw competitor price ingestion is only half the battle. The deterministic transformation of scraped, noisy, or incomplete price signals into actionable, auditable pricing decisions requires a rigorously isolated evaluation layer that decides *which* price wins when several candidate values exist for the same product. This guide details a production-grade price hierarchy and fallback router that sits under [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/), consumes resolved identities from [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/), and reads from the canonical entity model defined in [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/). It targets Python developers building ingestion pipelines, e-commerce analysts configuring pricing logic, and infrastructure engineers hardening live systems.

<svg viewBox="0 0 900 588" role="img" aria-labelledby="casc-t casc-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="casc-t">Deterministic price precedence cascade for one canonical SKU</title>
  <desc id="casc-d">Resolved price candidates for a single canonical SKU enter an ordered rule chain. A confidence gate routes low-confidence matches straight to the cache and proxy tiers. Otherwise the engine walks six tiers top-down — contractual override, regional override, channel pricing, MAP floor, last-known-valid cache, and a terminal competitor proxy — and short-circuits at the first tier that returns a decision. Each emitting tier produces routing metadata: a fallback tier and a trigger reason such as REGIONAL_OVERRIDE, COMPLIANCE_VIOLATION, STALE_DATA, or DIRECT_MATCH.</desc>
  <defs>
    <marker id="casc-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/></marker>
    <marker id="casc-arr-teal" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-teal)"/></marker>
    <marker id="casc-arr-rose" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/></marker>
  </defs>
  <!-- input -->
  <rect x="150" y="14" width="300" height="42" rx="9" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)"/>
  <text x="300" y="32" text-anchor="middle" font-size="13" font-weight="700" fill="var(--c-ink)">Resolved price candidates</text>
  <text x="300" y="48" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">one canonical_sku · region · channel · confidence</text>
  <!-- confidence gate diamond -->
  <polygon points="300,60 326,80 300,100 274,80" fill="var(--c-surface-2)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
  <text x="300" y="84" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--c-ink)">conf?</text>
  <line x1="300" y1="56" x2="300" y2="60" stroke="var(--c-border-strong)" stroke-width="2" marker-end="url(#casc-arr)"/>
  <line x1="300" y1="100" x2="300" y2="112" stroke="var(--c-border-strong)" stroke-width="2" marker-end="url(#casc-arr)"/>
  <!-- low-confidence bypass down the left margin to LKV tier -->
  <path d="M274 80 L120 80 L120 440 L148 440" fill="none" stroke="var(--c-accent-amber)" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#casc-arr)"/>
  <text x="112" y="262" text-anchor="middle" font-size="11" font-weight="600" fill="var(--c-accent-amber-ink)" transform="rotate(-90 112 262)">match_confidence &lt; min → skip to LKV / proxy</text>
  <!-- precedence label -->
  <text x="64" y="118" font-size="11" font-weight="700" fill="var(--c-ink-soft)">precedence</text>
  <line x1="70" y1="126" x2="70" y2="540" stroke="var(--c-border)" stroke-width="1.5" stroke-dasharray="3 4"/>
  <text x="64" y="540" font-size="10.5" fill="var(--c-ink-soft)">first match wins</text>
  <!-- tiers: x=150 w=300 h=56, step 80 -->
  <g font-size="10.5">
    <!-- T1 -->
    <rect x="150" y="112" width="300" height="56" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="150" y="112" width="6" height="56" rx="3" fill="var(--c-accent-indigo)"/>
    <circle cx="174" cy="140" r="11" fill="var(--c-accent-indigo-50)" stroke="var(--c-accent-indigo)"/>
    <text x="174" y="144" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">1</text>
    <text x="196" y="136" font-size="13" font-weight="700" fill="var(--c-ink)">Contractual / B2B override</text>
    <text x="196" y="155" fill="var(--c-ink-soft)">key (sku, partner) → negotiated rate card</text>
    <!-- T2 -->
    <rect x="150" y="192" width="300" height="56" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="150" y="192" width="6" height="56" rx="3" fill="var(--c-accent-indigo)"/>
    <circle cx="174" cy="220" r="11" fill="var(--c-accent-indigo-50)" stroke="var(--c-accent-indigo)"/>
    <text x="174" y="224" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">2</text>
    <text x="196" y="216" font-size="13" font-weight="700" fill="var(--c-ink)">Regional override</text>
    <text x="196" y="235" fill="var(--c-ink-soft)">match region_code · geo-fence / VAT rule</text>
    <!-- T3 -->
    <rect x="150" y="272" width="300" height="56" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="150" y="272" width="6" height="56" rx="3" fill="var(--c-accent-indigo)"/>
    <circle cx="174" cy="300" r="11" fill="var(--c-accent-indigo-50)" stroke="var(--c-accent-indigo)"/>
    <text x="174" y="304" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">3</text>
    <text x="196" y="296" font-size="13" font-weight="700" fill="var(--c-ink)">Channel pricing</text>
    <text x="196" y="315" fill="var(--c-ink-soft)">key channel · dtc / marketplace / wholesale</text>
    <!-- T4 -->
    <rect x="150" y="352" width="300" height="56" rx="9" fill="var(--c-surface-2)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
    <rect x="150" y="352" width="6" height="56" rx="3" fill="var(--c-accent-amber)"/>
    <circle cx="174" cy="380" r="11" fill="var(--c-accent-amber-50)" stroke="var(--c-accent-amber)"/>
    <text x="174" y="384" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">4</text>
    <text x="196" y="376" font-size="13" font-weight="700" fill="var(--c-ink)">MAP / MSRP floor</text>
    <text x="196" y="395" fill="var(--c-ink-soft)">observed_price &lt; floor → clamp to floor</text>
    <!-- T5 -->
    <rect x="150" y="432" width="300" height="56" rx="9" fill="var(--c-surface-2)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
    <rect x="150" y="432" width="6" height="56" rx="3" fill="var(--c-accent-amber)"/>
    <circle cx="174" cy="460" r="11" fill="var(--c-accent-amber-50)" stroke="var(--c-accent-amber)"/>
    <text x="174" y="464" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">5</text>
    <text x="196" y="456" font-size="13" font-weight="700" fill="var(--c-ink)">Last-known-valid cache</text>
    <text x="196" y="475" fill="var(--c-ink-soft)">age ≤ TTL · decayed freshness weight</text>
    <!-- T6 -->
    <rect x="150" y="512" width="300" height="56" rx="9" fill="var(--c-surface-2)" stroke="var(--c-accent-rose)" stroke-width="1.5"/>
    <rect x="150" y="512" width="6" height="56" rx="3" fill="var(--c-accent-rose)"/>
    <circle cx="174" cy="540" r="11" fill="var(--c-accent-rose-50)" stroke="var(--c-accent-rose)"/>
    <text x="174" y="544" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">6</text>
    <text x="196" y="536" font-size="13" font-weight="700" fill="var(--c-ink)">Competitor proxy · terminal</text>
    <text x="196" y="555" fill="var(--c-ink-soft)">always returns a Decision (total chain)</text>
  </g>
  <!-- fall-through connectors between tiers at x=300 -->
  <g stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="300" y1="168" x2="300" y2="192" marker-end="url(#casc-arr)"/>
    <line x1="300" y1="248" x2="300" y2="272" marker-end="url(#casc-arr)"/>
    <line x1="300" y1="328" x2="300" y2="352" marker-end="url(#casc-arr)"/>
    <line x1="300" y1="408" x2="300" y2="432" marker-end="url(#casc-arr)"/>
    <line x1="300" y1="488" x2="300" y2="512" marker-end="url(#casc-arr)"/>
  </g>
  <g font-size="9.5" fill="var(--c-ink-soft)" text-anchor="start">
    <text x="312" y="184">None ↓</text>
    <text x="312" y="264">None ↓</text>
    <text x="312" y="344">None ↓</text>
    <text x="312" y="424">None ↓</text>
    <text x="312" y="504">None ↓</text>
  </g>
  <!-- emit arrows (match → decision) and decision chips, x chip 500..884 -->
  <g>
    <line x1="450" y1="140" x2="498" y2="140" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#casc-arr-teal)"/>
    <line x1="450" y1="220" x2="498" y2="220" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#casc-arr-teal)"/>
    <line x1="450" y1="300" x2="498" y2="300" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#casc-arr-teal)"/>
    <line x1="450" y1="380" x2="498" y2="380" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#casc-arr-teal)"/>
    <line x1="450" y1="460" x2="498" y2="460" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#casc-arr-teal)"/>
    <line x1="450" y1="540" x2="498" y2="540" stroke="var(--c-accent-rose)" stroke-width="2" marker-end="url(#casc-arr-rose)"/>
  </g>
  <text x="690" y="100" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--c-ink-soft)">Emitted routing decision</text>
  <g font-size="10.5">
    <rect x="500" y="120" width="384" height="40" rx="7" fill="var(--c-surface-tint)" stroke="var(--c-border)"/>
    <text x="514" y="138" font-size="11" font-weight="700" fill="var(--c-ink)">tier = contract</text>
    <text x="514" y="153" fill="var(--c-ink-soft)">rule contract.b2b · supersedes market price</text>
    <rect x="500" y="200" width="384" height="40" rx="7" fill="var(--c-surface-tint)" stroke="var(--c-border)"/>
    <text x="514" y="218" font-size="11" font-weight="700" fill="var(--c-ink)">tier = regional</text>
    <text x="514" y="233" fill="var(--c-accent-indigo-ink)">reason REGIONAL_OVERRIDE</text>
    <rect x="500" y="280" width="384" height="40" rx="7" fill="var(--c-surface-tint)" stroke="var(--c-border)"/>
    <text x="514" y="298" font-size="11" font-weight="700" fill="var(--c-ink)">tier = channel</text>
    <text x="514" y="313" fill="var(--c-ink-soft)">rule channel.target</text>
    <rect x="500" y="360" width="384" height="40" rx="7" fill="var(--c-surface-tint)" stroke="var(--c-border)"/>
    <text x="514" y="378" font-size="11" font-weight="700" fill="var(--c-ink)">tier = map</text>
    <text x="514" y="393" fill="var(--c-accent-amber-ink)">reason COMPLIANCE_VIOLATION</text>
    <rect x="500" y="440" width="384" height="40" rx="7" fill="var(--c-surface-tint)" stroke="var(--c-border)"/>
    <text x="514" y="458" font-size="11" font-weight="700" fill="var(--c-ink)">tier = last_known_valid</text>
    <text x="514" y="473" fill="var(--c-accent-amber-ink)">reason STALE_DATA · freshness ↓</text>
    <rect x="500" y="520" width="384" height="40" rx="7" fill="var(--c-surface-tint)" stroke="var(--c-border)"/>
    <text x="514" y="538" font-size="11" font-weight="700" fill="var(--c-ink)">tier = competitor</text>
    <text x="514" y="553" fill="var(--c-accent-rose-ink)">DIRECT_MATCH or proxy estimate</text>
  </g>
</svg>

## Problem Framing & Prerequisites

Without a dedicated routing layer, pricing logic leaks into scraping runners and catalog workers, and the system loses its single source of truth for "what price applies right now." The symptoms are predictable: a flash-sale anomaly from one retailer overwrites a negotiated B2B rate, a stale cache silently undercuts a MAP floor, and nobody can explain after the fact why a SKU repriced. The router exists to make that decision *once*, deterministically, with a recorded reason.

The component must operate as a stateless, horizontally scalable worker pool, communicating exclusively via a message broker (Kafka, RabbitMQ, or AWS SQS) with strict schema contracts. Three upstream stages must run before it. First, ingestion delivers immutable, source-tagged payloads — covered in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — so every routed price traces back to a URL and scrape timestamp. Second, normalization must have reconciled currency and unit basis: the [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) stage, including [currency conversion and exchange-rate sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) and [tax and shipping-cost normalization](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/), guarantees the router compares like-for-like figures rather than mixing a tax-inclusive EUR price with a bare USD one. Third, identity resolution must have attached a confidence score, because a low-confidence match should never be allowed to drive a live price.

Ingress payloads are validated against a formal contract before entering the evaluation queue. Pydantic models (or the equivalent [JSON Schema](https://json-schema.org/) definition) enforce type safety and predictable routing; anything that fails validation goes to a dead-letter queue rather than the evaluator.

```python
from pydantic import BaseModel, Field
from typing import Optional

class PriceCandidate(BaseModel):
    canonical_sku: str                 # resolved internal identifier
    gtin: Optional[str] = None
    mpn: Optional[str] = None
    competitor_id: str                 # source of this observation
    region_code: str                   # ISO-3166, drives regional overrides
    channel: str                       # "dtc", "marketplace", "wholesale"
    observed_price: float              # already normalized to base currency
    currency: str                      # base currency after conversion
    availability_flag: bool
    shipping_cost: float = 0.0
    scrape_timestamp: str              # ISO-8601, for staleness + audit
    match_confidence: float = Field(ge=0.0, le=1.0)  # from SKU alignment
```

By enforcing strict boundaries, scraper instability, anti-bot throttling, or DOM parsing failures never cascade into live pricing decisions. Downstream consumers — dashboards, automated repricers, alerting systems — receive only normalized outputs carrying explicit routing metadata (`applied_rule_id`, `fallback_tier`, `data_freshness_score`, `evaluation_trace_id`). This isolation enables independent deployment cycles, targeted load testing, and precise observability without disturbing the broader pipeline.

## Algorithm or Architecture Detail

Price hierarchy evaluation is fundamentally a precedence-resolution problem. Unlike the probabilistic scoring in catalog matching, fallback routing must be fully deterministic, auditable, and reversible: the same inputs must always produce the same applied price and the same recorded reason. Model the rule set as an ordered chain of predicates that short-circuits at the first satisfied condition, rather than a tangle of nested conditionals scattered across services.

The canonical precedence stack for enterprise retail typically reads top-down:

1. **Contractual / B2B overrides** — volume discounts, negotiated rate cards, and partner-specific agreements that legally supersede any observed market price. Region- and customer-tier variations of these overrides are handled in the child guide on [setting up price override rules for regional variants](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/setting-up-price-override-rules-for-regional-variants/).
2. **Regional regulatory or promotional overrides** — tax jurisdictions, VAT thresholds, geo-fenced promotions, and localized compliance mandates keyed on `region_code`.
3. **Channel-specific pricing** — marketplace fee absorption, DTC margin targets, and wholesale distributor floors keyed on `channel`.
4. **MSRP / MAP compliance floors** — automated guardrails that prevent brand devaluation and retailer-agreement violations.
5. **Last-known-valid (LKV) cached baseline** — a time-bound historical price used when live signals degrade.
6. **Competitor-derived proxy pricing** — algorithmic estimation when direct identity alignment fails.

Each tier is a small, pure function returning either a decision or `None` (meaning "I do not apply, continue"). The engine walks them in order and stops at the first hit:

```python
from dataclasses import dataclass
from typing import Callable, Optional

@dataclass(frozen=True)
class Decision:
    price: float
    rule_id: str
    tier: str
    reason: str

# Each rule: (candidate, context) -> Decision | None
Rule = Callable[[PriceCandidate, "RoutingContext"], Optional[Decision]]

def route(candidate: PriceCandidate, ctx: "RoutingContext",
          chain: list[Rule]) -> Decision:
    for rule in chain:                       # ordered, highest precedence first
        decision = rule(candidate, ctx)
        if decision is not None:             # short-circuit on first match
            return decision
    # The chain MUST be total: a terminal proxy rule always returns a Decision.
    raise RoutingError(f"no rule matched {candidate.canonical_sku}")
```

The confidence score acts as a gate before the competitive tiers ever run. A match below the per-category cutoff bypasses direct competitor pricing entirely and routes to LKV or proxy, so a shaky alignment can never misprice live inventory:

```python
def competitor_price_rule(c: PriceCandidate, ctx) -> Optional[Decision]:
    if c.match_confidence < ctx.min_confidence:   # gate on alignment quality
        return None                               # defer to LKV / proxy tiers
    if not c.availability_flag:
        return None                               # out-of-stock is not a price
    return Decision(c.observed_price, "competitor.direct",
                    tier="competitor", reason="DIRECT_MATCH")
```

The data-structure choice matters. Representing the chain as an explicit ordered list — rather than nested `if`/`elif` — keeps precedence reviewable in code review, makes every tier independently unit-testable, and lets the chain be assembled from versioned configuration at deploy time. Short-circuit evaluation keeps the common case (a confident direct match) at `O(1)` in tiers traversed, while degraded SKUs pay only for the tiers they actually fall through.

## Candidate Generation & Compute Optimization

A naive router re-evaluates every rule predicate for every payload, re-parses threshold configuration on each message, and hits the database for floors and caches inline. At tens of thousands of SKUs per refresh cycle that collapses the p95 budget. The optimization is to precompute and index everything that does not change per-message, so the hot path touches only in-memory structures.

Compile the rule chain once at worker startup and key the catalog-specific parameters (MAP floor, contractual rate, channel target) by `canonical_sku` in a `RoutingContext` loaded into memory or a co-located Redis cluster:

```python
@dataclass
class RoutingContext:
    min_confidence: float
    map_floors: dict[str, float]           # sku -> MAP floor
    contracts: dict[tuple[str, str], float]  # (sku, partner) -> agreed price
    lkv_ttl_seconds: int
    decay_half_life_seconds: int

def build_context(config, snapshot) -> RoutingContext:
    """Materialize all per-SKU parameters ONCE per deployment / refresh."""
    return RoutingContext(
        min_confidence=config["min_confidence"],
        map_floors=snapshot.map_floors(),        # bulk-loaded, not per-message
        contracts=snapshot.contracts(),
        lkv_ttl_seconds=config["lkv_ttl"],
        decay_half_life_seconds=config["decay_half_life"],
    )
```

Three patterns keep routing decisions under a 50 ms p95:

- **Precompiled predicates.** Parse the declarative rule definition (JSON/YAML) into closures at startup, never per message. The hot path calls functions, not an interpreter.
- **Indexed lookups, not scans.** Floors, contracts, and category mappings are dictionary lookups keyed on the canonical identifier and `region_code`; nothing iterates the catalog at evaluation time.
- **Cached LKV with a staleness decay function.** The fallback price is not a flat cached value — it is exponentially discounted toward a conservative baseline as it ages, so a long scraper outage gradually loses influence instead of pinning a stale figure.

```python
import math, time

def lkv_rule(c: PriceCandidate, ctx: RoutingContext) -> Optional[Decision]:
    cached = ctx_cache_get(c.canonical_sku, c.region_code)   # O(1) KV read
    if cached is None:
        return None
    age = time.time() - cached.observed_at
    if age > ctx.lkv_ttl_seconds:
        return None                                          # too stale, fall through
    # Exponential decay weights newer observations far above older ones.
    weight = math.exp(-math.log(2) * age / ctx.decay_half_life_seconds)
    freshness = round(weight, 4)
    return Decision(cached.price, "lkv.cached", tier="last_known_valid",
                    reason="STALE_DATA", )  # freshness recorded in audit
```

<svg viewBox="0 0 760 320" role="img" aria-labelledby="decay-t decay-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="decay-t">Exponential staleness decay of a cached fallback price</title>
  <desc id="decay-d">The freshness weight of a last-known-valid cached price starts at 1.0 and decays exponentially with the price's age. It crosses 0.5 at one decay half-life, continuing to fall toward zero. A vertical TTL cutoff marks the point where the cached tier stops applying and the chain falls through to the competitor proxy estimate rather than serving a frozen value.</desc>
  <defs>
    <marker id="decay-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/></marker>
  </defs>
  <!-- axes -->
  <line x1="70" y1="30" x2="70" y2="250" stroke="var(--c-border-strong)" stroke-width="1.5"/>
  <line x1="70" y1="250" x2="700" y2="250" stroke="var(--c-border-strong)" stroke-width="1.5" marker-end="url(#decay-arr)"/>
  <text x="40" y="30" text-anchor="end" font-size="10.5" fill="var(--c-ink-soft)">1.0</text>
  <text x="40" y="144" text-anchor="end" font-size="10.5" fill="var(--c-ink-soft)">0.5</text>
  <text x="40" y="254" text-anchor="end" font-size="10.5" fill="var(--c-ink-soft)">0.0</text>
  <line x1="66" y1="140" x2="70" y2="140" stroke="var(--c-border-strong)" stroke-width="1.5"/>
  <text x="22" y="146" text-anchor="middle" font-size="11" font-weight="600" fill="var(--c-ink-soft)" transform="rotate(-90 22 146)">freshness weight</text>
  <text x="385" y="285" text-anchor="middle" font-size="11" font-weight="600" fill="var(--c-ink-soft)">price age  →  (decay half-lives)</text>
  <g font-size="9.5" fill="var(--c-ink-soft)" text-anchor="middle">
    <text x="192" y="266">1×</text>
    <text x="314" y="266">2×</text>
    <text x="436" y="266">3×</text>
    <text x="558" y="266">4×</text>
    <text x="680" y="266">5×</text>
  </g>
  <!-- TTL cutoff: stale region beyond, fall through to proxy -->
  <rect x="436" y="30" width="244" height="220" fill="var(--c-accent-rose-50)" opacity="0.5"/>
  <line x1="436" y1="30" x2="436" y2="250" stroke="var(--c-accent-rose)" stroke-width="1.5" stroke-dasharray="5 4"/>
  <text x="442" y="46" font-size="10.5" font-weight="700" fill="var(--c-accent-rose-ink)">LKV TTL</text>
  <text x="442" y="61" font-size="9.5" fill="var(--c-accent-rose-ink)">past here → fall through to proxy</text>
  <!-- half-life guide -->
  <line x1="70" y1="140" x2="192" y2="140" stroke="var(--c-accent-amber)" stroke-width="1" stroke-dasharray="3 3"/>
  <line x1="192" y1="140" x2="192" y2="250" stroke="var(--c-accent-amber)" stroke-width="1" stroke-dasharray="3 3"/>
  <text x="198" y="134" font-size="9.5" font-weight="600" fill="var(--c-accent-amber-ink)">half-life · weight 0.5</text>
  <!-- decay curve weight = exp(-ln2 * h) -->
  <path d="M70 30 L131 94 L192 140 L253 172 L314 195 L375 211 L436 222 L497 230 L558 236 L619 239 L680 243"
        fill="none" stroke="var(--c-accent-teal)" stroke-width="2.5"/>
  <circle cx="70" cy="30" r="3.5" fill="var(--c-accent-teal)"/>
  <circle cx="192" cy="140" r="3.5" fill="var(--c-accent-amber)"/>
  <text x="84" y="26" font-size="10" fill="var(--c-accent-teal-ink)" font-weight="600">fresh observation</text>
</svg>

Batch scoring should run as a broker consumer scaled against queue depth — the same async patterns documented in [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/). When direct signals are missing entirely, the terminal proxy tier can lean on an [official API fallback source](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) before resorting to a purely algorithmic estimate.

## Configuration & Threshold Tuning

Fallback routing is a strategic trade-off, not a single safety net, and the knobs are category-specific. High-velocity electronics tolerate almost no stale-price exposure and demand tight TTLs; commoditized consumables can ride a cached baseline far longer without competitive harm. Store every value below as versioned configuration — never as inline constants — so a later investigation can reconstruct exactly which settings produced a given decision.

| Category | Min match confidence | LKV TTL | Decay half-life | MAP enforcement | Proxy markup band | Notes |
|---|---|---|---|---|---|---|
| Consumer electronics | 0.92 | 6 h | 2 h | Hard block | ±3% | Flash-sale anomalies must not overwrite contract prices |
| Apparel & footwear | 0.85 | 24 h | 8 h | Soft warn | ±8% | Seasonal markdowns widen the acceptable band |
| Grocery & consumables | 0.88 | 12 h | 4 h | Soft warn | ±5% | Requires upstream unit-price normalization |
| Home & furniture | 0.86 | 48 h | 18 h | Hard block | ±6% | Low refresh cadence justifies long TTL |
| Media & books | 0.95 | 24 h | 12 h | Hard block | ±2% | Prefer exact identifier; proxy is rare |

The trade-offs each row encodes:

- **Freshness vs. stability.** Aggressive fallback to LKV prevents volatility during scraper outages but risks competitive lag. The decay half-life is the dial: a short half-life discounts stale prices quickly toward a conservative baseline.
- **Compliance vs. competitiveness.** Hard MAP floors protect brand equity but can cost conversions when competitors undercut. Use soft warnings to inform analysts while enforcing hard blocks only for automated repricers, so a human can still override at the margin.
- **Compute vs. latency.** Deep cross-platform resolution improves accuracy but adds evaluation time; precompute category mappings (see [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/)) and cache resolution graphs to keep the hot path fast.

Calibrate `min_confidence` against a labeled ground-truth sample per vertical rather than guessing a round number, and re-check it whenever a vendor changes its title format or a source's reliability shifts. Predictive models can anticipate price gaps before they manifest, but they must *augment* the deterministic chain, never replace it — in regulated or high-stakes pricing, the rule-based path remains the production baseline of record.

## Failure Modes & Mitigations

Routing fails in characteristic, repeatable ways. Each has a concrete guard that belongs in code, not in a runbook footnote.

- **Flash-sale anomalies overwriting contracts.** A competitor's two-hour doorbuster arrives as a legitimate `observed_price` and, without precedence, can undercut a negotiated B2B rate. Mitigation: contractual and MAP tiers sit *above* the competitor tier in the chain, so a short-circuit there means the anomaly is never even considered. Pair this with [statistical outlier detection](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) upstream to flag the anomaly before it reaches routing.
- **Currency or tax drift.** A price that skipped normalization compares a tax-inclusive figure against a bare one and trips a false MAP violation. Mitigation: reject any candidate whose `currency` is not the configured base, and treat unnormalized payloads as schema failures.
- **Stale-cache lock-in.** A prolonged outage leaves LKV pinning an obsolete price indefinitely. Mitigation: the TTL hard-stops the cached tier and the decay function bleeds its weight; once past TTL the chain falls through to the proxy estimate rather than serving a frozen value.
- **Non-total chains.** A SKU matches no tier and the router raises mid-batch. Mitigation: the terminal proxy rule must *always* return a `Decision`; assert chain totality in a startup self-test against a synthetic catalog.

```python
def map_floor_rule(c: PriceCandidate, ctx: RoutingContext) -> Optional[Decision]:
    floor = ctx.map_floors.get(c.canonical_sku)
    if floor is None:
        return None
    if c.currency != ctx.base_currency:
        raise RoutingError("unnormalized currency reached router")  # fail loud
    if c.observed_price < floor:
        # Enforce the floor rather than publishing a violating price.
        return Decision(floor, "compliance.map_floor", tier="map",
                        reason="COMPLIANCE_VIOLATION")
    return None
```

When a candidate lands below the confidence gate, the router does not guess — it defers to LKV or proxy and records the deferral, exactly as the SKU-alignment stage routes review-band scores here for deterministic tie-breaking.

## Compliance & Auditability

Every pricing decision must be reconstructable. In regulated markets or multi-channel retail, unexplainable fluctuations trigger compliance reviews, partner disputes, and revenue leakage. The router emits a structured, deterministic record for every evaluated payload — this is what defends a pricing strategy during an audit or an SLA dispute.

Emit distributed traces via the [OpenTelemetry](https://opentelemetry.io/docs/) standard and persist an append-only audit record capturing:

- `rule_chain_evaluated` — the ordered list of tiers checked before the hit
- `fallback_trigger_reason` — an explicit enum (`STALE_DATA`, `COMPLIANCE_VIOLATION`, `LOW_MATCH_CONFIDENCE`, `REGIONAL_OVERRIDE`, `DIRECT_MATCH`)
- `audit_hash` — a cryptographic signature over the input payload, applied rule, and timestamp
- `margin_impact_delta` — the projected P&L shift relative to the previously valid price

```python
audit_record = {
    "canonical_sku": candidate.canonical_sku,
    "region_code": candidate.region_code,
    "applied_rule_id": decision.rule_id,
    "fallback_tier": decision.tier,
    "fallback_trigger_reason": decision.reason,
    "rule_chain_evaluated": ["contract", "regional", "channel", "map"],
    "data_freshness_score": 1.0,
    "chain_version": "electronics-v7",
    "scrape_timestamp": candidate.scrape_timestamp,
    "evaluation_trace_id": trace_id,
}
```

Store traces in an append-only log (CloudWatch, Datadog, or a dedicated PostgreSQL table with row-level security) and retain them for the full audit window your jurisdiction requires. Logs redact or hash any PII, and the precedence chain itself is version-controlled so a given decision is reproducible across pricing-model iterations — a change to a threshold or tier order must bump `chain_version` and propagate into the record. For analysts, expose a queryable interface that correlates `applied_rule_id` with conversion-rate shifts, enabling rapid hypothesis testing without engineering intervention. Scraping compliance — `robots.txt`, rate limits, data-use terms — is owned upstream; the router inherits the obligation to preserve that lineage end-to-end.

## Deployment Checklist

- [ ] Enforce the `PriceCandidate` schema on all inbound payloads; route validation failures to a dead-letter queue.
- [ ] Reject any candidate not already normalized to the configured base currency and unit basis.
- [ ] Assemble the precedence chain from versioned configuration and assert it is total at startup against a synthetic catalog.
- [ ] Gate competitor tiers on `match_confidence`; below-threshold SKUs must bypass direct pricing to LKV or proxy.
- [ ] Place contractual and MAP tiers above competitor tiers so flash-sale anomalies can never override them.
- [ ] Set category-specific TTLs and decay half-lives; precompute per-SKU floors, contracts, and mappings into memory.
- [ ] Enforce hard MAP blocks for automated repricers; surface soft warnings to human analysts.
- [ ] Emit a versioned audit record — chain evaluated, trigger reason, audit hash — for every decision.
- [ ] Guarantee idempotency: identical inputs yield identical applied prices and identical recorded reasons.
- [ ] Keep p95 routing latency under budget by holding the hot path to in-memory lookups and precompiled predicates.

A production-grade price hierarchy and fallback router turns chaotic competitor intelligence into a controlled, auditable pricing engine. By decoupling ingestion from evaluation, enforcing schema contracts, ordering deterministic precedence chains, and hardening fallback state with TTLs and decay, retail teams scale price monitoring without sacrificing compliance or margin integrity — and the routing layer remains the foundational control plane that keeps every published price deterministic, reversible, and explainable.

## Related

- [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) — the parent guide that frames how matched records become a comparable, routable price feed.
- [Setting Up Price Override Rules for Regional Variants](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/setting-up-price-override-rules-for-regional-variants/) — the step-by-step build for the regional and customer-tier override tiers at the top of the chain.
- [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) — produces the confidence score that gates the competitor pricing tiers.
- [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) — the canonical entity model the router reads floors and contracts against.
- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — flags flash-sale anomalies before they reach the precedence chain.
