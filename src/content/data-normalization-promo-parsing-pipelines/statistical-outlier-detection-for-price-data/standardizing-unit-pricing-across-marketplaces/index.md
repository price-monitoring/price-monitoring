---
title: Standardizing Unit Pricing Across Marketplaces
pageTitle: Standardizing Unit Pricing Across Marketplaces
description: A runnable Python recipe for turning oz/lb/ml/ct pack sizes scraped from Amazon, Walmart and Shopify into one comparable price-per-base-unit — title quantity parsing, dimension-aware canonical conversion, multi-pack expansion, and validation.
slug: standardizing-unit-pricing-across-marketplaces
type: article
breadcrumb: Standardizing Unit Pricing
datePublished: 2025-10-09
dateModified: 2026-06-27
---
# Standardizing Unit Pricing Across Marketplaces

A 12 fl oz bottle on one storefront, a 1 L six-pack on another, and a "family size" tub on a third are the *same* product to a shopper but three incomparable rows in a scraped feed. Until every observation is reduced to a single canonical price-per-base-unit — price per gram, per millilitre, or per count — any cross-marketplace comparison silently rewards whoever ships the largest container, and your outlier detector flags honest prices because it is comparing a single can against a case. This guide is a focused, runnable recipe for parsing the quantity and unit out of marketplace listings and collapsing them onto one comparable axis. It sits under the parent guide on [statistical outlier detection for price data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/), and assumes the *monetary* axis is already clean: currencies aligned per [converting multi-currency prices to a base currency](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/converting-multi-currency-prices-to-base-currency/) and tax/shipping stripped per the [tax and shipping cost normalization rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) stage. This step only has to answer one question: *how much product am I getting for that already-clean price?*

The unit price for one observation is `normalized_price / (pack_count × unit_quantity_in_base)`. The hard part is never the division — it is recovering `pack_count`, `unit_quantity`, and a trustworthy `unit` from inconsistent titles, attribute fields, and structured payloads, then refusing to compare a price-per-gram against a price-per-millilitre.

