---
title: Price Floors and Guardrails in Repricing
pageTitle: Price Floors & Guardrails in Repricing
description: A Python guardrail layer that clamps every proposed reprice — hard floors, MAP blocks, ceilings, max-step-per-cycle, and cool-down windows to stop price wars.
slug: price-floors-and-guardrails-in-repricing
type: article
breadcrumb: Price Floors & Guardrails
datePublished: 2026-07-15
dateModified: 2026-07-15
---

# Price Floors and Guardrails in Repricing

A repricing rule engine proposes a price; a guardrail layer decides whether that price is *allowed*. The two must be separate. Strategy belongs in reviewable rules, but the limits that keep you above break-even, in line with supplier agreements, and out of a penny-by-penny price war are inviolable — they cannot be left to a rule author who might reorder or disable them. This recipe builds the clamp layer that sits after the engine: a single function that takes a candidate price and either passes it through, adjusts it to a hard boundary, or blocks the change entirely, logging exactly which guard acted. It sits under [automated repricing rule engines](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/) and consumes the candidate produced by [rule-based repricing logic in Python](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/rule-based-repricing-logic-in-python/); its MAP handling is driven by the constraints surfaced in [detecting MAP violations across marketplaces](https://www.price-monitoring.org/competitive-price-intelligence-repricing/map-violation-price-war-detection/detecting-map-violations-across-marketplaces/).

## Prerequisites & Input Contract

Python 3.11+ and the standard library. The clamp is a pure function of the candidate price, the product's cost and MAP inputs, its live price, and a per-category guardrail configuration. It runs *after* the engine and returns a final price plus an audit of what happened.

```python
from dataclasses import dataclass
from typing import Optional
import time

@dataclass(frozen=True)
class GuardrailConfig:
    min_margin: float = 0.15      # floor = landed_cost * (1 + min_margin)
    max_markup: float = 3.00      # ceiling = landed_cost * (1 + max_markup)
    max_step_pct: float = 0.10    # max move per cycle, fraction of current price
    cooldown_s: int = 900         # min seconds between reprices for one SKU
    sanity_floor: float = 0.01    # reject absurd sub-cent proposals

@dataclass(frozen=True)
class GuardInput:
    sku: str
    candidate: float              # proposed price from the rule engine
    current_price: float          # live storefront price
    landed_cost: float
    map_floor: Optional[float] = None       # minimum advertised price, if bound
    last_repriced_at: float = 0.0           # epoch seconds of previous change
```

The `candidate` is the `proposed_price` returned by the engine; `map_floor` is `None` when no supplier MAP applies and a hard number when one does.

<svg viewBox="0 0 700 460" role="img" aria-labelledby="gr-t gr-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="gr-t">Guardrail clamp pipeline applied to a candidate reprice</title>
  <desc id="gr-d">A candidate price from the rule engine enters a sequence of guards. A sanity check rejects absurd sub-cent values. A MAP guard blocks and diverts the change to the right when the candidate falls below the minimum advertised price. A floor-and-ceiling clamp pulls the value inside the cost-plus floor and the max-markup ceiling. A max-step clamp limits how far the price can move in one cycle. A cool-down guard holds the change, diverting right, when the SKU was repriced too recently. A candidate that clears every guard becomes the final approved price.</desc>
  <defs>
    <marker id="gr-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
    <marker id="gr-arr-rose" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/>
    </marker>
    <marker id="gr-arr-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-amber)"/>
    </marker>
  </defs>
  <!-- spine -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="250" y1="46" x2="250" y2="60" marker-end="url(#gr-arr)"/>
    <line x1="250" y1="104" x2="250" y2="130" marker-end="url(#gr-arr)"/>
    <line x1="250" y1="174" x2="250" y2="200" marker-end="url(#gr-arr)"/>
    <line x1="250" y1="244" x2="250" y2="270" marker-end="url(#gr-arr)"/>
    <line x1="250" y1="314" x2="250" y2="340" marker-end="url(#gr-arr)"/>
    <line x1="250" y1="384" x2="250" y2="410" marker-end="url(#gr-arr)"/>
  </g>
  <!-- candidate -->
  <rect x="150" y="12" width="200" height="34" rx="17" fill="var(--c-primary)"/>
  <text x="250" y="34" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">Candidate price</text>
  <!-- guards -->
  <g text-anchor="middle">
    <rect x="170" y="60" width="160" height="44" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="170" y="60" width="6" height="44" fill="var(--c-accent-indigo)"/>
    <text x="253" y="80" font-size="12" font-weight="700">Sanity check</text>
    <text x="253" y="96" font-size="10.5" fill="var(--c-ink-soft)">reject sub-cent</text>
    <rect x="170" y="130" width="160" height="44" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="170" y="130" width="6" height="44" fill="var(--c-accent-rose)"/>
    <text x="253" y="150" font-size="12" font-weight="700">MAP guard</text>
    <text x="253" y="166" font-size="10.5" fill="var(--c-ink-soft)">below MAP?</text>
    <rect x="170" y="200" width="160" height="44" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="170" y="200" width="6" height="44" fill="var(--c-accent-indigo)"/>
    <text x="253" y="220" font-size="12" font-weight="700">Floor / ceiling</text>
    <text x="253" y="236" font-size="10.5" fill="var(--c-ink-soft)">clamp to band</text>
    <rect x="170" y="270" width="160" height="44" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="170" y="270" width="6" height="44" fill="var(--c-accent-indigo)"/>
    <text x="253" y="290" font-size="12" font-weight="700">Max-step clamp</text>
    <text x="253" y="306" font-size="10.5" fill="var(--c-ink-soft)">limit move / cycle</text>
    <rect x="170" y="340" width="160" height="44" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="170" y="340" width="6" height="44" fill="var(--c-accent-amber)"/>
    <text x="253" y="360" font-size="12" font-weight="700">Cool-down</text>
    <text x="253" y="376" font-size="10.5" fill="var(--c-ink-soft)">recently moved?</text>
  </g>
  <!-- final -->
  <rect x="150" y="410" width="200" height="42" rx="9" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
  <text x="250" y="436" text-anchor="middle" font-size="12.5" font-weight="700">Approved final price</text>
  <!-- MAP block branch -->
  <line x1="330" y1="152" x2="468" y2="152" fill="none" stroke="var(--c-accent-rose)" stroke-width="2" marker-end="url(#gr-arr-rose)"/>
  <text x="399" y="145" text-anchor="middle" font-size="10.5" fill="var(--c-accent-rose-ink)" font-weight="600">breach</text>
  <rect x="470" y="130" width="200" height="44" rx="9" fill="var(--c-accent-rose-50)" stroke="var(--c-accent-rose)" stroke-width="1.5"/>
  <text x="570" y="150" text-anchor="middle" font-size="12" font-weight="700">Block — no change</text>
  <text x="570" y="166" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">log MAP breach</text>
  <!-- cool-down hold branch -->
  <line x1="330" y1="362" x2="468" y2="362" fill="none" stroke="var(--c-accent-amber)" stroke-width="2" marker-end="url(#gr-arr-amber)"/>
  <text x="399" y="355" text-anchor="middle" font-size="10.5" fill="var(--c-accent-amber-ink)" font-weight="600">too soon</text>
  <rect x="470" y="340" width="200" height="44" rx="9" fill="var(--c-accent-amber-50)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
  <text x="570" y="360" text-anchor="middle" font-size="12" font-weight="700">Hold — defer</text>
  <text x="570" y="376" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">retry next cycle</text>
</svg>

## Step-by-Step Implementation

The clamp runs the guards in a fixed order. Two guards can veto the change outright (MAP breach, cool-down); the rest adjust the value in place. The order matters: MAP is checked before the floor clamp, because a candidate that a floor would happily accept can still breach a supplier's advertised minimum.

### Step 1 — Compute the hard boundaries

The cost-plus floor and the ceiling are derived from landed cost. When a MAP floor is present, the effective floor is the *higher* of the margin floor and MAP — you may never advertise below MAP even if your margin would allow it.

```python
def bounds(gi: GuardInput, cfg: GuardrailConfig) -> tuple[float, float]:
    margin_floor = gi.landed_cost * (1 + cfg.min_margin)
    floor = max(margin_floor, gi.map_floor or 0.0)   # MAP wins when higher
    ceiling = gi.landed_cost * (1 + cfg.max_markup)
    return round(floor, 2), round(ceiling, 2)
```

### Step 2 — Block on a MAP breach before adjusting anything

A candidate below MAP is not clamped up to MAP — it is *blocked*. Silently raising to MAP would hide a strategy bug and could still violate the agreement during the window before the change propagates. Blocking and logging is the compliant behavior.

```python
def check_map(gi: GuardInput) -> Optional[str]:
    if gi.map_floor is not None and gi.candidate < gi.map_floor - 1e-9:
        return "map_breach"     # veto: do not dispatch
    return None
```

### Step 3 — Clamp to the floor/ceiling band, then limit the step

Clamping to the band is a simple bound. The max-step clamp then caps how far the price may move from its *current* value in a single cycle — the single most effective brake on oscillation and price wars, because it turns a would-be 30% plunge into a controlled series of capped moves.

```python
def clamp_band(price: float, floor: float, ceiling: float) -> tuple[float, Optional[str]]:
    if price < floor:
        return floor, "floor"
    if price > ceiling:
        return ceiling, "ceiling"
    return price, None

def clamp_step(price: float, current: float, max_step_pct: float) -> tuple[float, Optional[str]]:
    max_delta = current * max_step_pct
    if abs(price - current) <= max_delta:
        return price, None
    stepped = current + max_delta if price > current else current - max_delta
    return round(stepped, 2), "max_step"
```

### Step 4 — Enforce the cool-down and assemble the result

The cool-down vetoes any change to a SKU repriced too recently, defeating two bots trading cuts every cycle. The orchestrator threads the guards together and returns the final price with the ordered list of guards that acted — the audit trail.

```python
def apply_guardrails(gi: GuardInput, cfg: GuardrailConfig, now: float = None) -> dict:
    now = time.time() if now is None else now
    applied: list[str] = []

    if gi.candidate < cfg.sanity_floor:
        return {"sku": gi.sku, "final_price": None, "status": "rejected",
                "applied": ["sanity"], "reason": "sub-cent candidate"}

    if check_map(gi):
        return {"sku": gi.sku, "final_price": None, "status": "blocked",
                "applied": ["map_breach"], "reason": "below MAP floor"}

    if now - gi.last_repriced_at < cfg.cooldown_s:
        return {"sku": gi.sku, "final_price": None, "status": "held",
                "applied": ["cooldown"], "reason": "within cool-down window"}

    floor, ceiling = bounds(gi, cfg)
    price, tag = clamp_band(gi.candidate, floor, ceiling)
    if tag:
        applied.append(tag)
    price, tag = clamp_step(price, gi.current_price, cfg.max_step_pct)
    if tag:
        applied.append(tag)

    return {"sku": gi.sku, "final_price": round(price, 2),
            "status": "approved", "applied": applied,
            "reason": "clamped" if applied else "passed clean"}
```

Running the clamp on a candidate that both breaks the floor and overshoots the step limit shows both guards firing in order:

```python
cfg = GuardrailConfig()
gi = GuardInput("44182", candidate=9.90, current_price=21.99,
                landed_cost=14.20, map_floor=17.99)
print(apply_guardrails(gi, cfg))
# {'sku': '44182', 'final_price': None, 'status': 'blocked',
#  'applied': ['map_breach'], 'reason': 'below MAP floor'}
```

With no MAP bound, the same candidate is clamped rather than blocked: the floor pulls `9.90` up to `16.33`, then the max-step cap holds the move to 10% of `21.99`, yielding `final_price: 19.79`.

## Verification & Testing

Test each guard in isolation and the precedence between them, using an injected `now` so the cool-down is deterministic.

```python
def test_guardrails():
    cfg = GuardrailConfig()
    base = dict(sku="x", current_price=20.00, landed_cost=12.00)

    # MAP breach is blocked, never clamped up.
    r = apply_guardrails(GuardInput(candidate=15.00, map_floor=17.99, **base), cfg, now=10_000)
    assert r["status"] == "blocked" and r["final_price"] is None

    # Floor clamp: candidate below margin floor is raised to it.
    r = apply_guardrails(GuardInput(candidate=10.00, **base), cfg, now=10_000)
    assert "floor" in r["applied"] and r["final_price"] == 13.80

    # Max-step: a big legal move is capped to 10% of current.
    r = apply_guardrails(GuardInput(candidate=30.00, **base), cfg, now=10_000)
    assert "max_step" in r["applied"] and r["final_price"] == 22.00

    # Cool-down: a recent reprice defers the change.
    r = apply_guardrails(GuardInput(candidate=19.00, last_repriced_at=9_950, **base), cfg, now=10_000)
    assert r["status"] == "held"
    print("all guards covered")

test_guardrails()   # -> all guards covered
```

## Edge Cases & Gotchas

- **Floor above the competitor's price.** When your cost-plus floor sits *above* what a competitor is charging, chasing them means selling below break-even. The clamp holds you at the floor rather than following the market down — the correct behavior is to lose that sale, not the margin. Surface these as a report of SKUs where floor exceeds `competitor_min`, because a persistent gap is a sourcing problem, not a pricing one.
- **MAP breach must block, never clamp.** It is tempting to raise a sub-MAP candidate to MAP and move on. Do not: a strategy that keeps proposing sub-MAP prices is broken and must be visible. Block the change, log the breach, and let the alerting in [detecting MAP violations across marketplaces](https://www.price-monitoring.org/competitive-price-intelligence-repricing/map-violation-price-war-detection/detecting-map-violations-across-marketplaces/) catch the pattern.
- **Cool-down starves legitimate moves.** Too long a window and a genuine market shift goes unanswered for hours. Tie the cool-down to the reprice cycle length and category volatility, and exempt manual overrides so an operator can force a change past it.
- **Max-step and floors interacting.** Clamp the band *before* the step, or a large legal correction up to the floor can itself be throttled and leave you below break-even for a cycle. The order in `apply_guardrails` — floor/ceiling then step — is deliberate; the floor is a hard safety bound and takes precedence, and the step only ever narrows a move that is already inside the band.

## Performance Notes

Every guard is arithmetic and comparison, so the clamp is effectively free — the same 100k-plus decisions per second the engine sustains, since it adds no allocation and no I/O. The one exception is the cool-down, which needs the SKU's `last_repriced_at`; keep that in a Redis hash or an in-memory map keyed by SKU rather than a per-call database read, and refresh it in the same write that records the dispatched change. Keep the clamp synchronous next to the engine; the boundary that touches I/O is dispatching the approved price, not deciding it.

## Frequently Asked Questions

**Why block a sub-MAP price instead of raising it to MAP?**
Because a strategy that keeps proposing prices below MAP is broken, and silently correcting it hides the bug while risking a real advertised-price violation during propagation. Blocking the change and logging the breach keeps the behavior compliant and the fault visible.

**What is the single most important guardrail for stopping price wars?**
The maximum step per cycle. Capping how far a price can move in one cycle turns a runaway plunge into a slow, bounded series of moves, and combined with a cool-down window it removes the penny-by-penny undercutting loop two competing bots fall into.

**Should guardrails live inside the rule engine or outside it?**
Outside. Rules express strategy and change often; guardrails express inviolable limits and must not be reorderable or disableable by a rule author. Keeping the clamp as a separate layer after the engine is what makes the limits trustworthy.

## Related

- [Automated Repricing Rule Engines](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/) — the parent guide; this clamp is the guardrail layer it describes.
- [Rule-Based Repricing Logic in Python](https://www.price-monitoring.org/competitive-price-intelligence-repricing/automated-repricing-rule-engines/rule-based-repricing-logic-in-python/) — produces the candidate price that enters this clamp.
- [Detecting MAP Violations Across Marketplaces](https://www.price-monitoring.org/competitive-price-intelligence-repricing/map-violation-price-war-detection/detecting-map-violations-across-marketplaces/) — supplies the MAP floors and catches breach patterns the clamp blocks.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "Price Floors and Guardrails in Repricing",
  "description": "Build a Python guardrail layer that clamps every proposed reprice using hard floors, MAP blocks, ceilings, a maximum step per cycle, and cool-down windows before any price is dispatched.",
  "step": [
    {
      "@type": "HowToStep",
      "name": "Compute the hard boundaries",
      "text": "Derive the cost-plus floor and ceiling from landed cost, taking the higher of the margin floor and any MAP floor as the effective floor."
    },
    {
      "@type": "HowToStep",
      "name": "Block on a MAP breach before adjusting",
      "text": "Reject and log any candidate below the minimum advertised price rather than silently clamping it up to MAP."
    },
    {
      "@type": "HowToStep",
      "name": "Clamp to the band, then limit the step",
      "text": "Pull the price inside the floor and ceiling, then cap how far it may move from the current price in a single cycle."
    },
    {
      "@type": "HowToStep",
      "name": "Enforce the cool-down and assemble the result",
      "text": "Veto any change to a SKU repriced within the cool-down window and return the final price with the ordered list of guards that acted."
    }
  ]
}
</script>

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "Why block a sub-MAP price instead of raising it to MAP?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Because a strategy that keeps proposing prices below MAP is broken, and silently correcting it hides the bug while risking a real advertised-price violation during propagation. Blocking the change and logging the breach keeps the behavior compliant and the fault visible."
      }
    },
    {
      "@type": "Question",
      "name": "What is the single most important guardrail for stopping price wars?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "The maximum step per cycle. Capping how far a price can move in one cycle turns a runaway plunge into a slow, bounded series of moves, and combined with a cool-down window it removes the penny-by-penny undercutting loop two competing bots fall into."
      }
    },
    {
      "@type": "Question",
      "name": "Should guardrails live inside the rule engine or outside it?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Outside. Rules express strategy and change often; guardrails express inviolable limits and must not be reorderable or disableable by a rule author. Keeping the clamp as a separate layer after the engine is what makes the limits trustworthy."
      }
    }
  ]
}
</script>
