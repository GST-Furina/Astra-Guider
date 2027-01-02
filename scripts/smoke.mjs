#!/usr/bin/env node
/* 冒烟脚本：用 Node 内置 WebSocket 通过 CDP 驱动本机 Edge/Chrome，跑一遍首页四件套。
 *
 * 用法：
 *   npm run smoke                 # 默认自动找 Edge/Chrome
 *   SMOKE_BROWSER="C:\\path\\to\\msedge.exe" npm run smoke
 *   npm run smoke -- --headed     # 有头模式（默认无头）
 *   npm run smoke -- --keep       # 跑完不关浏览器，方便手工看
 *
 * 退出码：全部通过 0；有断言失败 1；找不到浏览器 / 起不来开发服务器 0（打提示，不报错）。
 * SMOKE_REQUIRE_BROWSER=1 时找不到浏览器直接算失败（退出码 1）；CI 的 smoke job 设了这个变量。
 * 不新增任何依赖：WebSocket、fetch、child_process 都是 Node 自带的。 */

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = fileURLToPath(new URL("..", import.meta.url));
const VITE_BIN = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const APP_PORT = Number(process.env.SMOKE_PORT ?? 5179);
const APP_URL = `http://127.0.0.1:${APP_PORT}/`;

const SMOKE_BROWSER_DISABLE = process.env.SMOKE_BROWSER_DISABLE === "1";
const SMOKE_REQUIRE_BROWSER = process.env.SMOKE_REQUIRE_BROWSER === "1";
const VITE_STDERR_FILE = join(tmpdir(), `astra-smoke-vite-${process.pid}-${Date.now()}.log`);

const argv = new Set(process.argv.slice(2));
const HEADED = argv.has("--headed");
const KEEP = argv.has("--keep");

let failures = 0;
let checks = 0;
const started = Date.now();

function ok(name, extra = "") {
  checks += 1;
  console.log(`  ✔ ${name}${extra ? ` · ${extra}` : ""}`);
}

function bad(name, detail) {
  checks += 1;
  failures += 1;
  console.log(`  ✘ ${name}${detail ? ` · ${detail}` : ""}`);
}

function eq(name, actual, expected) {
  if (Object.is(actual, expected) || JSON.stringify(actual) === JSON.stringify(expected)) {
    ok(name, JSON.stringify(actual));
  } else {
    bad(name, `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

function truthy(name, actual, detail = "") {
  if (actual) ok(name, detail);
  else bad(name, detail || `实际 ${JSON.stringify(actual)}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 给清理步骤加个上限：超时就当它没做完，继续往下走（进程末尾还有看门狗兜底）。 */
function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      console.log(`  清理超时（${ms}ms）：${label}`);
      resolve(undefined);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise).catch(() => undefined), timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/* ---------- 浏览器与开发服务器 ---------- */

const BROWSER_CANDIDATES = [
  process.env.SMOKE_BROWSER,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

function findBrowser() {
  // 自测开关：不依赖本机浏览器，直接走「找不到浏览器」分支
  if (SMOKE_BROWSER_DISABLE) return null;
  return BROWSER_CANDIDATES.find((path) => existsSync(path)) ?? null;
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      // 连上之后不要中途 abort：vite 首个请求可能要先做依赖预构建（十几秒），
      // 频繁超时中断反而会让它一直起不来。
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now())) });
      if (res.ok) return true;
    } catch {
      // 还没起来（或整体超时）
    }
    if (Date.now() >= deadline) break;
    await sleep(150);
  }
  return false;
}

async function probeHttp(url, timeoutMs) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/** 探测已有服务：冷启动的 Vite 首个响应可能超过 1 秒，所以每 300ms 重试一次，最多约 3 秒。 */
async function probeServer(url, windowMs = 3000) {
  const deadline = Date.now() + windowMs;
  while (Date.now() < deadline) {
    const left = deadline - Date.now();
    if (await probeHttp(url, Math.max(300, Math.min(800, left)))) return true;
    if (Date.now() >= deadline) break;
    await sleep(300);
  }
  return false;
}

function lastLines(file, count = 10) {
  try {
    const lines = readFileSync(file, "utf8").trimEnd().split(/\r?\n/);
    return lines.slice(-count).join("\n");
  } catch {
    return "";
  }
}

/** 浏览器的调试端口由它自己挑：等 profile 目录里的 DevToolsActivePort 出现。
 *  不能写死端口——Windows 会把 8934~9397 这类区间保留给别的服务，bind 直接 EACCES。 */
async function waitForDevToolsPort(profile, timeoutMs) {
  const file = join(profile, "DevToolsActivePort");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      const [port] = readFileSync(file, "utf8").split("\n");
      if (port && Number(port) > 0) return Number(port);
    }
    await sleep(120);
  }
  return 0;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  killPidTree(child.pid);
}

function killPidTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    // taskkill 偶尔会卡在系统调用上；限时 5 秒，超时交给看门狗
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
        timeout: 5000,
      });
    } catch {
      // 杀不掉就算了，后面还有看门狗
    }
  } else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // 已经退了
    }
  }
}

