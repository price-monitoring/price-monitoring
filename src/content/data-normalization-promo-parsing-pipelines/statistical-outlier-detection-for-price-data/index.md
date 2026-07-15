---
title: "Statistical Outlier Detection for Price Data"
description: "How to build a deterministic, audit-ready statistical outlier detection stage for an e-commerce price monitoring pipeline — robust MAD/IQR estimators, vectorized rolling windows, streaming approximations, category-specific threshold tuning, and failure handling."
slug: statistical-outlier-detection-for-price-data
type: guide
breadcrumb: Statistical Outlier Detection
datePublished: 2025-09-18
dateModified: 2026-06-27
pageTitle: Statistical Outlier Detection for Price Data
---

# Statistical Outlier Detection for Price Data: Production Implementation Guide

Statistical outlier detection in e-commerce pricing is not an exploratory analytics exercise; it is a deterministic, fault-tolerant pipeline stage that gates downstream pricing intelligence. It sits inside the broader [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) runbook — after monetary and tax baselines are established, before competitive indexing — and its single job is to isolate market signal from data noise. Done correctly, this module prevents corrupted scrape payloads, phantom markdowns, and jurisdictional tax artifacts from poisoning competitive models. It depends on a clean monetary baseline from [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) and a resolved discount structure from [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) upstream; without those, it flags FX drift and legitimate multi-buy offers as anomalies. For pricing strategists, retail tech teams, and Python engineering squads, the objective is to flag genuine anomalies without introducing latency, compliance risk, or silent schema drift.

<svg viewBox="0 0 920 340" role="img" aria-labelledby="pl-t pl-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="pl-t">Where outlier detection sits in the normalization pipeline</title>
  <desc id="pl-d">A left-to-right pipeline: scrape payload, currency conversion, tax and shipping normalization, and promo decomposition feed into the highlighted statistical outlier detection stage. That final stage splits its input into two outputs — a clean price stream routed to competitive indexing, and an append-only outlier audit log holding flagged records, scores, and resolution reasons.</desc>
  <defs>
    <marker id="pl-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
    <marker id="pl-arr-i" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-indigo)"/>
    </marker>
    <marker id="pl-arr-r" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/>
    </marker>
  </defs>
  <!-- upstream stages -->
  <g>
    <rect x="16" y="44" width="168" height="82" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="100" y="68" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">STAGE 1</text>
    <text x="100" y="91" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Scrape payload</text>
    <text x="100" y="110" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">raw locale strings</text>
    <rect x="196" y="44" width="168" height="82" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="280" y="68" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">STAGE 2</text>
    <text x="280" y="91" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Currency conversion</text>
    <text x="280" y="110" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">one base currency</text>
    <rect x="376" y="44" width="168" height="82" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="460" y="68" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">STAGE 3</text>
    <text x="460" y="91" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Tax &amp; shipping</text>
    <text x="460" y="110" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">VAT · GST · freight</text>
    <rect x="556" y="44" width="168" height="82" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <text x="640" y="68" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-ink-muted)">STAGE 4</text>
    <text x="640" y="91" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Promo decomposition</text>
    <text x="640" y="110" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">tiered discounts</text>
    <!-- highlighted detection stage -->
    <rect x="736" y="44" width="168" height="82" rx="10" fill="var(--c-surface)" stroke="var(--c-accent-indigo)" stroke-width="2.5"/>
    <text x="820" y="68" text-anchor="middle" font-size="9.5" letter-spacing="0.5" fill="var(--c-accent-indigo-ink)">STAGE 5 · THIS GUIDE</text>
    <text x="820" y="91" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-accent-indigo-ink)">Outlier detection</text>
    <text x="820" y="110" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">robust MAD / IQR</text>
  </g>
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="184" y1="85" x2="194" y2="85" marker-end="url(#pl-arr)"/>
    <line x1="364" y1="85" x2="374" y2="85" marker-end="url(#pl-arr)"/>
    <line x1="544" y1="85" x2="554" y2="85" marker-end="url(#pl-arr)"/>
    <line x1="724" y1="85" x2="734" y2="85" marker-end="url(#pl-arr)"/>
  </g>
  <!-- split into two outputs -->
  <path d="M820 126 V200" fill="none" stroke="var(--c-border-strong)" stroke-width="2"/>
  <path d="M610 200 H812" fill="none" stroke="var(--c-border-strong)" stroke-width="2"/>
  <path d="M610 200 V236" fill="none" stroke="var(--c-accent-indigo)" stroke-width="2" marker-end="url(#pl-arr-i)"/>
  <path d="M812 200 V236" fill="none" stroke="var(--c-accent-rose)" stroke-width="2" marker-end="url(#pl-arr-r)"/>
  <rect x="510" y="240" width="200" height="64" rx="10" fill="var(--c-surface)" stroke="var(--c-accent-indigo)" stroke-width="1.5"/>
  <text x="610" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">clean_price_stream</text>
  <text x="610" y="286" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">→ competitive indexing</text>
  <rect x="720" y="240" width="184" height="64" rx="10" fill="var(--c-surface)" stroke="var(--c-accent-rose)" stroke-width="1.5" stroke-dasharray="5 4"/>
  <text x="812" y="266" text-anchor="middle" font-size="12" font-weight="700" fill="var(--c-ink)">outlier_audit_log</text>
  <text x="812" y="286" text-anchor="middle" font-size="10" fill="var(--c-ink-soft)">value · score · reason</text>
  <text x="16" y="330" font-size="11" fill="var(--c-ink-muted)">The detection stage is the final normalization gate — it splits one input into a clean feed plus an immutable audit trail.</text>
