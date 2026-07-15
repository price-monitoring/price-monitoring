// Make rendered task lists interactive and persist per-page.
const STORAGE_KEY = `pm:tasks:${location.pathname}`;

function readState() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); }
  catch (e) { return {}; }
}

function writeState(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) {}
}

export function initTaskLists() {
  const items = document.querySelectorAll("li.task-list-item");
  if (!items.length) return;

  // markdown-it-task-lists renders checkboxes as `disabled`. Remove that.
  const state = readState();

  items.forEach((li, idx) => {
    const cb = li.querySelector('input[type="checkbox"]');
    if (!cb) return;
    cb.disabled = false;
    cb.removeAttribute("disabled");
    const key = `t${idx}`;
    if (state[key] === true) {
      cb.checked = true;
      li.classList.add("is-checked");
    } else if (cb.checked) {
      li.classList.add("is-checked");
    }
    cb.addEventListener("change", () => {
      li.classList.toggle("is-checked", cb.checked);
      const s = readState();
      s[key] = cb.checked;
      writeState(s);
    });
  });
}
