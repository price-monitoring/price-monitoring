export async function initMermaid() {
  const blocks = document.querySelectorAll(".mermaid");
  if (!blocks.length) return;
  try {
    const { default: mermaid } = await import(
      "https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.esm.min.mjs"
    );
    mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      themeVariables: {
        background: "#ffffff",
        primaryColor: "#eef0ff",
        primaryTextColor: "#1f2240",
        primaryBorderColor: "#6366f1",
        lineColor: "#5b59b8",
        secondaryColor: "#e2f5f6",
        tertiaryColor: "#fdf1de",
        fontFamily:
          'Inter, "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
        fontSize: "14px",
      },
      flowchart: { curve: "basis", htmlLabels: true },
      sequence: { actorMargin: 50 },
    });
    await mermaid.run({ nodes: Array.from(blocks) });
  } catch (e) {
    console.warn("Mermaid failed to load:", e);
  }
}