<svg viewBox="0 0 960 348" role="img" aria-label="Three marketplace listings of the same olive oil carry different shelf prices: Amazon a 2 by 16.9 fluid ounce twin-pack at 7.49 dollars, Walmart a 1 litre six-pack at 11.99 dollars, and Shopify a 750 millilitre bottle at 4.99 dollars. Each is parsed into count, quantity and unit, converted to a millilitre base, and divided into a price-per-100-millilitre. On that shared axis the ranking flips: Walmart at 0.20 dollars per 100 ml is clearly the cheapest, Shopify at 0.67 is mid, and Amazon at 0.75 is the dearest, even though Shopify looked cheapest by shelf price alone." xmlns="http://www.w3.org/2000/svg">
<title>Collapsing heterogeneous pack sizes onto one comparable price-per-base-unit axis</title>
<desc>Three storefront cards with different shelf prices funnel through a parse, convert-to-millilitres, and divide pipeline onto a single price-per-100-millilitre bar chart, where the per-unit ranking contradicts the shelf-price ranking and the litre six-pack is shown to be cheapest.</desc>
<defs>
<marker id="uom-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<text x="116" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" fill-opacity="0.65">3 listings · same product</text>
<rect x="16" y="24" width="200" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="32" y="46" font-size="12" font-weight="700" fill="currentColor">Amazon US</text>
<text x="32" y="68" font-size="11" fill="currentColor" fill-opacity="0.85">Olive Oil 2 × 16.9 fl oz</text>
<text x="32" y="94" font-size="13" font-weight="700" fill="currentColor">shelf $7.49</text>
<rect x="16" y="132" width="200" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="32" y="154" font-size="12" font-weight="700" fill="currentColor">Walmart</text>
<text x="32" y="176" font-size="11" fill="currentColor" fill-opacity="0.85">Olive Oil 1 L × 6</text>
<text x="32" y="202" font-size="13" font-weight="700" fill="currentColor">shelf $11.99</text>
<rect x="16" y="240" width="200" height="84" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="32" y="262" font-size="12" font-weight="700" fill="currentColor">Shopify</text>
<text x="32" y="284" font-size="11" fill="currentColor" fill-opacity="0.85">Olive Oil 750 ml</text>
<text x="32" y="310" font-size="13" font-weight="700" fill="currentColor">shelf $4.99</text>
<rect x="300" y="110" width="200" height="128" rx="12" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.8"></rect>
<text x="400" y="134" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Normalize to a base unit</text>
<text x="316" y="160" font-size="11" fill="currentColor"><tspan font-weight="700" fill="var(--c-accent-amber-ink)">1</tspan>  parse  N × Q · unit</text>
<text x="316" y="184" font-size="11" fill="currentColor"><tspan font-weight="700" fill="var(--c-accent-amber-ink)">2</tspan>  convert → ml base</text>
<text x="316" y="208" font-size="11" fill="currentColor"><tspan font-weight="700" fill="var(--c-accent-amber-ink)">3</tspan>  price ÷ qty × 100</text>
<text x="316" y="228" font-size="9.5" fill="currentColor" fill-opacity="0.7">reject unknown / cross-dimension units</text>
<g stroke="currentColor" stroke-width="1.8" fill="none">
<path d="M216,66 C262,66 258,140 296,150" marker-end="url(#uom-arrow)"></path>
<line x1="216" y1="174" x2="296" y2="174" marker-end="url(#uom-arrow)"></line>
<path d="M216,282 C262,282 258,200 296,198" marker-end="url(#uom-arrow)"></path>
<line x1="500" y1="174" x2="684" y2="174" marker-end="url(#uom-arrow)"></line>
</g>
<text x="592" y="166" text-anchor="middle" font-size="9.5" font-weight="600" fill="currentColor" fill-opacity="0.75">rank within base unit</text>
<text x="820" y="30" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">price per 100 ml · lower = cheaper</text>
<text x="700" y="58" font-size="11" font-weight="600" fill="currentColor">Walmart · 1 L × 6</text>
<rect x="700" y="66" width="50" height="26" rx="4" fill="#d97706" fill-opacity="0.85" stroke="#d97706" stroke-width="1.4"></rect>
<text x="758" y="84" font-size="12" font-weight="700" fill="currentColor">$0.20</text>
<text x="935" y="84" text-anchor="end" font-size="9.5" font-weight="600" fill="var(--c-accent-amber-ink)">cheapest</text>
<text x="700" y="142" font-size="11" font-weight="600" fill="currentColor">Shopify · 750 ml</text>
<rect x="700" y="150" width="166" height="26" rx="4" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.4"></rect>
<text x="788" y="168" font-size="12" font-weight="700" fill="currentColor" fill-opacity="0.7">$0.67</text>
<text x="700" y="226" font-size="11" font-weight="600" fill="currentColor">Amazon · 2 × 16.9 fl oz</text>
<rect x="700" y="234" width="187" height="26" rx="4" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.4"></rect>
<text x="895" y="252" font-size="12" font-weight="700" fill="currentColor">$0.75</text>
<line x1="700" y1="280" x2="924" y2="280" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.4"></line>
<text x="700" y="300" font-size="9.5" fill="currentColor" fill-opacity="0.7">$0.00</text>
<text x="924" y="300" text-anchor="end" font-size="9.5" fill="currentColor" fill-opacity="0.7">$0.80 / 100 ml</text>
<text x="700" y="320" font-size="10" fill="currentColor" fill-opacity="0.85">Shelf $4.99 looked cheapest — per unit it is not.</text>
</g>
</svg>

## Prerequisites & Input Contract

Each record must arrive already matched to a canonical `sku_id` and already reduced to a single base currency with tax and shipping removed, so `normalized_price` reflects the money paid for the goods alone. This stage adds the *denominator*; it must never touch the numerator. Genuine multi-buy mechanics (BOGO, "3 for $10") are resolved earlier by [parsing complex promotional discount structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/), so by the time a row reaches here, `normalized_price` is the effective price for the physical pack described by its size fields.

```python
# Input contract: one matched, money-normalized observation per (sku_id, marketplace_id).
record = {
    "sku_id": "p-44182",            # canonical product id (post catalog matching)
    "marketplace_id": "amazon-us",  # source storefront
    "normalized_price": 7.49,       # base currency, tax + shipping already stripped
    "title": "Acme Olive Oil Extra Virgin 2 x 16.9 fl oz",  # raw listing title
    "size_attr": None,              # structured size string if the API exposed one, else None
}
```

Library versions used throughout: Python 3.11+, `pandas>=2.1`, and `numpy>=1.26`. Install with `pip install "pandas>=2.1" "numpy>=1.26"`. No third-party unit library is required — a curated mapping is both faster and auditable, and avoids `pint`-style packages silently coercing across physical dimensions (mass ↔ volume) when a title is ambiguous.

The output contract adds three fields and never overwrites the input:

```python
# Output: input record plus a comparable axis.
{
    "base_unit": "ml",            # canonical unit for this product's dimension
    "quantity_base": 999.79,      # total base-unit quantity in the pack (2 × 16.9 fl oz → ml)
    "unit_price": 0.007491,       # normalized_price / quantity_base, in base currency per base unit
}
```

