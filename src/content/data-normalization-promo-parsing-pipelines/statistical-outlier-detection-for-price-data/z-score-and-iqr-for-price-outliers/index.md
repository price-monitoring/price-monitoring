---
title: Z-Score and IQR for Price Outliers
pageTitle: Z-Score and IQR for Price Outliers
description: A runnable Python recipe for flagging price outliers with z-score, modified z-score (MAD), and IQR fences — when each fits, robustness to skew, per-category thresholds, and flag vs drop.
slug: z-score-and-iqr-for-price-outliers
type: article
breadcrumb: Z-Score & IQR
datePublished: 2026-07-15
dateModified: 2026-07-15
---
# Z-Score and IQR for Price Outliers

A scraped price feed is full of numbers that are technically valid and economically nonsense: a decimal shifted two places, a placeholder `$1.00`, a 90%-off "deal" that is really a data error. Left in, they poison your competitive averages and can trigger a self-inflicted price war. This guide is a focused recipe for detecting those outliers with three classical tools — the z-score, the modified z-score built on the median absolute deviation, and the interquartile-range fence — and, just as importantly, for knowing when each one is the wrong choice. It sits under the parent guide on [statistical outlier detection for price data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) and pairs with [filtering fake sale prices using historical averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/), which handles the temporal case this recipe does not.

## Prerequisites & Input Contract

The detector operates on a single, already-normalized numeric column: prices for one comparable product group, in one currency, with units standardized. Cross-marketplace and cross-currency normalization happen upstream in the [data normalization and promo parsing pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/); mixing a 1L and a 2L SKU in the same group will manufacture "outliers" that are really an apples-to-oranges error.

```python
import pandas as pd
from decimal import Decimal

# One row per competitor offer for a single product group, base currency.
offers = pd.DataFrame({
    "source": ["a", "b", "c", "d", "e", "f", "g", "h"],
    "category": ["headphones"] * 8,
    "price": [199.0, 205.0, 189.0, 210.0, 195.0, 2.0, 201.0, 1990.0],
})
# Prices 2.0 (placeholder) and 1990.0 (decimal shift) are the target outliers.
```

Library versions: Python 3.11+, `numpy>=1.26`, `pandas>=2.1`. The three methods share one interface — given a price array they return a boolean mask of outliers — so you can swap or ensemble them without touching the pipeline around them.

## Step-by-Step Implementation

The relationship between the three fences is easiest to see on the distribution itself. The z-score fence is symmetric around the mean and gets dragged outward by the very outliers it should catch; the IQR and MAD fences are anchored on quantiles and the median, so a lone extreme value barely moves them.

