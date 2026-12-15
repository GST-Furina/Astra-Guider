/**
 * 启动占位与局部 Loading（第八步E）。
 *
 * 两件事：
 *  1. bootReady()：首帧画完后把 index.html 里那个纯 CSS 的 #boot 淡出并移除，
 *     同时告诉 Rust 侧可以把窗口显示出来了（窗口是 visible:false 创建的）。
 *  2. showLoading()/hideLoading()：给以后局部加载用的覆盖层。本步不接任何功能，
 *     只把能力和「最短显示时间」的规则做出来。
 *
 * 素材：public/loading/manifest.json 描述默认占位。读不到、坏 JSON、未知 kind 一律回退 CSS 占位。
 */

import { t } from "./lang.ts";

export const LOADING_MIN_DELAY_MS = 150;
export const LOADING_MIN_SHOW_MS = 400;
const BOOT_FADE_MS = 200;

export type LoadingKind = "css" | "svg" | "image" | "video";

export type LoadingEntry = {
  kind: LoadingKind;
  src: string;
  width: number;
  height: number;
  loop: boolean;
  durationMs: number;
  label?: string;
};

const KINDS: readonly LoadingKind[] = ["css", "svg", "image", "video"];

/** 等待不够 150ms 就别闪一下：这个函数决定要不要真的显示。 */
export function shouldReveal(elapsedMs: number): boolean {
  return elapsedMs >= LOADING_MIN_DELAY_MS;
}

/** 已经显示了 shownForMs，还差多少毫秒才允许收起来（至少保持 400ms）。 */
export function remainShowMs(shownForMs: number): number {
  return Math.max(0, LOADING_MIN_SHOW_MS - shownForMs);
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * 解析 manifest。任何一项不合格就返回 null（调用方回退 CSS 占位），不抛错。
 */
export function parseManifest(raw: unknown): LoadingEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const data = raw as Record<string, unknown>;
  const kind = data.kind;
  if (typeof kind !== "string" || !KINDS.includes(kind as LoadingKind)) return null;

  const typed = kind as LoadingKind;
  const src = typeof data.src === "string" ? data.src.trim() : "";
  const width = asNumber(data.width);
  const height = asNumber(data.height);
  const durationMs = asNumber(data.durationMs);
  const loop = data.loop === true;

  // CSS 占位不需要素材
  if (typed === "css") {
    return { kind: typed, src: "", width: 0, height: 0, loop, durationMs };
  }

  // 其余三种都要有可用的素材与尺寸
  if (src.length === 0) return null;
  if (width <= 0 || height <= 0) return null;
  if (loop && durationMs <= 0) return null;

  const label = typeof data.label === "string" && data.label.trim() !== "" ? data.label : undefined;
  return { kind: typed, src, width, height, loop, durationMs, label };
}

let manifestCache: Promise<LoadingEntry | null> | null = null;

/** showLoading 用：整个会话只读一次 manifest（失败也缓存下来，不再重复请求）。 */
function cachedManifest(): Promise<LoadingEntry | null> {
  if (!manifestCache) manifestCache = loadManifest();
  return manifestCache;
}

/** 测试用：清掉 manifest 缓存。 */
export function resetManifestCache(): void {
  manifestCache = null;
}