/** 列出 rootPid 的全部后代 PID（不含 root 自己）。查不到就返回空集合。 */
function descendantPids(rootPid) {
  const found = new Set();
  try {
    if (process.platform === "win32") {
      const script = `$all = @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId); $set = @(${rootPid}); do { $next = @($all | Where-Object { $set -contains $_.ParentProcessId -and $set -notcontains $_.ProcessId } | ForEach-Object { [int]$_.ProcessId }); if ($next.Count -eq 0) { break }; $next | ForEach-Object { $set += $_; Write-Output $_ } } while ($true)`;
      const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 8000,
      });
      for (const line of out.split(/\r?\n/)) {
        const pid = Number(line.trim());
        if (Number.isInteger(pid) && pid > 0) found.add(pid);
      }
      return found;
    }
    const out = execFileSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf8" });
    const children = new Map();
    for (const line of out.split(/\r?\n/)) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (!Number.isInteger(pid) || !Number.isInteger(ppid)) continue;
      if (!children.has(ppid)) children.set(ppid, []);
      children.get(ppid).push(pid);
    }
    const queue = [rootPid];
    while (queue.length > 0) {
      const current = queue.shift();
      for (const pid of children.get(current) ?? []) {
        if (found.has(pid)) continue;
        found.add(pid);
        queue.push(pid);
      }
    }
  } catch {
    // 查不到进程树：宁可不动别人的进程
  }
  return found;
}

/** 按端口找监听者的 PID（Windows 用 netstat -ano，POSIX 用 lsof）。 */
function findListeningPids(port) {
  try {
    if (process.platform === "win32") {
      const out = execFileSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8", windowsHide: true });
      const re = new RegExp(`:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)\\s*$`);
      const pids = new Set();
      for (const line of out.split(/\r?\n/)) {
        const match = line.match(re);
        if (match) pids.add(Number(match[1]));
      }
      return [...pids];
    }
    const out = execFileSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    return out
      .split(/\s+/)
      .map((text) => Number(text))
      .filter((pid) => Number.isInteger(pid) && pid > 0);
  } catch {
    return [];
  }
}

/** 收掉自己起的 vite 进程树。按端口找到的 PID 必须属于这棵子进程树才允许杀，否则不动。
 *  返回端口是否已释放（被别人占着时返回 false，但不会去动别人的进程）。 */
async function stopDevServer(child) {
  if (!child) return true;
  const ownTree = new Set([child.pid, ...descendantPids(child.pid)]);
  killTree(child);
  for (let i = 0; i < 15; i += 1) {
    if (findListeningPids(APP_PORT).length === 0) return true;
    await sleep(200);
  }
  for (const pid of findListeningPids(APP_PORT)) {
    if (!ownTree.has(pid)) continue;
    killPidTree(pid);
  }
  await sleep(300);
  return findListeningPids(APP_PORT).length === 0;
}

async function startDevServer() {
  // 已经在监听（比如另开窗口的 npm run dev）就直接复用，不再起一份。
  // 冷启动的 Vite 可能 1 秒才回第一个响应，所以探测最多重试约 3 秒。
  if (await probeServer(APP_URL, 3000)) {
    return { child: null, up: true, reused: true };
  }
  // 直接跑 node + vite 入口，不经过 npx/shell：进程树干净，也避免 Windows 上 shell 参数转义问题
  const child = spawn(
    process.execPath,
    [VITE_BIN, "--port", String(APP_PORT), "--strictPort", "--host", "127.0.0.1"],
    { cwd: PROJECT_ROOT, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  const log = (chunk) => {
    try {
      appendFileSync(VITE_STDERR_FILE, chunk);
    } catch {
      // 临时文件写不了就算了，不影响启动
    }
  };
  child.stdout?.on("data", log);
  child.stderr?.on("data", log);
  // 端口刚好被别的进程先占了：vite --strictPort 会退出，此时再探测一次，能通则复用。
  const deadline = Date.now() + 90000;
  let outcome = "timeout";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      outcome = "exit";
      break;
    }
    try {
      const res = await fetch(APP_URL, { signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now())) });
      if (res.ok) {
        outcome = "up";
        break;
      }
    } catch {
      // 还没起来，继续等
    }
    if (child.exitCode !== null) {
      outcome = "exit";
      break;
    }
    await sleep(150);
  }
  if (outcome === "exit" && (await probeServer(APP_URL, 3000))) {
    return { child: null, up: true, reused: true };
  }
  return { child, up: outcome === "up", reused: false };
}

/* ---------- 极简 CDP 客户端 ---------- */

class Cdp {
  #ws;
  #id = 0;
  #pending = new Map();
  #listeners = new Map();

  static async connect(url) {
    const cdp = new Cdp();
    await cdp.#open(url);
    return cdp;
  }

