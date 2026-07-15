---
title: Handling BOGO and Bundle Pricing in Scraped Data
pageTitle: BOGO and Bundle Pricing in Scraped Data
description: A step-by-step Python recipe for decomposing BOGO and multi-SKU bundle promotions into a decimal-safe effective price per unit — promo classification, EPU math, cart-state validation, and outlier-safe persistence.
slug: handling-bogo-and-bundle-pricing-in-scraped-data
type: article
breadcrumb: BOGO & Bundle Pricing
datePublished: 2025-09-22
dateModified: 2026-06-27
---
# Handling BOGO and Bundle Pricing in Scraped Data

A "Buy One Get One" banner or a three-for-`$45` bundle lands in your feed and the scraper records a single scalar — the shelf price of one unit — exactly as if no promotion existed. That one mistake propagates straight into the price index: a competitor who is effectively selling at `$10`/unit looks like they are holding at `$20`, your repricing logic does nothing, and the margin opportunity evaporates. BOGO and multi-SKU bundles are not discounts you can subtract; they are conditional pricing *functions* that must be resolved to an **effective price per unit (EPU)** before any comparison is valid. This guide is a focused, runnable recipe for that decomposition. It sits under the parent guide on [parsing complex promotional discount structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/), reuses the locale-resolved prices produced by [currency conversion and exchange-rate sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/), and feeds clean per-unit figures into the [statistical outlier detection](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) stage that would otherwise flag every legitimate multi-buy as a fake sale.

