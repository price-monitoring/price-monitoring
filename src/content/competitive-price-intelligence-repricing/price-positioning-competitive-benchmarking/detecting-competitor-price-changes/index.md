---
title: Detecting Competitor Price Changes
pageTitle: Detecting Competitor Price Changes
description: Detect meaningful competitor price changes from an observation stream in Python — diff against last-known price, debounce noise, reject scrape errors, and emit deduped change events.
slug: detecting-competitor-price-changes
type: article
breadcrumb: Detecting Price Changes
datePublished: 2026-07-15
dateModified: 2026-07-15
---

# Detecting Competitor Price Changes

A scraper delivers a competitor price every time it runs, but almost every observation repeats the last one — the interesting event is the small fraction where the price actually moved, and moved for real rather than because a scrape glitched. This is a focused, runnable recipe for turning a raw stream of price observations into a clean series of **change events**, each carrying a magnitude and direction, with repeats collapsed and scrape errors filtered out. It sits under [price positioning and competitive benchmarking](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/): a detected change is precisely the trigger to recompute the [competitive price index](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/building-a-competitive-price-index/) for the affected SKU, and a large confirmed move is what feeds [price anomaly alerting and monitoring](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-anomaly-alerting-monitoring/).

## Prerequisites & Input Contract

Change detection is stateful: it compares each observation against the last known price for the same (product, competitor) pair, so it needs a place to hold that last-known state and it needs observations that are already matched and normalized. Matching is upstream per [fuzzy matching algorithms for SKU alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/); currency and unit normalization per [currency conversion and exchange-rate sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/). Feeding un-normalized prices here produces "changes" that are really just a currency or tax-basis flip.

Library versions: Python 3.11+, `pandas>=2.1`. Each observation is one scrape of one competitor's price for one product:

```python
import pandas as pd
from dataclasses import dataclass
from datetime import datetime, timezone

@dataclass
class Observation:
    product_id: str
    competitor_id: str
    price: float
    in_stock: bool
    observed_at: datetime      # UTC-aware

# The last-known state we diff against, held per (product, competitor).
@dataclass
class PriceState:
    price: float
    observed_at: datetime
    pending_price: float | None = None   # a candidate change awaiting confirmation
    pending_since: datetime | None = None
```

## Step-by-Step Implementation

### Step 1 — Diff each observation against the last-known price

The first gate is trivial and eliminates the overwhelming majority of traffic: if the new price equals the stored one, nothing happened. Use a relative epsilon so floating-point noise and sub-cent rounding do not register as changes.

```python
def is_material(old: float, new: float, min_pct: float = 0.005,
                min_abs: float = 0.01) -> bool:
    """A change must clear BOTH a relative and an absolute floor to count."""
    delta = abs(new - old)
    return delta >= min_abs and (delta / old) >= min_pct

# Repeats and sub-0.5% wobble are ignored outright.
print(is_material(199.00, 199.00))   # -> False (no move)
print(is_material(199.00, 199.50))   # -> False (0.25% < 0.5% floor)
print(is_material(199.00, 209.00))   # -> True  (5.0% move)
```

### Step 2 — Reject scrape errors before trusting a move

A large apparent jump is as likely to be a parser regression — a dropped decimal, a grabbed strike-through price, a currency symbol misread — as a real reprice. Bound each observation against a plausible range derived from the recent history for that pair, and route anything outside it to quarantine rather than emitting a change. This is the same logic as [statistical outlier detection for price data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/), applied per competitor series.

```python
def is_plausible(new: float, recent: list[float], max_jump: float = 0.60) -> bool:
    """Reject values implausibly far from the recent median for this pair."""
    if not recent:
        return True                       # no history yet; accept and learn
    med = sorted(recent)[len(recent) // 2]
    if new <= 0:
        return False                      # non-positive is always an error
    return abs(new - med) / med <= max_jump

# A $129.99 item scraped as $12.99 (dropped digit) is rejected as implausible.
print(is_plausible(12.99, [129.99, 131.00, 129.50]))   # -> False
print(is_plausible(119.99, [129.99, 131.00, 129.50]))  # -> True (a real markdown)
```

### Step 3 — Debounce: confirm a move before emitting it