  #open(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.#ws = ws;
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", (event) => reject(new Error(`CDP 连接失败：${event.message ?? "error"}`)));
      ws.addEventListener("message", (event) => this.#onMessage(event.data));
    });
  }

  #onMessage(raw) {
    const msg = JSON.parse(typeof raw === "string" ? raw : raw.toString());
    if (msg.id !== undefined) {
      const pending = this.#pending.get(msg.id);
      if (!pending) return;
      this.#pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`${pending.method}: ${msg.error.message}`));
      else pending.resolve(msg.result);
      return;
    }
    const key = `${msg.sessionId ?? ""}:${msg.method}`;
    for (const fn of this.#listeners.get(key) ?? []) fn(msg.params ?? {});
  }

  send(method, params = {}, sessionId) {
    const id = ++this.#id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, method });
      this.#ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn, sessionId = "") {
    const key = `${sessionId}:${method}`;
    if (!this.#listeners.has(key)) this.#listeners.set(key, new Set());
    this.#listeners.get(key).add(fn);
  }

  close(timeoutMs = 3000) {
    return new Promise((resolve) => {
      const ws = this.#ws;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      try {
        if (ws.readyState === WebSocket.CLOSED) {
          done();
          return;
        }
        ws.addEventListener("close", done, { once: true });
        ws.close();
      } catch {
        // 已经断了就算了
        done();
      }
    });
  }
}

/* ---------- 页面侧求值 ---------- */

class Page {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
  }

  async eval(expression) {
    const result = await this.cdp.send(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true, userGesture: true },
      this.sessionId,
    );
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
      throw new Error(`页面求值失败：${text}`);
    }
    return result.result?.value;
  }

  async load(url) {
    const loaded = new Promise((resolve) => this.cdp.on("Page.loadEventFired", resolve, this.sessionId));
    await this.cdp.send("Page.navigate", { url }, this.sessionId);
    await loaded;
    await this.waitFor("document.readyState === 'complete'", 10000);
  }

  async reload() {
    const loaded = new Promise((resolve) => this.cdp.on("Page.loadEventFired", resolve, this.sessionId));
    await this.cdp.send("Page.reload", {}, this.sessionId);
    await loaded;
    await this.waitFor("document.readyState === 'complete'", 10000);
    // Web Locks resolves asynchronously after document load. Wait for the UI to bind.
    if (!await this.waitFor("!!document.querySelector('#harbor') && !document.querySelector('#boot')", 10000))
      throw Error("Application not ready after reload");
  }

  /** 等一个表达式变真；超时返回 false，不抛。 */
  async waitFor(expression, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.eval(`Boolean(${expression})`)) return true;
      await sleep(50);
    }
    return false;
  }

  async click(selector) {
    const done = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!done) throw new Error(`点不到 ${selector}`);
    await sleep(60);
  }

  async key(key, code = key, keyCode = 0) {
    await this.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode }, this.sessionId);
    await this.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode }, this.sessionId);
    await sleep(60);
  }

  async typeText(text) {
    await this.cdp.send("Input.insertText", { text }, this.sessionId);
    await sleep(60);
  }
}

/* ---------- 断言集合 ---------- */

const ACCOUNT_KEY = "astra:account";
const ORDERS_KEY = "astra:orders";
const LANG_KEY = "astra:lang";

async function setAccount(page, account) {
  await page.eval(`localStorage.setItem(${JSON.stringify(ACCOUNT_KEY)}, ${JSON.stringify(JSON.stringify(account))})`);
}

async function setLang(page, lang) {
  await page.eval(`localStorage.setItem(${JSON.stringify(LANG_KEY)}, ${JSON.stringify(lang)})`);
}

async function greetingText(page) {
  await page.waitFor("document.querySelector('#greeting')?.textContent?.length > 0");
  return page.eval("document.querySelector('#greeting').textContent");
}

async function smokeGreeting(page) {
  console.log("\n问候语：四种状态 × 两种语言");

  await page.eval(`localStorage.clear()`);
  await page.reload();
  eq("未认证（中文）", await greetingText(page), "旅行者，去哪颗星？");

  await setAccount(page, { verified: true, name: "Lin", command: false });
  await page.reload();
  eq("已认证普通用户（中文）", await greetingText(page), "Lin，去哪颗星？");

  await setAccount(page, { verified: true, name: "Lin", command: true });
  await page.reload();
  eq("认证 + 执舰资格（中文）", await greetingText(page), "Lin 舰长，去哪颗星？");

  await setLang(page, "en");
  await page.reload();
  eq("认证 + 执舰资格（英文）", await greetingText(page), "Captain Lin, where to?");

  await setAccount(page, { verified: true, name: "Lin", command: false });
  await page.reload();
  eq("已认证普通用户（英文）", await greetingText(page), "Lin, where to?");

  await setLang(page, "zh");
  await page.reload();
}

async function smokeSearchbar(page) {
  console.log("\n搜索框：可输入、回车不跳转、Esc 失焦");

  const focused = await page.eval(`(() => {
    const input = document.querySelector('#route-search');
    input.focus();
    return document.activeElement === input;
  })()`);
  truthy("点/聚焦后可输入", focused);

  await page.typeText("sirius");
  eq("输入进得去", await page.eval("document.querySelector('#route-search').value"), "sirius");

  const before = await page.eval("location.href");
  await page.key("Enter", "Enter", 13);
  eq("回车后页面不变", await page.eval("location.href"), before);
  eq("回车后焦点还在输入框", await page.eval("document.activeElement?.id"), "route-search");

  await page.key("Escape", "Escape", 27);
  eq(
    "Esc 失焦",
    await page.eval("document.activeElement === document.body || document.activeElement === null"),
    true,
  );

  eq(
    "占位文字（中文）",
    await page.eval("document.querySelector('#route-search').placeholder"),
    "按 Tab 键入搜索",
  );
}