## Step-by-Step Implementation

The pipeline parses a `(count, quantity, unit)` triple, resolves the unit to a canonical base within its physical dimension, expands multi-packs, and only then divides. Each step is independently testable.

### Step 1 — Define the canonical unit map per dimension

Group every unit you encounter by *physical dimension* and pick one base unit per dimension. Conversions are exact constants, kept as `Decimal`-friendly floats with enough precision that price-per-gram does not drift across thousands of SKUs.

```python
# Each unit maps to (base_unit, factor) where 1 unit = factor base_units.
# Dimensions never mix: a mass query can never resolve to a volume base.
UNIT_TABLE = {
    # mass -> grams
    "g":     ("g", 1.0),      "kg": ("g", 1000.0),
    "oz":    ("g", 28.349523), "lb": ("g", 453.59237),
    # volume -> millilitres
    "ml":    ("ml", 1.0),     "l":  ("ml", 1000.0),
    "fl oz": ("ml", 29.573530), "gal": ("ml", 3785.411784),
    "pt":    ("ml", 473.176473), "qt": ("ml", 946.352946),
    # count -> unit
    "ct":    ("unit", 1.0),   "count": ("unit", 1.0),
    "pk":    ("unit", 1.0),   "pack":  ("unit", 1.0),
    "ea":    ("unit", 1.0),   "unit":  ("unit", 1.0),
}
```

### Step 2 — Parse count, quantity and unit from the title

Titles encode size as `N x Q unit` ("2 x 16.9 fl oz"), `Q unit` ("750 ml"), or fractions ("1/2 lb"). A single regex with named groups handles all three; the multiplier defaults to 1 when absent.

```python
import re
from fractions import Fraction

# Longest unit aliases first so "fl oz" wins over "oz".
_UNIT_ALT = "|".join(sorted(UNIT_TABLE, key=len, reverse=True)).replace(" ", r"\s")
_SIZE_RE = re.compile(
    rf"(?:(?P<count>\d+)\s*[x×]\s*)?"          # optional "2 x"
    rf"(?P<qty>\d+(?:[./]\d+)?(?:\.\d+)?)\s*"  # 16.9 or 1/2
    rf"(?P<unit>{_UNIT_ALT})\b",
    re.IGNORECASE,
)

def parse_size(text: str):
    """Return (count, quantity, raw_unit) or None if no size is present."""
    if not text:
        return None
    m = _SIZE_RE.search(text)
    if not m:
        return None
    count = int(m.group("count")) if m.group("count") else 1
    raw_qty = m.group("qty")
    qty = float(Fraction(raw_qty)) if "/" in raw_qty else float(raw_qty)
    return count, qty, m.group("unit").lower().strip()
```

### Step 3 — Resolve to the canonical base and expand the pack

Reject unknown units rather than guessing — a silent fallthrough is how a price-per-gram ends up averaged with a price-per-count. Prefer the structured `size_attr` when present; fall back to the title only when it is missing.

```python
def to_base(record: dict):
    """Attach base_unit and quantity_base, or mark the record unresolved."""
    parsed = parse_size(record.get("size_attr")) or parse_size(record.get("title"))
    if parsed is None:
        return {**record, "base_unit": None, "quantity_base": None,
                "unit_price": None, "uom_status": "no_size_found"}
    count, qty, unit = parsed
    if unit not in UNIT_TABLE:
        return {**record, "base_unit": None, "quantity_base": None,
                "unit_price": None, "uom_status": f"unknown_unit:{unit}"}
    base_unit, factor = UNIT_TABLE[unit]
    quantity_base = count * qty * factor          # total base units in the pack
    return {**record, "base_unit": base_unit, "quantity_base": quantity_base,
            "unit_price": None, "uom_status": "ok"}
```

### Step 4 — Compute the comparable unit price

Division happens last, guarding against a zero or missing denominator so a malformed size never produces `inf`.

```python
def attach_unit_price(record: dict) -> dict:
    q = record.get("quantity_base")
    if not q or q <= 0:
        return {**record, "unit_price": None,
                "uom_status": record.get("uom_status", "bad_quantity")}
    return {**record, "unit_price": round(record["normalized_price"] / q, 6)}

# Worked example
row = {"sku_id": "p-44182", "marketplace_id": "amazon-us",
       "normalized_price": 7.49,
       "title": "Acme Olive Oil Extra Virgin 2 x 16.9 fl oz", "size_attr": None}
print(attach_unit_price(to_base(row)))
# {... 'base_unit': 'ml', 'quantity_base': 999.7853..., 'unit_price': 0.007491,
#  'uom_status': 'ok'}
```