A single observation of a new price can be a transient — a regional A/B test, a cart-level flicker, a momentary glitch that reverts on the next scrape. Debouncing requires the new price to persist across a confirmation window (or a second confirming scrape) before it is accepted as the new state. This trades a little latency for a large drop in false events.

```python
def update(state: PriceState, obs: Observation,
           confirm_after_s: int = 900) -> tuple[PriceState, dict | None]:
    """Returns (new_state, change_event_or_None)."""
    # Same as current confirmed price: clear any pending candidate, no event.
    if not is_material(state.price, obs.price):
        state.pending_price = None
        state.pending_since = None
        return state, None

    # A material move. Is it the same candidate we saw before?
    if state.pending_price is not None and not is_material(state.pending_price, obs.price):
        held = (obs.observed_at - state.pending_since).total_seconds()
        if held >= confirm_after_s:             # persisted long enough -> confirm
            event = _emit(state, obs)
            state.price, state.observed_at = obs.price, obs.observed_at
            state.pending_price = state.pending_since = None
            return state, event
        return state, None                      # still within debounce window
    # A new candidate: start the confirmation clock.
    state.pending_price = obs.price
    state.pending_since = obs.observed_at
    return state, None
```

### Step 4 — Emit a deduped change event with magnitude and direction

When a move confirms, emit exactly one event describing it: the from/to prices, signed magnitude, direction, and the timestamps that bound it. Emitting on confirmation — not on first sight — is what dedupes the stream, because the pending state absorbs the repeated observations of the same candidate price.

```python
def _emit(state: PriceState, obs: Observation) -> dict:
    delta = obs.price - state.price
    return {
        "product_id": obs.product_id,
        "competitor_id": obs.competitor_id,
        "old_price": state.price,
        "new_price": obs.price,
        "delta": round(delta, 2),
        "pct_change": round(delta / state.price, 4),
        "direction": "increase" if delta > 0 else "decrease",
        "confirmed_at": obs.observed_at.isoformat(),
    }
```

Running a short stream through the machine shows repeats and a transient blip suppressed, and one confirmed drop emitted:

```python
from datetime import timedelta
t0 = datetime(2026, 7, 15, 8, 0, tzinfo=timezone.utc)
state = PriceState(price=199.00, observed_at=t0)
recent = [199.00, 199.00, 198.50]
stream = [
    (199.00, 0),      # repeat -> no event
    (189.00, 5),      # candidate drop -> pending, no event yet
    (189.00, 25),     # persisted 20 min -> confirm, EMIT
    (189.00, 40),     # now the confirmed price -> no event
]
for price, mins in stream:
    o = Observation("p-100", "acme", price, True, t0 + timedelta(minutes=mins))
    if is_plausible(o.price, recent):
        state, ev = update(state, o)
        if ev:
            print(ev["direction"], ev["old_price"], "->", ev["new_price"], ev["pct_change"])
# -> decrease 199.0 -> 189.0 -0.0503
```

The state machine is easier to read as a diagram.