/** 读 manifest；失败就当它是 css 占位。 */
export async function loadManifest(url = "/loading/manifest.json"): Promise<LoadingEntry | null> {
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) return null;
    const text = await res.text();
    return parseManifest(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/** 首帧画完后调用：#boot 淡出移除，并把窗口显示出来。 */
export function bootReady(): void {
  const boot = document.querySelector<HTMLElement>("#boot");
  if (boot && !boot.dataset.leaving) {
    boot.dataset.leaving = "1";
    boot.classList.add("boot-out");
    window.setTimeout(() => boot.remove(), BOOT_FADE_MS);
  }
  // 启动兜底是「遇到任何错误就先提示」；首帧既然画好了，之前的误报要收回去
  const hint = document.querySelector<HTMLElement>("#boot-fail");
  if (hint) hint.hidden = true;
  void showWindow();
}

/** 告诉 Rust 侧 window.show()（浏览器里没有这个命令，静默跳过）。 */
async function showWindow(): Promise<void> {
  try {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const core = await import("@tauri-apps/api/core");
    await core.invoke("boot_ready");
  } catch {
    // 窗口显示失败不该影响前端
  }
}

type LoaderState = {
  startedAt: number;
  shownAt: number | null;
  revealTimer: number | null;
  hideTimer: number | null;
  node: HTMLElement | null;
};

const loaders = new WeakMap<HTMLElement, LoaderState>();

/** 在 container 里放一个加载覆盖层；等待不足 150ms 的调用不会真的显示。返回收起的函数。 */
export function showLoading(container: HTMLElement, options: { label?: string } = {}): () => void {
  hideLoading(container);
  const state: LoaderState = {
    startedAt: performance.now(),
    shownAt: null,
    revealTimer: null,
    hideTimer: null,
    node: null,
  };
  loaders.set(container, state);

  state.revealTimer = window.setTimeout(() => {
    state.revealTimer = null;
    const node = document.createElement("div");
    node.className = "loading-overlay";
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    node.setAttribute("aria-busy", "true");
    const ring = document.createElement("div");
    ring.className = "loading-ring";
    node.appendChild(ring);
    if (options.label) {
      const text = document.createElement("p");
      text.className = "loading-label";
      text.textContent = options.label;
      node.appendChild(text);
    }
    container.appendChild(node);
    state.node = node;
    state.shownAt = performance.now();
    // 素材目前只影响 showLoading 覆盖层：#boot 始终是纯 CSS 圆环
    void applyManifest(container, state, node, ring, options);
  }, LOADING_MIN_DELAY_MS);

  return () => hideLoading(container);
}

/** 按 manifest 把一个 svg/image 换成 <img>；任何失败都保持原来的 CSS 圆环。 */
async function applyManifest(
  container: HTMLElement,
  state: LoaderState,
  node: HTMLElement,
  ring: HTMLElement,
  options: { label?: string },
): Promise<void> {
  let entry: LoadingEntry | null = null;
  try {
    entry = await cachedManifest();
  } catch {
    entry = null;
  }
  if (!entry || (entry.kind !== "svg" && entry.kind !== "image")) return;
  if (loaders.get(container) !== state || state.node !== node) return;
  if (typeof document === "undefined") return;

  const img = document.createElement("img");
  img.className = "loading-asset";
  img.setAttribute("decoding", "async");
  img.decoding = "async";
  img.width = entry.width;
  img.height = entry.height;
  img.alt = options.label ?? entry.label ?? t({ zh: "载入中", en: "Loading" });
  img.addEventListener("load", () => {
    if (loaders.get(container) !== state || state.node !== node) return;
    if (ring.parentNode === node) node.replaceChild(img, ring);
  });
  img.addEventListener("error", () => {
    // 图片加载失败：什么都不做，CSS 圆环还在
  });
  img.src = entry.src;
}

/** 收起覆盖层；已经显示出来的至少保持 400ms，避免一闪而过。 */
export function hideLoading(container: HTMLElement): void {
  const state = loaders.get(container);
  if (!state) return;
  loaders.delete(container);
  if (state.revealTimer !== null) {
    window.clearTimeout(state.revealTimer);
    state.revealTimer = null;
  }
  if (state.hideTimer !== null) {
    window.clearTimeout(state.hideTimer);
    state.hideTimer = null;
  }
  const node = state.node;
  if (!node || state.shownAt === null) return;
  const wait = remainShowMs(performance.now() - state.shownAt);
  if (wait <= 0) {
    node.remove();
    return;
  }
  state.hideTimer = window.setTimeout(() => node.remove(), wait);
}
