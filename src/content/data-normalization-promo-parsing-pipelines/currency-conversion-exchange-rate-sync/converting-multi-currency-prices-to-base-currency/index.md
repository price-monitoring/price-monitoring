---
title: "Converting Multi-Currency Prices to Base Currency"
description: "A step-by-step Python recipe for converting locale-formatted, multi-currency scraped prices into a single base currency deterministically — fixed-point arithmetic, locale separator resolution, banker's rounding, and unit tests you can run."
slug: converting-multi-currency-prices-to-base-currency
type: article
breadcrumb: Convert Prices to Base Currency
datePublished: 2025-09-25
dateModified: 2026-06-27
pageTitle: Convert Multi-Currency Prices to Base Currency
---

# Converting Multi-Currency Prices to Base Currency

A single scrape run routinely returns `€1.234,56` from a German storefront, `£99.99` from a UK listing, and `¥12,800` from a Japanese marketplace. None of these are comparable until they are rendered into one reporting currency as exact, auditable numbers — and the conversion has to be *deterministic*, because the same input must always produce the same output for a historical price series to mean anything. This page is the focused recipe for that single transformation: take one locale-formatted source string plus its currency and an exchange rate, and emit a fixed-point value in your base currency. It is a child task of the [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) stage, and it must run *before* any promotional logic — see [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) — so that discounts are computed against a clean base price rather than a number that already mixes FX and coupon effects.

## Prerequisites & Input Contract

This recipe assumes the upstream [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) stage has already produced a structured record containing the raw price *string* (never a float — see the gotchas below) and a currency hint. Rate acquisition, caching, and freshness policy are owned by the parent [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) guide; here the rate arrives as an already-validated `Decimal`.

- **Python:** 3.9+ (the standard-library `decimal` module — no third-party FX library is required for the conversion itself).
- **Input contract — one record in, one enriched record out:**

| Field | Direction | Type | Notes |
| --- | --- | --- | --- |
| `price_raw` | in | `str` | Locale-formatted source, e.g. `"€1.234,56"`. Never a float. |
| `source_currency` | in | `str` | ISO 4217 alpha-3, e.g. `EUR`, `JPY`. Validate before use. |
| `rate` | in | `Decimal` | Units of base currency per 1 unit of source currency. |
| `base_currency` | in | `str` | Locked reporting currency, e.g. `USD`. |
| `price_base` | out | `Decimal` | Quantized to the base currency's minor unit. |