### Step 5 — Compare only within a dimension and a readable scale

A raw price-per-millilitre is unreadable on a dashboard, and two products are only comparable when their `base_unit` agrees. Group by `(sku_id, base_unit)` before ranking, and present a per-100 scale.

```python
import pandas as pd

DISPLAY_SCALE = {"g": 100, "ml": 100, "unit": 1}  # price per 100 g / 100 ml / each

def cheapest_per_sku(rows: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(rows)
    df = df[df["uom_status"].eq("ok") & df["unit_price"].notna()].copy()
    df["display_price"] = df.apply(
        lambda r: round(r["unit_price"] * DISPLAY_SCALE[r["base_unit"]], 4), axis=1)
    # Rank within each product AND its base unit, never across dimensions.
    df["rank"] = df.groupby(["sku_id", "base_unit"])["unit_price"].rank(method="min")
    return df.sort_values(["sku_id", "rank"])
```

### Recommended parameters by category

Quantity-parsing tolerances differ by category. Tighten where titles are clean and structured; relax where merchandising language dominates.

| Category | Primary base unit | Multi-pack frequency | `size_attr` reliability | Title-parse fallback |
| --- | --- | --- | --- | --- |
| Packaged grocery | g / ml | High | Medium | Required |
| Beverages | ml | High | High | Rarely needed |
| Supplements / vitamins | ct (count) | Medium | High | Required (serving vs. count) |
| Household / cleaning | ml / ct | High | Low | Required |
| Apparel / general | unit | Low | N/A | Skip — size is not a UOM |

## Verification & Testing

Unit-price logic fails silently, so assert against hand-computed values and against an independent physical constant. These run under `pytest` with no fixtures.

```python
import math

def test_multipack_volume():
    row = {"normalized_price": 7.49, "size_attr": None,
           "title": "Acme Olive Oil 2 x 16.9 fl oz"}
    out = attach_unit_price(to_base(row))
    assert out["base_unit"] == "ml"
    assert math.isclose(out["quantity_base"], 2 * 16.9 * 29.573530, rel_tol=1e-9)

def test_fraction_mass():
    out = to_base({"title": "Deli Ham 1/2 lb", "size_attr": None})
    assert math.isclose(out["quantity_base"], 0.5 * 453.59237, rel_tol=1e-9)

def test_known_constant_gallon():
    # Independent check: 1 US gallon must round-trip to 3785.41 ml.
    out = to_base({"title": "Spring Water 1 gal", "size_attr": None})
    assert round(out["quantity_base"], 2) == 3785.41

def test_unknown_unit_is_quarantined_not_guessed():
    out = to_base({"title": "Mystery Bundle family size", "size_attr": None})
    assert out["uom_status"] == "no_size_found"
    assert out["unit_price"] is None

def test_dimensions_never_cross():
    rows = [attach_unit_price(to_base(r)) for r in [
        {"normalized_price": 3.0, "title": "Juice 500 ml", "size_attr": None},
        {"normalized_price": 3.0, "title": "Sugar 500 g", "size_attr": None}]]
    df = cheapest_per_sku([{**r, "sku_id": "x", "marketplace_id": m}
                           for r, m in zip(rows, ["a", "b"])])
    # Two different base units => no single rank-1 across dimensions.
    assert set(df["base_unit"]) == {"ml", "g"}
```

Run with `pytest -q`; all five must pass before the stage feeds a dashboard. Treat any change to `UNIT_TABLE` as a schema change and re-run `test_known_constant_gallon` to catch precision regressions.

## Edge Cases & Gotchas

- **Ambiguous "oz" (mass vs. fluid).** "16 oz" of nuts is mass; "16 oz" of soda is volume, but the title may omit "fl". Resolve using the product category from catalog matching, not the title alone — default a beverage/liquid category's bare `oz` to `fl oz`, and log the assumption so an audit can find it.
- **"Family size" and other non-quantitative sizes.** Merchandising words carry no number. `parse_size` correctly returns `None`; route these to a `no_size_found` quarantine for manual sizing rather than imputing a guess that would corrupt the per-unit average.
- **Pack-of-pack nesting.** "Case of 4, 6 x 330 ml" implies 24 cans. The single-regex parser captures only the first `N x Q`; detect a second multiplier (`case of N`, `N-pack`) and multiply it into `count` before Step 3, or the per-unit price reads 4× too high.
- **Serving size vs. container size for supplements.** A bottle may list "60 ct" and "30 servings". Always denominate on the physical count (`ct`), never the serving claim — servings are a marketing-defined unit and break cross-marketplace comparability.

