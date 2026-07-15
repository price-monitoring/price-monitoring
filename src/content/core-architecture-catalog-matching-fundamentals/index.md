---
title: Core Architecture & Catalog Matching Fundamentals
pageTitle: Catalog Matching and Architecture Fundamentals
description: A production architecture for e-commerce price intelligence — DAG pipeline design, canonical schema modeling, deterministic and fuzzy catalog matching, scaling, and compliance.
slug: core-architecture-catalog-matching-fundamentals
type: overview
breadcrumb: Core Architecture & Catalog Matching
datePublished: 2025-09-12
dateModified: 2026-06-27
---

# Core Architecture & Catalog Matching Fundamentals

Price monitoring and competitor intelligence workflows fail at scale when they are treated as ad-hoc scraping exercises. Production-grade systems require deterministic data pipelines, rigorous schema governance, and probabilistic matching engines that tolerate the volatility of real-world e-commerce. This guide is the architectural backbone of the site: it establishes how raw retailer data becomes a trustworthy, matched, comparable price record. It is written for pricing strategists, data analysts, Python engineering teams, and retail technology operators who need pipelines that survive retailer DOM mutations, promotional noise, and catalog fragmentation. If you arrived here from the [price intelligence homepage](https://www.price-monitoring.org/), treat this as the map for the matching half of the platform; the ingestion half is covered in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/), the cleansing half in [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/), and what the matched, comparable records are ultimately *for* — positioning and automated repricing — in [Competitive Price Intelligence & Repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/).

The single hardest problem in this domain is **identity**: deciding that a listing on one retailer and a listing on another describe the same physical product, then resolving which price for that product is the real, comparable price. Everything below — architecture, schema, matching mechanics, scaling, failure handling, and compliance — exists to answer that question deterministically and to keep answering it as catalogs drift.

## 1. Pipeline Architecture Overview

A resilient price intelligence pipeline operates as a directed acyclic graph (DAG) with explicit separation of concerns. Treating ingestion, transformation, storage, and serving as decoupled stages prevents cascading failures and lets each tier scale on its own resource profile. The architecture follows a four-tier production pattern, and the contract between tiers is as important as the tiers themselves: each stage consumes an immutable, versioned payload and emits another immutable, versioned payload — never mutating state in place.

<svg viewBox="0 0 900 392" role="img" aria-labelledby="pipe-t pipe-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="pipe-t">Four-tier price intelligence pipeline as a directed acyclic graph</title>
  <desc id="pipe-d">An ingestion layer of browsers, HTTP clients and retailer APIs feeds a processing layer whose schema validation gate routes rejected records to a dead-letter queue and accepted records into the storage layer, which in turn feeds the serving layer of APIs, dashboards and automated repricing.</desc>
  <defs>
    <marker id="pipe-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
    <marker id="pipe-arr-r" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-accent-rose)"/>
    </marker>
  </defs>
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="205" y1="158" x2="241" y2="158" marker-end="url(#pipe-arr)"/>
    <line x1="430" y1="158" x2="466" y2="158" marker-end="url(#pipe-arr)"/>
    <line x1="655" y1="158" x2="691" y2="158" marker-end="url(#pipe-arr)"/>
    <path d="M337 250 L337 300" stroke="var(--c-accent-rose)" marker-end="url(#pipe-arr-r)"/>
  </g>
  <text x="450" y="195" text-anchor="middle" font-size="11.5" fill="var(--c-ink-muted)">accept</text>
  <text x="357" y="280" text-anchor="start" font-size="11.5" fill="var(--c-ink-soft)">reject</text>
  <!-- columns -->
  <g>
    <!-- col 1 -->
    <rect x="20" y="64" width="185" height="186" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="20" y="64" width="185" height="34" rx="10" fill="var(--c-primary)"/>
    <rect x="20" y="84" width="185" height="14" fill="var(--c-primary)"/>
    <rect x="20" y="64" width="6" height="34" fill="var(--c-accent-indigo)"/>
    <text x="112" y="86" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">1 · Ingestion</text>
    <g font-size="12" fill="var(--c-ink)" text-anchor="middle">
      <rect x="32" y="108" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="112" y="130">Headless browsers</text>
      <rect x="32" y="152" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="112" y="174">Async HTTP clients</text>
      <rect x="32" y="196" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="112" y="218">Retailer APIs</text>
    </g>
    <!-- col 2 -->
    <rect x="245" y="64" width="185" height="186" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="245" y="64" width="185" height="34" rx="10" fill="var(--c-primary)"/>
    <rect x="245" y="84" width="185" height="14" fill="var(--c-primary)"/>
    <rect x="245" y="64" width="6" height="34" fill="var(--c-accent-teal)"/>
    <text x="337" y="86" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">2 · Processing</text>
    <g font-size="12" fill="var(--c-ink)" text-anchor="middle">
      <rect x="257" y="108" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="337" y="130">Message broker</text>
      <rect x="257" y="152" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="337" y="174">Parser pool</text>
      <rect x="257" y="196" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-accent-teal)" stroke-width="1.5"/><text x="337" y="218">Schema validation gate</text>
    </g>
    <!-- col 3 -->
    <rect x="470" y="64" width="185" height="186" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="470" y="64" width="185" height="34" rx="10" fill="var(--c-primary)"/>
    <rect x="470" y="84" width="185" height="14" fill="var(--c-primary)"/>
    <rect x="470" y="64" width="6" height="34" fill="var(--c-accent-amber)"/>
    <text x="562" y="86" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">3 · Storage</text>
    <g font-size="12" fill="var(--c-ink)" text-anchor="middle">
      <rect x="482" y="108" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="562" y="130">Immutable data lake</text>
      <rect x="482" y="152" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="562" y="174">Columnar warehouse</text>
      <rect x="482" y="196" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="562" y="218">Low-latency store</text>
    </g>
    <!-- col 4 -->
    <rect x="695" y="64" width="185" height="186" rx="10" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <rect x="695" y="64" width="185" height="34" rx="10" fill="var(--c-primary)"/>
    <rect x="695" y="84" width="185" height="14" fill="var(--c-primary)"/>
    <rect x="695" y="64" width="6" height="34" fill="var(--c-accent-rose)"/>
    <text x="787" y="86" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">4 · Serving</text>
    <g font-size="12" fill="var(--c-ink)" text-anchor="middle">
      <rect x="707" y="108" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="787" y="130">REST / gRPC APIs</text>
      <rect x="707" y="152" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="787" y="174">BI dashboards</text>
      <rect x="707" y="196" width="161" height="36" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="787" y="218">Automated repricing</text>
    </g>
  </g>
  <!-- DLQ -->
  <rect x="247" y="300" width="180" height="46" rx="8" fill="var(--c-surface)" stroke="var(--c-accent-rose)" stroke-width="1.5" stroke-dasharray="5 4"/>
  <text x="337" y="328" text-anchor="middle" font-size="12" fill="var(--c-ink)">Dead-letter queue</text>
  <text x="450" y="378" text-anchor="middle" font-size="11" fill="var(--c-ink-muted)">Each stage emits an immutable, schema-versioned envelope — the pipeline stays replayable end to end.</text>
