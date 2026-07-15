const path = require("path");
const eleventyNavigation = require("@11ty/eleventy-navigation");
const markdownIt = require("markdown-it");
const markdownItAnchor = require("markdown-it-anchor");
const markdownItAttrs = require("markdown-it-attrs");
const markdownItFootnote = require("markdown-it-footnote");
const markdownItTaskLists = require("markdown-it-task-lists");
const slugify = require("slugify");
const htmlmin = require("html-minifier-terser");
const hljs = require("highlight.js");

const isProd = process.env.ELEVENTY_ENV === "production";

const SECTIONS = {
  "scraping-data-ingestion-workflows": {
    title: "Scraping & Data Ingestion Workflows",
    short: "Ingestion",
    color: "#0e7490",
    icon: "spider",
  },
  "data-normalization-promo-parsing-pipelines": {
    title: "Data Normalization & Promo Parsing",
    short: "Normalization",
    color: "#b45309",
    icon: "filter",
  },
  "core-architecture-catalog-matching-fundamentals": {
    title: "Core Architecture & Catalog Matching",
    short: "Architecture",
    color: "#4f46e5",
    icon: "blocks",
  },
  "competitive-price-intelligence-repricing": {
    title: "Competitive Price Intelligence & Repricing",
    short: "Repricing",
    color: "#047857",
    icon: "trending",
  },
};

function smartSlug(s) {
  return slugify(String(s), { lower: true, strict: true });
}

