/* 星舰库界面：舰种筛选 + 卡片列表 + 选中详情 + 「使用此舰船」。
   数据全在 data/ships.ts，这里只渲染与交互；当前使用的舰船存本地，切换后通知星图。 */

import { readStored, writeStored } from "../core/store.ts";
import {
  DEFAULT_SHIP_ID,
  SHIP_CLASSES,
  SHIPS,
  classOf,
  className,
  countInClass,
  getShip,
  hasHaloArt,
  shipInClass,
  shipLabel,
  spriteOf,
  type Ship,
  type ShipClassId,
} from "../data/ships.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";

/** 本地存的是舰船 id（不是索引，列表顺序变了也不会串） */
const STORE_KEY = "ship";

type ClassFilter = ShipClassId | "all";

let activeId = DEFAULT_SHIP_ID;
let selectedId = DEFAULT_SHIP_ID;
let filter: ClassFilter = "all";

const listeners: Array<(ship: Ship) => void> = [];

interface Elements {
  classes: HTMLElement;
  cards: HTMLElement;
  empty: HTMLElement;
  detail: HTMLElement;
  count: HTMLElement;
}

let ui: Elements | null = null;

/** 空字段统一显示「待补充」，不编造内容。 */
function pending(): string {
  return t({ zh: "待补充", en: "TBD" });
}

function zhEn(zh: string, en: string): string {
  return isEnglish() ? en : zh;
}

export function getActiveShip(): Ship {
  return getShip(activeId);
}

/** 订阅「当前使用舰船变了」，星图据此换图标。 */
export function onShipChange(callback: (ship: Ship) => void): void {
  listeners.push(callback);
}

function setActive(ship: Ship): void {
  if (ship.id === activeId) return;
  activeId = ship.id;
  writeStored(STORE_KEY, ship.id);
  render();
  for (const callback of listeners) callback(ship);
}

function pick(ship: Ship): void {
  selectedId = ship.id;
  render();
}

/** 一艘舰的舰种标签（可多个），父舰种不重复列出。 */
function tagList(ship: Ship): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "ship-tags";
  for (const id of ship.type) {
    const tag = document.createElement("span");
    tag.className = "tag";
    const entry = classOf(id);
    tag.textContent = className(id, isEnglish());
    if (entry?.provisional) {
      tag.classList.add("dim");
      tag.title = zhEn("舰种来源待确认", "Class source to be confirmed");
      tag.textContent += "*";
    }
    wrap.append(tag);
  }
  return wrap;
}

function renderClasses(): void {
  if (!ui) return;

  const chips: HTMLElement[] = [];
  const makeChip = (id: ClassFilter, label: string, count: number): HTMLElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.dataset.class = id;
    // 筛选状态对读屏要能听出来：点一下重建整排，所以这里每次按当前 filter 写 aria-pressed
    button.setAttribute("aria-pressed", filter === id ? "true" : "false");
    if (filter === id) button.classList.add("on");
    if (count === 0) button.classList.add("empty");
    button.textContent = label;
    const number = document.createElement("span");
    number.className = "chip-n";
    number.textContent = String(count);
    button.append(number);
    button.addEventListener("click", () => {
      filter = id;
      render();
    });
    return button;
  };

  chips.push(makeChip("all", zhEn("全部", "All"), SHIPS.length));

  for (const entry of SHIP_CLASSES) {
    const label = className(entry.id, isEnglish()) + (entry.provisional ? "*" : "");
    const chip = makeChip(entry.id, label, countInClass(entry.id));
    if (entry.parent) chip.classList.add("sub");
    if (entry.provisional) chip.title = zhEn("舰种来源待确认", "Class source to be confirmed");
    chips.push(chip);
  }

  ui.classes.replaceChildren(...chips);
}

function renderCards(): void {
  if (!ui) return;

  const cls = filter;
  const list = cls === "all" ? SHIPS : SHIPS.filter((ship) => shipInClass(ship, cls));
  ui.count.textContent = zhEn(`${list.length} 艘`, `${list.length} ship${list.length === 1 ? "" : "s"}`);

  const cards: HTMLElement[] = [];
  for (const ship of list) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "ship-card";
    card.dataset.id = ship.id;
    if (ship.id === selectedId) card.classList.add("on");
    if (ship.id === activeId) card.classList.add("using");
    card.setAttribute("aria-pressed", ship.id === selectedId ? "true" : "false");

    const art = document.createElement("span");
    art.className = "ship-art";
    const image = document.createElement("img");
    image.src = spriteOf(ship.id, "idle").url;
    image.alt = "";
    image.loading = "lazy";
    image.draggable = false;
    art.append(image);

    const name = document.createElement("span");
    name.className = "ship-name";
    name.textContent = shipLabel(ship);

    const parts: HTMLElement[] = [art, name];

    const spec = [ship.model, ship.version].filter(Boolean).join(" · ");
    if (spec) {
      const version = document.createElement("span");
      version.className = "ship-version";
      version.textContent = spec;
      parts.push(version);
    }

    parts.push(tagList(ship));

    card.append(...parts);

    if (ship.id === activeId) {
      const badge = document.createElement("span");
      badge.className = "ship-badge";
      badge.textContent = zhEn("使用中", "In use");
      card.append(badge);
    }

    card.addEventListener("click", () => pick(ship));
    cards.push(card);
  }

  ui.cards.replaceChildren(...cards);

  if (list.length === 0) {
    const entry = filter === "all" ? null : classOf(filter);
    ui.empty.hidden = false;
    ui.empty.textContent = zhEn(
      `${entry ? entry.zh : ""}暂无素材，先留空位`,
      `No art for ${entry ? entry.en : "this class"} yet`,
    );
  } else {
    ui.empty.hidden = true;
    ui.empty.textContent = "";
  }
}