async function smokeOrders(page) {
  console.log("\n订单浮层：开合、两个标签、叫船→开始→停止→历史");

  eq("初始隐藏", await page.eval("document.querySelector('#orders-pop').hidden"), true);
  await page.click("#orders-open");
  eq("点按钮打开", await page.eval("document.querySelector('#orders-pop').hidden"), false);
  eq("按钮 aria-expanded", await page.eval("document.querySelector('#orders-open').getAttribute('aria-expanded')"), "true");
  eq("当前页签高亮", await page.eval("document.querySelector('#orders-tab-current').getAttribute('aria-selected')"), "true");

  await page.click("#orders-tab-history");
  eq("切到历史", await page.eval("document.querySelector('#orders-tab-history').getAttribute('aria-selected')"), "true");
  eq("历史空态", await page.eval("document.querySelector('#orders-body').textContent.trim()"), "还没有航程，去规划第一条航线吧");

  await page.click("#orders-tab-current");
  eq("切回当前", await page.eval("document.querySelector('#orders-tab-current').getAttribute('aria-selected')"), "true");

  await page.key("Escape", "Escape", 27);
  eq("Esc 关闭", await page.eval("document.querySelector('#orders-pop').hidden"), true);

  // 在其他页面和原生模态框内仍使用同一个灵动岛。
  await page.click('[data-p="route"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'route'");
  eq("航线图例默认收起", await page.eval("document.querySelector('#map-legend-items').hidden"), true);
  await page.click("#map-legend-toggle");
  eq("展开七种航线标记", await page.eval("document.querySelectorAll('#map-legend-items:not([hidden]) .legend-item').length"), 7);
  await page.click("#map-legend-toggle");
  eq("图例可重新折叠", await page.eval("document.querySelector('#map-legend-toggle').ariaExpanded"), "false");
  eq("路线页默认收起", await page.eval("document.querySelector('#island-toggle').ariaExpanded"), "false");
  await page.click("#island-toggle");
  await page.click("#orders-open");
  eq("灵动岛切换为展开徽记", await page.eval("document.querySelector('#island-toggle').ariaExpanded"), "true");
  eq("路线页展开查单", await page.eval("document.querySelector('#orders-pop').hidden"), false);
  await page.click("#island-toggle");
  eq("收起同时关闭订单", await page.eval("document.querySelector('#orders-pop').hidden"), true);
  await page.click("#ops-open");
  await page.waitFor("document.querySelector('#ops14[open] #global-island:popover-open')");
  eq("航务总览直接显示", await page.eval("document.querySelector('#ops14').hasAttribute('data-instant')"), true);
  eq("航务仅背景短淡入", await page.eval("getComputedStyle(document.querySelector('#ops14'),'::backdrop').animationDuration"), await page.eval("document.documentElement.dataset.motion==='off' ? '0s' : '0.08s'"));
  await page.click("#island-toggle");
  await page.click("#island-brand");
  eq("航务中心搜索可用", await page.eval("document.activeElement?.id"), "route-search");
  await page.key("Escape", "Escape", 27);
  eq("关闭搜索保留航务中心", await page.eval("document.querySelector('#ops14').open"), true);
  await page.click('#ops14 [data-op="close"]');
  await page.waitFor("document.querySelector('body > #global-island:popover-open')");
  eq("退出弹窗只有一个灵动岛", await page.eval("document.querySelectorAll('#global-island').length"), 1);

  // 叫船 → 等待中
  await page.click("#call");
  const waiting = await page.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(ORDERS_KEY)}) ?? "{}").current?.status ?? null`);
  eq("叫船后状态 waiting", waiting, "waiting");

  // 开始 → 航行中
  await page.click("#go");
  await sleep(200);
  const flying = await page.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(ORDERS_KEY)}) ?? "{}").current?.status ?? null`);
  eq("开始后状态 flying", flying, "flying");

  // 停止 → 取消进历史
  await page.click("#stop");
  await sleep(200);
  const stopped = await page.eval(`(() => {
    const book = JSON.parse(localStorage.getItem(${JSON.stringify(ORDERS_KEY)}) ?? "{}");
    return { current: book.current ?? null, status: book.history?.[0]?.status ?? null, count: book.history?.length ?? 0 };
  })()`);
  eq("停止后没有进行中订单", stopped.current, null);
  eq("停止后历史第一条是 cancelled", stopped.status, "cancelled");
  truthy("历史里确实有记录", stopped.count >= 1, `count=${stopped.count}`);

  // 回首页看历史页签与清空按钮
  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
  await page.click("#orders-open");
  await page.click("#orders-tab-history");
  eq("模拟订单不进入正式历史", await page.eval("document.querySelectorAll('#orders-body .order-row').length"), 0);
  await page.click("#orders-tab-simulation");
  truthy("模拟历史页有记录行", (await page.eval("document.querySelectorAll('#orders-body .order-row').length")) >= 1);
  eq("清空历史按钮出现", await page.eval("document.querySelector('#orders-foot').hidden"), false);

  await page.click("#orders-clear");
  eq("第一次点击进入确认态", await page.eval("document.querySelector('#orders-clear').classList.contains('pending')"), true);
  eq("确认态没有清空数据", (await page.eval("document.querySelectorAll('#orders-body .order-row').length")) >= 1, true);
  await page.click("#orders-clear");
  eq("第二次点击清空", await page.eval("document.querySelector('#orders-body').textContent.trim()"), "还没有航程，去规划第一条航线吧");
}

