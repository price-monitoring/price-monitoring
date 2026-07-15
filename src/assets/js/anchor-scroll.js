// Smoothly scroll to in-page anchors, accounting for the sticky header height.
export function initAnchorScroll() {
  function getHeaderOffset() {
    const cssVar = getComputedStyle(document.documentElement)
      .getPropertyValue("--header-height")
      .trim();
    const parsed = parseInt(cssVar, 10);
    return Number.isFinite(parsed) ? parsed + 16 : 84;
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute("href").slice(1);
    if (!id) return;
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    const top = target.getBoundingClientRect().top + window.scrollY - getHeaderOffset();
    window.scrollTo({ top, behavior: "smooth" });
    history.replaceState(null, "", `#${id}`);
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  });

  // Honour direct deep-link with offset
  if (location.hash) {
    const el = document.getElementById(location.hash.slice(1));
    if (el) {
      requestAnimationFrame(() => {
        const top = el.getBoundingClientRect().top + window.scrollY - getHeaderOffset();
        window.scrollTo({ top });
      });
    }
  }
}