function field(container: HTMLElement, label: string, value: string, extraClass?: string): void {
  const row = document.createElement("div");
  row.className = "field";
  if (extraClass) row.classList.add(extraClass);

  const key = document.createElement("span");
  key.className = "field-k";
  key.textContent = label;

  const text = document.createElement("span");
  text.className = "field-v";
  text.textContent = value;

  row.append(key, text);
  container.append(row);
}

function renderDetail(): void {
  if (!ui) return;

  const ship = getShip(selectedId);
  const nodes: HTMLElement[] = [];

  const head = document.createElement("div");
  head.className = "detail-head";

  const preview = document.createElement("span");
  preview.className = "detail-art";
  const image = document.createElement("img");
  image.src = spriteOf(ship.id, "idle").url;
  // 详情图不是装饰：它代表这艘舰，alt 用舰名，读屏才知道图里是什么
  image.alt = shipLabel(ship);
  image.draggable = false;
  preview.append(image);

  const title = document.createElement("div");
  title.className = "detail-title";
  const name = document.createElement("strong");
  name.textContent = shipLabel(ship);
  title.append(name, tagList(ship));

  head.append(preview, title);
  nodes.push(head);

  const meta = document.createElement("div");
  meta.className = "fields";
  const idValue = ship.id ? `${zhEn("待分配", "unassigned")} · ${ship.id}` : zhEn("待分配", "unassigned");
  field(meta, zhEn("舰船 ID", "Ship id"), idValue);
  field(meta, zhEn("型号", "Model"), ship.model || pending());
  field(meta, zhEn("版本", "Version"), ship.version || pending());
  field(meta, zhEn("舰种标注", "Class label"), ship.sourceLabel || pending());
  field(meta, zhEn("描述", "Description"), ship.description || pending());
  field(meta, zhEn("订阅", "Subscription"), ship.subscription || pending());
  field(meta, zhEn("价格", "Price"), ship.price || pending());
  field(meta, zhEn("所属组织", "Organization"), ship.org || pending());
  field(
    meta,
    zhEn("光环素材", "Halo art"),
    hasHaloArt(ship.id)
      ? zhEn("有独立的启动态", "Has a separate active state")
      : zhEn("暂无，启动态复用待机图", "None yet, reuses the idle art"),
  );
  nodes.push(meta);

  const actions = document.createElement("div");
  actions.className = "detail-actions";
  const use = document.createElement("button");
  use.type = "button";
  use.className = "pick on";
  if (ship.id === activeId) {
    use.disabled = true;
    use.textContent = zhEn("当前使用中", "In use");
  } else {
    use.textContent = zhEn("使用此舰船", "Use this ship");
    use.addEventListener("click", () => setActive(ship));
  }
  actions.append(use);
  nodes.push(actions);

  ui.detail.replaceChildren(...nodes);
}

function render(): void {
  if (!ui) return;
  renderClasses();
  renderCards();
  renderDetail();
}

export function initShipPicker(): void {
  const classes = document.querySelector<HTMLElement>("#ship-classes");
  const cards = document.querySelector<HTMLElement>("#ship-cards");
  const empty = document.querySelector<HTMLElement>("#ship-empty");
  const detail = document.querySelector<HTMLElement>("#ship-detail");
  const count = document.querySelector<HTMLElement>("#ship-count");
  if (!classes || !cards || !empty || !detail || !count) return;

  ui = { classes, cards, empty, detail, count };

  const stored = readStored(STORE_KEY);
  const known = stored !== null && SHIPS.some((ship) => ship.id === stored);
  activeId = known ? (stored as string) : DEFAULT_SHIP_ID;
  selectedId = activeId;

  // Load the active ship immediately, but build the library only on demand.
  let dirty = true;
  function renderVisible() {
    if (document.querySelector("#fleet.on") && dirty) {
      render();
      dirty = false;
    }
  }
  document.addEventListener("astra:page", renderVisible);
  onLangChange(() => { dirty = true; renderVisible(); });
}