</svg>

1. **Ingestion Layer.** Headless browsers, async HTTP clients, and retailer APIs fetch raw HTML/JSON payloads. This layer enforces strict rate limiting, residential/datacenter proxy rotation, and adherence to the [Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309). Every request carries a correlation ID for distributed tracing, and session state is isolated to prevent cross-tenant leakage. The mechanics of stateful fetch orchestration, retry budgets, and anti-bot handling are detailed in [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) and its [async Scrapy pipeline guide](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/); where a storefront only exposes prices behind JavaScript, the [headless browser configuration guide](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/) covers rendering and price extraction.
2. **Processing Layer.** Message brokers (Kafka, RabbitMQ) decouple ingestion from transformation. Worker pools parse DOMs, extract structured fields, normalize units, and apply deduplication logic. Idempotent processing guarantees replayability without data corruption, while a schema validation gate rejects malformed payloads before they reach downstream systems. Normalization — unit coercion, currency alignment, promotional resolution — is a deep topic in its own right and is governed by the [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) guide.
3. **Storage Layer.** Raw payloads land in an immutable data lake (S3, GCS) for legal auditability and forensic debugging. Processed records flow into a columnar warehouse (Snowflake, BigQuery) for analytical workloads and into a low-latency key-value or document store (Redis, PostgreSQL) for real-time matching queries.
4. **Serving Layer.** REST/gRPC APIs expose matched product pairs, price deltas, and historical trends to pricing engines, BI dashboards, and automated repricing systems.

**The data-flow contract.** Each tier publishes a schema-versioned envelope: `{schema_version, source_id, correlation_id, captured_at, payload}`. A downstream consumer that sees an unknown `schema_version` routes the record to the dead-letter queue rather than guessing. This contract is what makes the pipeline replayable — you can re-run the processing tier against last week's data lake snapshot and reproduce an exact matched catalog. Observability is non-negotiable: implement structured logging, metric collection (Prometheus), and distributed tracing (OpenTelemetry) at every tier. Dead-letter queues capture extraction failures, while circuit breakers and exponential backoff prevent cascading failures during retailer outages or anti-bot escalations.

## 2. Canonical Data Modeling

Raw e-commerce data is inherently unstructured and retailer-specific. Before matching can occur, extracted attributes must converge into a deterministic internal representation. This requires strict type coercion, unit normalization (fluid ounces to milliliters, pounds to kilograms), and explicit variant flattening. A canonical record isolates **immutable product identity** from **mutable commercial attributes** — the former drives matching, the latter drives pricing analytics, and conflating them is the most common cause of false matches.