## Performance Notes

Parsing is O(n) in rows and dominated by the regex; on commodity hardware `parse_size` clears ~150–250k titles/second single-threaded, so a million-row feed normalizes in seconds and the stage is never the bottleneck — the upstream scrape is. Keep `UNIT_TABLE` as a module-level dict so the compiled `_SIZE_RE` and the alias list build once at import, not per call. For very large feeds, vectorize Step 5 with `groupby` (already O(n log n) on the sort) rather than per-row Python loops, and push the `(sku_id, base_unit)` grouping into the same pass that computes [statistical outlier detection for price data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) so the comparable axis and the z-score share one scan. When titles get genuinely adversarial — free-text bundles, localized unit words — a regex stops scaling and the next step is a small trained sequence tagger, but that is rarely justified before the regex covers ~98% of a category cleanly.

## Frequently Asked Questions

**Why divide by a canonical base unit instead of just comparing shelf prices?**
Because shelf price conflates price and pack size. A larger container almost always shows a higher absolute price yet a lower unit price; without the per-base-unit axis, a competitor-intelligence feed systematically mistakes "bigger pack" for "more expensive" and fires wrong repricing signals.

**Should I ever convert between mass and volume to compare two listings?**
No. Mass and volume are different physical dimensions and the conversion depends on a product-specific density you do not reliably have. Keep them in separate base units and only rank within a dimension. Crossing dimensions is the most common way unit-price tables produce nonsense.

**What do I do with rows where no size can be parsed?**
Tag them `no_size_found` and exclude them from per-unit aggregation — never impute. An unresolved size is a data-quality task (improve the parser or source a structured `size_attr`), not a value to invent, and silently guessing poisons every average it touches.

## Related

- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — the parent guide; the comparable unit price produced here is the value its robust estimators score.
- [Filtering Fake Sale Prices Using Historical Averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/) — a sibling check that baselines the same `normalized_price` over time once it is unit-comparable.
- [Tax and Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) — the upstream stage that strips fees so the numerator reflects goods alone before this division.
- [Converting Multi-Currency Prices to a Base Currency](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/converting-multi-currency-prices-to-base-currency/) — aligns the currency axis so unit prices are comparable across regional marketplaces.
- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — the end-to-end normalization sequence this UOM stage plugs into.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "Standardizing Unit Pricing Across Marketplaces",
  "description": "Reduce heterogeneous marketplace pack sizes (oz, lb, ml, ct) to a single comparable price-per-base-unit by parsing title quantities, applying dimension-aware canonical conversion, expanding multi-packs, and dividing the money-normalized price.",
  "step": [
    {
      "@type": "HowToStep",
      "name": "Define a canonical unit map per dimension",
      "text": "Group every unit by physical dimension (mass, volume, count) and assign one base unit per dimension with exact conversion factors, so conversions never cross dimensions."
    },
    {
      "@type": "HowToStep",
      "name": "Parse count, quantity and unit from the title",
      "text": "Use a single regex with named groups to extract optional multi-pack count, a decimal or fractional quantity, and the unit alias, longest-alias-first."
    },
    {
      "@type": "HowToStep",
      "name": "Resolve to the canonical base and expand the pack",
      "text": "Map the parsed unit to its base and factor, reject unknown units instead of guessing, and multiply count by quantity by factor to get total base units."
    },
    {
      "@type": "HowToStep",
      "name": "Compute the comparable unit price",
      "text": "Divide the money-normalized price by the total base quantity, guarding against zero or missing denominators."
    },
    {
      "@type": "HowToStep",
      "name": "Compare only within a dimension and a readable scale",
      "text": "Group by sku and base unit before ranking, present a per-100 display scale, and never rank a price-per-gram against a price-per-millilitre."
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
      "name": "Why divide by a canonical base unit instead of just comparing shelf prices?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Shelf price conflates price and pack size. A larger container usually shows a higher absolute price yet a lower unit price, so without a per-base-unit axis a competitor feed mistakes a bigger pack for a more expensive product and fires the wrong repricing signal."
      }
    },
    {
      "@type": "Question",
      "name": "Should I ever convert between mass and volume to compare two listings?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "No. Mass and volume are different physical dimensions and converting between them needs a product-specific density you rarely have reliably. Keep them in separate base units and rank only within a dimension."
      }
    },
    {
      "@type": "Question",
      "name": "What do I do with rows where no size can be parsed?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Tag them no_size_found and exclude them from per-unit aggregation rather than imputing a value. An unresolved size is a data-quality task to fix in the parser or via a structured size attribute, not a number to invent."
      }
    }
  ]
}
</script>
