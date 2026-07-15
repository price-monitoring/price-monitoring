// Detect inline ($...$) and display ($$...$$) math, render via KaTeX auto-render
// only if math is present.
export async function initKatex() {
  const article = document.querySelector(".prose__body") || document.body;
  const text = article.textContent || "";
  const hasMath =
    /(\$\$[^$]+\$\$)|(\$[^\s$][^$]*[^\s$]\$)|(\\\([^)]+\\\))|(\\\[[^\]]+\\\])/.test(text);
  if (!hasMath) return;
  try {
    const mod = await import(
      "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.mjs"
    );
    const renderMathInElement = mod.default || mod.renderMathInElement;
    renderMathInElement(article, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "$", right: "$", display: false },
        { left: "\\(", right: "\\)", display: false },
      ],
      throwOnError: false,
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
    });
  } catch (e) {
    console.warn("KaTeX failed to load:", e);
  }
}