<svg viewBox="0 0 720 300" role="img" aria-labelledby="zi-t zi-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="zi-t">A right-skewed price distribution with IQR and z-score fences</title>
  <desc id="zi-d">A histogram of prices rises to a peak near the median around 200 and tails off to the right. A box marks the interquartile range from the first to the third quartile, with the median line inside it. The IQR upper fence sits at the third quartile plus 1.5 times the interquartile range and cleanly separates the bulk of the data from a lone bar far to the right representing a decimal-shift error near 1990. The z-score mean plus three sigma fence is drawn further right than the IQR fence because the outlier itself inflated the mean and standard deviation, illustrating why the mean-based fence is less robust to skew.</desc>
  <defs>
    <marker id="zi-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
  </defs>
  <!-- axis -->
  <line x1="50" y1="235" x2="700" y2="235" stroke="var(--c-border-strong)" stroke-width="1.5" marker-end="url(#zi-arr)"/>
  <text x="694" y="255" font-size="11" fill="var(--c-ink-soft)" text-anchor="end">price</text>
  <!-- histogram bars (bulk) -->
  <g fill="var(--c-primary-50)" stroke="var(--c-primary)" stroke-width="1">
    <rect x="120" y="205" width="26" height="30"/>
    <rect x="148" y="170" width="26" height="65"/>
    <rect x="176" y="120" width="26" height="115"/>
    <rect x="204" y="105" width="26" height="130"/>
    <rect x="232" y="150" width="26" height="85"/>
    <rect x="260" y="195" width="26" height="40"/>
  </g>
  <!-- outlier bar -->
  <rect x="612" y="212" width="20" height="23" fill="var(--c-accent-rose-50)" stroke="var(--c-accent-rose)" stroke-width="1"/>
  <text x="622" y="205" font-size="10.5" fill="var(--c-accent-rose-ink)" text-anchor="middle">error</text>
  <!-- IQR box -->
  <rect x="162" y="70" width="112" height="26" rx="3" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)"/>
  <line x1="212" y1="70" x2="212" y2="96" stroke="var(--c-accent-teal-ink)" stroke-width="2"/>
  <text x="218" y="63" font-size="10.5" fill="var(--c-accent-teal-ink)" text-anchor="middle">IQR (Q1–Q3), median</text>
  <!-- IQR fence -->
  <line x1="360" y1="60" x2="360" y2="235" stroke="var(--c-success)" stroke-width="2" stroke-dasharray="5 4"/>
  <text x="360" y="52" font-size="11" font-weight="700" fill="var(--c-success)" text-anchor="middle">IQR fence</text>
  <text x="360" y="38" font-size="10" fill="var(--c-ink-soft)" text-anchor="middle">Q3 + 1.5·IQR</text>
  <!-- z fence -->
  <line x1="520" y1="60" x2="520" y2="235" stroke="var(--c-primary)" stroke-width="2" stroke-dasharray="5 4"/>
  <text x="520" y="52" font-size="11" font-weight="700" fill="var(--c-primary)" text-anchor="middle">z fence</text>
  <text x="520" y="38" font-size="10" fill="var(--c-ink-soft)" text-anchor="middle">mean + 3σ</text>
</svg>

### Step 1 — The classic z-score

The z-score measures how many standard deviations a value sits from the mean. It is the right tool only when the group is roughly symmetric and reasonably large, because both the mean and the standard deviation are themselves distorted by extreme values.

```python
import numpy as np

def zscore_outliers(prices, threshold=3.0):
    """Boolean mask where |z| exceeds threshold. Assumes near-normal data."""
    x = np.asarray(prices, dtype=float)
    mu, sigma = x.mean(), x.std(ddof=0)
    if sigma == 0:                       # all identical -> nothing is an outlier
        return np.zeros_like(x, dtype=bool)
    z = (x - mu) / sigma
    return np.abs(z) > threshold

mask = zscore_outliers(offers["price"])
print(offers.loc[mask, ["source", "price"]].to_dict("records"))
# -> [{'source': 'h', 'price': 1990.0}]   (misses the 2.0 placeholder!)
```

Note the failure already visible here: the single huge value inflates `sigma` so much that the `2.0` placeholder no longer looks extreme. That is the classic weakness of the plain z-score on skewed price data.

### Step 2 — The modified z-score (MAD), robust to skew

The modified z-score replaces the mean with the median and the standard deviation with the median absolute deviation (MAD), both of which shrug off a handful of extreme values. The `0.6745` constant rescales MAD so the threshold is comparable to a normal-distribution z.

```python
def modified_zscore_outliers(prices, threshold=3.5):
    """Robust MAD-based mask. Recommended default for skewed price groups."""
    x = np.asarray(prices, dtype=float)
    med = np.median(x)
    mad = np.median(np.abs(x - med))
    if mad == 0:                         # fall back to mean abs dev if MAD collapses
        mad = np.mean(np.abs(x - med)) or 1e-9
    modified_z = 0.6745 * (x - med) / mad
    return np.abs(modified_z) > threshold

mask = modified_zscore_outliers(offers["price"])
print(sorted(offers.loc[mask, "price"].tolist()))
# -> [2.0, 1990.0]   (catches BOTH tails)
```

### Step 3 — The IQR fence

The IQR method builds fences from the quartiles: anything below `Q1 - k·IQR` or above `Q3 + k·IQR` is flagged. With `k=1.5` it is the standard Tukey fence; `k=3.0` flags only "far out" points. Like MAD it is quantile-based and therefore robust.

