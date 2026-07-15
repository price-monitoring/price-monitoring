const fs = require("fs");

function extractTitle(inputPath) {
  try {
    const text = fs.readFileSync(inputPath, "utf8");
    const m = text.match(/^\s*#\s+(.+?)\s*$/m);
    if (m) {
      return m[1].replace(/[`*_]/g, "").trim();
    }
  } catch (_) {}
  return null;
}

module.exports = {
  layout: "layouts/page.njk",
  tags: ["content"],
  permalink:
    "{{ page.filePathStem | replace('/content/', '/') | replace('/index', '') }}/index.html",
  eleventyComputed: {
    title: (data) => {
      if (data.title) return data.title;
      const t = extractTitle(data.page.inputPath);
      if (t) return t;
      return (data.page.fileSlug || "")
        .replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    },
    pageTitle: (data) => {
      if (data.pageTitle) return data.pageTitle;
      const raw =
        data.title ||
        (data.page.fileSlug || "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      let t = raw.replace(/\s+/g, " ").trim();

      // Generic prefixes like "Technical Guide:" carry no search-ranking weight; keep
      // the descriptive part after the colon instead.
      const GENERIC_PREFIX = /^(technical (guide|reference)|guide|overview|tutorial|reference|how[- ]?to|introduction)\s*:\s*/i;
      if (GENERIC_PREFIX.test(t)) {
        t = t.replace(GENERIC_PREFIX, "");
      } else {
        // Otherwise drop a long descriptive tail after the first colon/dash.
        t = t
          .replace(/\s*:\s*[A-Z][^:]{0,120}$/, "")
          .replace(/\s+[—–-]\s+[A-Z][^—–-]{0,120}$/, "");
      }

      t = t
        .replace(/\s+for E-?commerce Price (Intelligence|Monitoring)$/i, "")
        .replace(/\s+for E-?commerce Pricing( Workflows)?$/i, "")
        .replace(/\s*\bA Production[- ]Ready Implementation Guide\b\.?$/i, "")
        .replace(/\s*\bA Production[- ]Grade Architecture Guide\b\.?$/i, "")
        .replace(/\s*\b[Pp]roduction[- ]Grade Guide to\b/i, "")
        .replace(/\s*\b[Pp]roduction[- ]Grade\b/i, "")
        .replace(/\s+at Scale$/i, "")
        .replace(/\s{2,}/g, " ")
        .trim();

      if (t.length > 60) t = t.slice(0, 57).replace(/\s+\S*$/, "") + "…";
      return t;
    },
    description: (data) => {
      if (data.description) return data.description;
      try {
        const text = fs.readFileSync(data.page.inputPath, "utf8");
        const body = text.replace(/^---[\s\S]*?---/, "");
        const paras = body
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(
            (p) =>
              p &&
              !p.startsWith("#") &&
              !p.startsWith("```") &&
              !p.startsWith("|") &&
              !p.startsWith(">")
          );
        if (!paras.length) return "";
        const first = paras[0]
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/\$([^$]+)\$/g, "$1")
          .replace(/[*_`]/g, "")
          .replace(/\s+/g, " ")
          .trim();
        // Aim for ~155-165 chars (Google's typical SERP cap is ~160).
        const MAX = 160;
        if (first.length <= MAX) return first;
        const cut = first.slice(0, MAX);
        // Prefer sentence boundary, fall back to last word boundary.
        const sentence = cut.match(/^(.*[.!?])\s/);
        if (sentence) return sentence[1].trim();
        const word = cut.match(/^(.*)\s\S*$/);
        return ((word ? word[1] : cut).trim()) + "…";
      } catch (_) {}
      return "";
    },
  },
};
