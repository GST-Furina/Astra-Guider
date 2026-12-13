/**
 * 启动打点。默认关闭，正式构建里一行日志都不输出。
 *
 * 打开方式（二选一）：
 *   - localStorage.setItem("astra:perf", "1") 后刷新
 *   - 地址栏加 ?perf=1
 *
 * 记的东西：各 init 的耗时、首帧 rAF、所有 init 完成、first-paint /
 * first-contentful-paint，外加一条回到 Rust 侧（进程启动时刻）的换算，
 * 这样「进程启动 → 窗口可见 / 首绘 / 可操作」能落在同一条时间线上。
 */

const KEY = "astra:perf";

/** 构建期开关：VITE_PERF=1 npm run build 打出来的包默认带打点（用于测启动）。 */
const BUILD_FLAG = (import.meta.env.VITE_PERF as string | undefined) === "1";

export type PerfEntry = { name: string; ms: number };
export type PerfReport = {
  enabled: boolean;
  /** 前端各打点相对 navigationStart 的毫秒数 */
  entries: PerfEntry[];
  /** 各段耗时（measure 的 duration），与 mark 的时间戳不混排 */
  measures: PerfEntry[];
  /** 进程启动 → 本文档 navigationStart 的偏移（拿不到 Rust 时钟时为 null） */
  processOffsetMs: number | null;
  /** 把前端打点换算到「进程启动」这条时间线上 */
  bootTimeline: PerfEntry[];
};

let on = false;
let started = false;

let initDone = false;
let finished = false;

export function perfEnabled(): boolean {
  if (on || BUILD_FLAG) return true;
  try {
    if (new URLSearchParams(location.search).get("perf") === "1") return true;
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function initPerf(): void {
  if (started) return;
  started = true;
  on = perfEnabled();
  if (!on) return;

  performance.mark("astra:app-start");
}

/** 计时包一层。开关关着的时候只是一个普通调用。 */
export function timed<T>(name: string, fn: () => T): T {
  if (!on) return fn();
  const t0 = performance.now();
  try {
    return fn();
  } finally {
    performance.mark(`astra:${name}:end`, { startTime: performance.now() });
    performance.measure(`astra:${name}`, { start: t0, end: performance.now() });
  }
}

/** 首帧（rAF 回调里）调用。 */
export function markFirstFrame(): void {
  if (!on) return;
  performance.mark("astra:first-frame");
}

/** 所有 init 跑完之后调用；把时间线打出来，并留在 window.__astraPerf 上方便外部取。 */
export async function finishPerf(): Promise<PerfReport | null> {
  if (!on || finished) return null;
  finished = true;
  initDone = true;
  performance.mark("astra:init-done");

  // 首帧 rAF 回调跑在绘制之前，paint 条目这时可能还没写进去，等它一下（最多 600ms）
  await waitForPaint(600);

  const marks = performance
    .getEntriesByType("mark")
    .filter((e) => e.name.startsWith("astra:"))
    .map((e) => ({ name: e.name.replace(/^astra:/, ""), ms: round(e.startTime) }));

  const measures = performance
    .getEntriesByType("measure")
    .filter((e) => e.name.startsWith("astra:init:"))
    .map((e) => ({ name: e.name.replace(/^astra:init:/, ""), ms: round(e.duration) }));

  const paints = performance
    .getEntriesByType("paint")
    .filter((e) => e.name === "first-paint" || e.name === "first-contentful-paint")
    .map((e) => ({ name: `paint:${e.name}`, ms: round(e.startTime) }));

  const entries = [...marks, ...paints].sort((a, b) => a.ms - b.ms);
  const offset = await processOffset();
  const report: PerfReport = {
    enabled: true,
    entries,
    measures,
    processOffsetMs: offset,
    bootTimeline:
      offset === null ? [] : entries.map((e) => ({ name: e.name, ms: round(offset + e.ms) })),
  };

  console.table(
    (report.bootTimeline.length > 0 ? report.bootTimeline : entries).map((e) => ({
      打点: e.name,
      ms: e.ms,
    })),
  );
  console.table(measures.map((e) => ({ 环节: e.name, 耗时ms: e.ms })));
  if (offset !== null) console.log(`[perf] 进程启动 → navigationStart 偏移 ${round(offset)}ms`);

  (window as unknown as { __astraPerf?: PerfReport }).__astraPerf = report;
  await sendToHost(report);
  return report;
}

/** 把打点结果交给 Rust 侧落盘（只在 Tauri + ASTRA_PERF_LOG 时有用）。 */
async function sendToHost(report: PerfReport): Promise<void> {
  try {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const core = await import("@tauri-apps/api/core");
    await core.invoke("perf_report", { text: JSON.stringify(report) });
  } catch {
    // 打点失败不影响应用
  }
}

export function perfReady(): boolean {
  return initDone;
}

/** 等 paint 条目落地：轮询 + 超时兜底，避免为了打点把首屏卡住。 */
async function waitForPaint(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entries = performance.getEntriesByType("paint");
    if (entries.some((e) => e.name === "first-contentful-paint")) return;
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}

/** 问 Rust 要「进程启动到现在多少毫秒」，据此把两边的时钟对齐。 */
async function processOffset(): Promise<number | null> {
  try {
    if (!("__TAURI_INTERNALS__" in window)) return null;
    const core = await import("@tauri-apps/api/core");
    const now = await core.invoke<number>("boot_clock");
    if (typeof now !== "number" || !Number.isFinite(now)) return null;
    return now - performance.now();
  } catch {
    return null;
  }
}
