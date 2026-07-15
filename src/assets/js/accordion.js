// Progressively enhance FAQ regions into accordions.
// Triggers:
//  - Any <h2>/<h3> whose text matches /(faq|frequently asked questions)/i — collect
//    siblings until the next heading at same-or-higher level. Group children into
//    question/answer pairs based on the next subordinate heading or list items.
//  - Existing <details class="faq-item"> blocks (no transformation needed).
export function initAccordions() {
  const article = document.querySelector(".prose__body") || document.body;
  const heads = article.querySelectorAll("h2, h3");
  heads.forEach((h) => {
    if (!/^(faq|frequently asked questions)\b/i.test(h.textContent.trim())) return;
    transformFAQSection(h);
  });

  // Style already-rendered <details> nodes consistently.
  article.querySelectorAll("details:not(.faq-item)").forEach((d) => {
    d.classList.add("faq-item");
    const body = document.createElement("div");
    body.className = "faq-item__body";
    while (d.childNodes.length > 1) {
      const node = d.childNodes[1];
      if (node.tagName === "SUMMARY") break;
      body.appendChild(node);
    }
    if (!d.querySelector(".faq-item__body")) d.appendChild(body);
  });
}

function transformFAQSection(headingEl) {
  const stopLevel = parseInt(headingEl.tagName.slice(1), 10);
  const collected = [];
  let cur = headingEl.nextElementSibling;
  while (cur) {
    const t = cur.tagName;
    if (/^H[1-6]$/.test(t)) {
      const lvl = parseInt(t.slice(1), 10);
      if (lvl <= stopLevel) break;
    }
    collected.push(cur);
    cur = cur.nextElementSibling;
  }
  if (!collected.length) return;

  // Strategy: subheadings (level > stopLevel) act as questions, with following
  // paragraphs until the next subheading as the answer.
  const groups = [];
  let i = 0;
  while (i < collected.length) {
    const el = collected[i];
    if (/^H[1-6]$/.test(el.tagName)) {
      const q = el.textContent.trim();
      const a = [];
      i++;
      while (i < collected.length && !/^H[1-6]$/.test(collected[i].tagName)) {
        a.push(collected[i]);
        i++;
      }
      groups.push({ q, a });
    } else if (el.tagName === "P" && el.querySelector("strong")) {
      // Pattern: "<p><strong>Question?</strong> Answer.</p>"
      const strong = el.querySelector("strong");
      const q = strong.textContent.trim();
      strong.remove();
      const a = [el];
      groups.push({ q, a });
      i++;
    } else {
      // Skip stray elements that aren't part of a Q/A pair.
      i++;
    }
  }

  if (!groups.length) return;

  // Remove originals and inject accordion.
  collected.forEach((c) => c.remove());

  const container = document.createElement("div");
  container.className = "faq";
  groups.forEach(({ q, a }) => {
    const d = document.createElement("details");
    d.className = "faq-item";
    const s = document.createElement("summary");
    s.textContent = q;
    d.appendChild(s);
    const body = document.createElement("div");
    body.className = "faq-item__body";
    a.forEach((node) => body.appendChild(node));
    d.appendChild(body);
    container.appendChild(d);
  });
  headingEl.insertAdjacentElement("afterend", container);
}