async function smokeBackground(page, requests) {
  console.log("\n背景：只用本地星图文件");

  eq("初始主题为浅色",await page.eval("document.documentElement.dataset.theme"),"light");
  await page.click('[data-p="me"]');
  await page.click('[data-palette="blue"]');
  await page.click('[data-p="home"]');
  await page.waitFor("Math.abs(Number(getComputedStyle(document.querySelector('#sky')).opacity)-0.7)<0.01");
  const sky = await page.eval(`(() => {
    const el = document.querySelector('#sky');
    if (!el) return null;
    const bg = getComputedStyle(el).backgroundImage;
    return { bg, opacity: Number(getComputedStyle(el).opacity) };
  })()`);
  truthy("#sky 存在且有背景图", sky && sky.bg.includes("starmap"), sky?.bg ?? "missing");
  truthy("深蓝下不透明度 0.7", sky && Math.abs(sky.opacity - 0.7) < 0.01, `opacity=${sky?.opacity}`);

  // 图是首帧之后才挂的：等它真的挂上（data-ready=1），别只看到占位底色就算过
  const ready = await page.waitFor("document.querySelector('#sky')?.dataset.ready === '1'", 3000);
  truthy("首帧后背景图挂上了", ready === true, String(ready));

  // 浅色主题下压到 0.13，且必须仍是同一张本地图
  await page.click('[data-p="me"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'me'");
  await page.click('[data-palette="light"]');
  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
  await page.waitFor("Math.abs(Number(getComputedStyle(document.querySelector('#sky')).opacity)-0.13)<0.01");
  const lightSky = await page.eval(`(() => {
    const el = document.querySelector('#sky');
    return { bg: getComputedStyle(el).backgroundImage, opacity: Number(getComputedStyle(el).opacity) };
  })()`);
  truthy("浅色下不透明度 0.13", lightSky && Math.abs(lightSky.opacity - 0.13) < 0.01, `opacity=${lightSky?.opacity}`);
  truthy("浅色下还是同一张本地图", Boolean(lightSky?.bg.includes("starmap")), String(lightSky?.bg));
  await page.click('[data-p="me"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'me'");
  await page.click('[data-palette="dark"]');
  eq("深色主题",await page.eval("document.documentElement.dataset.theme"),"dark");
  await page.click("#reset-look");
  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");

  const fetched = await page.eval(`performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('starmap'))`);
  truthy("背景图被真实请求过", (fetched ?? []).length >= 1, JSON.stringify(fetched));

  const external = [...requests].filter((url) => {
    if (url.startsWith("data:") || url.startsWith("blob:")) return false;
    try {
      const host = new URL(url).host;
      return host !== `127.0.0.1:${APP_PORT}` && host !== "localhost:" + APP_PORT;
    } catch {
      return false;
    }
  });
  eq("没有任何外网请求", external, []);
}

// 用真实 RAF 记录同一回调中的四处文案，避免轮询错过切换边界。
async function smokeIslandSettings(page) {
  const result = await page.eval(`(async () => {
    const el = id => document.getElementById(id);
    const input = el("route-search");
    const choose = word => {
      window.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true}));
      input.value=word;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      el("atlas-results").querySelector(".atlas-row .inspect-object")?.click();
    };
    const checks=[];
    for(const [q,id] of [["壁纸模糊","blur"],["玻璃 靠近范围","glass-radius"],["smart zoom","guidance-auto"],["鼠标","pointer-normal"],
      ["局部光亮","glass-reflection"],["光斑颜色","glass-lightColor"],["光亮半径","glass-lightRadius"]]){
      choose(q);
      const dialog=document.querySelector("dialog[open]");
      checks.push(document.activeElement===el(id)&&el(id).getClientRects().length>0);
      dialog?.close();
      await new Promise(requestAnimationFrame);
    }
    choose("光亮强度");
    const field=el("glass-lightStrength"),radius=el("glass-radius");
    const set=(item,value)=>{item.value=value;for(const event of ["input","change"])item.dispatchEvent(new Event(event))};
    const original=radius.value;
    set(radius,"55");set(field,"0");set(el("glass-lightColor"),"#ff00dd");
    const disabled=!document.documentElement.hasAttribute("data-local-light");
    el("glass-light-reset").click();
    const reset=field.value==="60"&&el("glass-lightColor").value==="#78d1ff"&&radius.value==="55";
    set(radius,original);
    el("astra-preferences").close();
    document.querySelector('[data-p="route"]').click();
    await new Promise(r=>setTimeout(r,450));
    choose("首页");
    await new Promise(r=>setTimeout(r,450));
    return {checks,disabled,reset,home:document.querySelector("main").dataset.page};
  })()`);
  truthy("灵动岛按中英文和组合词定位已展开的设置项", result.checks.every(Boolean), JSON.stringify(result));
  truthy("局部光亮能关闭并单独恢复默认，保留原有按钮靠近范围", result.disabled&&result.reset,JSON.stringify(result));
  eq("灵动岛搜索首页可直接返回", result.home,"home");
}

async function smokeSystemHandoff(page) {
  await page.click('[data-p="route"]');
  try {
    const result = await page.eval(`(async () => {
      const el = id => document.getElementById(id);
      function select(id, value) {
        el(id).value = value;
        el(id).dispatchEvent(new Event("change", {bubbles:true}));
      }
      const oldRate = el("hud-rate").value;
      select("from","proxima");
      select("to","sun");
      select("sub","europa");
      el("call").click();
      el("go").click();
      el("hud-pilot").click();
      select("hud-rate","10");
      const start = performance.now();
      while (el("system-view").hidden && performance.now() - start < 20000)
        await new Promise(requestAnimationFrame);
      select("hud-rate","5");
      const eta = el("hud-eta").textContent;
      const distance = parseFloat(el("hud-remain").textContent);
      const single = !el("system-view").hidden && el("sys-ship").getBoundingClientRect().width > 0 &&
        getComputedStyle(el("map")).visibility === "hidden";
      await new Promise(resolve=>setTimeout(resolve,1050));
      select("hud-rate",oldRate);
      return {eta, distance, single};
    })()`);
    truthy("星际转入系内只显示一艘星舰", result.single);
    truthy("转场中调速保留系内剩余时间与距离", result.distance > 0 && /[1-9]/.test(result.eta));
  } finally {
    await page.click("#stop");
    await page.click('[data-p="home"]');
  }
}

async function smokeRift(page) {
  await page.click('[data-p="route"]');
  for (const from of ["luytens", "sun"]) {
    const result = await page.eval(`(async () => {
      const el = id => document.getElementById(id);
      for (const [id, value] of [["from", "${from}"], ["to", "uvcet"], ["wormhole-add", "rift-luytens"]]) {
        el(id).value = value;
        el(id).dispatchEvent(new Event("change", {bubbles:true}));
      }
      el("wormhole-apply").click();
      el("call").click();
      el("go").click();
      el("hud-speed-4").click();
      const start = performance.now();
      let previous = "", count = 0;
      while (performance.now() - start < 20000) {
        await new Promise(requestAnimationFrame);
        const phase = el("hud-phase").textContent;
        const card = document.querySelector("#plans .plan-card.on");
        const info = el("info").textContent;
        const hidden = /未知|unknown/i;
        const exit = /离开虫洞|Leaving wormhole/.test(phase);
        const order = JSON.parse(localStorage.getItem("astra:orders")).current;
        const flags = [hidden.test(card.textContent), hidden.test(info),
          !!el("segments").querySelector(".unknown"),
          /到游隙入口|To Rift entrance/.test(el("hud-remain").textContent),
          el("hud-leg").textContent.includes("?"), !order?.landedAt];
        if (!flags.every(v => v === !exit) || order?.status !== "flying")
          return { phase, flags, info, card: card.textContent, order };
        if (exit) return { ok: /穿越虫洞|In wormhole/.test(previous), count,
          rows: el("segments").querySelectorAll(".seg:not(.total)").length,
          leg: el("hud-leg").textContent, previous };
        previous = phase;
        count++;
      }
      return {previous, count};
    })()`);
    truthy("游隙同帧揭晓 " + from, result.ok && result.rows === Number(result.leg?.split("/")[1]?.split(" ")[0]),
      JSON.stringify(result));
    await page.click("#stop");
  }
}

async function smokeWormholePulse(page, cdp, sessionId) {
  console.log("\n虫洞绽开：穿越时单端依次亮起，reduced-motion 下无动画");
  const setSelect = (selector, value) =>
    page.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);

  await page.click('[data-p="route"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'route'");
  truthy("选起点 proxima", await setSelect("#from", "proxima"));
  truthy("选终点 barnard", await setSelect("#to", "barnard"));
  truthy("加虫洞 gate-proxima-barnard", await setSelect("#wormhole-add", "gate-proxima-barnard"));
  await page.click("#wormhole-apply");
  const hasPlan = await page.waitFor("document.querySelectorAll('#plans .plan-card').length > 0", 3000);
  truthy("指定虫洞路线生成", hasPlan === true);
  const planText = await page.eval("document.querySelector('#plans').textContent");
  truthy("方案里确实用了指定虫洞", planText.includes("指定虫洞") || planText.includes("custom"), planText.slice(0, 80));

  const checkPulse = async (reduced) => {
    const selector = '.worm-icon.pulse[data-id="gate-proxima-barnard"]';
    for (const side of ["from", "to"]) {
      const target = selector + '[data-side="' + side + '"]';
      await page.waitFor(`document.querySelector('${target}') !== null`, 12000);
      const end = await page.eval(`(() => {
        const visible = [...document.querySelectorAll(".worm-icon")].filter(el => el.getClientRects().length);
        const icon = document.querySelector('${target} .wh-glyph');
        return icon && { count: visible.length, name: getComputedStyle(icon).animationName,
          active: icon.getAnimations().map(a => a.animationName) };
      })()`);
      const label = (reduced ? "reduced-motion " : "") + (side === "to" ? "出口" : "入口");
      eq(label + " 仅显示一个洞口", end?.count, 1);
      eq(label + " 动画名", end?.name, reduced ? "none" : "worm-bloom");
      truthy(label + " 活动动画", reduced ? end?.active.length === 0 :
        end?.active.includes("worm-bloom"), JSON.stringify(end));
    }
  };

  try {
    await page.click("#call");
    await page.click("#go");
    const views = await page.eval(`(() => {
      const el = id => document.getElementById(id);
      const snapshot = () => [el("hud-phase").textContent, el("hud-eta").textContent, el("hud-remain").textContent];
      const sprite = () => el("ship-art").getAttribute("href");
      el("go").click();
      const before = snapshot(), active = sprite();
      el("hud-pilot").click();
      const pilot = sprite(), visible = el("pilot-play").getClientRects().length > 0;
      el("hud-pilot").click();
      const restored = sprite(), after = snapshot();
      el("go").click();
      return { active, pilot, visible, restored, before, after };
    })()`);
    truthy("路线使用星舰库贴图", views.active?.startsWith("/ships/"));
    truthy("2.5D 导航显示控制栏和默认银翼", views.visible && views.pilot === "/atlas/voyager.svg");
    eq("返回路线恢复原舰", views.restored, views.active);
    eq("暂停时切换视图不改变航程", JSON.stringify(views.after), JSON.stringify(views.before));
    await checkPulse(false);
    await page.click("#stop");
    truthy("停止后清空穿越画面", await page.eval("document.getElementById('route-passage').hidden"));
    await sleep(250);

    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }, sessionId);
    await page.click("#call");
    await page.click("#go");
    await checkPulse(true);
  } finally {
    await cdp.send("Emulation.setEmulatedMedia", { features: [] }, sessionId).catch(() => undefined);
    await page.click("#stop").catch(() => undefined);
    await page.click("#wormhole-clear").catch(() => undefined);
    await page.click('[data-p="home"]').catch(() => undefined);
    await page.waitFor("document.querySelector('main')?.dataset.page === 'home'", 3000).catch(() => false);
  }
}