<svg viewBox="0 0 900 376" role="img" aria-labelledby="rec-t rec-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="rec-t">Canonical product record split into immutable identity and mutable commercial fields</title>
  <desc id="rec-d">One record carries two lifecycles. Immutable identity fields — canonical_sku, gtin, mpn and brand — never change and drive matching. Mutable commercial fields — base_price, promo_price, availability and last_updated — change constantly and drive pricing analytics. A JSONB attributes sidecar holds semi-stable fields used for attribute-overlap scoring.</desc>
  <rect x="20" y="20" width="860" height="336" rx="14" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
  <text x="40" y="50" font-size="14" font-weight="700" fill="var(--c-ink)">Canonical product record</text>
  <text x="40" y="50" dx="220" font-size="12" fill="var(--c-ink-soft)">— one schema, two lifecycles</text>
  <!-- immutable band -->
  <rect x="40" y="64" width="608" height="124" rx="10" fill="var(--c-surface)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
  <rect x="40" y="64" width="608" height="6" rx="3" fill="var(--c-accent-teal)"/>
  <text x="58" y="92" font-size="12.5" font-weight="700" fill="var(--c-ink)">Immutable identity</text>
  <text x="58" y="110" font-size="11" fill="var(--c-ink-soft)">Never changes · drives matching</text>
  <g font-size="12.5" text-anchor="middle" fill="var(--c-ink)" style="font-family:var(--ff-mono, monospace)">
    <rect x="58" y="124" width="138" height="44" rx="7" fill="var(--c-accent-teal-50)" stroke="var(--c-border)"/><text x="127" y="151">canonical_sku</text>
    <rect x="206" y="124" width="138" height="44" rx="7" fill="var(--c-accent-teal-50)" stroke="var(--c-border)"/><text x="275" y="151">gtin</text>
    <rect x="354" y="124" width="138" height="44" rx="7" fill="var(--c-accent-teal-50)" stroke="var(--c-border)"/><text x="423" y="151">mpn</text>
    <rect x="502" y="124" width="130" height="44" rx="7" fill="var(--c-accent-teal-50)" stroke="var(--c-border)"/><text x="567" y="151">brand</text>
  </g>
  <!-- mutable band -->
  <rect x="40" y="204" width="608" height="124" rx="10" fill="var(--c-surface)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
  <rect x="40" y="204" width="608" height="6" rx="3" fill="var(--c-accent-amber)"/>
  <text x="58" y="232" font-size="12.5" font-weight="700" fill="var(--c-ink)">Mutable commercial</text>
  <text x="58" y="250" font-size="11" fill="var(--c-ink-soft)">Changes constantly · never used for identity</text>
  <g font-size="12.5" text-anchor="middle" fill="var(--c-ink)" style="font-family:var(--ff-mono, monospace)">
    <rect x="58" y="264" width="138" height="44" rx="7" fill="var(--c-accent-amber-50)" stroke="var(--c-border)"/><text x="127" y="291">base_price</text>
    <rect x="206" y="264" width="138" height="44" rx="7" fill="var(--c-accent-amber-50)" stroke="var(--c-border)"/><text x="275" y="291">promo_price</text>
    <rect x="354" y="264" width="138" height="44" rx="7" fill="var(--c-accent-amber-50)" stroke="var(--c-border)"/><text x="423" y="291">availability</text>
    <rect x="502" y="264" width="130" height="44" rx="7" fill="var(--c-accent-amber-50)" stroke="var(--c-border)"/><text x="567" y="291">last_updated</text>
  </g>
  <!-- JSONB sidecar -->
  <rect x="668" y="64" width="192" height="264" rx="10" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)" stroke-dasharray="5 4"/>
  <text x="764" y="92" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">attributes</text>
  <text x="764" y="110" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">JSONB sidecar · semi-stable</text>
  <g font-size="12" text-anchor="middle" fill="var(--c-ink)" style="font-family:var(--ff-mono, monospace)">
    <rect x="684" y="124" width="160" height="34" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="764" y="146">color_family</text>
    <rect x="684" y="164" width="160" height="34" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="764" y="186">pack_count</text>
    <rect x="684" y="204" width="160" height="34" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="764" y="226">dimensions</text>
    <rect x="684" y="244" width="160" height="34" rx="7" fill="var(--c-surface)" stroke="var(--c-border)"/><text x="764" y="266">spec_map</text>
  </g>
  <text x="764" y="306" text-anchor="middle" font-size="10.5" fill="var(--c-ink-soft)">attribute-overlap scoring</text>
</svg>