<figure class="diagram">
<svg viewBox="0 0 900 470" role="img" aria-label="BOGO and bundle decomposition flow: a scraped offer payload enters a promo-type classifier that branches into four typed shapes — bogo_free, bogo_half, fixed_bundle, and threshold_bundle — each carrying its own effective-price-per-unit formula. The four paths converge into a decimal quantize step, which produces a validated effective price per unit that enters the price index, while the raw single-unit scalar is rejected as overstated." xmlns="http://www.w3.org/2000/svg">
<title>BOGO and bundle decomposition to an effective price per unit</title>
<desc>A scraped offer payload feeds a promo-type classifier that fans out to four typed branches: bogo_free with EPU equal to P times quantity paid over quantity received, bogo_half with EPU equal to P plus half P over two, fixed_bundle with EPU equal to the sum of line totals over total quantity, and threshold_bundle with EPU equal to bundle price over minimum quantity. The branches converge into a decimal quantize step using ROUND_HALF_UP to four places, which yields a validated effective price per unit that enters the price index. The naive raw single-unit scalar is shown as a rejected, overstated input.</desc>
<defs>
<marker id="epu-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="350" y="24" width="200" height="54" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="450" y="48" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Scraped offer payload</text>
<text x="450" y="66" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">cart XHR · JSON-LD · DOM</text>
<rect x="312" y="98" width="276" height="54" rx="10" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.7"></rect>
<text x="450" y="122" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Promo-type classifier</text>
<text x="450" y="140" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">route to a typed shape</text>
<g stroke="currentColor" stroke-width="1.8" fill="none">
<line x1="450" y1="78" x2="450" y2="96" marker-end="url(#epu-arrow)"></line>
<line x1="450" y1="152" x2="125" y2="190" marker-end="url(#epu-arrow)"></line>
<line x1="450" y1="152" x2="341" y2="190" marker-end="url(#epu-arrow)"></line>
<line x1="450" y1="152" x2="557" y2="190" marker-end="url(#epu-arrow)"></line>
<line x1="450" y1="152" x2="773" y2="190" marker-end="url(#epu-arrow)"></line>
</g>
<rect x="32" y="192" width="186" height="92" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="125" y="214" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">bogo_free</text>
<text x="125" y="240" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity="0.85">P · q_paid ÷ q_recv</text>
<text x="125" y="264" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">$20 → $10.00</text>
<rect x="248" y="192" width="186" height="92" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="341" y="214" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">bogo_half</text>
<text x="341" y="240" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity="0.85">(P + ½P) ÷ 2</text>
<text x="341" y="264" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">$20 → $15.00</text>
<rect x="464" y="192" width="186" height="92" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="557" y="214" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">fixed_bundle</text>
<text x="557" y="240" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity="0.85">Σ(Pᵢ·Qᵢ) ÷ ΣQᵢ</text>
<text x="557" y="264" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">$20+$15 → $17.50</text>
<rect x="680" y="192" width="186" height="92" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="773" y="214" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">threshold_bundle</text>
<text x="773" y="240" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity="0.85">B ÷ Q_min</text>
<text x="773" y="264" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">$45 / 3 → $15.00</text>
<g stroke="currentColor" stroke-width="1.8" fill="none">
<line x1="125" y1="284" x2="125" y2="306"></line>
<line x1="341" y1="284" x2="341" y2="306"></line>
<line x1="557" y1="284" x2="557" y2="306"></line>
<line x1="773" y1="284" x2="773" y2="306"></line>
<line x1="125" y1="306" x2="773" y2="306"></line>
<line x1="450" y1="306" x2="450" y2="324" marker-end="url(#epu-arrow)"></line>
</g>
<rect x="300" y="326" width="300" height="50" rx="10" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.7"></rect>
<text x="450" y="350" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Decimal quantize → 0.0001</text>
<text x="450" y="367" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">ROUND_HALF_UP · never float</text>
<g stroke="currentColor" stroke-width="1.8" fill="none">
<line x1="450" y1="376" x2="450" y2="388"></line>
<line x1="250" y1="388" x2="450" y2="388"></line>
<line x1="250" y1="388" x2="250" y2="400" marker-end="url(#epu-arrow)"></line>
</g>
<rect x="155" y="402" width="190" height="50" rx="10" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.8"></rect>
<text x="250" y="426" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Validated EPU</text>
<text x="250" y="443" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.75">per-unit · cart-checked</text>
<rect x="370" y="402" width="160" height="50" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.6"></rect>
<text x="450" y="426" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Price index</text>
<text x="450" y="443" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.75">EPU vs EPU</text>
<rect x="560" y="402" width="200" height="50" rx="10" fill="#d97706" fill-opacity="0.08" stroke="#d97706" stroke-width="1.7" stroke-dasharray="5 4"></rect>
<text x="660" y="426" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">Raw single-unit scalar</text>
<text x="660" y="443" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">rejected · overstated</text>
<g fill="none">
<line x1="345" y1="427" x2="368" y2="427" stroke="currentColor" stroke-width="1.8" marker-end="url(#epu-arrow)"></line>
<line x1="558" y1="427" x2="532" y2="427" stroke="#d97706" stroke-width="1.8" stroke-dasharray="5 4" marker-end="url(#epu-arrow)"></line>
</g>
</g>
</svg>
</figure>

## Prerequisites & Input Contract