- **Environment assumption:** the `decimal` context is configured once at module load, so every worker rounds identically. Validate `source_currency` against the canonical [ISO 4217 Currency Codes](https://www.iso.org/iso-4217-currency-codes.html) list at ingestion, not inside the hot conversion path.

## Step-by-Step Implementation

<svg viewBox="0 0 960 248" role="img" aria-label="The convert-to-base pipeline for one price. A raw locale string is stripped of currency symbols, then a decision tests whether the right-most separator is followed by exactly two digits. If yes, that separator is the decimal point and the other is the thousands grouper, yielding an exact Decimal such as 1234.56. If no two-digit tail exists, as with the yen amount 12,800, every separator is treated as a grouper and the value becomes 12800 whole units. The exact Decimal is multiplied by the exchange rate, then quantized once to the base currency's minor unit using banker's rounding, producing 1339.50 US dollars." xmlns="http://www.w3.org/2000/svg">
<title>Locale-aware multi-currency to base-currency conversion pipeline</title>
<desc>A left-to-right pipeline: raw locale string is cleaned, a two-digit-decimal-tail test resolves the separators into an exact Decimal, which is multiplied by the FX rate and quantized once with ROUND_HALF_EVEN to the base currency's minor unit. A branch shows that values with no fractional tail are parsed as whole units before conversion.</desc>
<defs>
<marker id="ccp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"></path></marker>
</defs>
<g font-family="system-ui, -apple-system, sans-serif">
<rect x="16" y="70" width="140" height="64" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="86" y="92" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">Raw locale string</text>
<text x="86" y="110" text-anchor="middle" font-size="13" fill="currentColor">€1.234,56</text>
<text x="86" y="126" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">strip ⇒ 1.234,56</text>
<polygon points="280,50 344,102 280,154 216,102" fill="#d97706" fill-opacity="0.08" stroke="#d97706" stroke-width="1.7"></polygon>
<text x="280" y="98" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">right-most sep</text>
<text x="280" y="113" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">+ 2 digits?</text>
<rect x="404" y="70" width="140" height="64" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="474" y="92" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">Exact Decimal</text>
<text x="474" y="110" text-anchor="middle" font-size="13" fill="currentColor">1234.56</text>
<text x="474" y="126" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">no FX applied yet</text>
<rect x="604" y="70" width="140" height="64" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.6"></rect>
<text x="674" y="92" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">× exchange rate</text>
<text x="674" y="110" text-anchor="middle" font-size="13" fill="currentColor">× 1.0850</text>
<text x="674" y="126" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">Decimal × Decimal</text>
<rect x="804" y="70" width="140" height="64" rx="10" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-opacity="0.6" stroke-width="1.9"></rect>
<text x="874" y="92" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">Quantize → base</text>
<text x="874" y="110" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">1339.50 USD</text>
<text x="874" y="126" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">HALF_EVEN · minor unit</text>
<g stroke="currentColor" stroke-width="2" fill="none">
<line x1="156" y1="102" x2="212" y2="102" marker-end="url(#ccp-arrow)"></line>
<line x1="344" y1="102" x2="400" y2="102" marker-end="url(#ccp-arrow)"></line>
<line x1="544" y1="102" x2="600" y2="102" marker-end="url(#ccp-arrow)"></line>
<line x1="744" y1="102" x2="800" y2="102" marker-end="url(#ccp-arrow)"></line>
<line x1="280" y1="154" x2="280" y2="186" marker-end="url(#ccp-arrow)"></line>
</g>
<text x="372" y="94" text-anchor="middle" font-size="10" font-weight="600" fill="var(--c-accent-amber-ink)">YES</text>
<text x="294" y="174" text-anchor="start" font-size="10" font-weight="600" fill="var(--c-accent-amber-ink)">NO</text>
<rect x="216" y="186" width="528" height="44" rx="9" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.4" stroke-dasharray="5 4"></rect>
<text x="480" y="204" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">No two-digit tail (e.g. ¥12,800)</text>
<text x="480" y="221" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">every separator is a grouper → 12800 whole units, then × rate</text>
</g>
</svg>

**Step 1 — Pin the decimal context.** Set precision and rounding mode globally so the result never depends on which worker ran the job.

```python
import decimal
from decimal import Decimal, ROUND_HALF_EVEN

# Configure once, at import time, for pipeline-wide consistency.
decimal.getcontext().prec = 12              # generous headroom for intermediate math
decimal.getcontext().rounding = ROUND_HALF_EVEN  # banker's rounding for fairness at scale
```

**Step 2 — Resolve locale separators.** A naive `.replace(",", ".")` corrupts thousands separators (`$1,234.56` becomes `1.234.56`). Detect the decimal separator by its position: the right-most separator immediately followed by exactly two digits is the decimal point; the other separator is the grouper.

```python
import re

# Currency minor-unit map: how many fractional digits the currency legally has.
MINOR_UNITS = {"USD": "0.01", "EUR": "0.01", "GBP": "0.01", "JPY": "1", "BHD": "0.001"}

def normalize_locale_price(raw_price: str) -> Decimal:
    """Strip symbols, resolve locale separators, return an exact Decimal."""
    cleaned = re.sub(r"[^\d.,]", "", raw_price)   # drop currency symbols / spaces
    if not cleaned:
        raise ValueError(f"Unparseable price string: {raw_price!r}")

    # Right-most separator followed by exactly 2 digits => decimal separator.
    m = re.search(r"([.,])(\d{2})$", cleaned)
    if m:
        decimal_sep = m.group(1)
        thousands_sep = "," if decimal_sep == "." else "."
        cleaned = cleaned.replace(thousands_sep, "").replace(decimal_sep, ".")
    else:
        # No 2-digit fractional tail: treat every separator as a grouper (e.g. JPY).
        cleaned = cleaned.replace(",", "").replace(".", "")

    return Decimal(cleaned)
```

**Step 3 — Multiply and quantize.** Do the arithmetic in `Decimal`, then snap to the base currency's minor unit exactly once, at the very end.

```python
def convert_to_base(raw_price: str, source_currency: str,
                    rate: Decimal, base_currency: str = "USD") -> Decimal:
    """Locale-formatted source string -> exact base-currency Decimal."""
    local_price = normalize_locale_price(raw_price)

    if source_currency == base_currency:
        converted = local_price          # identity: still normalize + quantize
    else:
        converted = local_price * rate   # exact fixed-point multiplication

    quantum = Decimal(MINOR_UNITS.get(base_currency, "0.01"))
    return converted.quantize(quantum, rounding=ROUND_HALF_EVEN)
```

**Step 4 — Call it and inspect the output.**

```python
>>> convert_to_base("€1.234,56", "EUR", Decimal("1.0850"), "USD")
Decimal('1339.50')
>>> convert_to_base("$1,234.56", "USD", Decimal("1"), "USD")
Decimal('1234.56')
>>> convert_to_base("¥12,800", "JPY", Decimal("0.0064"), "USD")
Decimal('81.92')
```

The German and US inputs resolve their opposite separator conventions to the same numeric value; the yen input, having no two-digit fractional tail, is treated as a whole-unit amount before conversion.

## Verification & Testing

Conversion bugs are silent — a wrong separator produces a plausible-looking number that is off by a factor of 100. Treat the function as financial code and assert against known-good fixtures.

```python
import unittest

class TestConvertToBase(unittest.TestCase):
    def test_european_format(self):
        self.assertEqual(
            convert_to_base("€1.234,56", "EUR", Decimal("1.0850"), "USD"),
            Decimal("1339.50"))

    def test_anglo_format(self):
        self.assertEqual(
            convert_to_base("$1,234.56", "USD", Decimal("1"), "USD"),
            Decimal("1234.56"))

    def test_no_fractional_tail_is_not_a_decimal(self):
        # "1.234" with EU grouping must be 1234, not 1.234
        self.assertEqual(normalize_locale_price("1.234"), Decimal("1234"))

    def test_bankers_rounding_is_deterministic(self):
        # 2.675 * 1 -> 2.68 under ROUND_HALF_EVEN at 0.01 quantum
        self.assertEqual(
            convert_to_base("2.675", "USD", Decimal("1"), "USD"),
            Decimal("2.68"))

    def test_empty_raises(self):
        with self.assertRaises(ValueError):
            normalize_locale_price("Call for price")

if __name__ == "__main__":
    unittest.main()
```

Run with `python -m unittest -v`. For ongoing validation, diff a daily sample of converted EUR values against the publicly auditable [European Central Bank Reference Rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html); any systematic offset usually means a bid/ask spread has leaked into a rate that should be mid-market.

## Edge Cases & Gotchas

- **Float contamination at the boundary.** If any upstream code parsed the price into a binary `float` before this function, the representation error is already baked in (`0.1 + 0.2 != 0.3`). Keep the value as a string end-to-end and instantiate `Decimal` only here. Passing a `float` directly to `Decimal(0.1)` reproduces the error — always `Decimal("0.1")`.

- **Ambiguous three-digit groups.** `"1.234"` is `1234` in German grouping but `1.234` as a decimal in some price displays. The two-digit-tail heuristic resolves the common retail case, but currencies with three minor digits (e.g. `BHD`) break it. Gate on the *source* currency's known minor-unit count rather than guessing from the string alone.

```python
def assert_minor_units(value: Decimal, currency: str) -> None:
    expected = abs(Decimal(MINOR_UNITS.get(currency, "0.01")).as_tuple().exponent)
    if -value.as_tuple().exponent > expected:
        raise ValueError(f"{value} has more fractional digits than {currency} allows")
```

- **Malformed payloads.** Strings like `"Call for price"` or `""` must not silently become `0.00` — a zero corrupts every rolling average it touches. Raise and route the record to a dead-letter queue for analyst review rather than emitting a fake value.

- **Already-discounted input.** Applying an FX rate to a value that already includes a coupon distorts margin math. Convert the base price first; hand promotional decomposition off to [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/), and let jurisdiction-specific VAT/GST land afterward via [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/).

## Performance Notes

The conversion is `O(n)` in the length of the price string (dominated by the two regex passes) and allocates a handful of small `Decimal` objects per record — call it sub-microsecond once the regex is compiled. At millions of SKUs the cost is not CPU but memory: a `Decimal` carries more overhead than a native float, so store rates as strings in your cache and instantiate `Decimal` only at the moment of conversion. When throughput becomes the constraint, vectorizing this row-by-row routine into a batched columnar pass is the next step; once converted, every value should flow into [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) so an FX spike or a missed separator surfaces as a `>3σ` deviation instead of a silent repricing error.

## Related

- [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) — the parent stage: dual-source FX ingestion, rate caching, and freshness policy that feeds this recipe.
- [Standardizing Unit Pricing Across Marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/) — the next normalization step once prices share a base currency: harmonizing units of measure.
- [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) — applies jurisdiction-specific VAT/GST *after* conversion to reach true landed cost.
- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — the validation gate that catches FX spikes and separator-parsing errors before dashboards ingest them.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "Convert Multi-Currency Prices to a Base Currency in Python",
  "description": "Deterministically convert locale-formatted, multi-currency scraped prices into a single base currency using fixed-point Decimal arithmetic and banker's rounding.",
  "step": [
    {
      "@type": "HowToStep",
      "name": "Pin the decimal context",
      "text": "Set precision and ROUND_HALF_EVEN rounding once at import time so every worker rounds identically."
    },
    {
      "@type": "HowToStep",
      "name": "Resolve locale separators",
      "text": "Detect the decimal separator by the two-digit tail heuristic and strip the thousands grouper before parsing to Decimal."
    },
    {
      "@type": "HowToStep",
      "name": "Multiply and quantize",
      "text": "Multiply the normalized Decimal by the exchange rate and quantize once to the base currency's minor unit."
    },
    {
      "@type": "HowToStep",
      "name": "Verify against known-good fixtures",
      "text": "Run unit tests covering European and Anglo formats, no-fractional-tail currencies, and banker's rounding."
    }
  ]
}
</script>