</svg>

## Problem Framing & Prerequisites

Without a dedicated detection stage, every corrupted reading is treated as truth. A scraper that captures a stale DOM fragment, a marketplace that briefly renders a `$0.00` placeholder, or a parser that mistakes a SKU number for a price will silently feed those values into your repricing engine. The two failure shapes are *contamination* (a single bad value warps the aggregate that downstream analytics treats as ground truth) and *blindness* (a genuine competitor undercut is buried in noise because no estimator separates it from artifacts).

This stage assumes three upstream components already ran. First, raw collection from the [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) guide must have extracted a numeric price. Second, that price must already be expressed in one base currency. Third, the listing must be matched to a stable product identity via [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/), so anomaly scores accumulate against a real product rather than a free-floating string.

The stage operates as a stateless, idempotent transformation with explicit input/output contracts. It never consumes raw HTML, JSON blobs, or unstructured payloads — only a strictly typed frame or message:

| Field | Direction | Type | Notes |
| --- | --- | --- | --- |
| `sku_id` | in | string | Resolved canonical product identity |
| `marketplace_id` | in | string | For per-source baselines and provenance |
| `price_base` | in | decimal(2) | Value in the configured base currency |
| `currency_code` | in | string | ISO 4217 alpha-3, retained for audit |
| `scrape_timestamp` | in | datetime (UTC) | Selects the rolling window |
| `promo_flag` | in | bool | Whether a promotion was resolved upstream |
| `clean_price` | out | decimal(2) | Passes through if not flagged |
| `outlier_score` | out | decimal(4) | Modified Z-score / fence distance |
| `outlier_status` | out | enum | `CLEAN` / `FLAGGED` / `QUARANTINED` |

Any deviation from this contract triggers a schema validation failure that routes the payload to a dead-letter queue rather than allowing silent corruption. Each batch or streaming window processes prices independently, relying only on pre-aggregated historical baselines stored in a centralized feature store. That isolation is what lets the stage survive upstream DOM refactors, CAPTCHA walls, or anti-bot rate limits without halting live feeds. The stage publishes two distinct outputs: a `clean_price_stream` for downstream analytics and an `outlier_audit_log` containing flagged records, computed scores, and resolution reasons — so strategists can audit anomalies without interrupting competitive indexing.

## Algorithm or Architecture Detail

E-commerce price distributions are inherently non-Gaussian. They exhibit heavy right tails, seasonal compression, and discrete price-point clustering driven by psychological pricing (e.g., `$9.99`, `$19.95`). Applying naive Z-score thresholds will systematically misclassify legitimate clearance events as anomalies while missing subtle undercutting. Production systems must deploy robust estimators that resist skew and leverage rolling temporal windows.