<svg viewBox="0 0 820 260" role="img" aria-labelledby="cd-t cd-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="cd-t">State machine for confirming a competitor price change</title>
  <desc id="cd-d">An observation enters a materiality diff. If the price is unchanged it is dropped as a repeat. If it is a material move it passes a plausibility check that rejects scrape errors to quarantine, then enters a pending state. If the same candidate persists past the confirmation window a single change event is emitted; if it reverts first, the pending candidate is cleared as a transient.</desc>
  <defs>
    <marker id="cd-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/></marker>
  </defs>
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="150" y1="70" x2="178" y2="70" marker-end="url(#cd-arr)"/>
    <line x1="330" y1="70" x2="358" y2="70" marker-end="url(#cd-arr)"/>
    <line x1="510" y1="70" x2="538" y2="70" marker-end="url(#cd-arr)"/>
  </g>
  <!-- drop repeat -->
  <path d="M244 96 L244 168 L150 168" fill="none" stroke="var(--c-border-strong)" stroke-width="2" marker-end="url(#cd-arr)"/>
  <text x="250" y="130" font-size="10.5" fill="var(--c-ink-soft)">unchanged → drop repeat</text>
  <!-- reject to quarantine -->
  <path d="M424 96 L424 168 L340 168" fill="none" stroke="var(--c-accent-rose)" stroke-width="2" marker-end="url(#cd-arr)"/>
  <text x="430" y="188" font-size="10.5" fill="var(--c-accent-rose-ink)" font-weight="600">scrape error → quarantine</text>
  <!-- revert transient -->
  <path d="M604 96 L604 210 L430 210" fill="none" stroke="var(--c-accent-amber)" stroke-width="2" marker-end="url(#cd-arr)"/>
  <text x="600" y="230" font-size="10.5" fill="var(--c-accent-amber-ink)" font-weight="600">reverts → clear as transient</text>
  <!-- nodes -->
  <g>
    <rect x="16" y="46" width="134" height="48" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="16" y="46" width="6" height="48" rx="3" fill="var(--c-accent-indigo)"/>
    <text x="83" y="75" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Observation</text>
    <rect x="178" y="46" width="152" height="48" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="254" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Materiality diff</text>
    <text x="254" y="84" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">≥ 0.5% and ≥ $0.01</text>
    <rect x="358" y="46" width="152" height="48" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="434" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Plausibility</text>
    <text x="434" y="84" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">within recent range</text>
    <rect x="538" y="46" width="132" height="48" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="604" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Pending</text>
    <text x="604" y="84" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">confirm window</text>
    <rect x="698" y="46" width="106" height="48" rx="9" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <text x="751" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">Change</text>
    <text x="751" y="84" text-anchor="middle" font-size="10" fill="var(--c-accent-teal-ink)" font-weight="600">event emitted</text>
  </g>
  <line x1="670" y1="70" x2="698" y2="70" stroke="var(--c-accent-teal)" stroke-width="2" marker-end="url(#cd-arr)"/>
  <text x="684" y="60" text-anchor="middle" font-size="10" fill="var(--c-accent-teal-ink)" font-weight="600">held</text>
</svg>

## Verification & Testing

Test the three behaviours that make or break the detector: repeats emit nothing, a transient blip is suppressed, and a persisted move emits exactly one event.

```python
def test_detector():
    t0 = datetime(2026, 7, 15, 8, 0, tzinfo=timezone.utc)
    s = PriceState(price=100.0, observed_at=t0)
    # repeat -> no event
    s, ev = update(s, Observation("p", "c", 100.0, True, t0 + timedelta(minutes=5)))
    assert ev is None
    # candidate at t+5, confirmed at t+25 -> exactly one event
    s, ev = update(s, Observation("p", "c", 90.0, True, t0 + timedelta(minutes=5)))
    assert ev is None                      # pending, not yet confirmed
    s, ev = update(s, Observation("p", "c", 90.0, True, t0 + timedelta(minutes=25)))
    assert ev and ev["direction"] == "decrease" and ev["pct_change"] == -0.10
    # a further repeat of the new price emits nothing
    s, ev = update(s, Observation("p", "c", 90.0, True, t0 + timedelta(minutes=40)))
    assert ev is None
    print("detector verified")

test_detector()   # -> detector verified
```

For a live check, reconcile emitted events against raw observations for a sample of pairs: every confirmed event should correspond to a price that was seen at least twice across the confirmation window, and no event should exist for a value that reverted.

## Edge Cases & Gotchas

- **Oscillating / flickering prices.** Some sellers A/B test and bounce between two prices every few minutes. Naïve diffing emits a flood of events. The debounce window absorbs short flickers; for persistent oscillation, add a minimum dwell time between accepted events per pair so you record the envelope, not every bounce.
- **Stock-out masquerading as a change.** A price vanishing because the item went out of stock is not a price cut. Gate on `in_stock` before the diff — an out-of-stock observation should update stock state, never emit a price-change event.
- **Cold start with no history.** The plausibility check accepts the first observations for a new pair because there is nothing to compare against. Mark events from a pair with fewer than a handful of prior observations as low-confidence until the recent-window history fills.
- **Clock skew and out-of-order scrapes.** Distributed scrapers can deliver observations out of timestamp order. Key the confirmation window on `observed_at`, not arrival time, and ignore any observation older than the current confirmed state to avoid resurrecting a stale price.

