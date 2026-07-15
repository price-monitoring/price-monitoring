---
title: Scraping & Data Ingestion Workflows
pageTitle: Scraping & Data Ingestion Workflows
description: A production architecture for scraping and ingesting e-commerce price data — stateful orchestration, canonical data modeling, tiered fetch routing, scaling, and compliance.
slug: scraping-data-ingestion-workflows
type: overview
breadcrumb: Scraping & Data Ingestion Workflows
datePublished: 2025-11-04
dateModified: 2026-06-27
---

# Production-Grade Scraping & Data Ingestion Workflows for E-Commerce Price Intelligence

Modern e-commerce pricing strategy relies on continuous, high-fidelity competitor data. For pricing strategists, retail tech teams, and Python scraping developers, building a resilient ingestion pipeline is no longer a scripting exercise; it is an engineering discipline that demands stateful orchestration, strict compliance boundaries, and deterministic data normalization. This guide is the entry point for the scraping side of price intelligence on this site — start from the [price monitoring home overview](https://www.price-monitoring.org/) for the full map, then read across to its companion domains: [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) for how scraped records are joined to a canonical catalog, [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) for how raw payloads become analytics-ready prices, and [Competitive Price Intelligence & Repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/) for how those clean prices drive positioning and automated repricing downstream. The legal envelope every fetch passes through is consolidated in [Compliance & Legal Boundaries of Price Scraping](https://www.price-monitoring.org/scraping-data-ingestion-workflows/compliance-legal-boundaries-price-scraping/). Here we cover the acquisition layer end to end: a production-ready architecture for scraping and data ingestion optimized for price monitoring, competitive intelligence, and catalog synchronization at scale.

## 1. Pipeline Architecture Overview

A robust price intelligence pipeline operates as a directed acyclic graph (DAG) of ingestion stages: seed resolution, fetch execution, payload parsing, schema validation, normalization, and temporal storage. Each stage must be idempotent and state-aware. Relying on stateless HTTP requests without checkpointing leads to duplicate processing, missed price drops, and unbounded retry storms.

<figure class="diagram">
<svg viewBox="0 0 900 320" role="img" aria-labelledby="pf-title pf-desc" xmlns="http://www.w3.org/2000/svg">
<title id="pf-title">Price-intelligence ingestion DAG</title>
<desc id="pf-desc">A directed pipeline: a seed queue state store feeds seed resolution, then tiered fetch execution, payload parsing, and schema validation. Valid records flow to normalization and a temporal price store; invalid records are routed to a dead-letter quarantine. Fetch execution retries with backoff and checkpoints progress back to the seed queue.</desc>
<style>
  .pf-box{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.6}
  .pf-store{fill:var(--c-accent-teal-50);stroke:var(--c-accent-teal);stroke-width:1.6}
  .pf-dec{fill:var(--c-accent-amber-50);stroke:var(--c-accent-amber);stroke-width:1.6}
  .pf-dlq{fill:var(--c-accent-rose-50);stroke:var(--c-danger);stroke-width:1.6}
  .pf-t{fill:var(--c-ink);font:600 13px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .pf-sub{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .pf-edge{fill:none;stroke:var(--c-ink-soft);stroke-width:1.6}
  .pf-dash{fill:none;stroke:var(--c-ink-soft);stroke-width:1.4;stroke-dasharray:5 4}
  .pf-lab{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .pf-labbg{fill:var(--c-surface)}
  .pf-arrow{fill:var(--c-ink-soft)}
</style>
<defs>
<marker id="pf-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="pf-arrow" d="M0,0 L10,5 L0,10 z"></path></marker>
</defs>
<!-- top-row forward edges -->
<line class="pf-edge" x1="150" y1="91" x2="180" y2="91" marker-end="url(#pf-ah)"></line>
<line class="pf-edge" x1="315" y1="91" x2="345" y2="91" marker-end="url(#pf-ah)"></line>
<line class="pf-edge" x1="480" y1="91" x2="510" y2="91" marker-end="url(#pf-ah)"></line>
<line class="pf-edge" x1="645" y1="91" x2="662" y2="91" marker-end="url(#pf-ah)"></line>
<!-- retry self-loop on fetch -->
<path class="pf-dash" d="M392 64 C 388 36 442 36 438 62" marker-end="url(#pf-ah)"></path>
<text class="pf-lab" x="415" y="32">retry / backoff</text>
<!-- checkpoint back to seed queue -->
<path class="pf-dash" d="M380 118 C 300 178 165 178 90 120" marker-end="url(#pf-ah)"></path>
<rect class="pf-labbg" x="208" y="160" width="74" height="14"></rect>
<text class="pf-lab" x="245" y="171">checkpoint</text>
<!-- edge labels (above the gaps between boxes) -->
<rect class="pf-labbg" x="463" y="48" width="68" height="13"></rect>
<text class="pf-lab" x="497" y="58">RawCapture</text>
<rect class="pf-labbg" x="616" y="48" width="78" height="13"></rect>
<text class="pf-lab" x="655" y="58">ParsedRecord</text>
<!-- top row nodes -->
<rect class="pf-store" x="20" y="64" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="85" y="88">Seed queue</text><text class="pf-sub" x="85" y="105">state store</text>
<rect class="pf-box" x="185" y="64" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="250" y="88">Seed resolution</text><text class="pf-sub" x="250" y="105">dedupe · prioritise</text>
<rect class="pf-box" x="350" y="64" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="415" y="88">Fetch execution</text><text class="pf-sub" x="415" y="105">tiered router</text>
<rect class="pf-box" x="515" y="64" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="580" y="88">Payload parsing</text><text class="pf-sub" x="580" y="105">extract fields</text>
<polygon class="pf-dec" points="745,46 825,91 745,136 665,91"></polygon>
<text class="pf-t" x="745" y="88">Schema</text><text class="pf-t" x="745" y="104" font-size="12">validation</text>
<!-- valid branch -->
<path class="pf-edge" d="M745 136 C 745 175 640 178 605 207" marker-end="url(#pf-ah)"></path>
<rect class="pf-labbg" x="678" y="160" width="38" height="14"></rect>
<text class="pf-lab" x="697" y="171">valid</text>
<!-- invalid branch -->
<path class="pf-edge" d="M790 116 C 800 165 770 185 760 213" marker-end="url(#pf-ah)"></path>
<rect class="pf-labbg" x="788" y="160" width="48" height="14"></rect>
<text class="pf-lab" x="812" y="171">invalid</text>
<!-- normalization → store -->
<line class="pf-edge" x1="470" y1="240" x2="318" y2="240" marker-end="url(#pf-ah)"></line>
<rect class="pf-labbg" x="346" y="227" width="96" height="13"></rect>
<text class="pf-lab" x="394" y="237">CanonicalPrice</text>
<!-- second row nodes -->
<rect class="pf-store" x="185" y="213" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="250" y="237">Temporal</text><text class="pf-sub" x="250" y="254">price store</text>
<rect class="pf-box" x="475" y="213" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="540" y="237">Normalization</text><text class="pf-sub" x="540" y="254">coerce types</text>
<rect class="pf-dlq" x="695" y="213" width="130" height="54" rx="10"></rect>
<text class="pf-t" x="760" y="237">Dead-letter</text><text class="pf-sub" x="760" y="254">quarantine</text>
</svg>
<figcaption>Each stage is idempotent and state-aware: immutable envelopes flow left-to-right, failures are quarantined rather than dropped, and fetch progress is checkpointed back to the seed queue.</figcaption>
</figure>

**The data-flow contract between stages.** Each stage consumes and emits an immutable, versioned envelope rather than mutating a shared object. Fetch execution emits a `RawCapture` (URL, fetched-at timestamp, HTTP status, response bytes, content hash); parsing emits a `ParsedRecord` (typed but un-normalized fields plus a parser version); normalization emits a `CanonicalPrice` ready for storage. Carrying the upstream `content_hash` and `parser_version` through every envelope is what makes the pipeline debuggable: when a downstream anomaly fires, you can replay the exact bytes that produced it. The contract also defines failure routing — any envelope that fails its stage's validation is forwarded to a dead-letter quarantine with the original payload attached, never silently dropped.

Implement a centralized state store (e.g., Redis or PostgreSQL with row-level locking) to track URL visitation, HTTP status history, and `Last-Modified` timestamps. Maintain a deterministic seed queue that separates high-priority SKUs (top revenue drivers or active promotional items) from low-velocity catalog entries. This tiered approach ensures pricing strategists receive actionable intelligence on critical products within minutes, while bulk catalog updates run on hourly or daily cadences. State persistence must survive pod restarts, network partitions, and scraper node failures without corrupting temporal price series.

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class RawCapture:
    url: str
    fetched_at: str        # ISO-8601, UTC
    http_status: int
    content_hash: str      # sha256 of response body
    body: bytes
    source: str            # "http" | "headless" | "api"

    def is_changed(self, last_hash: str | None) -> bool:
        # Skip parsing when the page is byte-identical to last capture.
        return self.content_hash != last_hash
```

The `is_changed` check is the cheapest optimization in the whole pipeline: most catalog pages are unchanged between polls, and content-hash short-circuiting lets you skip parsing, validation, and storage for the steady-state majority while still recording a fresh `fetched_at` heartbeat.

## 2. Canonical Data Modeling

The acquisition layer is only useful if every parser, regardless of source storefront, emits the same shape. Define a single canonical price model and coerce every extraction into it before anything touches storage. Variant flattening matters here: a single product URL frequently carries a matrix of variants (size, color, pack count), each with its own price, availability, and identifier. Flatten that matrix into one row per sellable variant keyed by a stable identifier rather than collapsing it into the parent product, or you will lose the very price granularity competitors compete on.

Identifier governance is the join contract with the rest of the platform. Prefer a GTIN/UPC/EAN where exposed, fall back to MPN plus brand, and only then to a canonical-URL hash. These keys are what [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) consumes to align your scraped record against the master catalog, so the scraping layer must capture them verbatim and never "clean" them lossily. A surprising volume of clean GTINs lives in embedded structured data rather than visible DOM — see [Extracting Hidden Price Data from JSON-LD](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/extracting-hidden-price-data-from-json-ld/) for harvesting `Product`/`Offer` blocks that already carry `gtin13`, `sku`, and `priceCurrency`.

```python
from decimal import Decimal
from datetime import datetime
from enum import Enum
from pydantic import BaseModel, field_validator

class Availability(str, Enum):
    in_stock = "in_stock"
    out_of_stock = "out_of_stock"
    backorder = "backorder"
    preorder = "preorder"

class CanonicalPrice(BaseModel):
    source_url: str
    gtin: str | None          # 8/12/13/14-digit, validated
    mpn: str | None
    brand: str | None
    variant_key: str          # stable per sellable variant
    base_price: Decimal       # pre-discount, base currency minor units resolved
    promo_price: Decimal | None
    currency: str             # ISO 4217
    availability: Availability
    captured_at: datetime
    parser_version: str

    @field_validator("base_price", "promo_price")
    @classmethod
    def non_negative(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v < 0:
            raise ValueError("price must be non-negative")
        return v

    @field_validator("gtin")
    @classmethod
    def gtin_checksum(cls, v: str | None) -> str | None:
        if v is None:
            return v
        digits = [int(c) for c in v if c.isdigit()]
        check = digits.pop()
        total = sum(d * (3 if i % 2 else 1) for i, d in enumerate(reversed(digits)))
        if (10 - total % 10) % 10 != check:
            raise ValueError("invalid GTIN checksum")
        return v
```

**Type coercion rules.** Money must be parsed into `Decimal` from the raw locale string, never `float` — `"1.299,00 €"`, `"$1,299.00"`, and `"1 299,00"` all denote the same value but tokenize differently. The scraping layer should capture the raw price string and the detected locale alongside the coerced `Decimal`, deferring final currency/UOM standardization to the [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) stage so that exchange-rate and tax logic live in exactly one place. Keep coercion strict and fail loudly: a value that does not parse is a quarantine event, not a `None`.

<figure class="diagram">
<svg viewBox="0 0 900 360" role="img" aria-labelledby="cm-title cm-desc" xmlns="http://www.w3.org/2000/svg">
<title id="cm-title">Variant flattening and the identifier waterfall</title>
<desc id="cm-desc">A single product URL carrying a matrix of variants is flattened into one row per sellable variant. Each row holds a variant key, price, availability, and a stable identifier. The identifier is chosen by a waterfall: prefer a GTIN, fall back to MPN plus brand, then to a canonical-URL hash, with the first available key winning.</desc>
<style>
  .cm-url{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.6}
  .cm-head{fill:var(--c-surface-2);stroke:var(--c-border-strong);stroke-width:1.2}
  .cm-row{fill:var(--c-surface);stroke:var(--c-border-strong);stroke-width:1.2}
  .cm-t{fill:var(--c-ink);font:600 13px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .cm-sub{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .cm-h{fill:var(--c-ink-soft);font:600 11px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .cm-c{fill:var(--c-ink);font:11.5px var(--ff-mono,ui-monospace,monospace);text-anchor:middle}
  .cm-edge{fill:none;stroke:var(--c-ink-soft);stroke-width:1.5}
  .cm-arrow{fill:var(--c-ink-soft)}
  .cm-teal{fill:var(--c-accent-teal)}
  .cm-indigo{fill:var(--c-accent-indigo)}
  .cm-amber{fill:var(--c-accent-amber)}
  .cm-lab{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif)}
  .cm-chip{stroke-width:1.4}
</style>
<defs>
<marker id="cm-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="cm-arrow" d="M0,0 L10,5 L0,10 z"></path></marker>
</defs>
<!-- product URL node -->
<rect class="cm-url" x="22" y="92" width="160" height="92" rx="11"></rect>
<text class="cm-t" x="102" y="128">Product URL</text>
<text class="cm-sub" x="102" y="146">one page,</text>
<text class="cm-sub" x="102" y="161">size × colour × pack</text>
<!-- fan-out edges -->
<path class="cm-edge" d="M182 132 C 218 132 220 142 248 142" marker-end="url(#cm-ah)"></path>
<path class="cm-edge" d="M182 138 C 218 175 220 190 248 190" marker-end="url(#cm-ah)"></path>
<path class="cm-edge" d="M182 144 C 218 215 220 238 248 238" marker-end="url(#cm-ah)"></path>
<text class="cm-lab" x="200" y="110">flatten</text>
<!-- table header -->
<rect class="cm-head" x="250" y="84" width="626" height="32"></rect>
<text class="cm-h" x="350" y="104">variant_key</text>
<text class="cm-h" x="520" y="104">price</text>
<text class="cm-h" x="630" y="104">availability</text>
<text class="cm-h" x="785" y="104">identifier</text>
<!-- rows -->
<rect class="cm-row" x="250" y="120" width="626" height="44"></rect>
<rect class="cm-row" x="250" y="168" width="626" height="44"></rect>
<rect class="cm-row" x="250" y="216" width="626" height="44"></rect>
<!-- column dividers -->
<line class="cm-edge" x1="455" y1="120" x2="455" y2="260" stroke-width="1"></line>
<line class="cm-edge" x1="585" y1="120" x2="585" y2="260" stroke-width="1"></line>
<line class="cm-edge" x1="700" y1="120" x2="700" y2="260" stroke-width="1"></line>
<!-- row 1 -->
<text class="cm-c" x="350" y="146">tee-red-S</text>
<text class="cm-c" x="520" y="146">24.00</text>
<text class="cm-c" x="630" y="146">in_stock</text>
<circle class="cm-teal" cx="718" cy="142" r="4"></circle>
<text class="cm-c" x="793" y="146" font-size="11">gtin 0040…</text>
<!-- row 2 -->
<text class="cm-c" x="350" y="194">tee-red-M</text>
<text class="cm-c" x="520" y="194">24.00</text>
<text class="cm-c" x="630" y="194">in_stock</text>
<circle class="cm-indigo" cx="718" cy="190" r="4"></circle>
<text class="cm-c" x="793" y="194" font-size="11">mpn · Acme</text>
<!-- row 3 -->
<text class="cm-c" x="350" y="242">tee-blu-S</text>
<text class="cm-c" x="520" y="242">22.50</text>
<text class="cm-c" x="630" y="242">backorder</text>
<circle class="cm-amber" cx="718" cy="238" r="4"></circle>
<text class="cm-c" x="793" y="242" font-size="11">url-hash 9f3a…</text>
<!-- waterfall panel -->
<text class="cm-lab" x="22" y="300" font-weight="600">Identifier waterfall — first available key wins</text>
<rect class="cm-chip" x="22" y="312" width="168" height="30" rx="15" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)"></rect>
<text class="cm-c" x="106" y="331" font-weight="600">GTIN / UPC / EAN</text>
<line class="cm-edge" x1="194" y1="327" x2="222" y2="327" marker-end="url(#cm-ah)"></line>
<rect class="cm-chip" x="226" y="312" width="150" height="30" rx="15" fill="var(--c-accent-indigo-50)" stroke="var(--c-accent-indigo)"></rect>
<text class="cm-c" x="301" y="331" font-weight="600">MPN + brand</text>
<line class="cm-edge" x1="380" y1="327" x2="408" y2="327" marker-end="url(#cm-ah)"></line>
<rect class="cm-chip" x="412" y="312" width="196" height="30" rx="15" fill="var(--c-accent-amber-50)" stroke="var(--c-accent-amber)"></rect>
<text class="cm-c" x="510" y="331" font-weight="600">canonical-URL hash</text>
<text class="cm-lab" x="628" y="331">captured verbatim, never lossily "cleaned"</text>
</svg>
<figcaption>One product URL fans out into one row per sellable variant; each row carries the stable identifier chosen by the GTIN → MPN+brand → URL-hash waterfall that the catalog-matching layer joins on.</figcaption>
</figure>

## 3. Core Ingestion Mechanics: Tiered Fetch Routing

The defining decision of a price-scraping pipeline is *how each seed is fetched*. The central mechanic is a routing tier that picks the cheapest fetch strategy that still returns complete pricing, escalating only when necessary. Treating every page as a headless-browser job wastes orders of magnitude of compute; treating every page as a static GET silently drops client-rendered prices. The router resolves each seed against three tiers.

1. **Static HTTP (cheapest).** A pooled async client retrieves the raw document. If the price and identifiers are present in server-rendered HTML or an embedded `Product` JSON-LD block, the job completes here. This is the path for the overwhelming majority of catalog pages and the backbone of [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/).
2. **Structured / API channel (preferred when available).** Many storefronts expose internal REST or GraphQL endpoints that return pricing directly. Routing to these via [API Fallback & Official Data Source Integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) eliminates DOM fragility entirely and should be promoted ahead of HTML parsing whenever a contract is available and within terms of service.
3. **Headless rendering (most expensive).** When pricing, promotions, or geo-targeted discounts are injected client-side, the router escalates to a managed browser context as described in [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/). Reserve this tier for high-value SKUs where the cheaper tiers fail.

Decouple navigation state from parsing so the same traversal engine can feed multiple parsers. Catalog traversal — category trees, facet filters, and lazily loaded grids — is its own concern: client-side rendered grids that append SKUs on scroll need cursor-based offsets or intercepted XHR rather than DOM polling, the patterns covered in [Handling Infinite Scroll & Pagination Logic](https://www.price-monitoring.org/scraping-data-ingestion-workflows/handling-infinite-scroll-pagination-logic/). Adherence to crawl directives, as formalized by [The Web Robots Database (robots.txt standard)](https://www.robotstxt.org/), is the gate every tier passes through before a request is issued.

```python
async def route_fetch(seed, client, browser_pool, api_registry):
    # 1. Structured channel first when a vendor contract exists.
    if api := api_registry.get(seed.domain):
        return await api.fetch(seed)

    # 2. Cheap static GET; complete here if price is server-rendered.
    capture = await client.get(seed.url)
    if has_price_payload(capture.body):
        return capture

    # 3. Escalate to headless only for client-rendered pricing.
    if seed.tier == "high_value":
        async with browser_pool.context() as ctx:
            return await render_with_price_wait(ctx, seed.url)

    return capture  # let validation quarantine the miss for review
```

A failed escalation is informative, not fatal: routing a static miss to quarantine rather than blindly rendering it keeps a misconfigured selector from silently inflating headless cost across the whole catalog.

## 4. Scaling & Performance Patterns

Python remains the dominant language for scraping infrastructure due to its async I/O frameworks and mature parsing libraries, but naive synchronous requests bottleneck at the network layer and collapse under scale. Transitioning to non-blocking architectures requires careful connection pooling, event-loop tuning, and backpressure. Reference implementations built on the [Python asyncio documentation](https://docs.python.org/3/library/asyncio.html) coordinate thousands of concurrent fetches without exhausting file descriptors or tripping TCP connection limits.

**Concurrency and backpressure.** Gate concurrency per target domain with `asyncio.Semaphore` so that one slow storefront cannot starve the pool, and bound the work queue so producers block when consumers fall behind rather than accumulating unbounded memory. **Batching.** Group writes to the temporal store into batched, append-only inserts; per-row commits dominate latency at scale. **Memory governance.** Stream and discard response bodies after hashing and parsing — never retain raw HTML in the queue. For headless tiers, cap context count against available RAM (~150 MB per idle Chromium context) and dispose contexts after a fixed number of navigations to bound leak exposure.

**Throughput benchmarks.** A single async worker on commodity hardware comfortably sustains thousands of static fetches per hour; horizontal scaling comes from partitioning the seed queue across worker nodes with worker affinity and dead-letter routing for persistently failing endpoints. The concrete tuning that takes a Scrapy deployment from prototype to roughly 10k SKUs/hour — concurrency settings, throttling, and middleware shape — is worked through in [Optimizing Scrapy for 10k SKUs per Hour](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/optimizing-scrapy-for-10k-skus-per-hour/).

| Fetch tier | Relative cost | Typical throughput / worker | Use when |
| --- | --- | --- | --- |
| Static HTTP | 1× | 3k–8k pages/hr | Price in server-rendered HTML or JSON-LD |
| API / GraphQL | ~1.2× | 5k–15k records/hr | Vendor endpoint available and permitted |
| Headless render | 30–80× | 200–600 pages/hr | Price injected client-side, high-value SKU |

Circuit breakers belong on every fetch stage: when a target domain returns `429 Too Many Requests` or `503 Service Unavailable` beyond a defined threshold, the pipeline must degrade gracefully, quarantine the affected seed range, back off, and alert operations rather than hammer the endpoint.

## 5. Failure Modes & Edge Cases

Production scraping fails in characteristic, nameable ways. Design explicit detection and mitigation for each rather than discovering them in corrupted price history.

- **Catalog drift / DOM mutation.** A storefront re-skins its templates and selectors silently return empty. Mitigation: monitor per-domain parse-success ratio and null-field rate; a sudden cliff fires a drift alert. Prefer embedded JSON-LD over CSS selectors precisely because it survives visual redesigns.
- **Anti-bot escalation.** A domain that previously served static HTML begins issuing interstitial challenges. Mitigation: the circuit breaker quarantines the seed range and the router escalates a sample to the headless tier; persistent managed-challenge walls are handled per [Bypassing Cloudflare Turnstile with Playwright](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/bypassing-cloudflare-turnstile-with-playwright/), always inside the compliance envelope below.
- **Flash-sale and countdown anomalies.** Prices that change mid-session, require coupon stacking, or expose a placeholder during a timed drop. Mitigation: flag anomalous deltas (e.g., a 90% drop) for review instead of writing them; a value that large is far more often a parser fault than a real price.
- **Geo-pricing and currency drift.** The same URL returns different values by IP or locale. Mitigation: pin proxy geography per monitoring profile and persist the detected currency on every record so downstream conversion is deterministic.
- **Encoding artifacts.** Mojibake in product titles and mis-parsed thousands separators corrupting `Decimal` coercion. Mitigation: enforce a strict decode step and locale-aware money parsing; on failure, quarantine rather than coerce to a wrong number.
- **Stock-state price masking.** Price visibility shifts when inventory crosses zero. Mitigation: model availability as a first-class field and never treat a hidden price as `0` or `null` ambiguously.

Route every malformed payload to a quarantine queue carrying the original bytes for manual review. Silent drops destroy the auditability that the temporal price series depends on.

## 6. Compliance & Audit Guardrails

Production scraping operates within a legal and ethical envelope, and the acquisition layer is where that envelope is enforced. Data minimization dictates that only publicly available pricing and catalog attributes are collected; personal data, session tokens, and user-generated content must be explicitly excluded at the parser. Honor `robots.txt` and `noindex` directives before traversal, validate crawl rates against published policies, and rotate IPs only within legally permissible boundaries. Respect `Retry-After` and back off on `429`/`503` as a contractual obligation, not merely a stability measure.

**Audit trail.** Maintain an immutable record of every fetch operation — request headers, response status, content hash, the proxy region used, and the retention policy applied — so that a regulatory or partner review can reconstruct exactly what was requested and when. Because the canonical model deliberately excludes PII, redaction is enforced by schema rather than by hope: a field that could carry personal data simply has no home in `CanonicalPrice`. API channels are a privileged path — cache aggressively, rotate tokens, and monitor for schema drift so an upstream contract change is caught before it silently breaks analytics or violates terms of service.

## 7. Production Deployment Checklist

- [ ] Seed queue tiered by SKU value, with high-priority products on a minutes-scale cadence
- [ ] Centralized state store (Redis/PostgreSQL) tracking visitation, status history, and `Last-Modified`
- [ ] Content-hash short-circuit wired so unchanged pages skip parse/validate/store
- [ ] Fetch router resolving static → API → headless with per-tier cost ceilings
- [ ] `robots.txt` and `noindex` checks enforced before every request
- [ ] Per-domain `asyncio.Semaphore` concurrency caps and a bounded backpressure queue
- [ ] Circuit breakers on `429`/`503` with seed-range quarantine and `Retry-After` honored
- [ ] Strict Pydantic/JSON-Schema validation with GTIN checksum and non-negative price rules
- [ ] Dead-letter quarantine retaining original bytes for every validation failure
- [ ] Drift monitoring on parse-success ratio, null-field rate, and price-delta anomalies
- [ ] Structured logging, distributed tracing, and an immutable per-fetch audit trail
- [ ] Headless contexts memory-capped and disposed after a fixed navigation count
- [ ] Alerting when critical SKUs go unmonitored beyond an SLA window

## Conclusion

Building a production-grade scraping and data ingestion workflow for e-commerce price intelligence means treating data acquisition as a distributed-systems problem rather than a parsing exercise. Stateful orchestration, a single canonical data model, tiered fetch routing, async concurrency, named failure handling, and an enforced compliance envelope are what let retail tech teams deliver deterministic, high-fidelity pricing intelligence at scale — and hand clean, identifier-rich records to the matching and normalization layers downstream.

## Related

- [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/) — how the identifier-keyed records produced here are joined against the master catalog.
- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — turning captured raw prices into currency-, tax-, and UOM-standardized values.
- [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/) — the concurrency primitives and middleware behind the static fetch tier.
- [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/) — the escalation tier for client-rendered pricing and promotions.
- [API Fallback & Official Data Source Integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) — promoting structured vendor endpoints ahead of DOM parsing.
- [Handling Infinite Scroll & Pagination Logic](https://www.price-monitoring.org/scraping-data-ingestion-workflows/handling-infinite-scroll-pagination-logic/) — deterministic catalog traversal that feeds the fetch router.
- [Compliance & Legal Boundaries of Price Scraping](https://www.price-monitoring.org/scraping-data-ingestion-workflows/compliance-legal-boundaries-price-scraping/) — robots.txt, ToS risk tiers, and GDPR controls that gate every request.
- [Competitive Price Intelligence & Repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/) — the downstream layer that turns the prices captured here into positioning and automated repricing.