The recommended baseline is the Modified Z-Score using Median Absolute Deviation (MAD), which replaces the mean and standard deviation with robust alternatives:

$$M_i = 0.6745 \cdot \frac{x_i - \operatorname{median}(x)}{\operatorname{MAD}(x)} \qquad \operatorname{MAD}(x) = \operatorname{median}\bigl(\lvert x_i - \operatorname{median}(x)\rvert\bigr)$$

The constant `0.6745` rescales MAD so that, for normally distributed data, the score is comparable to a standard Z-score. Because both the center and the spread are medians, a single `$5000` scraper artifact cannot drag the threshold the way a mean would.

<svg viewBox="0 0 900 300" role="img" aria-labelledby="mad-t mad-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="mad-t">Why a robust estimator survives a scraper artifact</title>
  <desc id="mad-d">A price number line shows a tight cluster of legitimate listings near twenty dollars and one corrupt five-thousand-dollar reading at the far right after an axis break. The median stays inside the cluster and the MAD fence is computed around it, so the cluster reads as clean. The mean and standard deviation are dragged far to the right toward the artifact, which would mislabel normal prices. The artifact falls well outside the robust fence and is flagged.</desc>
  <!-- axis -->
  <line x1="60" y1="180" x2="840" y2="180" stroke="var(--c-border-strong)" stroke-width="1.5"/>
  <!-- axis break -->
  <path d="M512 172 l10 16 M524 172 l10 16" stroke="var(--c-border-strong)" stroke-width="1.5" fill="none"/>
  <text x="540" y="200" font-size="9.5" fill="var(--c-ink-muted)">// scale break</text>
  <!-- MAD fence band around the median -->
  <rect x="150" y="96" width="150" height="84" rx="6" fill="var(--c-accent-indigo)" fill-opacity="0.12" stroke="var(--c-accent-indigo)" stroke-dasharray="5 4"/>
  <text x="225" y="90" text-anchor="middle" font-size="10.5" fill="var(--c-accent-indigo-ink)">MAD fence ±3.5 → CLEAN</text>
  <!-- legitimate cluster of listings -->
  <g fill="var(--c-ink)">
    <circle cx="168" cy="172" r="5"/><circle cx="186" cy="160" r="5"/><circle cx="200" cy="176" r="5"/>
    <circle cx="214" cy="164" r="5"/><circle cx="225" cy="172" r="5"/><circle cx="236" cy="158" r="5"/>
    <circle cx="248" cy="174" r="5"/><circle cx="262" cy="162" r="5"/><circle cx="282" cy="170" r="5"/>
  </g>
  <text x="225" y="214" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">~$18–22 genuine listings</text>
  <!-- median: robust center -->
  <line x1="225" y1="70" x2="225" y2="190" stroke="var(--c-accent-indigo)" stroke-width="2.5"/>
  <text x="225" y="62" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-accent-indigo-ink)">median $19.95</text>
  <text x="225" y="46" text-anchor="middle" font-size="9.5" fill="var(--c-ink-muted)">robust center — unmoved</text>
  <!-- mean: dragged toward the artifact -->
  <line x1="430" y1="120" x2="430" y2="190" stroke="var(--c-accent-rose)" stroke-width="2" stroke-dasharray="6 4"/>
  <text x="430" y="112" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-accent-rose-ink)">mean ≈ $312</text>
  <text x="430" y="96" text-anchor="middle" font-size="9.5" fill="var(--c-ink-muted)">dragged by one bad value →</text>
  <path d="M452 134 H560" fill="none" stroke="var(--c-accent-rose)" stroke-width="1.4" stroke-dasharray="4 4"/>
  <!-- the artifact, past the break -->
  <circle cx="760" cy="180" r="9" fill="var(--c-accent-rose)"/>
  <line x1="760" y1="120" x2="760" y2="171" stroke="var(--c-accent-rose)" stroke-width="1.4"/>
  <text x="760" y="112" text-anchor="middle" font-size="11" font-weight="700" fill="var(--c-ink)">$5000 artifact</text>
  <text x="760" y="214" text-anchor="middle" font-size="10.5" fill="var(--c-accent-rose-ink)">outside fence → FLAGGED</text>
  <text x="60" y="270" font-size="11" fill="var(--c-ink-muted)">The mean and standard deviation chase the artifact; the median and MAD do not — so the robust score flags the spike instead of being warped by it.</text>
