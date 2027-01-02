import { motion } from "./home-motion";
import { initFlightStrip } from "./flight-strip";
import { isEnglish, onLangChange } from "./lang";
import "./island.css";
import { initSurface } from "./surface";

const byId = (id: string) => document.getElementById(id)!;
const label = (zh: string, en: string) => isEnglish() ? en : zh;

export function initIsland(syncDock: (host: HTMLElement, key: string) => void) {
  const root = document.createElement("div");
  root.id = "global-island";
  root.popover = "manual";
  const shell = document.querySelector<HTMLElement>(".home-top")!;
  const input = byId("route-search");
  const orders = byId("orders-pop");
  const search = byId("atlas-results");
  const toggle = document.createElement("button");
  const context = document.createElement("button");
  toggle.id = "island-toggle";
  toggle.type = context.type = "button";
  toggle.setAttribute("aria-controls","island-brand route-search orders-open");
  toggle.innerHTML = `<span class="island-mark" aria-hidden="true">
    <img src="/atlas/island.svg" alt=""><img src="/atlas/island-open.svg" alt="">
    <span class="island-glint"></span>
  </span><i></i>`;
  const glint = toggle.querySelector(".island-glint")!;
  let sweep: Animation | undefined;
  context.id = "island-context";
  context.hidden = true;
  byId("searchbar").prepend(toggle,context);
  const prompt = document.createElement("div");
  prompt.id = "island-leave";
  prompt.hidden = true;
  prompt.setAttribute("role","alert");
  const note = document.createElement("span");
  const stay = document.createElement("button");
  const leave = document.createElement("button");
  stay.id = "island-stay";
  leave.id = "island-continue";
  stay.type = leave.type = "button";
  prompt.append(note,stay,leave);
  root.append(shell,orders,prompt);

  const modals: HTMLDialogElement[] = [];
  const preferences = new Map<string,boolean>();
  let scope = "";
  let action: (() => void) | undefined;
  let focusBefore: HTMLElement | null = null;
  const labels = () => {
    const expand = root.hasAttribute("data-compact");
    toggle.ariaExpanded = String(!expand);
    toggle.title = expand ? label("展开灵动岛","Expand island") : label("收起灵动岛","Collapse island");
    toggle.ariaLabel = toggle.title;
    note.textContent = label("离开当前窗口？航行可能暂停，未保存的编辑会丢失。","Leave this view? Travel may pause and unsaved edits will be lost.");
    stay.textContent = label("留在这里","Stay");
    leave.textContent = label("切换","Switch");
  };
  function cancel() {
    action = undefined;
    prompt.hidden = true;
    shell.inert = orders.inert = false;
  }
  function dismiss() {
    cancel();
    if (!search.hidden) byId("atlas-close").click();
    if (!orders.hidden) byId("orders-open").click();
  }
  function setCompact(value: boolean) {
    if (value) dismiss();
    root.toggleAttribute("data-compact",value);
    labels();
  }
  const surface=initSurface(root,setCompact);
  toggle.onclick = () => {
    const next = !root.hasAttribute("data-compact");
    preferences.set(scope,next);
    setCompact(next);
    sweep?.cancel();
    if (!motion.reduce && motion.shine) {
      sweep = glint.animate([
        {backgroundPosition:"100% 50%",opacity:0},
        {offset:.25,opacity:motion.shine},
        {offset:.75,opacity:motion.shine},
        {backgroundPosition:"0% 50%",opacity:0}
      ],{duration:140,easing:"ease-out"});
    }
  };
  stay.onclick = () => {
    cancel();
    (focusBefore?.isConnected ? focusBefore : toggle).focus({preventScroll:true});
  };
  document.addEventListener("astra:island-leave", e => {
    action = (e as CustomEvent<() => void>).detail;
    focusBefore = document.activeElement as HTMLElement;
    shell.inert = orders.inert = true;
    prompt.hidden = false;
    stay.focus({preventScroll:true});
  });
  leave.onclick = async () => {
    const run = action;
    cancel();
    if (!run) return;
    for (const dialog of [...modals].reverse()) {
      if (!dialog.open) continue;
      // Respect native cancel handlers, including a pending navigation action.
      if (dialog.id === "ops14") dialog.querySelector<HTMLButtonElement>('[data-op="close"]')?.click();
      else dialog.requestClose();
      if (dialog.open) return;
      await new Promise<void>(resolve => dialog.addEventListener("close", () => resolve(), {once:true}));
    }
    if (!document.querySelector("dialog[open]")) run();
  };

  let tabOrigin: HTMLElement | null = null;
  function keydown(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && prompt.hidden) {
      const target = e.target as HTMLElement;
      if (target !== input && target.closest?.("input,textarea,select,[contenteditable],a:focus-visible,[role=dialog]")) return;
      if (target !== input && target.closest?.("form, #atlas-results, #orders-pop, #dock-host[data-open]")) return;
      if (!e.repeat) {
        if (target === input) {
          dismiss();
          input.blur();
          setCompact(true);
          if (tabOrigin?.isConnected) tabOrigin.focus({preventScroll:true});
          tabOrigin = null;
        } else {
          tabOrigin = document.activeElement as HTMLElement;
          document.dispatchEvent(new Event("astra:unlock"));
          dismiss();
          setCompact(false);
          input.focus({preventScroll:true});
        }
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      if (prompt.hidden) {
        if(document.body.matches(".locked,.route-sky"))document.dispatchEvent(new Event("astra:unlock"));
        dismiss();
        setCompact(false);
        input.focus({preventScroll:true});
      }
    } else if (e.key === "Escape") {
      if (!prompt.hidden) stay.click();
      else if (!orders.hidden) dismiss();
      else if (!search.hidden) return; // Search handles back from a share preview.
      else if (!root.hasAttribute("data-compact") && root.contains(document.activeElement)) toggle.click();
      else return;
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  window.addEventListener("keydown",keydown,true);
  document.addEventListener("astra:island-open", () => {
    setCompact(false);
    if (!orders.hidden) byId("orders-open").click();
  });
  document.addEventListener("astra:favorites", () => setCompact(false),true);
  document.addEventListener("pointerdown", e => {
    if (!root.contains(e.target as Node)) dismiss();
  },true);
  // Keep the surrounding dialog's delegated form, drag and wheel handlers out.
  for (const type of ["click","input","change","wheel","pointerdown","keydown"])
    root.addEventListener(type, e => e.stopPropagation());
  onLangChange(labels);

  // The same-origin chart and course each already have a central status
  // control. Preserve its live text and click action inside the compact island.
  let frame: HTMLIFrameElement | null = null;
  let controller = new AbortController();
  let status: MutationObserver | undefined;
  function bindFrame(next: HTMLIFrameElement | null) {
    if (frame === next) return;
    controller.abort();
    status?.disconnect();
    controller = new AbortController();
    const {signal} = controller;
    context.hidden = true;
    context.onclick = null;
    surface.setFrame(null);
    frame = next;
    if (!next) return;
    function connect() {
      const doc = next?.contentDocument;
      const original = doc?.querySelector<HTMLElement>("#island,#crumb");
      if (!doc || !original) return;
      surface.setFrame(doc);
      original.style.visibility = "hidden";
      const course = original.id === "island";
      const update = () => {
        const main = doc.getElementById(course ? "status" : "area")?.textContent;
        const area = course ? doc.getElementById("sector")?.textContent : doc.body.dataset.system || label("太阳系","Solar System");
        context.title = [main,area].filter(Boolean).join(" · ");
        context.textContent = main || area || "";
        if (main && area) {
          const sector = document.createElement("span");
          sector.textContent = " · " + area;
          context.append(sector);
        }
        context.hidden = doc.body.classList.contains("immersive");
        surface.syncPure();
      };
      context.onclick = () => {
        next?.focus({preventScroll:true});
        (course ? original : doc.getElementById(doc.body.dataset.system?"home":"epoch-picker"))?.click();
      };
      status?.disconnect();
      status = new MutationObserver(update);
      status.observe(original,{childList:true,subtree:true,characterData:true});
      status.observe(doc.body,{attributes:true,attributeFilter:["class"]});
      doc.defaultView?.addEventListener("keydown",keydown,{capture:true,signal});
      doc.addEventListener("pointerdown",dismiss,{capture:true,signal});
      if(course)doc.addEventListener("click",event=>{
        if(event.isTrusted&&window.innerWidth<=980&&!root.hasAttribute("data-compact"))setCompact(true);
      },{signal});
      update();
    }
    next.addEventListener("load",connect,{signal});
    if (next.contentDocument?.readyState === "complete") connect();
  }

  // showModal makes siblings inert. Host the single popover inside the top
  // dialog, including after a dialog replaces its own contents during render.
  const content = new MutationObserver(sync);
  function sync() {
    // Navigation can run synchronously between close() and its observer.
    while (modals.length && !modals[modals.length - 1].open) modals.pop();
    const dialog = modals[modals.length - 1];
    const host = dialog ?? document.body;
    const page = document.querySelector("main")?.dataset.page ?? "home";
    const key = dialog ? dialog.id || dialog.className : page;
    if (key !== scope) {
      tabOrigin = null;
      dismiss();
      scope = key;
      root.dataset.view = key;
      setCompact(preferences.get(key) ?? key !== "home");
    }
    bindFrame(dialog?.querySelector("iframe") ?? null);
    if (root.parentElement !== host) {
      content.disconnect();
      host.append(root);
      if (dialog) content.observe(dialog,{childList:true});
    }
    syncDock(host,key);
    if (!root.matches(":popover-open")) root.showPopover();
    surface.syncPure();
  }
  new MutationObserver(records => {
    for (const {target} of records) {
      if (!(target instanceof HTMLDialogElement)) continue;
      const index = modals.indexOf(target);
      if (index !== -1) modals.splice(index,1);
      if (target.open && target.isConnected) modals.push(target);
    }
    for (const modal of [...modals]) if (!modal.isConnected) modals.splice(modals.indexOf(modal),1);
    sync();
  }).observe(document.body,{subtree:true,attributes:true,attributeFilter:["open"]});
  document.addEventListener("astra:page",sync);
  initFlightStrip(root,()=>setCompact(true));
  document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach(d => modals.push(d));
  sync();
}
