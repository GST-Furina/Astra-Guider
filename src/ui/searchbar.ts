import { navigateFromIsland } from "./island-actions.ts";
import { byId, canPlan, context, fact, name, publicSummary, searchAtlas, type AtlasObject } from "../core/atlas-search.ts";
import { loadAccount } from "../core/account.ts";
import { readStored, writeStored } from "../core/store.ts";
import { isEnglish, onLangChange } from "./lang.ts";
import { focusSearchObject, planFromSearch } from "./route.ts";
import "./searchbar.css";
import { matches, runAction, label } from "./home-actions";

const l = (zh: string, en: string) => isEnglish() ? en : zh;
const storageKey = () => "favorites:" + (loadAccount().accountNo || "guest");
function favorites(): AtlasObject[] {
  try {
    const ids = JSON.parse(readStored(storageKey()) ?? "[]");
    if (Array.isArray(ids)) return Array.from(new Set(ids)).flatMap(id => byId.get(id) ?? []);
  } catch { /* Ignore malformed local favorites. */ }
  return [];
}
function text(tag: string, value: string) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}
function button(label: string, action: () => void, css = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.className = css;
  b.onclick = action;
  return b;
}

export function initSearchBar(): void {
  const input = document.querySelector<HTMLInputElement>("#route-search")!;
  const shell = input.closest<HTMLElement>(".home-top")!;
  const pane = document.getElementById("atlas-results")!;
  const dismiss = document.getElementById("atlas-close")!;
  let active = 0;
  let rows: AtlasObject[] = [];
  let selected: AtlasObject | undefined;
  let sharing = false;
  let savedOnly = false;
  let composing = false;
  let priorQuery = "";
  input.setAttribute("aria-controls", pane.id);
  input.setAttribute("aria-expanded", "false");
  function open() {
    document.dispatchEvent(new Event("astra:island-open"));
    shell.classList.add("expanded");
    dismiss.hidden = pane.hidden = false;
    input.setAttribute("aria-expanded", "true");
    pane.replaceChildren();
    pane.scrollTop = 0;
  }
  function close() {
    if (pane.hidden) return;
    shell.classList.remove("expanded");
    dismiss.hidden = pane.hidden = true;
    input.setAttribute("aria-expanded", "false");
    pane.replaceChildren();
    input.blur();
    input.value = priorQuery = "";
    selected = undefined;
    sharing = savedOnly = false;
    focusSearchObject(null);
  }
  function plan(o: AtlasObject, origin = false, replace = false) {
    if (!canPlan(o)) return;
    navigateFromIsland(() => applyPlan(o, origin, replace));
  }
  function applyPlan(o: AtlasObject, origin: boolean, replace: boolean) {
    const state = planFromSearch(o.starId, o.role === "body" ? o.id : "", origin, replace);
    if (state === "ok") {
      close();
      document.getElementById("plan-link")!.click();
      document.querySelector("#route-panel .panel-body")!.scrollTop = 0;
      document.getElementById("panel-toggle")!.focus({ preventScroll: true });
      return;
    }
    if (pane.hidden) detail(o, false);
    pane.querySelector(".route-notice")?.remove();
    const note = document.createElement("div");
    note.className = "route-notice";
    note.setAttribute("role", "status");
    if (state === "confirm") {
      note.append(text("span", l("替换当前模拟计划并清除指定虫洞？", "Replace simulation and clear selected gates?")),
        button(l("替换", "Replace"), () => plan(o, origin, true)), button(l("保留", "Keep"), () => note.remove()));
    } else {
      note.append(text("span", state === "busy"
        ? l("当前已有订单或航行，保留原计划。请先处理当前航程。", "Active order or voyage. Finish it before replanning.")
        : state === "same" ? l("起终点相同，请在模拟规划中选择另一颗起点恒星。", "Same star. Choose a different simulation origin.")
        : l("暂时无法规划", "Route unavailable")));
    }
    pane.prepend(note);
    pane.scrollTop = 0;
  }
  function detail(o: AtlasObject, locate = true) {
    if (!selected) priorQuery = input.value;
    open();
    selected = o;
    input.value = name(o, isEnglish());
    if (locate) focusSearchObject(o.starId);
    const title = text("h2", name(o, isEnglish()));
    title.append(text("small", name(o, !isEnglish())));
    const actions = document.createElement("div");
    actions.className = "atlas-actions";
    if (!sharing) title.prepend(button("‹", () => {
      input.value = priorQuery;
      list();
      input.focus();
    }, "atlas-back"));
    pane.append(title, text("p", context(o, isEnglish())));
    if (sharing) {
      const summary = publicSummary(o, isEnglish());
      const preview = text("p", summary);
      preview.className = "atlas-copy";
      pane.append(text("small", l("分享预览 · 仅包含公开信息", "Share preview · Public details only")), preview);
      actions.append(button(l("返回", "Back"), () => { sharing = false; detail(o, false); }),
        button(l("复制信息", "Copy details"), async () => {
          try {
            await navigator.clipboard.writeText(summary);
            preview.textContent = l("已复制", "Copied");
          } catch {
            const range = document.createRange();
            range.selectNodeContents(preview);
            window.getSelection()?.removeAllRanges();
            window.getSelection()?.addRange(range);
            preview.before(text("small", l("按 Ctrl+C 复制", "Press Ctrl+C to copy")));
          }
        }));
    } else {
      pane.append(text("p", fact(o, isEnglish())));
      const host = byId.get(o.starId)!;
      const meta = text("small", (o.role === "star" ? "" : l("星图定位至 ", "Map centered on ") + name(host, isEnglish()) + " · ") + "astra:" + o.id);
      pane.append(meta);
      if (o.source?.startsWith("https://")) {
        const source = document.createElement("details");
        source.append(text("summary", l("资料来源", "Source")), text("small", o.source));
        pane.append(source);
      }
      const favorite = favorites().includes(o);
      const save = button(favorite ? l("★ 已收藏", "★ Saved") : l("☆ 收藏", "☆ Save"), () => {
        const ids = new Set(favorites().map(item => item.id));
        if (favorite) ids.delete(o.id); else ids.add(o.id);
        writeStored(storageKey(), JSON.stringify([...ids]));
        detail(o, false);
        pane.querySelector<HTMLButtonElement>(".save-object")?.focus();
        if (favorites().includes(o) === favorite) pane.append(text("p", l("收藏未能保存", "Could not save favorites")));
      }, "save-object");
      save.setAttribute("aria-pressed", String(favorite));
      actions.append(save, button(l("分享预览", "Share preview"), () => { sharing = true; detail(o, false); }));
      if (o.starId === "sun" && (o.role === "star" || o.role === "body") && !o.fictional) {
        actions.append(button(l("太阳系近景", "Solar System"), () => {
          navigateFromIsland(() => {
            close();
            document.dispatchEvent(new CustomEvent("astra:chart", { detail: o.id }));
          });
        }));
      }
      if (o.role === "star") actions.append(button(l("设为模拟起点", "Simulation origin"), () => plan(o, true)));
      if (o.role === "port" || (o.role === "body" && o.starId === "sun")) {
        actions.append(button(l("正式规划", "Official route"), () => {
          navigateFromIsland(() => {
            close();
            document.dispatchEvent(new CustomEvent("astra:solar", { detail: o.id }));
          });
        }));
      }
      if (canPlan(o)) actions.append(button(l("模拟规划", "Plan simulation"), () => plan(o), "atlas-plan"));
    }
    pane.append(actions);
    const back = pane.querySelector(".atlas-back");
    back?.setAttribute("aria-label", l("返回列表", "Back to results"));
  }
  function highlight() {
    const items = pane.querySelectorAll<HTMLElement>(".atlas-row");
    items.forEach((item, i) => item.classList.toggle("current", i === active));
    items[active]?.scrollIntoView({ block: "nearest" });
  }
  function list() {
    if (selected) focusSearchObject(null);
    selected = undefined;
    sharing = false;
    open();
    const q = input.value.trim();
    const saved = favorites();
    rows = q ? searchAtlas(q) : savedOnly ? saved : Array.from(new Set([...saved.slice(0, 3),
      ...["home", "jupiter", "europa", "sirius"].map(id => byId.get(id)!)]));
    active = 0;
    const actions = savedOnly && !q ? [] : matches(q);
    const head = document.createElement("div");
    head.className = "atlas-heading";
    head.setAttribute("role", "status");
    head.append(text("small", q ? l("搜索结果", "Results") + " · " + (rows.length+actions.length) + (rows.length+actions.length > 3 ? l("　↓ 滚动查看更多", "　↓ Scroll for more") : "") :
      savedOnly ? l("我的收藏", "Favorites") : l("快速访问", "Quick access")),
      button(savedOnly && !q ? l("快速访问", "Quick access") : l("★ 收藏", "★ Saved") + " · " + saved.length, () => {
        savedOnly = !!q || !savedOnly;
        input.value = "";
        list();
        input.focus();
      }));
    pane.append(head);
    if (!rows.length && !actions.length) pane.append(text("p", q ? l("没有匹配对象，试试英文名称或对象编号。", "No matches. Try another name or object ID.")
      : l("还没有收藏，打开对象卡片即可收藏。", "Open an object to save it here.")));
    rows.forEach((o, i) => {
      const row = document.createElement("div");
      row.className = "atlas-row" + (i === 0 ? " current" : "");
      row.dataset.object = o.id;
      const inspect = button("", () => detail(o), "inspect-object");
      inspect.append(text("strong", name(o, isEnglish())), text("small", name(o, !isEnglish()) + " · " + context(o, isEnglish())));
      row.append(inspect);
      if (canPlan(o)) {
        const route = button(l("路线", "Route"), () => plan(o), "atlas-plan");
        route.setAttribute("aria-label", name(o, isEnglish()) + " · " + l("模拟路线", "Simulation route"));
        row.append(route);
      }
      pane.append(row);
    });
    const links = document.createDocumentFragment();
    for (const a of actions) {
      const row = document.createElement("div");
      row.className = "atlas-row home-command";
      row.dataset.command = a.id;
      const launch = button("", () => {
        const run = () => { close(); runAction(a.id); };
        if (["orders","saved","lang","settings"].includes(a.id)||a.id.startsWith("pref-")) run();
        else navigateFromIsland(run);
      }, "inspect-object");
      const group="group" in a?(a.group==="system"?l("设置","Settings"):l("导航设置","Navigation"))+" · ":"";
      launch.append(text("strong", label(a.zh,a.en)), text("small",group+label(a.en,a.zh)));
      row.append(launch);
      links.append(row);
    }
    if((!q && !savedOnly && !saved.length)||q&&actions.length&&
      (actions[0].id.startsWith("pref-")||actions[0].zh===q||actions[0].en.toLowerCase()===q.toLowerCase()&&q.toLowerCase()!=="home"))head.after(links);
    else pane.append(links);
    highlight();
  }
  document.addEventListener("astra:favorites",()=>{
    input.focus();input.value="";savedOnly=true;list();
  });
  function refresh() {
    input.placeholder = document.activeElement === input
      ? l("搜索天体、功能或设置", "Search stars, tools or settings")
      : l("按 Tab 键入搜索", "Press Tab to search");
    input.setAttribute("aria-label", input.placeholder);
    dismiss.setAttribute("aria-label", l("关闭搜索", "Close search"));
    if (!pane.hidden) selected ? detail(selected, false) : list();
  }
  refresh();
  onLangChange(refresh);
  dismiss.onclick = close;
  input.onfocus = () => { refresh(); if (pane.hidden) list(); };
  input.onblur = () => { input.placeholder = l("按 Tab 键入搜索", "Press Tab to search"); };
  input.onclick = () => { if (selected) { input.select(); list(); } };
  input.addEventListener("compositionstart", () => { composing = true; });
  input.addEventListener("compositionend", () => { composing = false; list(); });
  input.oninput = () => { if (!composing) { savedOnly = false; list(); } };
  input.onkeydown = e => {
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (selected) list();
      const total = pane.querySelectorAll(".atlas-row").length;
      if (total) active = (active + (e.key === "ArrowDown" ? 1 : -1) + total) % total;
      highlight();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (pane.hidden && input.value.trim()) list();
      if (!selected) pane.querySelectorAll<HTMLButtonElement>(".atlas-row .inspect-object")[active]?.click();
    }
  };
  document.addEventListener("keydown", e => {
    if (pane.hidden || composing || e.isComposing || e.keyCode === 229 || e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (sharing && selected) { sharing = false; detail(selected, false); }
    else close();
  }, true);
  document.addEventListener("pointerdown", e => { if (!shell.contains(e.target as Node) && !(e.target as Element).closest("#island-leave")) close(); }, true);
  document.addEventListener("astra:page", close);
  document.addEventListener("astra:inspect", e => {
    const item = byId.get((e as CustomEvent<string>).detail);
    if (item) detail(item);
  });
}