Core fields of the canonical schema include `canonical_sku`, `brand`, `mpn`, `gtin`, `title_normalized`, `attributes` (JSONB), `currency`, `base_price`, `promo_price`, `availability`, and `last_updated`. Variant handling (size, color, pack count, subscription tier) must be modeled explicitly to prevent false matches between a parent SKU and its child configurations — a 12-pack and a single can share a title stem but are different sellable units. When designing this foundation, teams should follow [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) to enforce type safety, handle missing identifiers gracefully, and maintain backward compatibility across retailer API deprecations.

| Field | Type | Mutability | Role in matching |
|---|---|---|---|
| `canonical_sku` | string (ULID) | immutable | Primary internal key |
| `gtin` | string(14), check-digit valid | immutable | High-confidence deterministic anchor |
| `mpn` | string | immutable | Brand-scoped deterministic anchor |
| `brand` | normalized enum | immutable | Blocking key + match constraint |
| `title_normalized` | string | semi-stable | Fuzzy match feature |
| `attributes` | JSONB | semi-stable | Attribute-overlap scoring |
| `base_price` / `promo_price` | decimal(12,2) | mutable | Never used for identity |
| `availability` | enum | mutable | Filters active comparisons |

**Identifier governance.** GTIN/UPC values are only useful if they are validated. Every identifier passes a check-digit test on ingestion (a 13-digit EAN or 12-digit UPC is left-padded to a GTIN-14 before storage), and any value failing the checksum is quarantined rather than indexed — a corrupt GTIN that happens to collide with a real one is worse than a missing GTIN. Where retailers omit identifiers entirely, the [missing-UPC handling guide](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/how-to-handle-missing-upcs-in-competitor-feeds/) shows how to backfill from brand + MPN heuristics without inventing identity. Edge cases frequently seen in production include retailer-specific attribute naming (`"color_family"` versus `"shade"`), dynamically generated bundles, and PII leakage in review sections. Strict data contracts and JSON Schema validation at the processing boundary mitigate these before they pollute downstream analytics. Unit, currency, and tax/shipping normalization are handled upstream of the schema by the [tax & shipping normalization rules](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/tax-shipping-cost-normalization-rules/) and [currency conversion sync](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/) so that every record reaches the canonical layer denominated in one base currency and one unit system.

## 3. Core Matching Mechanics

Catalog matching is the computational heart — and the bottleneck — of price intelligence. The mechanics resolve into a tiered cascade that runs cheapest-and-most-certain first, falling back to progressively more expensive and probabilistic techniques only for the records that survive the previous tier.

**Tier 1 — Deterministic resolution.** Matching via standardized identifiers (GTIN, UPC, ISBN, brand + MPN) provides high-confidence anchors. In practice, real-world coverage of clean identifiers rarely exceeds 60–70%, so deterministic matching disposes of the easy majority and leaves the hard tail to later tiers. A deterministic match is a hash join on validated identifiers — it is O(n) and effectively free relative to everything that follows.

**Tier 2 — Probabilistic alignment.** The remaining inventory requires similarity scoring across title, attributes, and category. [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) walks through tokenized string similarity (Jaro-Winkler, TF-IDF cosine, or transformer-based embeddings) and attribute-weighted scoring; the [Levenshtein distance implementation](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/implementing-levenshtein-distance-for-product-matching/) is a worked starting point for edit-distance scoring. Retailers append promotional suffixes (`" - 2 Pack"`, `"Refurbished"`, `"Prime Exclusive"`) that wreck naive string distance, so preprocessing must strip noise tokens, normalize whitespace, and apply synonym dictionaries before any score is computed.

**Tier 3 — Constrained reconciliation.** Cross-retailer alignment demands structural category reconciliation. Mapping Amazon browse nodes to Shopify collections or Walmart taxonomy IDs requires a hierarchical translation layer; [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) enables constraint-based filtering so that a laptop charger is never matched to a smartphone cable despite a superficially overlapping title. Category constraints act as a hard gate on the fuzzy score: a 0.91 title similarity across incompatible categories is rejected, not committed.

A compact reference implementation of the cascade:

```python
def resolve_match(candidate, index):
    # Tier 1: deterministic — validated identifiers only
    for key in ("gtin", "upc", "isbn"):
        if candidate.get(key) and is_check_digit_valid(candidate[key]):
            hit = index.by_identifier(key, candidate[key])
            if hit:
                return Match(hit, confidence=1.0, method="deterministic")

    # Tier 2: probabilistic — only over same-brand candidates (blocking)
    pool = index.by_brand(candidate["brand"])
    scored = [
        (c, weighted_score(candidate, c))  # title + attribute overlap
        for c in pool
        if categories_compatible(candidate, c)  # Tier 3 constraint
    ]
    if not scored:
        return Match(None, confidence=0.0, method="no_candidate")

    best, score = max(scored, key=lambda x: x[1])
    return Match(best, confidence=score, method="probabilistic")
```

