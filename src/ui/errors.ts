/* 全局错误兜底与诊断信息。
 *  - window error / unhandledrejection 记进本地环形缓冲（最近 20 条，消息截断 300 字符，去掉姓名等个人数据）
 *  - 弹一条不打断操作的 role="status" 提示（几秒后消失，双语），#boot 若还在就移除
 *  - 「我的」页的「复制诊断信息」按钮复用 buildDiagnostics()
 * 存储不可用时静默；不抛错。 */

import { readStored, SCHEMA_KEY, setDiagnosticSink, writeStored } from "../core/store.ts";
import { t } from "./lang.ts";

export type ErrorKind = "error" | "rejection" | "diagnostic";

export type ErrorEntry = {
  at: number;
  kind: ErrorKind;
  message: string;
};

export const ERROR_LOG_KEY = "errors";
export const MAX_ERRORS = 20;
export const MAX_MESSAGE_LEN = 300;
const TOAST_MS = 4000;

/** 去掉明显的个人数据：账户名/账户号、邮箱、用户目录名；再截断到 300 字符。 */
export function sanitizeMessage(raw: string): string {
  let text = String(raw ?? "");
  try {
    const accountRaw = readStored("account");
    if (accountRaw) {
      const account = JSON.parse(accountRaw) as { name?: unknown; accountNo?: unknown };
      for (const value of [account.name, account.accountNo]) {
        if (typeof value === "string" && value.trim().length >= 2) {
          text = text.split(value).join("[redacted]");
        }
      }
    }
  } catch {
    // 账户数据读不出来就算了
  }
  text = text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s]+/g, "$1[user]")
    .replace(/(\/(?:Users|home)\/)[^/\s]+/g, "$1[user]")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > MAX_MESSAGE_LEN ? `${text.slice(0, MAX_MESSAGE_LEN - 1)}…` : text;
}

function asKind(value: unknown): ErrorKind | null {
  return value === "error" || value === "rejection" || value === "diagnostic" ? value : null;
}

/** 从存储里读最近错误（坏数据/存储不可用都返回空数组）。 */
export function loadErrors(): ErrorEntry[] {
  const raw = readStored(ERROR_LOG_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ErrorEntry[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const kind = asKind(record.kind);
      if (!kind) continue;
      const at = typeof record.at === "number" && Number.isFinite(record.at) ? record.at : 0;
      const message = typeof record.message === "string" ? sanitizeMessage(record.message) : "";
      out.push({ at, kind, message });
    }
    return out.slice(-MAX_ERRORS);
  } catch {
    return [];
  }
}

/** 记一条到环形缓冲并持久化；返回新条目。 */
export function recordErrorEntry(kind: ErrorKind, message: string): ErrorEntry {
  const entry: ErrorEntry = { at: Date.now(), kind, message: sanitizeMessage(message) };
  const next = [...loadErrors(), entry].slice(-MAX_ERRORS);
  writeStored(ERROR_LOG_KEY, JSON.stringify(next));
  return entry;
}

export function getRecentErrors(): ErrorEntry[] {
  return loadErrors();
}

/** 清空错误日志（测试与重置用）。 */
export function clearErrors(): void {
  writeStored(ERROR_LOG_KEY, "[]");
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

function showErrorToast(): void {
  if (typeof document === "undefined") return;
  const host = document.body ?? document.documentElement;
  if (!host) return;
  document.querySelectorAll<HTMLElement>(".error-toast").forEach((node) => node.remove());
  const toast = document.createElement("div");
  toast.className = "error-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.textContent = t({
    zh: "出了点问题，已记录诊断信息；可以继续使用。",
    en: "Something went wrong. Diagnostics were recorded; you can keep working.",
  });
  host.appendChild(toast);
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.remove();
    toastTimer = null;
  }, TOAST_MS);
}

function handleFailure(): void {
  try {
    if (typeof document !== "undefined") {
      const boot = document.querySelector<HTMLElement>("#boot");
      if (boot) boot.remove();
      showErrorToast();
    }
  } catch {
    // 兜底本身不能再抛
  }
}

function describeReason(reason: unknown): string {
  if (reason instanceof Error) return reason.message || reason.name;
  if (typeof reason === "string") return reason;
  try {
    return JSON.stringify(reason) ?? String(reason);
  } catch {
    return String(reason);
  }
}

let installed = false;

/** 安装 window 级错误监听（幂等）。 */
export function installErrorHandlers(): void {
  if (installed) return;
  installed = true;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  window.addEventListener("error", (event) => {
    const detail = event as ErrorEvent;
    const message = detail.error instanceof Error ? detail.error.message : detail.message || "Unknown error";
    recordErrorEntry("error", message);
    handleFailure();
  });
  window.addEventListener("unhandledrejection", (event) => {
    const detail = event as PromiseRejectionEvent;
    recordErrorEntry("rejection", describeReason(detail.reason));
    handleFailure();
  });
}

/** 测试用：允许重复安装。 */
export function resetErrorHandlersForTest(): void {
  installed = false;
}

/** 系统信息（只取非敏感字段）。 */
export function systemInfo(): string {
  try {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    return nav.userAgentData?.platform || nav.platform || "unknown";
  } catch {
    return "unknown";
  }
}

/** WebView 信息：从 UA 里取 WebView2 版本，取不到就给 UA。 */
export function webviewInfo(): string {
  try {
    const ua = navigator.userAgent || "unknown";
    const edge = ua.match(/Edg\/([\d.]+)/);
    if (edge) return `WebView2 / Edge ${edge[1]}`;
    const chrome = ua.match(/Chrome\/([\d.]+)/);
    if (chrome) return `Chromium ${chrome[1]}`;
    return ua;
  } catch {
    return "unknown";
  }
}

export function appVersion(): string {
  return typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.1.0";
}

/** 生成「复制诊断信息」的文本：版本、系统、WebView、存储版本、最近错误。 */
export function buildDiagnostics(info: { version?: string; system?: string; webview?: string } = {}): string {
  const errors = loadErrors();
  const schema = readStored(SCHEMA_KEY) ?? "unknown";
  const lines = [
    `Astra Guider ${info.version ?? appVersion()}`,
    `System: ${info.system ?? systemInfo()}`,
    `WebView: ${info.webview ?? webviewInfo()}`,
    `Storage schema: ${schema}`,
    `Recent errors (${errors.length}/${MAX_ERRORS}):`,
  ];
  if (errors.length === 0) lines.push("- none");
  for (const entry of errors) {
    const when = entry.at > 0 ? new Date(entry.at).toISOString() : "unknown-time";
    lines.push(`- [${when}] ${entry.kind}: ${entry.message}`);
  }
  return lines.join("\n");
}

/** 复制文本到剪贴板；没有 clipboard API 时退回到临时 textarea。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续走回退
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

// 存储层异常（比如版本比程序新）只进诊断，不弹提示
setDiagnosticSink((message) => {
  recordErrorEntry("diagnostic", message);
});
