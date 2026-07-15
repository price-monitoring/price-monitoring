# Bypassing Cloudflare Turnstile with Playwright: Production Configuration for E-commerce Price Intelligence

Cloudflare Turnstile replaces static cryptographic puzzles with continuous behavioral, environmental, and TLS-fingerprint verification, and an unhandled Turnstile challenge silently truncates a competitor price feed: the product page returns a challenge interstitial instead of the priced DOM, and the scraper records a `null` price as if the item were delisted. This page solves one focused problem — driving a headless Playwright (Chromium) session through a Turnstile-protected retailer page reliably enough to extract the hydrated price payload. It is a hands-on companion to the parent guide on [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/), and pairs closely with [Extracting Hidden Price Data from JSON-LD](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/extracting-hidden-price-data-from-json-ld/), which is usually the cleanest extraction target once the challenge clears.

## Prerequisites & Input Contract

This technique assumes a Python 3.11+ environment with the following pinned versions. Turnstile heuristics shift with Chromium releases, so the bundled browser binary matters as much as the library.

```text
playwright==1.44.0          # Chromium 124 bundled; run `playwright install chromium`
python>=3.11
# Optional but recommended for headed fallback on Linux workers:
xvfb (system package)        # virtual framebuffer for headless=False without a display
```

The function contract is deliberately narrow. The caller supplies a target URL and a CSS selector for the price element; the resolver returns a structured result so the pipeline can distinguish a genuine price from a block.

```python
from dataclasses import dataclass
from typing import Optional

@dataclass
class TurnstileResult:
    url: str
    price_text: Optional[str]      # raw innerText, e.g. "$129.99" — None on block
    cf_ray: Optional[str]          # Cloudflare request id, for audit trails
    challenge_seen: bool           # True if a Turnstile iframe was ever attached
    blocked: bool                  # True if a 403/persistent challenge ended the run
```

Two upstream assumptions hold throughout: the worker has outbound egress through a stable, reputable IP (see the proxy guidance below), and the orchestration layer treats `blocked=True` as a retry signal rather than a missing-price signal.

## Step-by-Step Implementation

### Step 1 — Harden the browser context against automation fingerprints

Default Playwright instances expose automation markers (`navigator.webdriver=true`, missing WebGL contexts, inconsistent `Accept-Language` headers) that trigger an immediate Turnstile challenge. The foundation of a reliable pass is environment spoofing, TLS consistency, and strict context isolation applied **before** the first navigation.

```python
import asyncio
from playwright.async_api import async_playwright
from typing import Tuple

async def initialize_turnstile_resilient_context() -> Tuple:
    playwright = await async_playwright().start()
    browser = await playwright.chromium.launch(
        headless=True,
        args=[
            "--disable-blink-features=AutomationControlled",
            # Chrome honours only the last --disable-features flag, so all
            # disabled features must be passed as a single comma-separated list.
            "--disable-features=IsolateOrigins,site-per-process,TranslateUI",
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-gpu-sandbox",
            "--disable-infobars",
            "--window-size=1920,1080",
        ],
    )

    context = await browser.new_context(
        viewport={"width": 1920, "height": 1080},
        user_agent=(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        ),
        locale="en-US",
        timezone_id="America/Chicago",
        permissions=["geolocation"],
        extra_http_headers={
            "Accept-Language": "en-US,en;q=0.9",
            "Sec-Fetch-Dest": "document",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Site": "none",
            "Sec-Fetch-User": "?1",
            "Upgrade-Insecure-Requests": "1",
        },
    )

    # Override automation fingerprints before any page JS executes.
    await context.add_init_script("""
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
        window.chrome = { runtime: {}, loadTimes: () => {}, csi: () => {} };
        delete window.__playwright__;
        delete window.__pw_chromium__;
    """)
    return browser, context
```

A note on `--disable-web-security`: earlier iterations of this config passed it to dodge CORS during XHR inspection, but it leaves a detectable `SharedArrayBuffer`/origin-policy signature. Drop it in production unless a specific cross-origin read demands it.

