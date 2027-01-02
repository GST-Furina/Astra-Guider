import { readStoredChoice, writeStored } from "../core/store";
import { isEnglish, onLangChange } from "./lang";
import "@fontsource/great-vibes/latin-400.css";
import "./dock.css";

export function initDock(dock: HTMLElement, menu: HTMLElement, closeMenu: () => void) {
  const host = document.createElement("div");
  host.id = "dock-host";
  host.popover = "manual";
  const bubble = document.createElement("button");
  const fold = document.createElement("button");
  bubble.id = "dock-bubble";
  fold.id = "dock-fold";
  bubble.type = fold.type = "button";
  bubble.textContent = "Astra";
  fold.textContent = "−";
  bubble.setAttribute("aria-controls", dock.id);
  host.append(bubble, dock, fold, menu);
  const position = document.querySelector<HTMLSelectElement>("#dock-position")!;
  position.value = readStoredChoice("dock-position", ["auto","left","right"] as const, "auto");
  let view = "";
  function place() {
    host.dataset.position = position.value === "auto"
      ? "center"
      : position.value;
  }
  position.onchange = () => { writeStored("dock-position", position.value); place(); };
  function labels() {
    bubble.ariaLabel = isEnglish() ? "Open Astra Dock" : "展开 Astra Dock";
    fold.ariaLabel = fold.title = isEnglish() ? "Collapse Dock" : "收起 Dock";
  }
  labels();
  onLangChange(labels);
  function expand(open: boolean) {
    if (!open) closeMenu();
    host.toggleAttribute("data-open", open);
    bubble.setAttribute("aria-expanded", String(open));
    bubble.hidden = open;
    bubble.removeAttribute("data-near");
    dock.hidden = fold.hidden = !open;
  }
  // Extend the hover response without intercepting clicks on nearby controls.
  let near = false;
  document.addEventListener("pointermove", e => {
    if (bubble.hidden || e.pointerType !== "mouse" || e.clientY < innerHeight - 90) {
      if (near) { near = false; bubble.removeAttribute("data-near"); }
      return;
    }
    const r = bubble.getBoundingClientRect();
    const next = r.width > 0 && e.clientX >= r.left - 24 && e.clientX <= r.right + 24
      && e.clientY >= r.top - 18;
    if (near !== next) { near = next; bubble.toggleAttribute("data-near", near); }
  }, {passive:true});
  bubble.onclick = e => {
    expand(true);
    if (!e.detail) dock.querySelector("button")?.focus();
  };
  fold.onclick = () => { expand(false); bubble.focus({preventScroll:true}); };
  for (const type of ["click","pointerdown","wheel","keydown"])
    host.addEventListener(type, e => e.stopPropagation());
  document.addEventListener("pointerdown", e => {
    if (!dock.hidden && !host.contains(e.target as Node)) expand(false);
  },true);
  window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.isComposing || dock.hidden || !menu.hidden) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fold.click();
  },true);
  host.addEventListener("click", e => {
    if ((e.target as Element).closest(".ag-slot") && menu.hidden) expand(false);
  });
  return (parent: HTMLElement, key: string) => {
    if (view !== key || host.parentElement !== parent) {
      view = key;
      expand(false);
      place();
      if (host.parentElement !== parent) parent.append(host);
    }
    if (!host.matches(":popover-open")) host.showPopover();
  };
}
