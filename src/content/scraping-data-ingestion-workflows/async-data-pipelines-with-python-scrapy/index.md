---
title: Async Data Pipelines with Python & Scrapy
pageTitle: Async Data Pipelines with Python & Scrapy
description: Build asynchronous, stage-isolated Scrapy pipelines for e-commerce price monitoring — Twisted/asyncio reactor design, Redis-backed queue orchestration, throughput tuning, failure handling, and compliance guardrails.
slug: async-data-pipelines-with-python-scrapy
type: guide
breadcrumb: Async Data Pipelines with Python & Scrapy
datePublished: 2025-11-04
dateModified: 2026-06-27
---

# Async Data Pipelines with Python & Scrapy for E-commerce Price Monitoring

Modern retail intelligence demands sub-hourly price visibility across thousands of SKUs, requiring infrastructure that can absorb network volatility, anti-bot countermeasures, and dynamic DOM mutations without degrading data freshness. Synchronous scraping scripts inevitably bottleneck under enterprise-scale catalog traversal, making asynchronous, stage-isolated pipelines the operational standard. This guide sits under the [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) architecture and covers the acquisition runtime in depth: how Python and Scrapy's `asyncio` integration supply the concurrency primitives needed to scale a price feed from prototype to production. It connects directly to the sibling work on [configuring headless browsers for dynamic pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/) for JavaScript-rendered storefronts and on [API fallback & official data source integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) for when direct scraping degrades.