Every record entering this stage must already carry a captured promotional state, not just a rendered price string. Promotions on modern retail pages are frequently applied in the cart rather than on the product detail page (PDP), so the upstream collector — owned by [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — must either intercept the `/cart/add` or `/pricing/calculate` XHR payload or capture a stabilized DOM snapshot via [headless browser configuration for dynamic pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/). Where the offer is embedded in structured markup, prefer [extracting hidden price data from JSON-LD](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/extracting-hidden-price-data-from-json-ld/) over scraping rendered copy, which is routinely truncated or A/B-tested.

The minimal contract for one promotion entering the EPU resolver:

```python
# One captured BOGO/bundle offer. Prices are already FX-normalized upstream.
offer = {
    "source_platform": "shopify_x",      # required
    "promo_type": "bogo_free",           # bogo_free | bogo_half | fixed_bundle | threshold_bundle
    "currency_code": "USD",              # ISO-4217, already converted to base
    "items": [                            # one or more line items in the offer
        {"sku": "A", "unit_price": "20.00", "qty": 2},
    ],
    "qty_paid": 1,                        # BOGO only: units actually charged
    "qty_received": 2,                    # BOGO only: units the shopper leaves with
    "bundle_price": None,                 # threshold/fixed bundle: total charged
    "min_qty": None,                      # threshold bundle: qualifying quantity
    "scrape_timestamp": "2026-06-27T09:00:00Z",
}
```

Environment assumptions: Python 3.11+, and the standard-library `decimal` module for all monetary arithmetic — **never `float`**, because a `0.5` BOGO factor against a binary float silently drifts at the sub-cent level and corrupts the index over millions of rows. Prices must already be in a single base currency; if they are not, run conversion first per [converting multi-currency prices to a base currency](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/converting-multi-currency-prices-to-base-currency/), and strip jurisdictional fees per the [tax and shipping cost normalization rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) so the EPU reflects pure merchandise value.

## Step-by-Step Implementation

The resolver runs as an ordered, deterministic pipeline: classify the promotion, apply the matching EPU formula, then quantize. Each step is independently testable.

### Step 1 — Classify the promotion into a typed shape

Every supported promotion reduces to one of four shapes, each with its own quantity semantics. Record the shape explicitly so downstream math never re-inspects free text.

| Promo type | Captured payload | EPU formula |
|---|---|---|
| `bogo_free` | `qty_paid=1, qty_received=2, unit_price=P` | $\dfrac{P \cdot q_{\text{paid}}}{q_{\text{received}}}$ |
| `bogo_half` | `qty_paid=1, qty_received=2, unit_price=P` | $\dfrac{P + 0.5\,P}{2}$ |
| `fixed_bundle` | `items=[{P_i, Q_i}, …]` | $\dfrac{\sum_i P_i \cdot Q_i}{\sum_i Q_i}$ |
| `threshold_bundle` | `bundle_price=B, min_qty=Q_{\min}` | $\dfrac{B}{Q_{\min}}$ |

### Step 2 — Derive the BOGO effective price per unit

BOGO is a step function on quantity, so the paid total is spread across every unit the shopper actually receives. Use `ROUND_HALF_UP` and quantize to four places internally before any two-place display rounding.

```python
from decimal import Decimal, ROUND_HALF_UP

def bogo_epu(unit_price, discount_type, qty_paid=1, qty_received=2):
    """Effective price per unit for a BOGO offer. unit_price is a Decimal-safe str."""
    p = Decimal(str(unit_price))
    free_units = qty_received - qty_paid
    if discount_type == "bogo_free":
        # paid units charged full; free units charged nothing
        total = p * qty_paid
    elif discount_type == "bogo_half":
        # paid units full price, the "second" units at 50%
        total = (p * qty_paid) + (p * Decimal("0.5") * free_units)
    else:
        raise ValueError(f"not a BOGO type: {discount_type}")
    return (total / qty_received).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

print(bogo_epu("20.00", "bogo_free"))   # -> 10.0000  (pay 20 for 2 units)
print(bogo_epu("20.00", "bogo_half"))   # -> 15.0000  (20 + 10, over 2 units)
```

### Step 3 — Derive the bundle effective price per unit

Fixed bundles sum the discounted line totals over total quantity; threshold bundles ("buy 3 for `$45`") divide the bundle price by the qualifying quantity. A mixed-SKU bundle's EPU is a blended figure — useful for index parity, but persist the component SKUs too so a single-SKU comparison stays possible.

```python
def bundle_epu(offer):
    """Effective price per unit for fixed or threshold bundles."""
    if offer["promo_type"] == "threshold_bundle":
        total = Decimal(str(offer["bundle_price"]))
        units = Decimal(str(offer["min_qty"]))
    else:  # fixed_bundle: blend across the line items
        total = sum(
            (Decimal(str(i["unit_price"])) * Decimal(str(i["qty"]))
             for i in offer["items"]),
            Decimal("0"),
        )
        units = sum((Decimal(str(i["qty"])) for i in offer["items"]), Decimal("0"))
    if units == 0:
        return None  # never divide by zero — quarantine instead
    return (total / units).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

print(bundle_epu({"promo_type": "threshold_bundle",
                  "bundle_price": "45.00", "min_qty": 3}))   # -> 15.0000
```

### Step 4 — Validate against a simulated cart state

Static EPU derivation lies when a retailer enforces stacking caps, loyalty-tier gates, or per-account quantity limits. Before trusting the figure, replay the offer through a headless session: add the primary SKU, trigger the promo, read `/cart/summary`, and confirm the realized discount matches the captured claim. Iterate the quantity to detect tiered step functions ("Buy 3 Get 1" versus "Buy 5 Get 2"). This is the same cart-replay discipline the parent [promotional structure parser](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) uses to resolve stacking precedence; anything that fails to reconcile is quarantined, never guessed.

### Step 5 — Persist raw and normalized fields side by side

Store the raw single-unit scalar, the derived `epu`, the `promo_type`, and a `validation_status` in separate columns. Analysts can then toggle between the as-scraped value and the normalized metric without data loss, and the [statistical outlier detection](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) stage compares EPU against EPU rather than against a raw shelf price.

## Verification & Testing

Pin the EPU math with assertions that double as regression guards. Money is exact, so these are equality checks, not approximate ones.

```python
from decimal import Decimal

def test_epu():
    # BOGO free: two units for the price of one -> half the unit price
    assert bogo_epu("20.00", "bogo_free") == Decimal("10.0000")
    # BOGO half: 20 + 10 over two units
    assert bogo_epu("20.00", "bogo_half") == Decimal("15.0000")
    # Threshold bundle: 45 for 3 -> 15.0000
    assert bundle_epu({"promo_type": "threshold_bundle",
                       "bundle_price": "45.00", "min_qty": 3}) == Decimal("15.0000")
    # Fixed mixed bundle: (20 + 15) over 2 units -> 17.5000
    assert bundle_epu({"promo_type": "fixed_bundle",
                       "items": [{"unit_price": "20.00", "qty": 1},
                                 {"unit_price": "15.00", "qty": 1}]}) == Decimal("17.5000")
    # Degenerate input never crashes the worker
    assert bundle_epu({"promo_type": "fixed_bundle", "items": []}) is None
    print("all EPU shapes covered")
```

Beyond unit tests, sample a few hundred validated offers weekly and diff the derived EPU against the realized `/cart/summary` total. A persistent gap for one source is a parser regression, not promotional noise.

## Edge Cases & Gotchas

- **Free item priced differently from the paid item.** "Buy a `$40` jacket, get a `$15` beanie free" is not a 50% discount on the jacket. Allocate the bundle total across the *distinct* SKUs by list price, then compute a per-SKU EPU; collapsing it to one blended number corrupts both products' unit economics. Route mixed-value BOGO to `bundle_epu` with explicit `items`, not `bogo_epu`.
- **Quantity step functions.** "Buy 3 Get 1 Free" and "Buy 5 Get 2 Free" sit on the same banner and resolve to different EPUs. Capture the realized `qty_paid`/`qty_received` from the cart at each tier rather than parsing the headline copy, which often advertises only the smallest tier.
- **Stacking and loyalty gates.** An auto-applied coupon may layer on top of the BOGO, or the offer may require a logged-in loyalty tier you did not simulate. Default unstated stacking to non-stacking and record `requires_auth=True` so the figure is not treated as a public price.
- **Floating-point drift.** Any path that touches `float` — JSON parsing into native numbers, a stray `round()` — reintroduces sub-cent error. Parse prices as strings and keep them in `Decimal` end to end; this is the single most common source of one-cent EPU mismatches across large feeds.
- **Missing promo metadata.** When the payload lacks the quantities or bundle price needed to resolve the shape, emit a `null` EPU and log the gap for review. Never approximate a scalar; a wrong number is worse than an honest gap, exactly as the parent parser quarantines ambiguous discounts.

## Performance Notes

The EPU math itself is `O(1)` per BOGO offer and `O(k)` over the `k` line items of a bundle — negligible against everything else in the pipeline. The cost center is Step 4: cart-state validation through a headless browser adds 40–60% to scrape duration versus static extraction. Keep the arithmetic synchronous and push validation onto an async worker pool — the same broker-backed pattern described in [async data pipelines with Python and Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/) — so headless latency never throttles the fast path. A parsed promotional state is stable for the life of the offer, so cache validated EPUs keyed by a hash of the offer block for a 6–24 hour window rather than re-rendering on every scrape. When per-unit comparability across pack sizes also matters, hand off to [standardizing unit pricing across marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/), which normalizes EPU to a common measure (per-100g, per-litre) before the index ingests it.

## Frequently Asked Questions

**Should I store the BOGO price as a single discounted number?**
No. Persist the raw single-unit scalar, the derived `epu`, the `promo_type`, and the validation status in separate columns. Collapsing everything to one number destroys the audit trail and makes it impossible to reconstruct why a competitor appeared to drop price.

**Why use `decimal.Decimal` instead of `float` for EPU?**
A BOGO half-off factor of `0.5` and bundle division both produce repeating binary fractions in `float`, so totals drift below the cent. Over millions of rows that drift biases the index. `Decimal` with `ROUND_HALF_UP` keeps every figure exact and reproducible.

**How do I stop legitimate bundles from triggering fake-sale alerts?**
Compare EPU against EPU, not against the raw shelf price, and feed the normalized figure into [filtering fake sale prices using historical averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/). A multi-buy only looks like a 50% crash when you forget to divide the paid total across the units received.

## Related

- [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) — the parent guide whose typed discount grammar routes bundle offers into this EPU decomposition.
- [Standardizing Unit Pricing Across Marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/) — converts the EPU into a common per-measure figure so different pack sizes compare cleanly.
- [Filtering Fake Sale Prices Using Historical Averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/) — the downstream guard that EPU normalization keeps from misfiring on legitimate multi-buys.
- [Converting Multi-Currency Prices to a Base Currency](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/converting-multi-currency-prices-to-base-currency/) — runs before EPU math so a bundle price is never divided in the wrong currency.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "Handling BOGO and Bundle Pricing in Scraped Data",
  "description": "Decompose BOGO and multi-SKU bundle promotions from scraped retail data into a decimal-safe effective price per unit, then validate it against a simulated cart state before indexing.",
  "step": [
    {
      "@type": "HowToStep",
      "name": "Classify the promotion into a typed shape",
      "text": "Reduce each captured offer to one of bogo_free, bogo_half, fixed_bundle, or threshold_bundle, recording the quantity semantics explicitly."
    },
    {
      "@type": "HowToStep",
      "name": "Derive the BOGO effective price per unit",
      "text": "Spread the paid total across every unit the shopper receives using decimal arithmetic and ROUND_HALF_UP quantization."
    },
    {
      "@type": "HowToStep",
      "name": "Derive the bundle effective price per unit",
      "text": "Sum discounted line totals over total quantity for fixed bundles, or divide the bundle price by the qualifying quantity for threshold bundles."
    },
    {
      "@type": "HowToStep",
      "name": "Validate against a simulated cart state",
      "text": "Replay the offer through a headless cart, read the cart summary, and reconcile the realized discount with the captured claim before trusting the EPU."
    },
    {
      "@type": "HowToStep",
      "name": "Persist raw and normalized fields side by side",
      "text": "Store the raw scalar, derived EPU, promo type, and validation status in separate columns so analysts can compare EPU against EPU without data loss."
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
      "name": "Should I store the BOGO price as a single discounted number?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "No. Persist the raw single-unit scalar, the derived EPU, the promo type, and the validation status in separate columns. Collapsing everything to one number destroys the audit trail and makes it impossible to reconstruct why a competitor appeared to drop price."
      }
    },
    {
      "@type": "Question",
      "name": "Why use Decimal instead of float for EPU?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "A BOGO half-off factor of 0.5 and bundle division both produce repeating binary fractions in float, so totals drift below the cent and bias the index over millions of rows. Decimal with ROUND_HALF_UP keeps every figure exact and reproducible."
      }
    },
    {
      "@type": "Question",
      "name": "How do I stop legitimate bundles from triggering fake-sale alerts?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Compare EPU against EPU rather than against the raw shelf price, and feed the normalized figure into historical-average fake-sale filtering. A multi-buy only looks like a crash when the paid total is not divided across the units received."
      }
    }
  ]
}
</script>