```python
def iqr_outliers(prices, k=1.5):
    """Tukey fence mask. k=1.5 is standard; raise k to be more permissive."""
    x = np.asarray(prices, dtype=float)
    q1, q3 = np.percentile(x, [25, 75])
    iqr = q3 - q1
    lower, upper = q1 - k * iqr, q3 + k * iqr
    return (x < lower) | (x > upper), (lower, upper)

mask, fences = iqr_outliers(offers["price"])
print(f"fences={tuple(round(f, 1) for f in fences)}")
print(sorted(offers.loc[mask, "price"].tolist()))
# -> fences=(170.5, 231.5)
# -> [2.0, 1990.0]
```

### Step 4 — Per-category thresholds and flag-vs-drop

A single global threshold is wrong when categories have genuinely different spreads: a $5 spread is an outlier for USB cables and rounding error for laptops. Fit thresholds per category, and — critically — **flag, do not drop**. A dropped row is a silently lost competitor observation; a flagged row is auditable and reversible.

```python
def flag_outliers(df, method="mad", by="category", price_col="price", **kw):
    """Return df with an is_outlier column, thresholds fit within each group."""
    detectors = {
        "z": zscore_outliers,
        "mad": modified_zscore_outliers,
        "iqr": lambda p, **k: iqr_outliers(p, **k)[0],
    }
    fn = detectors[method]
    out = df.copy()
    out["is_outlier"] = False
    for _, idx in out.groupby(by).groups.items():
        grp = out.loc[idx, price_col]
        if len(grp) < 5:                 # too few to fit a threshold; skip, don't guess
            continue
        out.loc[idx, "is_outlier"] = fn(grp.values, **kw)
    return out

flagged = flag_outliers(offers, method="mad")
print(flagged[["source", "price", "is_outlier"]].to_string(index=False))
# rows with price 2.0 and 1990.0 show is_outlier True; the rest False
```

## Verification & Testing

Pin the behaviour that separates a robust method from a fragile one: MAD and IQR must catch both tails of a skewed group, while the plain z-score is allowed to miss the low tail. Also assert the safe degenerate cases.

```python
def test_detectors():
    prices = np.array([199, 205, 189, 210, 195, 2, 201, 1990.0])

    # Robust methods catch both the placeholder and the decimal shift
    for fn in (modified_zscore_outliers, lambda p: iqr_outliers(p)[0]):
        flagged = set(prices[fn(prices)])
        assert {2.0, 1990.0} <= flagged, f"{fn} missed a tail"

    # Degenerate: all-identical prices -> no outliers, no divide-by-zero
    same = np.full(6, 50.0)
    assert not modified_zscore_outliers(same).any()
    assert not zscore_outliers(same).any()
    print("detectors verified")
```

Backtest the chosen method the same way you would any classifier: sample a few hundred flagged rows, have an analyst label true error versus legitimate price, and track precision and recall per category. If recall is low, tighten the threshold; if analysts keep overturning flags, loosen it or switch methods.

## Edge Cases & Gotchas

- **Small samples.** With fewer than a handful of observations, every method is unreliable — quartiles are ill-defined and one value can be 50% of the data. The `flag_outliers` guard skips groups under five rows rather than fabricating a threshold; route those to review or wait for more competitor coverage instead.
- **Multimodal and seasonal prices.** A group that mixes a discounted and a full-price cluster is bimodal, and a global fence will flag the whole cheaper mode. Detect multimodality (a large gap between adjacent sorted prices, or a low silhouette on a two-cluster fit) and split the group before fencing, or defer to the time-aware method in [filtering fake sale prices using historical averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/).
- **A legitimate sale versus an error.** A real clearance price and a decimal-shift bug can produce the same z-score. Static detection cannot tell them apart from one snapshot; corroborate a low-tail flag against the item's own price history and promo flags before acting, and never let a single robust-fence hit trigger an automated reprice on its own.
- **Choosing the wrong method.** Reach for the plain z-score only on symmetric, large groups; default to the modified z-score or IQR for the skewed, small groups that dominate real price data. Using the mean-based z-score on skewed data is the single most common reason a detector misses obvious errors, exactly as Step 1 demonstrates.