**Confidence routing.** Deterministic rules alone cannot sustain accuracy at high volume, so every match is routed by confidence. Matches at or above 0.95 auto-commit to the canonical catalog; scores between 0.70 and 0.95 route to a human-in-the-loop review queue; scores below 0.70 trigger re-crawling or manual curation. Every decision — automatic or human — is appended to an immutable confidence ledger so that a later threshold change can be replayed and audited.

<svg viewBox="0 0 900 322" role="img" aria-labelledby="conf-t conf-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="conf-t">Confidence-based routing of catalog matches</title>
  <desc id="conf-d">A match confidence score is routed three ways: scores at or above 0.95 auto-commit to the canonical catalog, scores between 0.70 and 0.95 enter a human-in-the-loop review queue, and scores below 0.70 trigger re-crawl or manual curation. Every decision is appended to an immutable audit trail and confidence ledger.</desc>
  <defs>
    <marker id="conf-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
  </defs>
  <!-- score node -->
  <rect x="20" y="121" width="158" height="80" rx="12" fill="var(--c-primary)"/>
  <text x="99" y="155" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Match</text>
  <text x="99" y="174" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">confidence score</text>
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <path d="M178 150 C230 150 240 64 296 64" marker-end="url(#conf-arr)"/>
    <path d="M178 161 H296" marker-end="url(#conf-arr)"/>
    <path d="M178 172 C230 172 240 258 296 258" marker-end="url(#conf-arr)"/>
    <path d="M620 64 C680 64 684 150 700 150" marker-end="url(#conf-arr)"/>
    <path d="M620 161 H700" marker-end="url(#conf-arr)"/>
    <path d="M620 258 C680 258 684 172 700 172" marker-end="url(#conf-arr)"/>
  </g>
  <g font-size="11" fill="var(--c-ink-muted)" text-anchor="middle">
    <text x="237" y="92">score ≥ 0.95</text>
    <text x="237" y="150">0.70 – 0.95</text>
    <text x="237" y="246">score &lt; 0.70</text>
  </g>
  <!-- outcomes -->
  <g font-size="12.5" fill="var(--c-ink)">
    <rect x="300" y="36" width="318" height="56" rx="9" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
    <circle cx="324" cy="64" r="6" fill="var(--c-accent-teal)"/>
    <text x="342" y="60" font-weight="700">Auto-commit</text>
    <text x="342" y="78" font-size="11.5" fill="var(--c-ink-soft)">to the canonical catalog</text>
    <rect x="300" y="133" width="318" height="56" rx="9" fill="var(--c-accent-amber-50)" stroke="var(--c-accent-amber)" stroke-width="1.5"/>
    <circle cx="324" cy="161" r="6" fill="var(--c-accent-amber)"/>
    <text x="342" y="157" font-weight="700">Human-in-the-loop</text>
    <text x="342" y="175" font-size="11.5" fill="var(--c-ink-soft)">review queue</text>
    <rect x="300" y="230" width="318" height="56" rx="9" fill="var(--c-accent-rose-50)" stroke="var(--c-accent-rose)" stroke-width="1.5"/>
    <circle cx="324" cy="258" r="6" fill="var(--c-accent-rose)"/>
    <text x="342" y="254" font-weight="700">Re-crawl</text>
    <text x="342" y="272" font-size="11.5" fill="var(--c-ink-soft)">or manual curation</text>
  </g>
  <!-- ledger -->
  <g>
    <path d="M700 138 a90 11 0 0 1 180 0 v48 a90 11 0 0 1 -180 0 z" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/>
    <ellipse cx="790" cy="138" rx="90" ry="11" fill="var(--c-surface)" stroke="var(--c-border-strong)"/>
    <text x="790" y="168" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--c-ink)">Audit trail</text>
    <text x="790" y="185" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">+ confidence ledger</text>
  </g>
</svg>

Once a product is matched, the second identity problem appears: which of its many price signals is the comparable one. Retailers deploy dynamic pricing engines, MAP (Minimum Advertised Price) enforcement, subscription discounts, and flash sales that create temporal volatility. A robust system resolves conflicting price signals deterministically through a strict precedence chain — `promo_price` → `base_price` → `historical_median` → `competitor_median` — with a validation gate on each tier to catch `$0.01` placeholder prices, currency mismatches, and stale out-of-stock caching. This routing is the subject of [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/), and regional overrides (membership-gated or locale-specific prices) are covered in [setting up price override rules for regional variants](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/setting-up-price-override-rules-for-regional-variants/).

