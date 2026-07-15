/**
 * assets.js — content-hash first-party CSS/JS for cache-busting.
 *
 * Each first-party asset referenced from templates gets a 10-char sha1 slice
 * of its CONTENT (parent + any @import partials inlined). Templates append
 * `?v={{ assets.<key> }}` so a new deploy yields a new URL and users never see
 * stale styling behind the service-worker cache.
 *
 * CommonJS export (package.json has no "type":"module").
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ASSETS_DIR = path.join(__dirname, "..", "assets");

// key -> source file (relative to src/assets)
const FILES = {
  tokensCss: "css/tokens.css",
  baseCss: "css/base.css",
  componentsCss: "css/components.css",
  syntaxCss: "css/syntax.css",
  mainJs: "js/main.js",
};

const IMPORT_RE = /@import\s+(?:url\()?["']?([^"')]+)["']?\)?\s*;/g;

function readWithImports(absPath, seen) {
  if (seen.has(absPath)) return "";
  seen.add(absPath);
  let content;
  try {
    content = fs.readFileSync(absPath, "utf8");
  } catch (e) {
    return "";
  }
  // Inline any @import partials so a partial change bumps the parent hash.
  return content.replace(IMPORT_RE, (match, ref) => {
    if (/^https?:\/\//i.test(ref) || ref.startsWith("//")) return match; // remote — leave
    const importAbs = path.resolve(path.dirname(absPath), ref);
    return readWithImports(importAbs, seen);
  });
}

function hashFile(rel) {
  const abs = path.join(ASSETS_DIR, rel);
  const combined = readWithImports(abs, new Set());
  return crypto.createHash("sha1").update(combined).digest("hex").slice(0, 10);
}

const out = {};
for (const [key, rel] of Object.entries(FILES)) {
  out[key] = hashFile(rel);
}

module.exports = out;