</svg>

For high-frequency environments, pair MAD with a rolling Interquartile Range (IQR) fence using Tukey's method:

$$\text{lower fence} = Q_1 - k \cdot \operatorname{IQR}, \qquad \text{upper fence} = Q_3 + k \cdot \operatorname{IQR}, \qquad \operatorname{IQR} = Q_3 - Q_1$$

where $k$ is dynamically adjusted per category volatility. A practical detector combines both — MAD as the primary score, the IQR fence as a guardrail — and short-circuits on degenerate inputs:

```python
import numpy as np

MAD_SCALE = 0.6745          # normal-consistency constant
EPSILON = 1e-9              # guards against zero-MAD price-point clusters

def mad_outlier_scores(prices: np.ndarray) -> np.ndarray:
    """Robust Modified Z-Score. Returns one score per price in `prices`."""
    if prices.size < 8:                       # too few points for a stable median
        return np.zeros_like(prices, dtype=np.float64)
    med = np.median(prices)
    mad = np.median(np.abs(prices - med))
    if mad < EPSILON:                          # all prices identical (e.g. $9.99 wall)
        # fall back to IQR so a flat window does not divide by ~zero
        q1, q3 = np.percentile(prices, [25, 75])
        iqr = max(q3 - q1, EPSILON)
        return (prices - med) / iqr
    return MAD_SCALE * (prices - med) / mad

def flag(prices: np.ndarray, threshold: float = 3.5) -> np.ndarray:
    """Boolean mask of statistical outliers at the given Modified Z threshold."""
    return np.abs(mad_outlier_scores(prices)) > threshold
```

The `mad < EPSILON` branch is not optional: discrete price-point clustering means a window can legitimately contain twenty identical `$19.95` listings, collapsing MAD to zero and producing infinite scores. Falling back to the IQR span keeps the detector numerically stable. Complexity is dominated by the median computation at $O(n)$ per window via introselect, so the bottleneck is never the math — it is how many windows you recompute, which the next section addresses.

Crucially, statistical flags must be contextualized against historical baselines to distinguish genuine market shifts from data corruption. A new low that holds for ten consecutive scrapes is a price war, not noise. Implementing [Filtering Fake Sale Prices Using Historical Averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/) ensures temporary promotional noise does not permanently skew baseline calculations, and that a flagged value is reconciled against its own trailing history before an alert fires.

## Candidate Generation & Compute Optimization

Scoring every SKU against a freshly computed window on every scrape is the naive approach that collapses at scale. The optimization is the same one that makes any matching or scoring stage production-feasible: cheaply partition the data, then run the expensive estimator only within each partition.

Block first. Outlier scores are only meaningful within a comparable cohort — the same `sku_id` across marketplaces, or the same leaf category. Group with native engine kernels rather than Python loops, and let the columnar engine compute rolling medians in compiled code:

```python
import polars as pl

def score_frame(df: pl.DataFrame, window: int = 30, threshold: float = 3.5) -> pl.DataFrame:
    """Vectorized rolling MAD score per sku_id over a trailing window of scrapes."""
    return (
        df.sort("scrape_timestamp")
          .with_columns([
              pl.col("price_base")
                .rolling_median(window_size=window, min_periods=8)
                .over("sku_id")
                .alias("roll_med"),
          ])
          .with_columns([
              (pl.col("price_base") - pl.col("roll_med")).abs()
                .rolling_median(window_size=window, min_periods=8)
                .over("sku_id")
                .alias("roll_mad"),
          ])
          .with_columns([
              pl.when(pl.col("roll_mad") > 1e-9)
                .then(0.6745 * (pl.col("price_base") - pl.col("roll_med")) / pl.col("roll_mad"))
                .otherwise(0.0)
                .alias("outlier_score"),
          ])
          .with_columns(
              (pl.col("outlier_score").abs() > threshold).alias("is_outlier")
          )
    )
```