## Performance Notes

Detection is `O(1)` per observation — a couple of comparisons and a state read/write — so throughput is bounded by the state store, not the logic. Hold `PriceState` in a keyed store such as Redis or an in-memory dict per worker, sharded by `product_id` so each pair's state lives on one worker and updates need no locking. Keep the `recent` history for the plausibility check to a short bounded deque (the last 10–20 prices) rather than the full series; a fixed window keeps memory flat across millions of pairs and keeps the median cheap. Emit change events onto the same message broker that carries the rest of the pipeline so index recomputation and [price anomaly alerting](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-anomaly-alerting-monitoring/) consume them asynchronously.

## Frequently Asked Questions

**How large should the materiality threshold be?**
Start at a 0.5% relative floor combined with a small absolute floor so sub-cent rounding and tiny wobble never register. Tune per category: high-ticket electronics can justify a smaller relative floor because a 1% move is real money, while low-ticket commodities need a larger one to avoid event spam.

**Why confirm a change instead of emitting on first sight?**
Because a single observation of a new price is frequently a transient — a regional test, a cart flicker, or a glitch that reverts on the next scrape. Requiring the price to persist across a confirmation window trades a little latency for a large reduction in false change events that would otherwise trigger needless repricing.

**How do I tell a real markdown from a scrape error?**
Bound each observation against the recent median for that pair and reject moves beyond a plausible jump, exactly as in statistical outlier detection. A dropped decimal or a misread strike-through price lands far outside the recent range and is quarantined, while a genuine markdown stays within a believable distance of recent prices.

## Related

- [Price Positioning & Competitive Benchmarking](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/) — the parent guide that consumes detected changes to keep positioning current.
- [Building a Competitive Price Index](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-positioning-competitive-benchmarking/building-a-competitive-price-index/) — a confirmed change is the trigger to recompute this index for the affected SKU.
- [Price Anomaly Alerting & Monitoring](https://www.price-monitoring.org/competitive-price-intelligence-repricing/price-anomaly-alerting-monitoring/) — where large confirmed moves become alerts.
- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — the technique behind the plausibility gate that rejects scrape errors.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "Detecting Competitor Price Changes",
  "description": "Turn a stream of competitor price observations into deduped change events in Python by diffing against last-known price, rejecting scrape errors, and debouncing transient moves.",
  "step": [
    {
      "@type": "HowToStep",
      "name": "Diff each observation against the last-known price",
      "text": "Compare the new price to the stored one using a relative and absolute floor so repeats and sub-percent wobble are ignored."
    },
    {
      "@type": "HowToStep",
      "name": "Reject scrape errors before trusting a move",
      "text": "Bound each observation against the recent median for the pair and quarantine values beyond a plausible jump."
    },
    {
      "@type": "HowToStep",
      "name": "Debounce to confirm a move before emitting it",
      "text": "Require the candidate price to persist across a confirmation window before accepting it as the new state."
    },
    {
      "@type": "HowToStep",
      "name": "Emit a deduped change event with magnitude and direction",
      "text": "On confirmation emit exactly one event with from and to prices, signed magnitude, direction, and bounding timestamps."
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
      "name": "How large should the materiality threshold be?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Start at a 0.5% relative floor combined with a small absolute floor so sub-cent rounding and tiny wobble never register. Tune per category: high-ticket electronics can justify a smaller relative floor because a 1% move is real money, while low-ticket commodities need a larger one to avoid event spam."
      }
    },
    {
      "@type": "Question",
      "name": "Why confirm a change instead of emitting on first sight?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Because a single observation of a new price is frequently a transient such as a regional test, a cart flicker, or a glitch that reverts on the next scrape. Requiring the price to persist across a confirmation window trades a little latency for a large reduction in false change events that would otherwise trigger needless repricing."
      }
    },
    {
      "@type": "Question",
      "name": "How do I tell a real markdown from a scrape error?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Bound each observation against the recent median for that pair and reject moves beyond a plausible jump, exactly as in statistical outlier detection. A dropped decimal or a misread strike-through price lands far outside the recent range and is quarantined, while a genuine markdown stays within a believable distance of recent prices."
      }
    }
  ]
}
</script>