<svg viewBox="0 0 960 360" role="img" aria-labelledby="ap-title ap-desc" xmlns="http://www.w3.org/2000/svg">
<title id="ap-title">Async Scrapy ingestion pipeline with Redis frontier and backpressure</title>
<desc id="ap-desc">Scrapy's async reactor — scheduler and downloader sharing one event loop — emits raw responses into a Redis priority frontier. A pool of N item-pipeline workers consumes from the frontier and runs each record through parse, validate, and batched store stages before writing Decimal price rows to the temporal price store. A dashed feedback arrow shows backpressure: rising queue depth and item-buffer fill throttle the reactor's fetch concurrency.</desc>
<style>
  .ap-box{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.6}
  .ap-store{fill:var(--c-accent-teal-50);stroke:var(--c-accent-teal);stroke-width:1.6}
  .ap-pool{fill:var(--c-surface);stroke:var(--c-primary);stroke-width:1.6}
  .ap-ghost{fill:var(--c-surface);stroke:var(--c-primary);stroke-width:1.4;opacity:.5}
  .ap-chip{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.3}
  .ap-t{fill:var(--c-ink);font:600 13px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .ap-sub{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .ap-edge{fill:none;stroke:var(--c-ink-soft);stroke-width:1.6}
  .ap-bp{fill:none;stroke:var(--c-accent-amber);stroke-width:1.7;stroke-dasharray:6 4}
  .ap-lab{fill:var(--c-ink-soft);font:10.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .ap-bplab{fill:var(--c-accent-amber-ink);font:600 11px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .ap-labbg{fill:var(--c-surface)}
  .ap-arrow{fill:var(--c-ink-soft)}
  .ap-bparrow{fill:var(--c-accent-amber)}
</style>
<defs>
<marker id="ap-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ap-arrow" d="M0,0 L10,5 L0,10 z"></path></marker>
<marker id="ap-bah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ap-bparrow" d="M0,0 L10,5 L0,10 z"></path></marker>
</defs>
<!-- forward edges -->
<line class="ap-edge" x1="204" y1="192" x2="248" y2="192" marker-end="url(#ap-ah)"></line>
<line class="ap-edge" x1="382" y1="192" x2="436" y2="192" marker-end="url(#ap-ah)"></line>
<line class="ap-edge" x1="750" y1="192" x2="810" y2="192" marker-end="url(#ap-ah)"></line>
<!-- forward edge labels -->
<rect class="ap-labbg" x="186" y="131" width="80" height="14"></rect>
<text class="ap-lab" x="226" y="142">responses</text>
<rect class="ap-labbg" x="368" y="131" width="84" height="14"></rect>
<text class="ap-lab" x="410" y="142">consume · score</text>
<rect class="ap-labbg" x="744" y="131" width="84" height="14"></rect>
<text class="ap-lab" x="786" y="142">Decimal rows</text>
<!-- async reactor -->
<rect class="ap-box" x="24" y="150" width="180" height="84" rx="11"></rect>
<text class="ap-t" x="114" y="180">Async reactor</text>
<text class="ap-sub" x="114" y="199">scheduler &#8644; downloader</text>
<text class="ap-sub" x="114" y="216">one event loop · N in-flight</text>
<!-- redis frontier (cylinder) -->
<path class="ap-store" d="M250 164 a65 14 0 0 1 130 0 v56 a65 14 0 0 1 -130 0 z"></path>
<ellipse class="ap-store" cx="315" cy="164" rx="65" ry="14"></ellipse>
<text class="ap-t" x="315" y="196">Redis frontier</text>
<text class="ap-sub" x="315" y="213">priority ZSET</text>
<!-- worker pool: stacked ghosts behind container -->
<rect class="ap-ghost" x="440" y="136" width="336" height="124" rx="12"></rect>
<rect class="ap-ghost" x="432" y="128" width="336" height="124" rx="12"></rect>
<rect class="ap-pool" x="424" y="120" width="336" height="124" rx="12"></rect>
<text class="ap-t" x="592" y="140">Item-pipeline workers &#215;N</text>
<!-- stage chips -->
<rect class="ap-chip" x="438" y="156" width="96" height="74" rx="9"></rect>
<text class="ap-t" x="486" y="190">Parse</text>
<text class="ap-sub" x="486" y="207">extract fields</text>
<rect class="ap-chip" x="546" y="156" width="96" height="74" rx="9"></rect>
<text class="ap-t" x="594" y="190">Validate</text>
<text class="ap-sub" x="594" y="207">schema · dedupe</text>
<rect class="ap-chip" x="654" y="156" width="96" height="74" rx="9"></rect>
<text class="ap-t" x="702" y="190">Store</text>
<text class="ap-sub" x="702" y="207">batch write</text>
<line class="ap-edge" x1="534" y1="193" x2="546" y2="193" marker-end="url(#ap-ah)"></line>
<line class="ap-edge" x1="642" y1="193" x2="654" y2="193" marker-end="url(#ap-ah)"></line>
<!-- temporal price store -->
<rect class="ap-store" x="810" y="150" width="132" height="84" rx="11"></rect>
<text class="ap-t" x="876" y="190">Price store</text>
<text class="ap-sub" x="876" y="207">temporal · batched</text>
<!-- backpressure feedback -->
<path class="ap-bp" d="M592 244 C 556 322, 250 334, 116 236" marker-end="url(#ap-bah)"></path>
<rect class="ap-labbg" x="206" y="318" width="356" height="15"></rect>
<text class="ap-bplab" x="384" y="330">backpressure — queue depth &amp; buffer fill throttle fetch concurrency</text>
</svg>

## Problem Framing & Prerequisites

Without true asynchrony, a price scraper spends almost all of its wall-clock time blocked on network I/O. A single product page can take 300–900 ms to fetch; processed serially, a 50,000-SKU catalog takes over four hours just in round-trip latency, long before a flash sale has ended. The component this page describes — the async ingestion runtime — is what converts that latency-bound workload into a throughput-bound one by keeping hundreds of in-flight requests multiplexed over one event loop.

This runtime assumes several upstream stages already exist. It expects a **seed/frontier source** that emits target URLs or API endpoints (often from a catalog matcher in [Core Architecture & Catalog Matching Fundamentals](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/)), and it emits raw records to a **downstream normalization stage** described in [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/). The contract between those stages is a strict item schema; nothing leaves the ingestion layer until it conforms.

The minimum input contract a fetched item must satisfy before it enters the queue:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `sku` | `str` | yes | Retailer SKU or canonical product id; primary dedup key |
| `source_url` | `str` | yes | Canonicalized, query params stripped except pagination cursor |
| `price` | `Decimal` | yes | Parsed to `Decimal`, never `float`, to avoid rounding drift |
| `currency` | `str` | yes | ISO 4217 code; defaults rejected, not inferred |
| `availability` | `str` | no | Enum: `in_stock`, `oos`, `preorder`, `unknown` |
| `fetched_at` | `datetime` | yes | UTC, set at response receipt, used for freshness windows |
| `raw_hash` | `str` | yes | SHA-256 of normalized response body for change detection |

Prerequisites: Python 3.11+, `scrapy>=2.11` (for first-class `asyncio` support), an `asyncio`-compatible reactor, and a Redis instance for distributed scheduling. Pin these versions — Scrapy's reactor selection changed semantics across 2.7–2.11 and silent fallbacks to the synchronous reactor are a common cause of "async" pipelines that never actually parallelize.

## Pipeline Stage Isolation & Async Architecture

Production-grade price monitoring requires strict boundary separation between network I/O, DOM parsing, data validation, and storage. Tightly coupling these stages creates cascading latency spikes and blocks the Twisted reactor that drives Scrapy's event loop. The recommended topology follows a producer–consumer model, leveraging `asyncio` queues or a distributed broker (Redis/RabbitMQ) to decouple fetchers from processors.

Each stage operates as an independent worker pool:

* **Ingestion Layer:** manages HTTP/HTTPS requests, proxy rotation, TLS handshake reuse, and response buffering.
* **Extraction Layer:** parses HTML/JSON, normalizes pricing fields (currency, discount tiers, shipping thresholds), and applies business logic.
* **Validation & Routing Layer:** enforces schema contracts, deduplicates SKUs via deterministic hashing, and routes payloads to downstream analytics or pricing engines.

Isolation guarantees that a single malformed response, CAPTCHA trigger, or rate-limited endpoint does not stall the entire ingestion stream. By routing items through non-blocking queues, you hold steady-state throughput even when individual stages experience transient degradation.

The critical discipline is to never run blocking work inside a coroutine on the reactor thread. A synchronous Pydantic validation pass over a large payload, or a blocking database driver call, will freeze every other in-flight request sharing that loop. Offload CPU-bound parsing to a thread or process pool and use async-native storage drivers.

```python
# pipelines.py — async item pipeline with offloaded CPU work and batched writes
import asyncio
from decimal import Decimal, InvalidOperation
from scrapy.exceptions import DropItem


class AsyncPricePipeline:
    def __init__(self, batch_size: int = 200):
        self.batch_size = batch_size
        self._buffer: list[dict] = []
        self._lock = asyncio.Lock()
        self._loop = asyncio.get_event_loop()

    @classmethod
    def from_crawler(cls, crawler):
        return cls(batch_size=crawler.settings.getint("PRICE_BATCH_SIZE", 200))

    async def process_item(self, item, spider):
        # CPU-bound coercion runs off the reactor thread
        coerced = await self._loop.run_in_executor(None, self._coerce, dict(item))
        if coerced is None:
            raise DropItem(f"schema violation: {item.get('sku')}")

        async with self._lock:
            self._buffer.append(coerced)
            if len(self._buffer) >= self.batch_size:
                batch, self._buffer = self._buffer, []
                await self._flush(batch, spider)
        return item

    @staticmethod
    def _coerce(record: dict) -> dict | None:
        try:
            record["price"] = Decimal(str(record["price"]))
        except (InvalidOperation, KeyError, TypeError):
            return None
        if not record.get("currency") or len(record["currency"]) != 3:
            return None
        return record

    async def _flush(self, batch: list[dict], spider):
        # async-native driver (e.g. asyncpg/motor); never a blocking client
        await spider.db.write_prices(batch)

    async def close_spider(self, spider):
        if self._buffer:
            await self._flush(self._buffer, spider)
```

## Dynamic Content Resolution & Headless Integration

Contemporary e-commerce platforms increasingly render pricing, inventory status, and promotional banners via client-side JavaScript. Rather than provisioning a full browser instance per request, deploy a pooled headless architecture using `scrapy-playwright`. This middleware lets you intercept XHR/Fetch responses and extract JSON payloads directly, bypassing expensive DOM rendering when the underlying API endpoints are reachable — the same instinct that the [extracting hidden price data from JSON-LD](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/extracting-hidden-price-data-from-json-ld/) technique formalizes for structured markup.

For teams navigating stealth parameters, viewport emulation, and resource blocking to minimize CPU overhead, the full treatment lives in [configuring headless browsers for dynamic pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/). The trade-off is computational cost versus completeness: headless rendering guarantees parity with the user-facing UI but introduces 3–5x latency and memory overhead compared to raw HTTP parsing. Reserve headless execution for endpoints that genuinely require JavaScript evaluation — and route only those requests through the browser pool — falling back to standard Scrapy `Request` objects for static product pages.

```python
# Mark only the requests that need a browser; everything else stays raw HTTP
def start_requests(self):
    for url in self.seed_urls:
        needs_js = url in self.js_required_domains
        yield scrapy.Request(
            url,
            meta={"playwright": needs_js} if needs_js else {},
            callback=self.parse_product,
        )
```

## Candidate Generation & Compute Optimization

At ingestion scale the scarce resource is not CPU but concurrency slots against each target domain — over-fetch one host and you trip rate limits; under-fetch and you miss markdown windows. The optimization problem is therefore *which* requests to keep in flight, not how fast to parse one. A Redis-backed priority queue lets you generate fetch candidates dynamically and re-rank them by SKU velocity and real-time proxy health rather than crawling in flat insertion order.

The pattern is to score each candidate URL before it is scheduled, so high-velocity SKUs (frequent price changes, top revenue) are fetched on tight intervals while slow-moving stock is sampled on a long, jittered cadence. This keeps total request volume — and ban risk — bounded while preserving the visibility that matters commercially.

```python
# scheduler_priority.py — velocity-weighted scoring pushed into a Redis ZSET
import time
import redis.asyncio as redis

r = redis.Redis()

async def enqueue(url: str, sku_velocity: float, last_seen: float, proxy_health: float):
    # Higher score = fetched sooner. Velocity and staleness raise priority;
    # degraded proxy pools lower it so we back off unhealthy routes.
    staleness = time.time() - last_seen
    score = (sku_velocity * 2.0) + (staleness / 3600.0) + (proxy_health - 1.0)
    await r.zadd("frontier", {url: score})

async def next_batch(n: int) -> list[str]:
    # Pop the top-N highest-priority URLs atomically
    async with r.pipeline(transaction=True) as pipe:
        pipe.zrevrange("frontier", 0, n - 1)
        pipe.zremrangebyrank("frontier", -n, -1)
        members, _ = await pipe.execute()
    return [m.decode() for m in members]
```

Session persistence across proxy rotations is part of the same optimization: re-establishing a logged-in storefront session on every IP swap wastes round-trips and risks tripping authentication friction. Maintain proxy affinity — pin a cookie jar to a proxy for the life of a session — and serialize cookie state in Redis so a recycled worker resumes the same context. The trade-off is proxy diversity (to avoid IP reputation decay) against session stickiness (to preserve cart-level or loyalty pricing visibility).

Deterministic pagination is the other half of candidate generation. Offset-based pagination is fragile when catalog sorting changes mid-crawl; cursor- or timestamp-anchored pagination provides stronger consistency. Track `next_page` tokens in a small state machine, validate response length against expected batch sizes, and terminate on a stable condition (empty result set or a repeated cursor). The dedicated traversal patterns — including infinite-scroll handling — are covered in [handling infinite scroll & pagination logic](https://www.price-monitoring.org/scraping-data-ingestion-workflows/handling-infinite-scroll-pagination-logic/).

## Configuration & Threshold Tuning

Achieving sustained ingestion of 10,000+ SKUs per hour requires deliberate reactor tuning, connection pooling, and memory-efficient item pipelines. The values below are starting points; calibrate them against a ground-truth sample of the target domain's `429`/`503` rate before scaling up. The full benchmark-driven walkthrough lives in the child guide on [optimizing Scrapy for 10k+ SKUs per hour](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/optimizing-scrapy-for-10k-skus-per-hour/).

| Setting | Conservative | Aggressive | When to tighten |
|---------|-------------|------------|-----------------|
| `CONCURRENT_REQUESTS` | 16 | 100 | Lower if memory RSS climbs or `429` rate > 1% |
| `CONCURRENT_REQUESTS_PER_DOMAIN` | 4 | 16 | Lower per-domain first; it is the ban-risk lever |
| `DOWNLOAD_DELAY` (s) | 0.5 | 0.1 | Raise on hosts that escalate to CAPTCHA |
| `AUTOTHROTTLE_ENABLED` | `True` | `True` | Keep on; it adapts delay to observed latency |
| `AUTOTHROTTLE_TARGET_CONCURRENCY` | 1.0 | 4.0 | Lower toward 1.0 for fragile or strict targets |
| `RETRY_TIMES` | 2 | 4 | Raise only with backoff; blind retries amplify load |
| `REACTOR_THREADPOOL_MAXSIZE` | 16 | 32 | Raise if DNS/blocking offload saturates |
| `PRICE_BATCH_SIZE` | 100 | 500 | Larger batches cut write amplification, raise memory |

```python
# settings.py — async-first baseline
TWISTED_REACTOR = "twisted.internet.asyncioreactor.AsyncioSelectorReactor"
CONCURRENT_REQUESTS = 64
CONCURRENT_REQUESTS_PER_DOMAIN = 12
DOWNLOAD_DELAY = 0.2
RANDOMIZE_DOWNLOAD_DELAY = True
AUTOTHROTTLE_ENABLED = True
AUTOTHROTTLE_TARGET_CONCURRENCY = 2.0
RETRY_HTTP_CODES = [429, 500, 502, 503, 504]
```

A useful calibration rule: tighten `CONCURRENT_REQUESTS_PER_DOMAIN` before you touch the global `CONCURRENT_REQUESTS`. Per-domain concurrency is the single strongest predictor of triggering anti-bot escalation, and a domain that tolerates 16 parallel connections at midnight may tolerate only 4 during peak retail traffic.

## Failure Modes & Mitigations

Scraping is inherently probabilistic; anti-bot systems, layout refactors, and rate limits will disrupt ingestion. Treat each failure class explicitly rather than relying on a blanket retry policy.

**Reactor starvation.** A single blocking call inside a coroutine freezes every concurrent request. Mitigation: forbid synchronous DB/driver calls in pipelines; offload CPU-bound parsing with `run_in_executor`; add a watchdog that logs coroutines exceeding an expected duration.

**Memory overflow on long runs.** Unbounded response caching, unclosed browser contexts, and circular references in item pipelines exhaust the heap over hours. Production deployments should enforce strict memory budgets, recycle workers periodically, and monitor RSS growth alongside request latency. The detailed profiling and GC-tuning protocol is part of the [optimizing Scrapy for 10k+ SKUs per hour](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/optimizing-scrapy-for-10k-skus-per-hour/) guide.

**Rate-limit and CAPTCHA escalation.** A `429` storm signals you have crossed a host's tolerance. Mitigation: parse `Retry-After`, apply exponential backoff with jitter, and trip a per-domain circuit breaker that pauses traversal rather than hammering through blocks.

**DOM mutations and silent schema drift.** A storefront refactor can break selectors so the scraper still returns `200 OK` but with null prices. Mitigation: validate at the pipeline boundary and alert on an anomalous null-price rate, not just on HTTP errors.

**Persistent blocks despite backoff.** When direct scraping yields inconsistent results, pivot to a tiered fallback — official partner APIs, affiliate feeds, or structured catalogs — per [API fallback & official data source integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/). Treat scraping as the primary signal and official APIs as a validation layer so competitive intelligence stays accurate during outages or layout migrations.

```python
# middlewares.py — per-domain circuit breaker with Retry-After awareness
import time
from collections import defaultdict
from scrapy.exceptions import IgnoreRequest


class CircuitBreakerMiddleware:
    def __init__(self, threshold=5, cooldown=120):
        self.threshold = threshold
        self.cooldown = cooldown
        self._fails = defaultdict(int)
        self._open_until = defaultdict(float)

    def process_request(self, request, spider):
        host = request.url.split("/")[2]
        if time.time() < self._open_until[host]:
            raise IgnoreRequest(f"circuit open for {host}")

    def process_response(self, request, response, spider):
        host = request.url.split("/")[2]
        if response.status == 429:
            self._fails[host] += 1
            retry_after = float(response.headers.get("Retry-After", b"0") or 0)
            if self._fails[host] >= self.threshold:
                self._open_until[host] = time.time() + max(self.cooldown, retry_after)
                spider.logger.warning("circuit tripped for %s", host)
        else:
            self._fails[host] = 0
        return response
```

## Compliance & Auditability

Competitor intelligence pipelines operate within a regulatory and ethical landscape, and the async runtime is where most compliance controls are actually enforced. Adhering to `robots.txt` directives, applying exponential backoff on `429` responses, and avoiding aggressive fingerprinting are baseline requirements. The `asyncio` ecosystem provides the rate-limiting and pacing primitives to respect target server capacity rather than maximize raw throughput.

Auditability matters as much as etiquette. Log every fetch decision with enough context to reconstruct it later: the resolved URL, proxy/session id, response status, `Retry-After` handling, and the `raw_hash` used for change detection. Version your throttle and concurrency settings alongside code so a price anomaly can be traced to the exact configuration that produced it. Where scraped payloads incidentally contain personal data (seller names, review authors), redact it at the validation boundary before storage — prices are the asset, PII is liability.

Key operational trade-offs to record explicitly:

* **Data freshness vs. infrastructure cost:** sub-15-minute polling needs far more proxy bandwidth and compute. Tiered crawl frequencies keyed to SKU velocity optimize cost without sacrificing strategic visibility.
* **Stealth vs. transparency:** over-engineering fingerprint evasion raises maintenance overhead and can violate terms of service. Prefer respectful pacing and a clear, identifiable user-agent.
* **Coverage vs. reliability:** aggressive catalog traversal risks tripping anti-bot systems. Targeted crawl scopes and graceful degradation keep the pipeline resilient.

For authoritative reference on the underlying primitives, consult the official [Python asyncio queue documentation](https://docs.python.org/3/library/asyncio-queue.html) and the [Scrapy asyncio integration guide](https://docs.scrapy.org/en/latest/topics/asyncio.html).

## Deployment Checklist

- [ ] `TWISTED_REACTOR` set to `AsyncioSelectorReactor` and confirmed active in startup logs (no silent sync fallback)
- [ ] No blocking driver calls inside coroutines; CPU-bound parsing offloaded to an executor
- [ ] `CONCURRENT_REQUESTS_PER_DOMAIN` calibrated against the target's `429` rate, not a guessed default
- [ ] `AUTOTHROTTLE_ENABLED` on with a sane `TARGET_CONCURRENCY` for fragile hosts
- [ ] Redis frontier scoring deployed with velocity-weighted prioritization and TTL on stale URLs
- [ ] Proxy affinity + serialized cookie jars so recycled workers resume sessions
- [ ] Per-domain circuit breaker honors `Retry-After` and trips before sustained blocks
- [ ] Schema validation rejects null/zero prices and alerts on anomalous null rate
- [ ] Memory budget enforced with periodic worker recycling; RSS monitored alongside latency
- [ ] Fetch decisions logged with proxy/session id, status, and `raw_hash` for audit
- [ ] `robots.txt` respected and PII redacted at the validation boundary
- [ ] Tiered fallback to official APIs wired in for persistent-block scenarios

## Frequently Asked Questions

**Do I need `scrapy-playwright` for every page?**
No. Route only JavaScript-dependent endpoints through the browser pool and keep static product pages on raw HTTP `Request` objects — headless execution adds 3–5x latency and memory.

**Why `Decimal` instead of `float` for prices?**
Binary floats introduce rounding drift that corrupts margin and discount calculations. Parse prices to `Decimal` at ingestion and never round-trip through `float`.

**asyncio queues or Redis/RabbitMQ?**
In-process `asyncio` queues are fine for single-node crawls. Move to Redis or RabbitMQ once you need distributed scheduling, cross-worker priority, or restart-safe state.

**What is the single most important anti-ban lever?**
`CONCURRENT_REQUESTS_PER_DOMAIN`. Tighten it before global concurrency, and pair it with `AUTOTHROTTLE` and a circuit breaker.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "Do I need scrapy-playwright for every page?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "No. Route only JavaScript-dependent endpoints through the browser pool and keep static product pages on raw HTTP Request objects, since headless execution adds 3 to 5 times the latency and memory."
      }
    },
    {
      "@type": "Question",
      "name": "Why use Decimal instead of float for prices?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "Binary floats introduce rounding drift that corrupts margin and discount calculations. Parse prices to Decimal at ingestion and never round-trip through float."
      }
    },
    {
      "@type": "Question",
      "name": "Should I use asyncio queues or Redis/RabbitMQ?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "In-process asyncio queues are sufficient for single-node crawls. Move to Redis or RabbitMQ once you need distributed scheduling, cross-worker priority, or restart-safe state."
      }
    },
    {
      "@type": "Question",
      "name": "What is the single most important anti-ban lever?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "CONCURRENT_REQUESTS_PER_DOMAIN. Tighten it before global concurrency, and pair it with AUTOTHROTTLE and a per-domain circuit breaker."
      }
    }
  ]
}
</script>

## Related Pages

- [Optimizing Scrapy for 10k+ SKUs per Hour](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/optimizing-scrapy-for-10k-skus-per-hour/) — benchmark-driven reactor, memory, and throughput tuning that extends this runtime.
- [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/) — when and how to add a pooled browser stage for JS-rendered prices.
- [Handling Infinite Scroll & Pagination Logic](https://www.price-monitoring.org/scraping-data-ingestion-workflows/handling-infinite-scroll-pagination-logic/) — deterministic traversal and cursor state for the candidate-generation stage.
- [API Fallback & Official Data Source Integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) — the tiered fallback layer for persistent blocks and validation.
- [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — parent overview of the full acquisition architecture.
- [Scrapy vs. Playwright for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/scrapy-vs-playwright-for-dynamic-pricing/) — choosing (or combining) static async fetching and headless rendering for JS-injected prices.
- [Kafka vs. RabbitMQ for Price Pipelines](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/kafka-vs-rabbitmq-for-price-pipelines/) — picking the broker semantics behind a distributed ingestion pipeline.
- [Redis Session Persistence for Distributed Scrapers](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/redis-session-persistence-for-distributed-scrapers/) — sharing session, dedup, and frontier state across worker nodes.