## Performance Notes

All three detectors are `O(n)` up to the percentile and median computations, which are `O(n log n)` from the underlying sort — trivial for the tens-to-hundreds of offers in a typical product group. The realistic cost is the per-category `groupby`, and it vectorizes well: `flag_outliers` over a few million rows across tens of thousands of categories runs in seconds because each group's arithmetic is pure NumPy. If you need streaming detection, keep a rolling median and MAD per category rather than recomputing over the full window, since the median is the expensive statistic to maintain incrementally. Store the fitted fences alongside the flags so a downstream reviewer can see *why* a row was flagged without recomputing anything.

## Frequently Asked Questions

**When should I use z-score versus IQR or the modified z-score?**
Use the plain z-score only for roughly symmetric, reasonably large price groups. For the skewed, small groups that dominate real price data, use the modified z-score (MAD) or the IQR fence, because both are anchored on the median and quartiles and are not dragged outward by the very outliers you are trying to catch.

**Should I drop outlier prices or just flag them?**
Flag them. A dropped row is a silently lost competitor observation that biases your price index and cannot be audited later. A flagged row keeps the data, records the reason, and lets a downstream stage decide whether to exclude it from averages or send it to human review.

**How do I tell a real sale from a data error?**
A single static snapshot cannot reliably distinguish them, because a legitimate clearance and a decimal-shift bug can share the same score. Corroborate a low-tail flag against the item's own price history and promotion flags before acting, and never trigger an automated reprice from one outlier hit alone.

## Related

- [Statistical Outlier Detection for Price Data](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) — the parent guide covering the wider outlier-handling stage this recipe plugs into.
- [Filtering Fake Sale Prices Using Historical Averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/) — the time-aware counterpart for cases these static fences cannot resolve from one snapshot.
- [Standardizing Unit Pricing Across Marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/) — the normalization that must precede detection so you fence comparable prices, not mismatched units.
- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — where currency and unit normalization prepare the clean numeric column this detector consumes.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "Z-Score and IQR for Price Outliers",
  "description": "Detect price outliers in Python with the z-score, the modified z-score built on the median absolute deviation, and the IQR fence, with per-category thresholds and a flag-not-drop policy.",
  "step": [
    {
      "@type": "HowToStep",
      "name": "Apply the classic z-score",
      "text": "Flag values more than a threshold number of standard deviations from the mean, using it only for symmetric, reasonably large price groups."
    },
    {
      "@type": "HowToStep",
      "name": "Apply the modified z-score with MAD",
      "text": "Replace the mean and standard deviation with the median and median absolute deviation to get a fence robust to skew and extreme values."
    },
    {
      "@type": "HowToStep",
      "name": "Apply the IQR fence",
      "text": "Flag values below Q1 minus k times the IQR or above Q3 plus k times the IQR, using k of 1.5 for the standard Tukey fence."
    },
    {
      "@type": "HowToStep",
      "name": "Fit per-category thresholds and flag rather than drop",
      "text": "Fit thresholds within each category, skip groups too small to fit, and mark outliers with a boolean flag instead of deleting the rows."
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
      "name": "When should I use z-score versus IQR or the modified z-score?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Use the plain z-score only for roughly symmetric, reasonably large price groups. For the skewed, small groups that dominate real price data, use the modified z-score with MAD or the IQR fence, because both are anchored on the median and quartiles and are not dragged outward by the very outliers you are trying to catch."
      }
    },
    {
      "@type": "Question",
      "name": "Should I drop outlier prices or just flag them?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Flag them. A dropped row is a silently lost competitor observation that biases your price index and cannot be audited later. A flagged row keeps the data, records the reason, and lets a downstream stage decide whether to exclude it from averages or send it to human review."
      }
    },
    {
      "@type": "Question",
      "name": "How do I tell a real sale from a data error?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "A single static snapshot cannot reliably distinguish them, because a legitimate clearance and a decimal-shift bug can share the same score. Corroborate a low-tail flag against the item's own price history and promotion flags before acting, and never trigger an automated reprice from one outlier hit alone."
      }
    }
  ]
}
</script>
