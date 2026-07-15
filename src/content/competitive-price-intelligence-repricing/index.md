---
title: Competitive Price Intelligence & Repricing
pageTitle: Competitive Price Intelligence & Repricing
description: A production architecture for turning clean, matched, normalized competitor prices into competitive intelligence and auditable automated repricing — data model, decision engine, analytics, and guardrails.
slug: competitive-price-intelligence-repricing
type: overview
breadcrumb: Competitive Price Intelligence & Repricing
datePublished: 2026-07-15
dateModified: 2026-07-15
---

# Competitive Price Intelligence & Repricing: From Clean Prices to Auditable Price Actions

Every prior stage on this site exists to make this one possible. Once competitor prices have been scraped, matched, and normalized, they become raw material for decisions — where you sit against the market, how demand responds to your price, and what your price should be next. This is the action and analytics layer of price intelligence: the place where a stream of clean observations turns into a competitive index, a repricing decision, and a price pushed to a channel. It is written for pricing strategists, retail tech teams, and the Python engineers who build the decision loop. Start from the [price monitoring home overview](https://www.price-monitoring.org/) for the full map, because this layer only works when it sits downstream of three others: prices arrive through [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/), are joined to your own SKUs through [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/), and are made comparable — currency, tax, promotions, unit pricing — through [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/). Everything below assumes those guarantees already hold: a price here is matched to a known SKU, denominated in your base currency, and stripped of promo noise. Feed this engine a dirty price and it will confidently reprice against a fiction.

## 1. The Intelligence-to-Action Loop

Repricing is not a report; it is a closed control loop. Normalized price observations are assembled into a per-SKU competitor set, reduced to a positioning index, run through a decision engine that combines rules with guardrails, pushed to sales channels, and then monitored so the outcome feeds the next cycle. Treat any of these stages as a one-shot script and the system either oscillates, breaches a contractual floor, or reprices against week-old data. The loop is the architecture.

<figure class="diagram">
<svg viewBox="0 0 920 380" role="img" aria-labelledby="cp-title cp-desc" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
<title id="cp-title">The competitive intelligence to repricing action loop</title>
<desc id="cp-desc">A closed control loop. Normalized price observations flow into competitor set assembly, then into a price index and positioning stage. That feeds a repricing decision engine that combines strategy rules with cost-floor and MAP guardrails to emit a proposed price. The proposal is pushed to sales channels, and outcome monitoring measures the result. A feedback edge carries observed outcomes and fresh observations back to the decision engine, closing the loop. A guardrail block sits beneath the decision engine as a hard gate on every proposal.</desc>
<style>
  .cp-box{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.6}
  .cp-obs{fill:var(--c-accent-teal-50);stroke:var(--c-accent-teal);stroke-width:1.6}
  .cp-eng{fill:var(--c-accent-indigo-50);stroke:var(--c-accent-indigo);stroke-width:1.6}
  .cp-guard{fill:var(--c-accent-rose-50);stroke:var(--c-danger);stroke-width:1.6}
  .cp-out{fill:var(--c-accent-amber-50);stroke:var(--c-accent-amber);stroke-width:1.6}
  .cp-t{fill:var(--c-ink);font:600 13px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .cp-sub{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .cp-edge{fill:none;stroke:var(--c-ink-soft);stroke-width:1.6}
  .cp-fb{fill:none;stroke:var(--c-accent-teal-ink);stroke-width:1.6;stroke-dasharray:5 4}
  .cp-lab{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .cp-labbg{fill:var(--c-surface)}
  .cp-arrow{fill:var(--c-ink-soft)}
  .cp-arrowfb{fill:var(--c-accent-teal-ink)}
</style>
<defs>
<marker id="cp-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="cp-arrow" d="M0,0 L10,5 L0,10 z"></path></marker>
<marker id="cp-ahfb" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="cp-arrowfb" d="M0,0 L10,5 L0,10 z"></path></marker>
</defs>
<!-- top row forward edges -->
<line class="cp-edge" x1="170" y1="86" x2="200" y2="86" marker-end="url(#cp-ah)"></line>
<line class="cp-edge" x1="360" y1="86" x2="390" y2="86" marker-end="url(#cp-ah)"></line>
<line class="cp-edge" x1="550" y1="86" x2="580" y2="86" marker-end="url(#cp-ah)"></line>
<!-- decision engine down to channels -->
<line class="cp-edge" x1="670" y1="128" x2="670" y2="188" marker-end="url(#cp-ah)"></line>
<rect class="cp-labbg" x="676" y="150" width="94" height="14"></rect>
<text class="cp-lab" x="723" y="161">proposed price</text>
<!-- channels to monitoring -->
<line class="cp-edge" x1="580" y1="215" x2="410" y2="215" marker-end="url(#cp-ah)"></line>
<rect class="cp-labbg" x="452" y="201" width="86" height="14"></rect>
<text class="cp-lab" x="495" y="212">list price live</text>
<!-- guardrail gate: engine proposal routed through guardrails via the right margin -->
<path class="cp-edge" d="M760 86 C 814 86 814 297 763 297" marker-end="url(#cp-ah)"></path>
<rect class="cp-labbg" x="790" y="184" width="38" height="14"></rect>
<text class="cp-lab" x="809" y="195">gate</text>
<!-- feedback loop monitoring back to engine -->
<path class="cp-fb" d="M280 242 C 280 320 620 330 660 250" marker-end="url(#cp-ahfb)"></path>
<rect class="cp-labbg" x="420" y="318" width="150" height="14"></rect>
<text class="cp-lab" x="495" y="329">observed outcome + fresh prices</text>
<!-- top row nodes -->
<rect class="cp-obs" x="20" y="59" width="150" height="54" rx="10"></rect>
<text class="cp-t" x="95" y="83">Normalized</text><text class="cp-sub" x="95" y="100">price observations</text>
<rect class="cp-box" x="200" y="59" width="160" height="54" rx="10"></rect>
<text class="cp-t" x="280" y="83">Competitor set</text><text class="cp-sub" x="280" y="100">assembly per SKU</text>
<rect class="cp-box" x="390" y="59" width="160" height="54" rx="10"></rect>
<text class="cp-t" x="470" y="83">Price index</text><text class="cp-sub" x="470" y="100">positioning</text>
<rect class="cp-eng" x="580" y="59" width="180" height="54" rx="10"></rect>
<text class="cp-t" x="670" y="83">Decision engine</text><text class="cp-sub" x="670" y="100">rules + guardrails</text>
<!-- second row nodes -->
<rect class="cp-out" x="580" y="188" width="180" height="54" rx="10"></rect>
<text class="cp-t" x="670" y="212">Price push</text><text class="cp-sub" x="670" y="229">to channels</text>
<rect class="cp-box" x="230" y="188" width="180" height="54" rx="10"></rect>
<text class="cp-t" x="320" y="212">Outcome</text><text class="cp-sub" x="320" y="229">monitoring</text>
<!-- guardrail block -->
<rect class="cp-guard" x="580" y="272" width="180" height="50" rx="10"></rect>
<text class="cp-t" x="670" y="294">Guardrails</text><text class="cp-sub" x="670" y="311">cost floor · MAP · caps</text>
</svg>
<figcaption>The loop is the architecture: observations become a competitor set, then an index, then a guarded decision, then a live price, then a measured outcome that re-enters the engine. Guardrails are a hard gate every proposal passes, not an afterthought.</figcaption>
</figure>

The single most important property of this loop is that it is *driven by data it does not itself produce*. Ingestion decides freshness, matching decides which competitor rows are even eligible to enter a SKU's competitor set, and normalization decides whether two prices are comparable at all. A repricing engine is therefore only as trustworthy as the confidence scores handed to it upstream — a low-confidence catalog match (see [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/)) should never be allowed to move a live price without a human in the loop. Carry that provenance through every stage so that when a price moves, you can name exactly which observations moved it.

## 2. The Canonical Price-Intelligence Data Model

Just as the acquisition layer standardizes on one `CanonicalPrice`, this layer standardizes on a small set of decision-time objects. The atom is a `PriceObservation`: a single competitor's normalized price for one of *our* SKUs at a point in time. It is deliberately post-matching and post-normalization — it references `our_sku` (resolved by the catalog layer) and carries a `normalized_price` already reduced to base currency with tax and promotions handled by the [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/). Two flags earn their place in the atom because they gate downstream decisions: `in_stock`, because an out-of-stock competitor is not really competing on price and should usually be excluded from the index, and `is_map_floor`, marking that the observed value is a known minimum advertised price rather than a freely set market price.

```python
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from statistics import median

@dataclass(frozen=True)
class PriceObservation:
    competitor_id: str
    our_sku: str                 # resolved by the catalog-matching layer
    match_confidence: float      # 0..1, carried from the matcher
    normalized_price: Decimal    # base currency, tax/promo normalized
    currency: str                # ISO 4217, expected == base currency
    captured_at: datetime        # tz-aware UTC
    in_stock: bool
    is_map_floor: bool = False   # observed value is a known MAP minimum

    def is_fresh(self, now: datetime, max_age_hours: float) -> bool:
        age = (now - self.captured_at).total_seconds() / 3600
        return age <= max_age_hours


@dataclass(frozen=True)
class CompetitorSet:
    our_sku: str
    observations: tuple[PriceObservation, ...]
    assembled_at: datetime

    def eligible(self, now: datetime, max_age_hours: float,
                 min_confidence: float) -> list[PriceObservation]:
        # Only fresh, high-confidence, in-stock rows shape the index.
        return [o for o in self.observations
                if o.is_fresh(now, max_age_hours)
                and o.match_confidence >= min_confidence
                and o.in_stock]
```

From an eligible competitor set you derive a **price index** — a small, explicit reduction of the market to a handful of numbers a decision can be made against. Compute the market median and minimum, and express your own price as a ratio against them; a `positioning_index` of `1.00` means you are exactly at the market median, `1.08` means eight percent above it.

```python
@dataclass(frozen=True)
class PriceIndex:
    our_sku: str
    our_price: Decimal
    market_min: Decimal
    market_median: Decimal
    n_competitors: int
    positioning_index: Decimal   # our_price / market_median
    computed_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

def build_index(cs: CompetitorSet, our_price: Decimal, now: datetime,
                max_age_hours: float = 24.0, min_confidence: float = 0.85) -> PriceIndex | None:
    rows = cs.eligible(now, max_age_hours, min_confidence)
    if not rows:
        return None  # no eligible signal -> do NOT reprice, hold last price
    prices = sorted(o.normalized_price for o in rows)
    med = Decimal(median(prices))
    return PriceIndex(
        our_sku=cs.our_sku, our_price=our_price,
        market_min=prices[0], market_median=med, n_competitors=len(prices),
        positioning_index=(our_price / med).quantize(Decimal("0.001")),
    )
# build_index(...) -> PriceIndex(our_sku='SKU-1', our_price=Decimal('27.99'),
#   market_min=Decimal('24.50'), market_median=Decimal('26.00'),
#   n_competitors=5, positioning_index=Decimal('1.077'), ...)
```

The critical design choice is the `None` return: an empty eligible set is not a reason to reprice to some default, it is a reason to *hold the last known price and raise a coverage alert*. Repricing against zero competitors is how a single stale or mismatched row silently becomes your whole market. The index is the analytical surface every later stage reads from; the mechanics of computing it robustly across sparse and skewed markets are the subject of [Building a Competitive Price Index](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/building-a-competitive-price-index/).

## 3. Core Mechanic: The Repricing Decision Engine

The heart of this layer is a function that takes a `PriceIndex`, a cost floor, and a strategy, and returns a new price with a full explanation of *why*. Three properties are non-negotiable, and they are what separate a repricing engine from a `while` loop that chases the cheapest competitor into the ground.

**Deterministic.** Given the same index, cost, and strategy version, the engine must produce the same price every time. No wall-clock reads inside the decision, no un-seeded randomness, no hidden dependence on call order. Determinism is what makes a reprice reproducible in a test and defensible in an audit.

**Auditable.** The engine returns not just a number but a `RepricingDecision` recording the inputs, the rule that fired, every guardrail that clamped the result, and the strategy version. A price change you cannot explain a week later is a liability, not an optimization.

**Idempotent.** Running the engine twice on an unchanged world is a no-op — it proposes the price already live and emits no channel update. Idempotence is what lets you run the loop on a tight cadence without generating a storm of identical writes, and it is the backbone of debouncing in section 5.

```python
from enum import Enum

class Strategy(str, Enum):
    beat_min = "beat_min"          # undercut market minimum by a delta
    match_median = "match_median"  # track the market median
    premium = "premium"            # hold a fixed premium over median

@dataclass(frozen=True)
class RepricingDecision:
    our_sku: str
    old_price: Decimal
    new_price: Decimal
    strategy: Strategy
    rule_fired: str
    guardrails_applied: tuple[str, ...]
    index_snapshot: PriceIndex
    strategy_version: str
    def changed(self) -> bool:
        return self.new_price != self.old_price

def decide(idx: PriceIndex, cost_floor: Decimal, strategy: Strategy,
           beat_delta: Decimal = Decimal("0.01"),
           premium: Decimal = Decimal("1.05"),
           max_move_pct: Decimal = Decimal("0.15"),
           strategy_version: str = "v3") -> RepricingDecision:
    # 1. Strategy proposes a target, purely from market signal.
    if strategy is Strategy.beat_min:
        target = idx.market_min - beat_delta
        rule = "undercut_market_min"
    elif strategy is Strategy.match_median:
        target = idx.market_median
        rule = "match_market_median"
    else:
        target = (idx.market_median * premium).quantize(Decimal("0.01"))
        rule = "premium_over_median"

    guards: list[str] = []
    # 2. Cost-floor guardrail: never propose below the floor.
    if target < cost_floor:
        target, g = cost_floor, "cost_floor_clamp"
        guards.append(g)
    # 3. Move-cap guardrail: bound one-step change to damp oscillation.
    hi = idx.our_price * (Decimal("1") + max_move_pct)
    lo = idx.our_price * (Decimal("1") - max_move_pct)
    if target > hi:
        target, _ = hi, guards.append("move_cap_up")
    elif target < lo:
        target, _ = lo, guards.append("move_cap_down")

    return RepricingDecision(
        our_sku=idx.our_sku, old_price=idx.our_price,
        new_price=target.quantize(Decimal("0.01")), strategy=strategy,
        rule_fired=rule, guardrails_applied=tuple(guards),
        index_snapshot=idx, strategy_version=strategy_version,
    )
# decide(idx, Decimal('22.00'), Strategy.beat_min) ->
#   RepricingDecision(new_price=Decimal('24.49'), rule_fired='undercut_market_min',
#   guardrails_applied=(), ...)  # market_min 24.50 minus 0.01
```

Notice the ordering: the strategy proposes freely from market signal, then guardrails clamp. That separation keeps the intent legible — you can read the `rule_fired` to see what the strategy *wanted* and `guardrails_applied` to see what reality allowed. The full rule vocabulary, tie-breaking between competing rules, and how to compose strategy layers are developed in [automated repricing rule engines](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/); the two guardrail families shown here — the cost floor and the move cap — are only the beginning, and the design of a complete floor stack is covered in [price floors and guardrails in repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/price-floors-and-guardrails-in-repricing/).

## 4. Analytics: Positioning, Benchmarking, and Elasticity

Two analytical questions sit on top of the index and feed strategy selection rather than the per-tick decision. The first is *where am I, and is that where I want to be?* — positioning and benchmarking. The `positioning_index` from section 2 is the atom, but the useful artifact is its distribution across the catalog and over time: what share of SKUs sit above the market median, which categories drift expensive week over week, and where a competitor has quietly become the price leader. Rolling these observations into category-level and portfolio-level views is the work of [price positioning & competitive benchmarking](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/), and detecting the discrete moves that should trigger a re-evaluation — a competitor dropping a SKU by fifteen percent overnight — is handled in [detecting competitor price changes](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/detecting-competitor-price-changes/).

The second question is *what happens to demand if I move?* — elasticity. A repricing engine that only tracks competitors is playing a positional game with no notion of profit; layering demand response on top lets strategy optimize margin rather than merely rank. Price elasticity of demand, $E_d = \frac{\%\,\Delta Q}{\%\,\Delta P}$, is estimated from your own sales history against your own past price moves, and even a coarse estimate reshapes strategy: an inelastic SKU ($|E_d| < 1$) is one where undercutting the market minimum burns margin for little volume, while an elastic one rewards aggression. The methods — log-log regression, controlling for seasonality and promotions, and the sober caveats about confounding — are the subject of [price elasticity & demand modeling](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-elasticity-demand-modeling/), with a concrete walk-through in [estimating price elasticity from sales history](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-elasticity-demand-modeling/estimating-price-elasticity-from-sales-history/). Treat elasticity estimates as decision priors with wide error bars, not as ground truth; feeding a noisy point estimate straight into an automated reprice is how a modeling artifact becomes a margin leak.

## 5. Scaling & Performance

The loop runs against a catalog that may hold hundreds of thousands of SKUs across a dozen marketplaces, and the dominant cost is rarely the arithmetic of `decide` — it is the assembly of competitor sets and the write path to channels. Two execution models exist, and mature deployments run both.

**Batch repricing** sweeps the whole catalog on a fixed cadence — hourly or nightly — recomputing every index and proposing every price in one pass. It is simple, easy to reason about, and cache-friendly, but it reacts slowly and reprices SKUs whose market has not moved. **Streaming repricing** reacts to individual competitor price-change events as they land from ingestion, recomputing only the affected SKU's index. It delivers minutes-scale reaction on high-velocity SKUs at the cost of far more coordination and a real risk of thrashing. The pragmatic split is the same tiering used upstream in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/): stream your high-revenue and actively-promoted SKUs, batch the slow movers.

Whichever model, three performance disciplines are non-negotiable:

- **Debounce price churn.** Idempotence (section 3) means an unchanged decision emits no write, but you must go further and suppress *trivial* changes — a one-cent move, or a flap back to a price you held an hour ago. Apply a minimum-change threshold and a per-SKU cooldown so a jittering competitor cannot drag your price into a high-frequency oscillation. This directly protects against the death spiral in section 6.
- **Respect per-marketplace update limits.** Channels rate-limit price writes, and some penalize churn in search ranking. Batch updates per marketplace, honor documented quotas, and treat a `429` on a price push exactly as the ingestion layer treats one on a fetch — back off, queue, and never hammer.
- **Bound the hot path.** Keep `decide` pure and allocation-light so a full catalog sweep stays CPU-bound and parallelizable; push the expensive work — set assembly, elasticity fits — into precomputed, cached inputs rather than the per-tick decision.

| Model | Reaction latency | Throughput cost | Churn risk | Use when |
| --- | --- | --- | --- | --- |
| Batch sweep | Minutes to hours | Low, predictable | Low | Low-velocity SKUs, stable markets |
| Streaming | Seconds to minutes | High, event-driven | High without debounce | High-revenue, promo-active SKUs |
| Hybrid tiered | Mixed by SKU tier | Moderate | Controlled | Production default at scale |

## 6. Failure Modes & Edge Cases

Automated repricing fails in ways that are financially destructive precisely because they are automated — a bad rule reprices ten thousand SKUs before anyone notices. Design detection and a named mitigation for each.

- **Repricing oscillation / price-war death spiral.** Two automated engines undercut each other on every cycle, ratcheting the price toward the cost floor with no human deciding to compete that hard. Mitigation: the move-cap and cooldown guardrails from sections 3 and 5, plus explicit war detection that freezes automated moves and escalates when a SKU's price drops more than a threshold within a rolling window. The detection logic and freeze protocol are the subject of [MAP violation & price-war detection](https://www.price-monitoring.org/competitive-price-intelligence-repricing/map-violation-price-war-detection/).
- **Stale competitor data driving bad reprices.** An ingestion outage means a competitor's real price rose but your last observation still says it fell, so you undercut a phantom. Mitigation: the freshness gate in `eligible()` — observations past `max_age_hours` are excluded, and a competitor set that thins below a minimum count holds the last price and alerts rather than repricing on partial data.
- **MAP-floor breaches.** A proposed price drops below a contractual minimum advertised price, exposing you to a supplier penalty or channel removal. Mitigation: treat MAP as a hard guardrail clamp evaluated before any price is pushed, and monitor competitors for their own breaches, since a competitor violating MAP is a compliance signal, not a price to chase — see [detecting MAP violations across marketplaces](https://www.price-monitoring.org/competitive-price-intelligence-repricing/map-violation-price-war-detection/detecting-map-violations-across-marketplaces/).
- **Anomaly-driven false triggers.** A scraping artifact — a decimal-parsing error, a placeholder during a flash sale, a currency mislabel — injects a phantom price that the engine treats as a real competitor low. Mitigation: gate decisions behind the statistical outlier detection built upstream (see [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/)) and wire a dedicated alerting layer, [price anomaly alerting & monitoring](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-anomaly-alerting-monitoring/), so an implausible delta pages a human before it moves a price.
- **Thin or single-competitor markets.** A SKU with one eligible competitor makes that competitor your entire market, and their error becomes your strategy. Mitigation: require a minimum competitor count for automated action and fall back to a cost-plus or manual rule below it.
- **Cost-floor drift.** Landed cost changes — a supplier price rise, an FX move on imported goods — but the floor fed to the engine is stale, so you reprice profitably against a cost that no longer holds. Mitigation: source the floor from the same normalized cost pipeline that computes landed cost, and version it so a decision records which cost it was made against.

The unifying principle: every failure here is a case of the engine trusting an input it should have gated. Guardrails and freshness checks are not defensive clutter, they are the mechanism by which a downstream engine survives upstream imperfection.

## 7. Compliance & Audit Guardrails

Automated repricing sits closer to legal risk than any other layer on this site, and the constraints are not optional engineering niceties — they are the boundary of the system.

**Contractual floors.** MAP and MSRP agreements are binding. Encode them as hard clamps that cannot be overridden by any strategy, version them alongside the SKU, and log every time a clamp fires. A floor that lives only in a spreadsheet is a floor you will breach.

**Antitrust and price-fixing risk.** This is the constraint that shapes the architecture. Repricing decisions must be *unilateral* — driven only by your own costs, your own demand, and publicly observable competitor prices. Never signal intent to competitors, never coordinate moves, and never share a repricing algorithm or its parameters with a competitor. Do not consume a competitor's private pricing feed, and do not participate in a shared repricing service that reprices multiple sellers off one another's non-public data — that is precisely the fact pattern regulators treat as algorithmic collusion. Reacting to a public shelf price is competition; agreeing on a price, however indirectly through a common algorithm, is not. Keep the decision inputs auditable enough to *demonstrate* unilateralism after the fact.

**Auditable decision logs.** Persist every `RepricingDecision` — inputs, index snapshot, rule fired, guardrails applied, strategy version, and the resulting channel write — as an immutable record. This log is simultaneously your debugging tool, your regulatory defense, and the substrate for the reporting layer, [automated price reporting & dashboards](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-price-reporting-dashboards/).

**No PII.** The decision layer operates purely on SKUs, prices, and costs. It has no need for personal data and must have no home for it — the same schema-enforced minimization the acquisition layer applies to `CanonicalPrice` carries through here. A price decision should never touch a customer identifier.

## 8. Production Deployment Checklist

- [ ] Competitor sets assembled only from fresh, high-confidence, in-stock observations
- [ ] Empty or thin eligible set holds the last price and raises a coverage alert (never reprices on zero signal)
- [ ] `decide()` is deterministic, allocation-light, and free of wall-clock and randomness
- [ ] Every reprice emits an immutable `RepricingDecision` with inputs, rule, guardrails, and strategy version
- [ ] Idempotent writes: an unchanged decision emits no channel update
- [ ] Cost floor sourced from the live landed-cost pipeline and versioned per decision
- [ ] MAP/MSRP encoded as hard clamps that no strategy can override
- [ ] Move-cap and per-SKU cooldown guardrails active to damp oscillation
- [ ] Minimum-change threshold suppressing trivial and flapping updates
- [ ] Price-war detection freezing automated moves on threshold drops within a rolling window
- [ ] Anomaly gate rejecting statistically implausible competitor lows before they reach `decide()`
- [ ] Per-marketplace update quotas honored; `429` on a price push backs off and queues
- [ ] Minimum competitor count enforced before any automated move
- [ ] Decision inputs auditable enough to demonstrate unilateral, cost-and-demand-based pricing
- [ ] No PII anywhere in the decision path; schema has no field for it
- [ ] Dashboards and alerting wired so a human sees anomalies before prices move at scale

## Conclusion

Competitive price intelligence and repricing is where clean data earns its keep — but only if it is treated as a closed control loop rather than a nightly script. A small, explicit data model (`PriceObservation`, `CompetitorSet`, `PriceIndex`) feeds a decision engine that is deterministic, auditable, and idempotent by construction; analytics on positioning and elasticity shape strategy without contaminating the per-tick decision; and a stack of guardrails — freshness, cost floor, MAP clamp, move cap, cooldown, anomaly gate — is what lets the whole system survive the imperfections it inherits from the scraping, matching, and normalization layers upstream. Build those guardrails first, keep every decision explainable, and keep every decision unilateral. Do that, and repricing becomes what it should be: a defensible, reproducible engine that turns competitor prices into profit rather than a fast way to lose margin at scale.

## Related

- [Price Positioning & Competitive Benchmarking](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/) — turns the price index into portfolio- and category-level views of where you sit against the market.
- [Automated Repricing Rule Engines](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/) — the full rule vocabulary and guardrail stack behind the decision engine sketched here.
- [Price Elasticity & Demand Modeling](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-elasticity-demand-modeling/) — adds demand response so strategy can optimize margin, not just market rank.
- [MAP Violation & Price-War Detection](https://www.price-monitoring.org/competitive-price-intelligence-repricing/map-violation-price-war-detection/) — detects contractual-floor breaches and the drop patterns that signal a price war.
- [Price Anomaly Alerting & Monitoring](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-anomaly-alerting-monitoring/) — the alerting layer that stops a phantom competitor low from moving a live price.
- [Automated Price Reporting & Dashboards](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-price-reporting-dashboards/) — reads the immutable decision log to report what moved, why, and to what effect.
- [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — the acquisition layer whose freshness guarantees decide whether a reprice is safe.
- [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) — supplies the match confidence that gates which competitor rows may move a price.
- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — guarantees every observation entering the engine is comparable in currency, tax, and promo terms.