<svg viewBox="0 0 900 392" role="img" aria-labelledby="price-t price-d" xmlns="http://www.w3.org/2000/svg" style="font-family:var(--ff-sans, system-ui, sans-serif);width:100%;height:auto;color:var(--c-ink)">
  <title id="price-t">Rule-based price precedence cascade with validation gate</title>
  <desc id="price-d">An incoming price signal falls through a precedence chain: if promo_price is present and valid it is used, otherwise base_price, otherwise a 30-day historical median, otherwise the competitor median. Whichever value wins passes through validation gates for currency, MAP and stock; passing values become the resolved price and failing values route to an anomaly dead-letter queue.</desc>
  <defs>
    <marker id="price-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill="var(--c-border-strong)"/>
    </marker>
  </defs>
  <!-- decision cascade (left) -->
  <g font-size="12.5" fill="var(--c-ink)">
    <rect x="24" y="20" width="232" height="52" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/><text x="140" y="42" text-anchor="middle" style="font-family:var(--ff-mono, monospace)" font-size="12">promo_price</text><text x="140" y="60" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">present &amp; valid?</text>
    <rect x="24" y="106" width="232" height="52" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/><text x="140" y="128" text-anchor="middle" style="font-family:var(--ff-mono, monospace)" font-size="12">base_price</text><text x="140" y="146" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">present &amp; valid?</text>
    <rect x="24" y="192" width="232" height="52" rx="9" fill="var(--c-surface-2)" stroke="var(--c-border-strong)"/><text x="140" y="214" text-anchor="middle" style="font-family:var(--ff-mono, monospace)" font-size="12">historical_median</text><text x="140" y="232" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">≥ 30-day window?</text>
    <rect x="24" y="278" width="232" height="52" rx="9" fill="var(--c-surface-tint)" stroke="var(--c-border-strong)"/><text x="140" y="300" text-anchor="middle" style="font-family:var(--ff-mono, monospace)" font-size="12">competitor_median</text><text x="140" y="318" text-anchor="middle" font-size="11" fill="var(--c-ink-soft)">final fallback</text>
  </g>
  <!-- no arrows down -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="140" y1="72" x2="140" y2="106" marker-end="url(#price-arr)"/>
    <line x1="140" y1="158" x2="140" y2="192" marker-end="url(#price-arr)"/>
    <line x1="140" y1="244" x2="140" y2="278" marker-end="url(#price-arr)"/>
  </g>
  <g font-size="10.5" fill="var(--c-ink-soft)" text-anchor="middle">
    <text x="155" y="92">no</text><text x="155" y="178">no</text><text x="155" y="264">no</text>
  </g>
  <!-- yes -> use chips (middle) -->
  <g font-size="12" fill="var(--c-ink)" text-anchor="middle" style="font-family:var(--ff-mono, monospace)">
    <rect x="320" y="24" width="178" height="44" rx="22" fill="var(--c-surface)" stroke="var(--c-accent-teal)"/><text x="409" y="51">use promo_price</text>
    <rect x="320" y="110" width="178" height="44" rx="22" fill="var(--c-surface)" stroke="var(--c-accent-teal)"/><text x="409" y="137">use base_price</text>
    <rect x="320" y="196" width="178" height="44" rx="22" fill="var(--c-surface)" stroke="var(--c-accent-teal)"/><text x="409" y="223">historical_median</text>
    <rect x="320" y="282" width="178" height="44" rx="22" fill="var(--c-surface)" stroke="var(--c-accent-teal)"/><text x="409" y="309">competitor_median</text>
  </g>
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <line x1="256" y1="46" x2="316" y2="46" marker-end="url(#price-arr)"/>
    <line x1="256" y1="132" x2="316" y2="132" marker-end="url(#price-arr)"/>
    <line x1="256" y1="218" x2="316" y2="218" marker-end="url(#price-arr)"/>
    <line x1="256" y1="304" x2="316" y2="304" marker-end="url(#price-arr)"/>
  </g>
  <g font-size="10.5" fill="var(--c-ink-soft)" text-anchor="middle">
    <text x="286" y="38">yes</text><text x="286" y="124">yes</text><text x="286" y="210">yes</text>
  </g>
  <!-- converge to validation gate -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <path d="M498 46 C548 46 560 175 596 175" marker-end="url(#price-arr)"/>
    <path d="M498 132 C548 132 560 175 596 175" marker-end="url(#price-arr)"/>
    <path d="M498 218 C548 218 560 175 596 175" marker-end="url(#price-arr)"/>
    <path d="M498 304 C548 304 560 175 596 175" marker-end="url(#price-arr)"/>
  </g>
  <!-- validation gate -->
  <rect x="600" y="140" width="150" height="72" rx="10" fill="var(--c-primary)"/>
  <text x="675" y="166" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">Validation gates</text>
  <text x="675" y="186" text-anchor="middle" font-size="11" fill="#ffffff">currency · MAP</text>
  <text x="675" y="201" text-anchor="middle" font-size="11" fill="#ffffff">· stock</text>
  <!-- outputs -->
  <g fill="none" stroke="var(--c-border-strong)" stroke-width="2">
    <path d="M750 158 C790 158 800 96 786 96" marker-end="url(#price-arr)"/>
    <path d="M750 194 C790 194 800 256 786 256" marker-end="url(#price-arr)"/>
  </g>
  <text x="788" y="120" font-size="10.5" fill="var(--c-ink-soft)" text-anchor="middle">pass</text>
  <text x="788" y="238" font-size="10.5" fill="var(--c-ink-soft)" text-anchor="middle">fail</text>
  <rect x="790" y="74" width="92" height="44" rx="9" fill="var(--c-accent-teal-50)" stroke="var(--c-accent-teal)" stroke-width="1.5"/>
  <text x="836" y="99" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--c-ink)">Resolved price</text>
  <rect x="790" y="234" width="92" height="44" rx="9" fill="var(--c-accent-rose-50)" stroke="var(--c-accent-rose)" stroke-width="1.5"/>
  <text x="836" y="259" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--c-ink)">Anomaly DLQ</text>
