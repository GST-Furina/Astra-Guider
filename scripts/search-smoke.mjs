import { switchLanguage } from "./settings-smoke.mjs";
import { readFileSync, writeFileSync } from "node:fs";

export async function searchSmoke(page, cdp, session, check) {
  const send = (method, params) => cdp.send(method, params, session);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function shot(name) {
    if (!process.env.SHELL_SHOTS) return;
    await wait(380);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(process.env.SHELL_SHOTS + "/" + name + ".png", Buffer.from(data, "base64"));
  }
  const query = q => page.eval(`(() => {
    const input=document.querySelector("#route-search");
    input.focus();
    input.value=${JSON.stringify(q)};
    input.dispatchEvent(new Event("input",{bubbles:true}));
    return document.querySelector(".atlas-row")?.dataset.object ?? null;
  })()`);
  const url = await page.eval("location.href");
  await page.load(url);
  await page.waitFor("document.querySelector('#dust')?.dataset.ready==='1'",10000);
  await send("Emulation.setDeviceMetricsOverride", {width:960,height:540,deviceScaleFactor:1,mobile:false});
  const state = () => page.eval("JSON.stringify(Object.entries(localStorage).filter(([k])=>/navigation|orders|wallet/.test(k)))");
  const before = await state();
  async function clickVisible(selector) {
    const point = await page.eval(`(() => {
      const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await send("Input.dispatchMouseEvent",{type:"mouseMoved",...point});
    await send("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...point});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...point});
    await wait(320);
  }
  await wait(250);
  await clickVisible('#map circle[data-star="sun"]');
  check("真实鼠标命中恒星打开同一张卡", await page.eval("document.querySelector('#atlas-results').innerText.includes('astra:sun')"));
  await page.key("Escape","Escape",27);
  await clickVisible("#island-brand");
  await page.typeText("木星");
  check("真实鼠标唤醒和输入", await page.eval("document.querySelector('.atlas-row')?.dataset.object==='jupiter'"));
  await page.key("ArrowDown","ArrowDown",40);
  check("键盘下移选择", await page.eval("document.querySelector('.atlas-row.current')?.dataset.object==='home'"));
  await page.key("Escape","Escape",27);
  if (process.env.SEARCH_CASES) {
    const cases = JSON.parse(readFileSync(process.env.SEARCH_CASES,"utf8").replace(/^\uFEFF/,""));
    const misses = [];
    for (const {query:q,expected} of cases) {
      const id = await query(q);
      if (!expected.some(key => key.split(":").pop()===id)) misses.push([q,id]);
    }
    check("D01 中英文 128 条首项", cases.length===128 && misses.length===0, JSON.stringify(misses));
  }
  check("空结果", (await query("不存在的恒星ZZX"))===null);
  check("木星精确优先", (await query("木星"))==="jupiter");
  await shot("search");
  await page.eval("document.querySelector('#route-search').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))");
  check("输入法确认不打开卡片", await page.eval("!!document.querySelector('.atlas-row')"));
  await page.key("Enter","Enter",13);
  check("主体定位所属恒星", await page.eval("document.querySelector('[data-focused]')?.dataset.star==='sun' && document.querySelector('#atlas-results').innerText.includes('astra:jupiter')"));
  await shot("jupiter");
  await page.click(".save-object");
  check("收藏成功",await page.eval("document.querySelector('.save-object').getAttribute('aria-pressed')==='true'"));
  await page.click(".atlas-actions button:nth-child(2)");
  check("分享预览仅对象资料", await page.eval("document.querySelector('.atlas-copy').textContent.includes('astra:jupiter')"));
  await shot("preview");
  await page.key("Escape","Escape",27);
  await page.key("Escape","Escape",27);
  check("母港可浏览", (await query("HOME"))==="home" && await page.eval("!document.querySelector('.atlas-row .atlas-plan')"));
  check("虫洞可浏览", (await query("astra:rift-luytens"))==="rift-luytens" && await page.eval("!document.querySelector('.atlas-plan')"));
  check("搜索不动订单、钱包、舰位", before===await state());
  await query("Jupiter");
  await wait(300);
  await clickVisible(".atlas-row .atlas-plan");
  check("模拟规划填入木星且未启航",await page.eval("document.querySelector('main').dataset.page==='route' && document.querySelector('#to').value==='sun' && document.querySelector('#sub').value==='jupiter'") && before===await state());
  check("目标摘要与静态轨道说明",await page.eval("document.querySelector('#search-target').innerText.includes('太阳 → 木星') && document.querySelector('#search-target').innerText.includes('静态')"));
  await shot("route-jupiter");
  check("系内目标和轨道可见",await page.eval(`(()=>{
    const target=document.querySelector('#system-map .target[data-object-id=jupiter]');
    if (!target || !document.querySelector('#system-map .sys-orbit')) return false;
    const r=target.getBoundingClientRect();
    return r.width>0 && r.left>document.querySelector('#route-panel').getBoundingClientRect().right &&
      r.right<innerWidth && r.top>0 && r.bottom<innerHeight;
  })()`));
  check("规划开始按钮可达", await page.eval("(()=>{const b=document.querySelector('#go'),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()"));
  await page.key("Escape","Escape",27);
  check("系内规划 Esc 返回首页",await page.eval("document.querySelector('main').dataset.page==='home'"));
  await query("Europa");
  await page.click(".atlas-row .atlas-plan");
  check("替换有确认",await page.eval("!!document.querySelector('.route-notice button') && document.querySelector('#sub').value==='jupiter'"));
  await page.click(".route-notice button");
  check("确认后模拟目标为木卫二",await page.eval("document.querySelector('#sub').value==='europa'"));
  await page.click('[data-p="home"]');
  await page.eval(`(${switchLanguage})("en")`);
  await query("Europa");
  await page.click(".inspect-object");
  await shot("europa-en");
  await page.eval(`(${switchLanguage})("zh")`);
  await page.load(url);
  await page.waitFor("document.querySelector('#sky')?.dataset.ready==='1'");
  await query("");
  check("重新加载保留收藏",await page.eval("document.querySelector('.atlas-row')?.dataset.object==='jupiter'"));
  await page.key("Escape","Escape",27);
  await page.click('[data-p="route"]');
  await page.click("#call");
  await page.click('[data-p="home"]');
  const waiting = await state();
  await query("木星");
  await page.click(".atlas-row .atlas-plan");
  check("叫船订单受保护", waiting.includes("waiting") && waiting===await state() && await page.eval("!!document.querySelector('.route-notice')"));
  await page.eval("localStorage.clear()");
  await send("Emulation.setDeviceMetricsOverride", {width:1100,height:720,deviceScaleFactor:1,mobile:false});
  await page.load(url);
}
