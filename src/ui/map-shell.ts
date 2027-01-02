import { readStoredChoice, writeStored } from "../core/store";
import "./map-shell.css";
import "./atlas.css";
import { backPage } from "./nav";
import { initHome } from "./home";
import { isEnglish, onLangChange } from "./lang";

export function initMapShell() {
  const el = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const body = document.body;
  const home = () => el("main").dataset.page === "home";
  const railOpen = () => !el("#rail").classList.contains("shut");
  const reading = () => !!document.querySelector("#harbor[open], #ops14[open], #orbit-folder[open], #solar-view[open]") || !!document.querySelector(
    "#traffic-board:not([hidden]), #dock-host[data-open], .map-card:not([hidden]), .map-menu:not([hidden]), #orders-pop:not([hidden]), #atlas-results:not([hidden])"
  );
  const preference = el("#idle-map") as HTMLSelectElement;
  preference.value = readStoredChoice("idle-map", ["sky", "stars", "off"] as const, "sky");
  body.dataset.idleMap = preference.value;
  preference.onchange = () => {
    body.dataset.idleMap = preference.value;
    writeStored("idle-map", preference.value);
  };
  let timer = 0;
  let locked = false;
  let pressed = false;

  function idle(): void {
    if (!home() || locked || preference.value === "off") return;
    if (pressed || reading() || railOpen() || document.querySelector(
      "#route-search:focus, #nav:not(.mini), button:focus-visible, #quick:hover, #map-tools:hover, #liquid-dock:hover, #dock-menu:not([hidden]), .home-top:hover, #orbit-folder[open], #solar-view[open], #nav:hover, #rail:hover"
    )) {
      timer = window.setTimeout(idle, 1000);
      return;
    }
    body.classList.add("quiet");
  }
  function wake(): void {
    if (locked) return;
    body.classList.remove("quiet");
    clearTimeout(timer);
    if (home()) timer = window.setTimeout(idle, 4000);
  }
  function lock(value: boolean): void {
    locked = value;
    body.classList.toggle("locked", locked);
    for (const node of document.querySelectorAll("#nav, #rail, #home")) node.toggleAttribute("inert", locked || node.classList.contains("ag-retiring"));
    if (locked) {
      clearTimeout(timer);
      body.classList.add("quiet");
    } else wake();
  }
  const titles = [

    ["[data-action=wallet-open]", "钱包", "Wallet"],
    ["#profile-link", "我的", "Profile"],
    ["#brand", "回到全图", "Overview"],
    ["#plan-link", "模拟规划", "Plan simulation"],
    ["#overview", "回到全图", "Overview"],
    ["#ops-open", "航务中心", "Operations"],
    ["#my-ship", "返回星舰", "My ship"],
    ["#sim-ship", "模拟星舰", "Simulation ship"],
    ["#home-port", "返回母港", "Home port"],
    ["#restore-view", "回归上次视图", "Last view"],
    ["#immerse", "锁定沉浸 · Esc 退出", "Immersive · Esc to exit"],
  ];
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-action]")) {
    button.onclick = () => el("#" + button.dataset.action).click();
  }
  el("#brand").onclick = () => el("#fit").click();
  function labels(): void {
    for (const [selector, zh, en] of titles) {
      const button = el(selector);
      button.title = isEnglish() ? en : zh;
      button.setAttribute("aria-label", button.title);
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>("#nav button")) {
      const text = b.querySelector("span")!.textContent!;
      b.title = b.id === "fold" && el("#nav").classList.contains("mini")
        ? (isEnglish() ? "Expand" : "展开") : text;
      b.setAttribute("aria-label", b.title);
    }

  }
  const panel = el("#route-panel");
  const scroller = el("#route-panel .panel-body");
  function scrollHint(): void {
    panel.classList.toggle("more-below", scroller.scrollHeight > scroller.clientHeight + scroller.scrollTop + 2);
  }
  new ResizeObserver(scrollHint).observe(scroller);
  new MutationObserver(scrollHint).observe(scroller, { childList: true, subtree: true });
  scroller.addEventListener("scroll", scrollHint);
  labels();
  onLangChange(labels);
  el("#fold").addEventListener("click", labels);
  el("#plan-link").onclick = () => {
    if (el("#route-panel").classList.contains("folded")) el("#panel-toggle").click();
    el('[data-p="route"]').click();
  };
  el("#profile-link").onclick = () => el('[data-p="me"]').click();
  el("#overview").onclick = () => el("#fit").click();
  el("#immerse").onclick = () => { if (!reading() && !railOpen()) lock(true); };

  document.addEventListener("astra:page", () => {
    if (railOpen()) el("#more").click();
    lock(false);
  });
  document.addEventListener("pointerdown", () => { pressed = true; wake(); }, true);
  for (const type of ["pointerup", "pointercancel", "blur"]) {
    window.addEventListener(type, () => { pressed = false; wake(); });
  }
  for (const type of ["pointermove", "wheel", "focusin"]) {
    document.addEventListener(type, wake, { passive: true });
  }
  document.addEventListener("keydown", e => {
    if ((e.target as Element)?.closest?.("#global-island") || document.querySelector("dialog[open]")) return;
    if (e.isComposing || e.keyCode === 229) {
      if (e.key === "Escape" || e.key === "Enter") e.stopPropagation();
      return;
    }
    const key = e.key.toLowerCase();
    if (locked) {
      if (key === "escape" || (key === "i" && !e.repeat)) lock(false);
      e.stopPropagation();
      return;
    }
    wake();
    if (!home() && el("main").dataset.page !== "route") {
      if (key !== "escape" || e.repeat || !el("#atlas-results").hidden || !el("#orders-pop").hidden) return;
      const back = document.querySelector<HTMLButtonElement>("main section.on .back:not([hidden])");
      if (back) back.click();
      else if (railOpen()) el("#more").click();
      else backPage();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!el("#atlas-results").hidden) return;
    if (key === "escape" && !el("#orders-pop").hidden) {
      el("#orders-open").click();
      e.stopPropagation();
      return;
    }
    if (key !== "escape" && (e.target as Element)?.matches?.("input,textarea,select,[contenteditable]")) return;
    if (key === "escape") {
      // Let a focused, expanded map legend handle Escape before leaving the route.
      if ((e.target as Element)?.closest?.("#map-legend:has([aria-expanded=true])")) return;
      if (e.repeat || body.classList.contains("route-sky")) return;
      if (railOpen()) el("#more").click();
      else if (home() && !el("#traffic-board").hidden && !document.querySelector(".map-card:not([hidden]),.map-menu:not([hidden])")) el("#traffic-off").click();
      else if (reading()) return;
      else if (!el("#nav").classList.contains("mini")) el("#fold").click();
      else if (!home()) backPage();
      else return;
      e.stopPropagation();
    } else if (home() && key === "i" && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      el("#immerse").click();
    }
  }, true);
  document.addEventListener("astra:unlock", () => lock(false));
  wake();
  return initHome();
}
