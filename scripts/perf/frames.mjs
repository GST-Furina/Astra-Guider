// Node 24: node scripts/perf/frames.mjs 9223 run.json
// 启动独立 WebView2 用户目录的 release exe，附加 --remote-debugging-port=9223。
// 使用新配置，保持窗口可见。采集比邻星→巴纳德星指定星门，失败时不写文件。
// PowerShell（仓库根目录，先 npm run build）：
// cargo build --release --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol
// $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:TEMP (New-Guid).ToString()
// $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
// 启动 src-tauri/target/release/astra-guider.exe，首页就绪后执行首行命令。
// 每次关闭应用，换新数据目录和输出名。durationMs 从首个 flying 帧算到观察到同订单入历史。
// raw 仅包含两端都处于 flying 的相邻 RAF 间隔，单位 ms。
import { writeFileSync } from 'node:fs';
setTimeout(() => { console.error("sampling timeout"); process.exit(1); }, 90000).unref();
const port = process.argv[2] || '9223';
const outFile = process.argv[3] || 'frames.json';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find(p => p.type === 'page' && p.url.includes('tauri.localhost'));
if (!page) throw new Error('no page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
let seq = 0; const pend = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } });
function send(method, params = {}) { const id = ++seq; return new Promise((resolve, reject) => { pend.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails));
  return r.result?.value;
}
async function waitFor(expr, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { try { if (await ev(expr)) return true; } catch {} await sleep(120); } return false; }
await send('Runtime.enable');
await send('Page.enable');

await sleep(800);
if (!await waitFor("document.querySelector('main')?.dataset.page === 'home'", 20000)) throw new Error('home not ready: ' + await ev('document.body.innerText.slice(0,200)'));
const setSel = (sel, val) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.value=${JSON.stringify(val)}; el.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
await ev(`document.querySelector('[data-p="route"]').click(); true`);
if (!await waitFor("document.querySelector('main')?.dataset.page === 'route'", 10000)) throw new Error('route page not ready');
if (!await setSel('#from', 'proxima')) throw new Error('no #from');
if (!await setSel('#to', 'barnard')) throw new Error('no #to');
if (!await setSel('#wormhole-add', 'gate-proxima-barnard')) throw new Error('no add');
await ev(`document.querySelector('#wormhole-apply').click(); true`);
if (!await waitFor("document.querySelectorAll('#plans .plan-card').length > 0", 5000)) throw new Error('no plans');
const sample = await ev(`new Promise((resolve,reject)=>{
  const fail = message => reject(new Error(message));
  const start = performance.now(), raw = [];
  let first, last, id;
  function tick(now) {
    const book = JSON.parse(localStorage.getItem('astra:orders') || '{}');
    const order = book.current;
    if (now-start > 60000) return fail('timeout');
    if (!id && now-start > 5000) return fail('no flying');
    if (order?.status === 'flying') {
      if (order.planKind !== 'custom' || order.fromId !== 'proxima' || order.toId !== 'barnard'
          || (id && id !== order.id)) return fail('unexpected order');
      id = order.id;
      first ??= now;
      if (last !== undefined) raw.push(now-last);
      last = now;
    } else if (id) {
      const done = book.history?.find(o=>o.id===id);
      if (!raw.length || !['arrived','cancelled'].includes(done?.status)) return fail('invalid end');
      return resolve({raw, durationMs:now-first, status:done.status});
    }
    requestAnimationFrame(tick);
  }
  document.querySelector('#call').click();
  document.querySelector('#go').click();
  requestAnimationFrame(tick);
})`);
const {raw, durationMs, status} = sample;
ws.close();
function pct(a, p) { const s = [...a].sort((x,y)=>x-y); if (!s.length) return 0; return s[Math.min(s.length-1, Math.floor(p*(s.length-1)))]; }
const stats = { durationMs, status, n: raw.length, p50: pct(raw,.5), p95: pct(raw,.95), max: Math.max(...raw), over20: raw.filter(x=>x>20).length, raw };
writeFileSync(outFile, JSON.stringify(stats));
console.log(JSON.stringify({ durationMs, status, n: stats.n, p50: +stats.p50.toFixed(2), p95: +stats.p95.toFixed(2), max: +stats.max.toFixed(2), over20: stats.over20 }));