Use `polars` or `pandas` with explicit dtype enforcement (`Float32`, `Categorical`, `datetime64[ns]`) to minimize RAM during rolling computations, and never iterate row-wise — `groupby`/`over` window functions compile to native C/Arrow kernels and run sub-millisecond across millions of SKUs. For exact batch computation, `scipy.stats.median_abs_deviation` gives a drop-in robust scale estimate.

Latency constraints dictate algorithmic choice. Batch processing permits exact computation; streaming outlier detection requires approximate algorithms to hold the SLA. Maintain a per-SKU rolling sketch — a t-digest for quantiles or an exponentially weighted moving statistic — updated in $O(\log n)$ per event rather than recomputed from scratch:

```python
from tdigest import TDigest

class StreamingFence:
    """Approximate IQR fence maintained incrementally for one SKU cohort."""
    def __init__(self, k: float = 1.5):
        self.digest = TDigest()
        self.k = k

    def update_and_test(self, price: float) -> bool:
        self.digest.update(price)
        q1, q3 = self.digest.percentile(25), self.digest.percentile(75)
        iqr = q3 - q1
        return price < q1 - self.k * iqr or price > q3 + self.k * iqr
```

The t-digest keeps memory bounded regardless of stream length, so a long-running consumer for a volatile category never grows unbounded state. This mirrors the broker-backed throughput patterns in [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/), where each partition is scored independently as messages arrive.

## Configuration & Threshold Tuning

Thresholds must never be hardcoded in pipeline code. They adapt to category-specific volatility, scraping cadence, and seasonal demand curves, and they belong in versioned configuration so a sensitivity change is a config commit, not a redeploy. A tighter threshold reduces false negatives (less corruption leaks through) but raises false positives (more manual review); a looser one does the reverse. Calibrate against a labeled ground-truth sample — a few hundred analyst-tagged anomalies per category — and tune until precision and recall sit where the business wants them.

The following starting values work well as defaults and are calibrated per category before going live:

| Category | Rolling window | MAD threshold ($M_i$) | IQR multiplier ($k$) | Rationale |
| --- | --- | --- | --- | --- |
| Consumer electronics | 30 scrapes | 3.5 | 1.5 | Stable list prices; tight bounds catch scraper artifacts |
| Apparel & fashion | 45 scrapes | 4.5 | 2.2 | Frequent legitimate clearance markdowns widen the band |
| Grocery & FMCG | 14 scrapes | 3.0 | 1.5 | Low volatility, short shelf cadence; tight and fast |
| Travel & dynamic pricing | 7 scrapes | 5.0 | 3.0 | High intrinsic volatility; loose bounds avoid alert storms |
| Niche marketplace SKUs | 60 scrapes | 4.0 | 2.0 | Sparse data needs a long window for a stable median |

Two operational rules accompany the table. First, raise the threshold during known promotional windows (Black Friday, end-of-season) so a coordinated, legitimate price drop across a category does not trip every detector at once. Second, when a value clears the fence, reconcile it against unit-normalized comparables before alerting — a `500ml` bottle at `$4.00` only looks anomalous against a `1L` listing until [Standardizing Unit Pricing Across Marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/) puts both on a per-unit basis. Feeding analyst dispositions from the review queue back into the calibration sample turns threshold tuning into a closed feedback loop rather than a one-time guess.

## Failure Modes & Mitigations

**Zero-MAD price-point walls.** Discrete psychological pricing collapses MAD to zero and yields infinite scores. *Mitigation:* the `mad < EPSILON` IQR fallback shown above; never divide without the guard.

**FX drift masquerading as a markdown.** A sudden 15% drop in base currency may simply reflect a volatile conversion rather than a real markdown. *Mitigation:* require [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) to run first so every score operates on one monetary baseline, and quarantine — not flag — any record whose upstream `conversion_status` was degraded.