async function smokeDeferredPages(page) {
  console.log("\n延迟初始化：idle 被拖延时点进「我的」也立即可用");

  await page.click('[data-p="me"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'me'");
  const state = await page.eval(`(() => {
    const host = document.querySelector('#account');
    return { children: host?.children.length ?? 0, text: host?.textContent?.trim() ?? "" };
  })()`);
  truthy("不经过 idle，「我的」页账户块已渲染", state.children > 0 && state.text.length > 0, JSON.stringify(state));

  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
}

async function smokeBootFailRecovery(page, cdp, sessionId) {
  console.log("\n启动兜底：非致命错误后首帧必须把错误提示收回去");
  const source = `(() => {
    window.__smokeBootFailShown = false;
    const watch = (hint) => {
      if (!hint || hint.__smokeWatched) return;
      hint.__smokeWatched = true;
      if (!hint.hidden) window.__smokeBootFailShown = true;
      new MutationObserver(() => {
        if (!hint.hidden) window.__smokeBootFailShown = true;
      }).observe(hint, { attributes: true, attributeFilter: ["hidden"] });
    };
    const mo = new MutationObserver(() => watch(document.getElementById("boot-fail")));
    mo.observe(document, { childList: true, subtree: true });
    // 页面的内联兜底脚本注册 window error 监听的瞬间，微任务里抛一个非致命错误：
    // 此时 #boot 还在、首帧还没画，fail() 会先把 #boot-fail 显示出来。
    const origAdd = window.addEventListener;
    window.addEventListener = function (type, fn, opts) {
      const result = origAdd.call(this, type, fn, opts);
      if (type === "error" && !window.__smokeThrown) {
        window.__smokeThrown = true;
        queueMicrotask(function () { throw new Error("smoke: non-fatal pre-first-frame error"); });
      }
      return result;
    };
  })();`;
  const added = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source }, sessionId);
  try {
    await page.reload();
    const ready = await page.waitFor("document.querySelector('main')?.dataset.page === 'home'", 10000);
    truthy("注入非致命错误后应用仍正常起来", ready === true);
    await page.waitFor("document.querySelector('#boot-fail')?.hidden === true", 3000);
    eq("错误提示确实先被显示过", await page.eval("window.__smokeBootFailShown === true"), true);
    eq("首帧完成后 #boot-fail 收起", await page.eval("document.querySelector('#boot-fail')?.hidden === true"), true);
  } finally {
    await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: added.identifier }, sessionId);
    await page.reload();
    await page.waitFor("document.querySelector('main')?.dataset.page === 'home'", 10000);
  }
}