module.exports = function (eleventyConfig) {
  eleventyConfig.addPlugin(eleventyNavigation);

  // Passthrough assets
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/manifest.webmanifest": "manifest.webmanifest" });
  eleventyConfig.addPassthroughCopy({ "src/sw.js": "sw.js" });
  eleventyConfig.addPassthroughCopy({ "src/favicon.ico": "favicon.ico" });
  eleventyConfig.addPassthroughCopy({ "src/favicon.svg": "favicon.svg" });
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });
  eleventyConfig.addPassthroughCopy({ "src/a4ed25ae3778b26b25dbe1eed9087bf0.txt": "a4ed25ae3778b26b25dbe1eed9087bf0.txt" });

  // Watch
  eleventyConfig.addWatchTarget("./src/assets/");

  // Markdown
  const escapeHtml = (s) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const md = markdownIt({
    html: true,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(str, lang) {
      if (lang === "mermaid") {
        return `<div class="mermaid">${escapeHtml(str)}</div>`;
      }
      const cls = lang ? ` class="hljs language-${lang}"` : ' class="hljs"';
      if (lang && hljs.getLanguage(lang)) {
        try {
          const out = hljs.highlight(str, { language: lang, ignoreIllegals: true }).value;
          return `<pre class="codeblock"><code${cls}>${out}</code></pre>`;
        } catch (_) {}
      }
      // Fallback: escape only.
      return `<pre class="codeblock"><code${cls}>${escapeHtml(str)}</code></pre>`;
    },
  })
    .use(markdownItAnchor, {
      permalink: markdownItAnchor.permalink.linkInsideHeader({
        symbol: `<span class="anchor-symbol" aria-hidden="true">#</span>`,
        placement: "after",
        ariaHidden: false,
      }),
      slugify: smartSlug,
    })
    .use(markdownItAttrs)
    .use(markdownItFootnote)
    .use(markdownItTaskLists, { enabled: true, label: true });

  // Wrap every table in a horizontally-scrollable `.table-wrap` so wide tables
  // scroll inside their own container instead of pushing the page sideways on mobile.
  md.renderer.rules.table_open = () => '<div class="table-wrap">\n<table>\n';
  md.renderer.rules.table_close = () => '</table>\n</div>\n';

  eleventyConfig.setLibrary("md", md);

  // Filters
  eleventyConfig.addFilter("slug", smartSlug);

  eleventyConfig.addFilter("readableDate", (d) => {
    if (!d) return "";
    const date = new Date(d);
    return date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  });

  eleventyConfig.addFilter("isoDate", (d) => {
    if (!d) return "";
    const date = new Date(d);
    return date.toISOString().slice(0, 10);
  });

  const LOWER_WORDS = new Set([
    "a", "an", "and", "as", "at", "but", "by", "for", "in", "into",
    "nor", "of", "on", "or", "the", "to", "vs", "with",
  ]);
  const ACRONYMS = new Set([
    "sku", "upc", "ean", "gtin", "mpn", "api", "ci", "cd", "url", "html",
    "json", "ld", "xml", "css", "dom", "iqr", "mad", "bogo", "ml", "fx",
    "map", "tos", "gdpr", "kpi", "roi", "tf", "idf", "ann", "lsh",
  ]);
  function titleCase(text) {
    return text
      .split(/\s+/)
      .map((word, idx, arr) => {
        const lower = word.toLowerCase();
        if (ACRONYMS.has(lower)) return lower.toUpperCase();
        if (idx !== 0 && idx !== arr.length - 1 && LOWER_WORDS.has(lower)) {
          return lower;
        }
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(" ");
  }

  eleventyConfig.addFilter("breadcrumb", (url) => {
    if (!url || url === "/") return [];
    const parts = url.replace(/^\/|\/$/g, "").split("/");
    const crumbs = [];
    let acc = "";
    parts.forEach((p) => {
      acc += `/${p}`;
      const sectionMeta = SECTIONS[p];
      crumbs.push({
        url: `${acc}/`,
        label: sectionMeta ? sectionMeta.title : titleCase(p.replace(/-/g, " ")),
      });
    });
    return crumbs;
  });

  eleventyConfig.addFilter("sectionMeta", (slug) => SECTIONS[slug] || null);

  eleventyConfig.addFilter("siblings", (collection, currentUrl) => {
    if (!collection || !currentUrl) return [];
    const cur = collection.find((p) => p.url === currentUrl);
    if (!cur) return [];
    const parentUrl = currentUrl.replace(/[^/]+\/?$/, "");
    return collection.filter(
      (p) =>
        p.url !== currentUrl &&
        p.url.startsWith(parentUrl) &&
        p.url.replace(parentUrl, "").replace(/\/$/, "").indexOf("/") === -1
    );
  });

  eleventyConfig.addFilter("findByUrl", (collection, url) => {
    if (!collection || !url) return null;
    return collection.find((p) => p.url === url) || null;
  });

  eleventyConfig.addFilter("urlDepth", (url) => {
    if (!url || url === "/") return 0;
    return url.replace(/^\/|\/$/g, "").split("/").length;
  });

  eleventyConfig.addFilter("children", (collection, currentUrl) => {
    if (!collection || !currentUrl) return [];
    return collection.filter(
      (p) =>
        p.url !== currentUrl &&
        p.url.startsWith(currentUrl) &&
        p.url.replace(currentUrl, "").replace(/\/$/, "").indexOf("/") === -1
    );
  });

  // Sections data global
  eleventyConfig.addGlobalData("sections", () =>
    Object.entries(SECTIONS).map(([slug, meta]) => ({
      slug,
      url: `/${slug}/`,
      ...meta,
    }))
  );

  // Collections
  eleventyConfig.addCollection("allContent", (api) =>
    api.getFilteredByGlob("src/content/**/*.md").sort((a, b) => a.url.localeCompare(b.url))
  );

  Object.keys(SECTIONS).forEach((slug) => {
    eleventyConfig.addCollection(slug, (api) =>
      api
        .getFilteredByGlob(`src/content/${slug}/**/*.md`)
        .sort((a, b) => a.url.localeCompare(b.url))
    );
  });

  // HTML minification in production
  if (isProd) {
    eleventyConfig.addTransform("htmlmin", async (content, outputPath) => {
      if (outputPath && outputPath.endsWith(".html")) {
        return htmlmin.minify(content, {
          collapseWhitespace: true,
          removeComments: true,
          minifyCSS: true,
          minifyJS: true,
          useShortDoctype: true,
        });
      }
      return content;
    });
  }

  return {
    dir: {
      input: "src",
      includes: "_includes",
      data: "_data",
      output: "_site",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    templateFormats: ["md", "njk", "html"],
  };
};