</svg>

## 4. Scaling & Performance Patterns

A pairwise comparison of every candidate against every other candidate is O(n²) and collapses immediately at catalog scale — ten million listings is 10¹⁴ comparisons. Production matching therefore stands on **blocking**: partitioning the candidate space so that only plausibly-matching records are ever compared. Brand is the strongest blocking key (a Sony listing is never compared to a Samsung listing), refined by category bucket and a coarse title token. Good blocking reduces the comparison budget by three to four orders of magnitude while losing well under 1% of true matches, which is the trade every production system makes.

```python
from collections import defaultdict

def build_blocks(records):
    """Group candidates so only same-brand, same-category items compare."""
    blocks = defaultdict(list)
    for r in records:
        key = (r["brand"], r["category_l1"], r["title_normalized"][:1])
        blocks[key].append(r)
    return blocks  # match only WITHIN each block
```

Beyond blocking, throughput depends on a handful of patterns. **Batching** — scoring candidates in vectorized NumPy/`polars` operations rather than Python loops — turns a per-record cost into a per-batch cost and is typically a 20–50× speedup for TF-IDF cosine scoring. **Concurrency** at the ingestion edge uses `asyncio` with `aiohttp`/`httpx` for high-throughput async fetching and a bounded `Semaphore` so per-domain rate limits are never breached; the [10k-SKUs-per-hour Scrapy tuning guide](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/optimizing-scrapy-for-10k-skus-per-hour/) benchmarks this end to end. **Memory governance** matters because embedding matrices are large: stream blocks through the matcher rather than materializing the full catalog in RAM, and prefer `float32` embeddings with an approximate-nearest-neighbor index (FAISS/HNSW) over a dense pairwise matrix. As a rough budget, a well-blocked pipeline on commodity hardware sustains tens of thousands of matched SKUs per hour per worker; the binding constraint is almost always polite crawl rate, not match compute.

For very large catalogs, static rule engines become maintenance-heavy and expensive, and predictive modeling earns its place: a gradient-boosted classifier trained on historical match outcomes predicts alignment probability *before* expensive embedding computation, letting the pipeline skip scoring on obvious non-matches. Feature engineering focuses on brand co-occurrence, attribute-vector similarity, historical price correlation, and category-tree distance. Such models must be version-controlled, monitored for concept drift, and retrained as new retailer naming conventions appear.

## 5. Failure Modes & Edge Cases

Matching pipelines fail in characteristic, nameable ways. Designing for them explicitly is the difference between a dashboard that quietly drifts wrong and one that flags its own uncertainty.

- **Catalog drift.** A retailer silently renames a product, splits a listing into variants, or re-parents a SKU. Detect it by alerting when a previously stable match's title similarity drops below a hysteresis band, and re-route the pair to review rather than letting the old match rot.
- **GTIN collisions and reuse.** Manufacturers occasionally reuse a retired GTIN for a new product, and grey-market sellers fabricate them. Treat a deterministic identifier match with a wildly inconsistent title or category as suspect: require a secondary signal (brand + attribute agreement) before auto-committing.
- **Flash sales & countdown timers.** Prices that expire mid-crawl produce a snapshot that is already stale. Store timestamped price snapshots with explicit validity windows and never extrapolate a flash price beyond its window.
- **Dynamic/algorithmic pricing.** Retailers re-price hourly against inventory and competitor signals. Increase crawl frequency for high-velocity SKUs and emit delta-threshold alerts instead of treating every change as noise.
- **Out-of-stock price retention.** Retailers retain a last-known price to preserve search ranking on a sold-out page. Flag `availability: "out_of_stock"` and exclude those records from active pricing comparisons until restock. Distinguishing a real sale from a retained or fabricated one is handled by [statistical outlier detection](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/) and its [fake-sale filtering technique](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/statistical-outlier-detection-for-price-data/filtering-fake-sale-prices-using-historical-averages/).
- **Currency & locale drift.** Multi-region storefronts serve different currencies and rounding conventions. Normalize to a base currency with dated FX rates and log the conversion timestamp; see [converting multi-currency prices to a base currency](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/currency-conversion-exchange-rate-sync/converting-multi-currency-prices-to-base-currency/).
- **Encoding artifacts.** Mojibake (`Â£`, double-encoded UTF-8) and HTML entities in titles silently degrade string similarity. Normalize to NFC Unicode and unescape entities before any token is scored.
- **Anti-bot escalation.** A retailer rolls out a new challenge mid-crawl, starving a block of fresh data. Degrade gracefully to the [official API fallback](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) where one exists rather than hammering the challenge and risking a block.