/* ---------- 主流程 ---------- */

async function main() {
  const browserPath = findBrowser();
  if (!browserPath) {
    console.log("没找到 Edge/Chrome，跳过浏览器冒烟。");
    console.log("用 SMOKE_BROWSER 指定浏览器可执行文件路径，例如：");
    console.log('  SMOKE_BROWSER="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" npm run smoke');
    if (SMOKE_REQUIRE_BROWSER) {
      bad("找不到浏览器（SMOKE_REQUIRE_BROWSER=1，必须失败）", "用 SMOKE_BROWSER 指定浏览器路径");
      return 1;
    }
    return 0;
  }

  console.log(`浏览器：${browserPath}`);
  console.log(`开发服务器：${APP_URL}`);

  const dev = await startDevServer();
  if (!dev.up) {
    console.log("开发服务器 90 秒内没起来，跳过浏览器冒烟。");
    console.log("先手动跑一次 `npm run dev` 看报错，再重试 `npm run smoke`。");
    const tail = lastLines(VITE_STDERR_FILE, 10);
    if (tail) console.log(`vite 输出末尾 10 行：\n${tail}`);
    killTree(dev.child);
    await withTimeout(stopDevServer(dev.child), 8000, "stop dev server");
    try {
      rmSync(VITE_STDERR_FILE, { force: true });
    } catch {
      // 临时日志删不掉不影响结果
    }
    return SMOKE_REQUIRE_BROWSER ? 1 : 0;
  }
  if (dev.reused) console.log("检测到该地址已有服务在监听，直接复用（结束后不会关它）。");

  const profile = mkdtempSync(join(tmpdir(), "astra-smoke-"));
  const args = [
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--window-size=1100,720",
    "about:blank",
  ];
  if (!HEADED) args.unshift("--headless=new", "--disable-gpu", "--hide-scrollbars");

  const browser = spawn(browserPath, args, { stdio: "ignore" });
  let cdp = null;
  let exitCode = 0;

  try {
    const debugPort = await waitForDevToolsPort(profile, 25000);
    if (!debugPort) {
      console.log("浏览器没写出调试端口（DevToolsActivePort），跳过浏览器冒烟。");
      console.log("有头模式再试一次：npm run smoke -- --headed");
      return SMOKE_REQUIRE_BROWSER ? 1 : 0;
    }
    const version = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json();
    cdp = await Cdp.connect(version.webSocketDebuggerUrl);

    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(cdp, sessionId);

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 720, deviceScaleFactor: 1, mobile: false }, sessionId);

    const requests = new Set();
    cdp.on("Network.requestWillBeSent", ({ request }) => requests.add(request.url), sessionId);

    // 把 requestIdleCallback 拖住：验证 idle 还没跑时点进「我的」内容也立即可用
    await cdp.send(
      "Page.addScriptToEvaluateOnNewDocument",
      { source: "window.requestIdleCallback = function () { return 0; };" },
      sessionId,
    );

    await page.load(APP_URL);
    await page.waitFor("document.querySelector('main')?.dataset.page === 'home'", 10000);

    const { shellSmoke } = await import("./shell-smoke.mjs");
    await shellSmoke(page, cdp, sessionId, truthy);
    const { searchSmoke } = await import("./search-smoke.mjs");
    await searchSmoke(page, cdp, sessionId, truthy);
    await smokeBootFailRecovery(page, cdp, sessionId);
    await smokeDeferredPages(page);

    await smokeGreeting(page);
    await smokeSearchbar(page);
    await smokeOrders(page);
    await smokeBackground(page, requests);
    await smokeIslandSettings(page);
    await smokeWormholePulse(page, cdp, sessionId);
    await smokeSystemHandoff(page);
    await smokeRift(page);
    const { smokeCaptain } = await import("./captain-smoke.mjs");
    truthy("舰长卡、支付和记录回归", await smokeCaptain(page));

    const { harborSmoke } = await import("./harbor-smoke.mjs");
    await harborSmoke(page, cdp, sessionId, truthy);
    const { lifecycleSmoke } = await import("./lifecycle-smoke.mjs");
    await lifecycleSmoke(page, truthy);
    console.log("\n清空冒烟留下的本地状态");
    await page.eval("localStorage.clear()");
  } catch (error) {
    bad("冒烟脚本自身出错", error instanceof Error ? error.message : String(error));
  } finally {
    exitCode = failures > 0 ? 1 : 0;
    // 看门狗保护的是清理阶段：清理（taskkill / 删 profile / 等端口）本身可能挂住。
    // 故意不 unref：这个定时器要能把进程叫醒。
    const watchdog = setTimeout(() => {
      console.error("冒烟脚本清理阶段 15 秒仍未完成，强制退出。");
      process.exit(exitCode || 1);
    }, 15000);
    try {
      if (cdp) await withTimeout(cdp.close(3000), 4000, "cdp.close");
      if (!KEEP) {
        killTree(browser);
        if (dev.child) {
          const freed = await withTimeout(stopDevServer(dev.child), 8000, "stop dev server");
          if (freed === false) console.log(`警告：端口 ${APP_PORT} 在清理后仍被占用（不会去动不属于本次启动的进程）。`);
        }
        try {
          rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        } catch {
          // 浏览器还没退干净就下次再说
        }
      }
      try {
        rmSync(VITE_STDERR_FILE, { force: true });
      } catch {
        // 临时日志删不掉不影响结果
      }
    } finally {
      clearTimeout(watchdog);
    }
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\n${checks - failures}/${checks} 通过，用时 ${seconds}s`);
  if (failures > 0) {
    console.log("有断言失败，见上面的 ✘ 行。");
    exitCode = 1;
  }
  return exitCode;
}

setTimeout(() => {
  console.error("冒烟主流程超时");
  process.exit(1);
}, 480000);
main()
  .then((code) => {
    process.exit(code);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
