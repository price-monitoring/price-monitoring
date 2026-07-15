const COPY_SVG = `<svg class="copy-btn__icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`;
const CHECK_SVG = `<svg class="copy-btn__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>`;

export function initCopyButtons() {
  const blocks = document.querySelectorAll("pre.codeblock");
  blocks.forEach((pre) => {
    if (pre.querySelector(".copy-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.setAttribute("aria-label", "Copy code to clipboard");
    btn.innerHTML = `${COPY_SVG}<span>Copy</span>`;
    pre.appendChild(btn);

    btn.addEventListener("click", async () => {
      const code = pre.querySelector("code");
      const text = code ? code.innerText : pre.innerText;
      try {
        await navigator.clipboard.writeText(text);
      } catch (e) {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (_) {}
        ta.remove();
      }
      btn.classList.add("is-copied");
      btn.innerHTML = `${CHECK_SVG}<span>Copied</span>`;
      setTimeout(() => {
        btn.classList.remove("is-copied");
        btn.innerHTML = `${COPY_SVG}<span>Copy</span>`;
      }, 1800);
    });
  });
}