## 6. Compliance & Audit Guardrails

Compliance is not a layer bolted on at the end — it is embedded in the pipeline's data contract. Three rules are non-negotiable. **Respect the Robots Exclusion Protocol and rate limits**: the ingestion tier honors `robots.txt` directives and per-domain crawl budgets, and a circuit breaker backs off automatically under server stress. **Never scrape or store PII**: review text, seller names, and Q&A sections frequently embed personal data; the parsing tier strips these fields at the processing boundary so PII never reaches the data lake. **Maintain audit trails**: every automated match decision and every resolved price writes an immutable ledger entry (`source_id`, `correlation_id`, `confidence`, `threshold_version`, `decided_at`), so any commercial decision can be traced back to the exact raw capture and ruleset that produced it.

These guardrails also govern MAP-sensitive data: membership-gated discounts that would violate Minimum Advertised Price agreements if surfaced publicly are flagged at the price-hierarchy stage and withheld from public-facing comparisons. Schema validation, rate-limit enforcement, and terms-of-service checks should gate every deployment in CI/CD, not just run as monitoring afterthoughts. For the legal grounding of identifier handling, validate GTIN/UPC values against the [GS1 Global Standards](https://www.gs1.org/standards/id-keys/gtin), and for headless rendering reference the [Playwright Python documentation](https://playwright.dev/python/) to keep automation patterns transparent and resource-bounded.

## 7. Production Deployment Checklist

Before promoting a matching pipeline to production, confirm every item below:

- [ ] Ingestion honors `robots.txt`, per-domain rate limits, and exponential backoff with a circuit breaker
- [ ] Every payload carries `schema_version`, `source_id`, and `correlation_id`; unknown versions route to the dead-letter queue
- [ ] GTIN/UPC values pass check-digit validation and are normalized to GTIN-14 before indexing
- [ ] Canonical schema separates immutable identity fields from mutable commercial fields
- [ ] Variants (size, color, pack count, subscription tier) are flattened to distinct sellable units
- [ ] Matching runs the deterministic → probabilistic → category-constrained cascade with blocking
- [ ] Confidence routing is wired: ≥0.95 auto-commit, 0.70–0.95 review queue, <0.70 re-crawl
- [ ] Price resolution follows the `promo → base → historical_median → competitor_median` precedence with validation gates
- [ ] PII fields are stripped at the processing boundary and never persisted to the data lake
- [ ] An immutable audit ledger records every match decision and resolved price with its threshold version
- [ ] Structured logging, Prometheus metrics, and OpenTelemetry traces are emitted at every tier
- [ ] Fake-sale and outlier filtering is applied before prices reach the serving layer
- [ ] Predictive match models (if used) are version-controlled and monitored for concept drift

## Related

- [Building a Unified Product Catalog Schema](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/building-a-unified-product-catalog-schema/) — the canonical schema, type coercion, and identifier governance this architecture depends on.
- [Fuzzy Matching Algorithms for SKU Alignment](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/fuzzy-matching-algorithms-for-sku-alignment/) — the probabilistic scoring tier in depth, from edit distance to embeddings.
- [Cross-Platform Category Taxonomy Mapping](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/cross-platform-category-taxonomy-mapping/) — the category constraint that stops superficially similar products from being matched.
- [Price Hierarchy & Rule-Based Fallback Routing](https://www.price-monitoring.org/core-architecture-catalog-matching-fundamentals/price-hierarchy-rule-based-fallback-routing/) — resolving which of many price signals is the comparable one.
- [Scraping & Data Ingestion Workflows](https://www.price-monitoring.org/scraping-data-ingestion-workflows/) — the upstream ingestion architecture that feeds this matching layer.
- [Data Normalization & Promo Parsing Pipelines](https://www.price-monitoring.org/data-normalization-promo-parsing-pipelines/) — unit, currency, and promotional cleansing applied before records reach the canonical schema.
- [Competitive Price Intelligence & Repricing](https://www.price-monitoring.org/competitive-price-intelligence-repricing/) — the downstream layer that consumes matched, comparable records to benchmark and reprice.