**Tax and unit mismatches.** Tax-inclusive versus tax-exclusive prices, or mismatched pack sizes, produce false flags. *Mitigation:* sequence [Tax & Shipping Cost Normalization Rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) and unit standardization ahead of detection; the detector assumes its input is already comparable.

**Cold-start sparsity.** A newly tracked SKU has too few observations for a stable median, so early scores are meaningless. *Mitigation:* the `min_periods=8` guard returns a neutral score until the window fills, and the record passes through as `CLEAN` rather than being flagged on thin evidence.

**Silent `NaN` propagation.** A missing rolling value can poison every downstream comparison. *Mitigation:* enforce non-null dtypes at the contract boundary and assert on `NaN` counts after scoring; route nulls to quarantine. The `pandas` rolling and missing-data documentation covers the patterns that prevent this.

**Alert storms.** A real category-wide event trips thousands of detectors simultaneously. *Mitigation:* a circuit breaker that halts automated repricing when flag volume exceeds a configurable error budget, routing the batch to human-in-the-loop review instead of cascading bad decisions.

## Compliance & Auditability

Automated outlier handling must align with regional pricing regulations and transparency mandates. In jurisdictions with strict anti-gouging statutes, failing to flag anomalous price spikes can carry legal liability, so the same detector that protects model quality also serves a compliance function. Referencing official guidance from regulatory bodies such as the [FTC's Competition Business Guidance](https://www.ftc.gov/business-guidance/competition-guidance) helps ensure thresholds incorporate statutory guardrails rather than purely statistical ones.

Auditability requires immutable logging. Every flagged record must retain the raw input, the rolling baseline, the computed score, the applied threshold, the threshold config version, and the resolution status. Write these to an append-only data lake or time-series store so the trail cannot be retroactively tampered with, and version the threshold table alongside the code that consumed it — a defensible audit answers "what rule was in force at scrape time," which is impossible if thresholds mutate in place. No PII enters this stage by contract; if a marketplace payload ever carries a seller name or contact field, redact it before the record reaches the audit log.

## Deployment Checklist

- [ ] Input contract enforced — schema validation routes malformed payloads to a dead-letter queue, never silent corruption
- [ ] Upstream ordering verified: currency conversion → tax/shipping → promo decomposition → outlier detection
- [ ] Zero-MAD IQR fallback in place and unit-tested against a flat price-point window
- [ ] `min_periods` cold-start guard returns neutral scores until windows fill
- [ ] Per-category thresholds loaded from versioned config, not hardcoded
- [ ] Threshold table calibrated against a labeled ground-truth sample per category
- [ ] Streaming path uses bounded-memory sketches (t-digest / EWMA), not full recomputation
- [ ] `NaN` assertions after scoring; nulls routed to quarantine
- [ ] Circuit breaker halts automated repricing when flag volume exceeds the error budget
- [ ] Audit log is append-only and captures raw value, baseline, score, threshold, config version, and resolution
- [ ] `clean_price_stream` and `outlier_audit_log` published as separate outputs

By enforcing strict input contracts, deploying robust estimators like MAD and rolling IQR, and integrating cleanly with the normalization and promo-parsing stages around it, this module becomes the quality gate that separates reliable competitive intelligence from noisy scrape artifacts — auditable, calibratable, and safe to put in front of a live repricing engine.

## Related

- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — the parent runbook this detection stage belongs to, with the full stage topology and data-flow contract.
- [Filtering Fake Sale Prices Using Historical Averages](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/) — reconciles flagged values against trailing history so promo noise never corrupts the baseline.
- [Standardizing Unit Pricing Across Marketplaces](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/standardizing-unit-pricing-across-marketplaces/) — puts pack sizes on a per-unit basis so size mismatches don't trip the detector.
- [Currency Conversion & Exchange Rate Sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) — the upstream stage that guarantees every score runs on one monetary baseline.
- [Parsing Complex Promotional Discount Structures](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/parsing-complex-promotional-discount-structures/) — resolves tiered and bundle discounts so legitimate multi-buy offers aren't misread as anomalies.
- [Z-Score and IQR for Price Outliers](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/z-score-and-iqr-for-price-outliers/) — the z-score, modified-z (MAD), and IQR methods behind the detector, and when each applies.
