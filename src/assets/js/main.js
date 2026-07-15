import { initNav } from "./nav.js";
import { initCopyButtons } from "./copy-code.js";
import { initAccordions } from "./accordion.js";
import { initTaskLists } from "./tasklists.js";
import { initMermaid } from "./mermaid-init.js";
import { initKatex } from "./katex-init.js";
import { initTableWrap } from "./table-wrap.js";
import { initAnchorScroll } from "./anchor-scroll.js";

function ready(fn) {
  if (document.readyState !== "loading") fn();
  else document.addEventListener("DOMContentLoaded", fn);
}

ready(() => {
  initNav();
  initTableWrap();
  initCopyButtons();
  initAccordions();
  initTaskLists();
  initAnchorScroll();
  initKatex();
  initMermaid();
});

// PWA service worker — skip in localhost dev
if ("serviceWorker" in navigator) {
  const host = location.hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }
}