### Step 2 — Navigate and wait for the challenge to resolve

Turnstile injects an invisible or interactive iframe (`iframe[src*="challenges.cloudflare.com"]`). The managed (non-interactive) variant resolves itself once passive checks pass and then **detaches** the iframe — so the reliable signal is the transition from `attached` to `detached`, not a fixed sleep.

<svg viewBox="0 0 920 520" role="img" aria-labelledby="seq-t seq-d" xmlns="http://www.w3.org/2000/svg">
<title id="seq-t">Turnstile resolve sequence across worker, browser, Cloudflare edge and origin</title>
<desc id="seq-d">The worker opens a stealth Playwright Chromium context. The browser issues a GET for the product page; the Cloudflare edge returns HTML plus a challenges.cloudflare.com iframe. The browser waits for the iframe to attach while the edge runs passive TLS, JA4 and user-agent fingerprint checks, then waits for the iframe to detach on success. The browser issues the hydrated XHR for price data, the origin returns a JSON price payload, and the browser hands the extracted price, cf-ray and storage_state back to the worker.</desc>
<style>
  .seq-life{stroke:var(--c-ink-soft);stroke-width:1.4;stroke-dasharray:3 4;opacity:.55}
  .seq-actor{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.6}
  .seq-browser{fill:var(--c-accent-indigo-50);stroke:var(--c-accent-indigo);stroke-width:1.6}
  .seq-h{fill:var(--c-ink);font:600 12px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .seq-sub{fill:var(--c-ink-soft);font:9.5px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .seq-msg{fill:none;stroke:var(--c-ink-soft);stroke-width:1.6}
  .seq-ret{fill:none;stroke:var(--c-ink-soft);stroke-width:1.4;stroke-dasharray:5 4}
  .seq-lab{fill:var(--c-ink);font:10px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .seq-labl{fill:var(--c-ink);font:10px var(--ff-sans,system-ui,sans-serif);text-anchor:start}
  .seq-bg{fill:var(--c-surface)}
  .seq-arrow{fill:var(--c-ink-soft)}
</style>
<defs>
<marker id="seq-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="seq-arrow" d="M0,0 L10,5 L0,10 z"></path></marker>
</defs>
<!-- lifelines -->
<line class="seq-life" x1="110" y1="64" x2="110" y2="500"></line>
<line class="seq-life" x1="370" y1="64" x2="370" y2="500"></line>
<line class="seq-life" x1="620" y1="64" x2="620" y2="500"></line>
<line class="seq-life" x1="840" y1="64" x2="840" y2="500"></line>
<!-- actor headers -->
<rect class="seq-actor" x="50" y="18" width="120" height="46" rx="9"></rect>
<text class="seq-h" x="110" y="40">Worker</text>
<text class="seq-sub" x="110" y="55">orchestrator</text>
<rect class="seq-browser" x="270" y="18" width="200" height="46" rx="9"></rect>
<text class="seq-h" x="370" y="40">Playwright</text>
<text class="seq-sub" x="370" y="55">stealth Chromium context</text>
<rect class="seq-actor" x="540" y="18" width="160" height="46" rx="9"></rect>
<text class="seq-h" x="620" y="40">Cloudflare edge</text>
<text class="seq-sub" x="620" y="55">WAF · Turnstile</text>
<rect class="seq-actor" x="760" y="18" width="160" height="46" rx="9"></rect>
<text class="seq-h" x="840" y="40">Origin retailer</text>
<text class="seq-sub" x="840" y="55">hydrated price API</text>
<!-- 1: W -> B -->
<line class="seq-msg" x1="110" y1="100" x2="370" y2="100" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="154" y="83" width="172" height="14"></rect>
<text class="seq-lab" x="240" y="94">1 · new_context · stealth init</text>
<!-- 2: B -> CF -->
<line class="seq-msg" x1="370" y1="140" x2="620" y2="140" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="429" y="123" width="132" height="14"></rect>
<text class="seq-lab" x="495" y="134">2 · GET product page</text>
<!-- 3: CF --> B -->
<line class="seq-ret" x1="620" y1="180" x2="370" y2="180" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="414" y="163" width="162" height="14"></rect>
<text class="seq-lab" x="495" y="174">3 · HTML + Turnstile iframe</text>
<!-- 4: B self loop attached -->
<path class="seq-msg" d="M370,212 H438 V228 H372" marker-end="url(#seq-ah)"></path>
<rect class="seq-bg" x="446" y="213" width="150" height="14"></rect>
<text class="seq-labl" x="450" y="224">4 · wait iframe → attached</text>
<!-- 5: CF --> B passive checks -->
<line class="seq-ret" x1="620" y1="280" x2="370" y2="280" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="395" y="263" width="200" height="14"></rect>
<text class="seq-lab" x="495" y="274">5 · passive checks · TLS · JA4 · UA</text>
<!-- 6: B self loop detached -->
<path class="seq-msg" d="M370,312 H438 V328 H372" marker-end="url(#seq-ah)"></path>
<rect class="seq-bg" x="446" y="313" width="152" height="14"></rect>
<text class="seq-labl" x="450" y="324">6 · wait iframe → detached</text>
<!-- 7: B -> O -->
<line class="seq-msg" x1="370" y1="380" x2="840" y2="380" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="514" y="363" width="182" height="14"></rect>
<text class="seq-lab" x="605" y="374">7 · hydrated XHR for price data</text>
<!-- 8: O --> B -->
<line class="seq-ret" x1="840" y1="420" x2="370" y2="420" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="535" y="403" width="140" height="14"></rect>
<text class="seq-lab" x="605" y="414">8 · JSON price payload</text>
<!-- 9: B --> W -->
<line class="seq-ret" x1="370" y1="460" x2="110" y2="460" marker-end="url(#seq-ah)"></line>
<rect class="seq-bg" x="142" y="443" width="196" height="14"></rect>
<text class="seq-lab" x="240" y="454">9 · price + cf-ray + storage_state</text>
</svg>

```python
from playwright.async_api import Response

async def resolve_turnstile_and_extract(
    page, target_url: str, price_selector: str, timeout_ms: int = 30000
) -> TurnstileResult:
    cf_ray = None
    challenge_seen = False

    def capture_ray(resp: Response):
        nonlocal cf_ray
        if resp.url == target_url and "cf-ray" in resp.headers:
            cf_ray = resp.headers["cf-ray"]

    page.on("response", capture_ray)
    nav = await page.goto(target_url, wait_until="domcontentloaded", timeout=timeout_ms)

    # Hard WAF block (mode 1020 / 403) — no challenge will ever appear.
    if nav and nav.status == 403:
        return TurnstileResult(target_url, None, cf_ray, False, blocked=True)

    try:
        await page.wait_for_selector(
            'iframe[src*="challenges.cloudflare.com"]', state="attached", timeout=5000
        )
        challenge_seen = True
        # Turnstile removes the iframe on success; detachment == passed.
        await page.wait_for_selector(
            'iframe[src*="challenges.cloudflare.com"]', state="detached", timeout=timeout_ms
        )
    except Exception:
        # No iframe within 5s: page was unchallenged, OR it never cleared.
        pass

    # Let pricing data hydrate via XHR/Fetch before reading the DOM.
    await page.wait_for_load_state("networkidle")

    price_text = await page.evaluate(
        """(sel) => { const el = document.querySelector(sel); return el ? el.innerText.trim() : null; }""",
        price_selector,
    )
    blocked = price_text is None and challenge_seen
    return TurnstileResult(target_url, price_text, cf_ray, challenge_seen, blocked)
```

**Syntax note:** `page.wait_for_timeout()` is an anti-pattern here — it either wastes wall-clock time or fires before the challenge clears. Always prefer `wait_for_selector`, `wait_for_response`, or `wait_for_load_state` with explicit timeouts so extraction starts the instant the price hydrates.

### Step 3 — Persist and reuse the cleared session

A passed Turnstile token is expensive; re-solving it on every SKU page multiplies challenge exposure and slows throughput. Persist the cleared context and reuse it for sibling product URLs on the same origin.

```python
# After a successful resolve, snapshot cookies + storage.
await context.storage_state(path="turnstile_session.json")

# Reuse on the next batch of product pages for the same retailer.
context = await browser.new_context(storage_state="turnstile_session.json")
```

Expected output for one product page once wired together:

```text
TurnstileResult(url='https://retailer.example/p/abc', price_text='$129.99',
                cf_ray='8f1c2a9b7e4d0042-ORD', challenge_seen=True, blocked=False)
```

## Verification & Testing

Validate the resolver against three deterministic fixtures before trusting it in the pipeline: an unchallenged page (should return a price with `challenge_seen=False`), a managed-challenge page (price returned, `challenge_seen=True`), and a hard-blocked endpoint (`blocked=True`, `price_text=None`). The block path is the one most teams forget to assert, so it earns an explicit test.

```python
import pytest

@pytest.mark.asyncio
async def test_block_is_not_a_missing_price(page):
    result = await resolve_turnstile_and_extract(
        page, "https://blocked.fixture/p/1", '[data-testid="price-current"]'
    )
    # A block must surface as blocked=True, never as a silent null price.
    assert result.blocked is True
    assert result.price_text is None
    # cf-ray should still be captured for the audit trail even on a 403.
    assert result.cf_ray is not None

@pytest.mark.asyncio
async def test_price_parses_to_float(page):
    result = await resolve_turnstile_and_extract(
        page, "https://ok.fixture/p/1", '[data-testid="price-current"]'
    )
    assert result.blocked is False
    assert float(result.price_text.lstrip("$").replace(",", "")) > 0
```

Track pass rate as a rolling metric, not a one-off check: if the share of `blocked=True` results climbs above ~15% for a given retailer, the fingerprint or IP pool has drifted and needs attention before the dataset degrades.

## Edge Cases & Gotchas

**Headless heuristics tightening.** `headless=True` scales efficiently in containers, but modern Turnstile occasionally applies stricter checks to headless Chromium. If pass rate drops below 85%, switch to `headless=False` behind `xvfb-run`, or launch with the `--headless=new` engine, which mimics the real rendering pipeline more closely.

**`req.response` vs `req.response()`.** In async Playwright Python, `request.response()` is awaitable — `req.response` (no parens) returns a coroutine object, not a `Response`, so a truthiness check on it always passes and your status logging reads `None`. Always `await req.response()`.

**Persistent challenge loop.** When the iframe attaches but never detaches, you are usually on a quarantined IP. Capture `page.screenshot()` plus the `cf-mitigated` / `cf-chl-bypass` response headers to classify the block, then quarantine that IP and retry on a fresh one with jittered exponential backoff (`2s, 4s, 8s + random(0–2)`) to avoid tripping rate-limit heuristics.

**TLS/JA4 mismatch through a proxy.** Cloudflare fingerprints the `ClientHello`. If proxy TLS termination rewrites the cipher suite, the JA3/JA4 signature stops matching the spoofed user agent and pass rate collapses. Terminate TLS at the browser, keep the proxy at L4 (CONNECT tunnel), and avoid mixing HTTP and HTTPS requests inside one context.

## Performance Notes

A single browser resolve costs roughly 2–6 seconds wall-clock (navigation + passive challenge + `networkidle`), versus tens of milliseconds for a raw HTTP fetch — so browser resolution is the throughput bottleneck and should be used only when a lighter path fails. The table below lists the settings that move pass rate and cost most.

| Parameter | Recommended value | When to change |
| --- | --- | --- |
| `headless` | `True` | Drop to `False` (xvfb) if pass rate < 85% |
| Token reuse window | 5–15 min | Shorten if `blocked` rate rises mid-batch |
| Proxy type | Residential / mobile | Use datacenter only with 1 req / 3–5 s pacing |
| Retry backoff | `2s, 4s, 8s + jitter` | Lengthen when a retailer rate-limits aggressively |
| `networkidle` timeout | 30 000 ms | Lower for static pages, raise for heavy hydration |
| Block-rate alert threshold | 15% | Page-level signal to refresh fingerprint/IP pool |

Reusing a cleared `storage_state` across sibling product pages cuts challenge frequency by roughly 60–80%, which is the single largest throughput lever. When browser-based extraction still fails under aggressive WAF rules, fall back to the retailer's official feed via [API Fallback & Official Data Source Integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) rather than escalating the bypass. For catalog-wide traversal that fans out beyond a single SKU, hand resolved sessions to the concurrency layer described in [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/), keeping browser workers isolated from data processors so a slow challenge never stalls the parser. Where pagination gates the catalog, combine this resolver with [Handling Infinite Scroll & Pagination Logic](https://www.price-monitoring.org/scraping-data-ingestion-workflows/handling-infinite-scroll-pagination-logic/) so each newly loaded page is read from an already-cleared context.

<svg viewBox="0 0 920 560" role="img" aria-labelledby="nx-t nx-d" xmlns="http://www.w3.org/2000/svg">
<title id="nx-t">Decision tree classifying a Turnstile navigation outcome</title>
<desc id="nx-d">A navigation result enters three nested checks. First, an HTTP 403 or mode 1020 response is a hard WAF block, routed to fall back to the official API. Otherwise, if no Turnstile iframe attaches within five seconds the page was unchallenged and the price is extracted. If an iframe attaches and then detaches before timeout the challenge passed and the price is extracted. If the iframe attaches but never detaches, the IP is quarantined and the run is retried with jittered exponential backoff.</desc>
<style>
  .nx-start{fill:var(--c-primary-50);stroke:var(--c-primary);stroke-width:1.8}
  .nx-dec{fill:var(--c-accent-indigo-50);stroke:var(--c-accent-indigo);stroke-width:1.6}
  .nx-ok{fill:var(--c-accent-teal-50);stroke:var(--c-accent-teal);stroke-width:1.8}
  .nx-stop{fill:var(--c-accent-rose-50);stroke:var(--c-accent-rose);stroke-width:1.8}
  .nx-warn{fill:var(--c-accent-amber-50);stroke:var(--c-accent-amber);stroke-width:1.8}
  .nx-t{fill:var(--c-ink);font:600 13px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .nx-sub{fill:var(--c-ink-soft);font:10px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .nx-d{fill:var(--c-ink);font:600 11px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .nx-edge{fill:none;stroke:var(--c-ink-soft);stroke-width:1.6}
  .nx-lab{fill:var(--c-ink-soft);font:10px var(--ff-sans,system-ui,sans-serif);text-anchor:middle}
  .nx-labbg{fill:var(--c-surface)}
  .nx-arrow{fill:var(--c-ink-soft)}
</style>
<defs>
<marker id="nx-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="nx-arrow" d="M0,0 L10,5 L0,10 z"></path></marker>
</defs>
<!-- edges -->
<line class="nx-edge" x1="180" y1="58" x2="180" y2="64" marker-end="url(#nx-ah)"></line>
<path class="nx-edge" d="M268,110 H545" marker-end="url(#nx-ah)"></path>
<line class="nx-edge" x1="180" y1="156" x2="180" y2="224" marker-end="url(#nx-ah)"></line>
<path class="nx-edge" d="M268,270 H545" marker-end="url(#nx-ah)"></path>
<line class="nx-edge" x1="180" y1="316" x2="180" y2="384" marker-end="url(#nx-ah)"></line>
<path class="nx-edge" d="M268,430 C400,430 430,415 545,415" marker-end="url(#nx-ah)"></path>
<path class="nx-edge" d="M180,476 C180,512 330,499 545,499" marker-end="url(#nx-ah)"></path>
<!-- edge labels -->
<rect class="nx-labbg" x="372" y="103" width="58" height="14"></rect>
<text class="nx-lab" x="401" y="114">yes · 403</text>
<rect class="nx-labbg" x="160" y="183" width="40" height="14"></rect>
<text class="nx-lab" x="180" y="194">no</text>
<rect class="nx-labbg" x="356" y="263" width="74" height="14"></rect>
<text class="nx-lab" x="393" y="274">no iframe</text>
<rect class="nx-labbg" x="138" y="343" width="84" height="14"></rect>
<text class="nx-lab" x="180" y="354">iframe attaches</text>
<rect class="nx-labbg" x="350" y="400" width="92" height="14"></rect>
<text class="nx-lab" x="396" y="411">detaches · pass</text>
<rect class="nx-labbg" x="250" y="492" width="92" height="14"></rect>
<text class="nx-lab" x="296" y="503">never detaches</text>
<!-- start -->
<rect class="nx-start" x="110" y="24" width="140" height="34" rx="8"></rect>
<text class="nx-t" x="180" y="46">Navigation result</text>
<!-- decision 1 -->
<polygon class="nx-dec" points="180,64 268,110 180,156 92,110"></polygon>
<text class="nx-d" x="180" y="106">HTTP 403 /</text>
<text class="nx-d" x="180" y="120">mode 1020?</text>
<!-- decision 2 -->
<polygon class="nx-dec" points="180,224 268,270 180,316 92,270"></polygon>
<text class="nx-d" x="180" y="266">Turnstile iframe</text>
<text class="nx-d" x="180" y="280">attaches ≤5s?</text>
<!-- decision 3 -->
<polygon class="nx-dec" points="180,384 268,430 180,476 92,430"></polygon>
<text class="nx-d" x="180" y="426">iframe detaches</text>
<text class="nx-d" x="180" y="440">before timeout?</text>
<!-- terminal A: WAF block -->
<rect class="nx-stop" x="545" y="82" width="240" height="58" rx="10"></rect>
<text class="nx-t" x="665" y="107">Fall back to official API</text>
<text class="nx-sub" x="665" y="125">WAF block · browser uneconomical</text>
<!-- terminal B: unchallenged extract -->
<rect class="nx-ok" x="545" y="242" width="240" height="58" rx="10"></rect>
<text class="nx-t" x="665" y="267">Extract price</text>
<text class="nx-sub" x="665" y="285">unchallenged · challenge_seen=False</text>
<!-- terminal C: passed extract -->
<rect class="nx-ok" x="545" y="386" width="240" height="58" rx="10"></rect>
<text class="nx-t" x="665" y="411">Extract price</text>
<text class="nx-sub" x="665" y="429">passed · challenge_seen=True</text>
<!-- terminal D: quarantine retry -->
<rect class="nx-warn" x="545" y="470" width="240" height="58" rx="10"></rect>
<text class="nx-t" x="665" y="495">Quarantine IP · backoff retry</text>
<text class="nx-sub" x="665" y="513">2s · 4s · 8s + jitter</text>
</svg>

For deeper reference, consult the [Playwright Python API Documentation](https://playwright.dev/python/docs/api/class-playwright) for context lifecycle management, the [Cloudflare Turnstile Developer Guide](https://developers.cloudflare.com/turnstile/) for challenge-lifecycle specifics, and the [W3C WebDriver Specification](https://www.w3.org/TR/webdriver/) for the `navigator.webdriver` detection vector.

## Related

- [Configuring Headless Browsers for Dynamic Pricing](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/) — the parent guide covering stealth contexts, hydration waits, and browser lifecycle this page builds on.
- [Extracting Hidden Price Data from JSON-LD](https://www.price-monitoring.org/scraping-data-ingestion-workflows/configuring-headless-browsers-for-dynamic-pricing/extracting-hidden-price-data-from-json-ld/) — the cleanest extraction target once the challenge clears, replacing brittle DOM selectors with canonical `Offer` fields.
- [API Fallback & Official Data Source Integration](https://www.price-monitoring.org/scraping-data-ingestion-workflows/api-fallback-official-data-source-integration/) — where to route requests when a WAF block makes browser resolution uneconomical.
- [Async Data Pipelines with Python & Scrapy](https://www.price-monitoring.org/scraping-data-ingestion-workflows/async-data-pipelines-with-python-scrapy/) — how to schedule and scale resolved browser sessions across thousands of SKUs without head-of-line blocking.
