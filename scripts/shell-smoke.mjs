import { switchLanguage } from "./settings-smoke.mjs";
import { writeFileSync } from "node:fs";

export async function shellSmoke(page, cdp, session, check) {
  const send = (method, params) => cdp.send(method, params, session);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function shot(name) {
    if (!process.env.SHELL_SHOTS) return;
    await wait(350);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(process.env.SHELL_SHOTS + "/" + name + ".png", Buffer.from(data, "base64"));
  }
  const key = (key, modifiers = 0) => send("Input.dispatchKeyEvent", {type:"keyDown", key, modifiers});
  const move = x => send("Input.dispatchMouseEvent", {type:"mouseMoved", x, y:250});
  const quiet = () => page.eval("document.body.classList.contains('quiet')");
  const coords = () => page.eval("Array.from(document.querySelectorAll('#map circle[data-star]'), c=>[c.dataset.star,c.getAttribute('cx'),c.getAttribute('cy')].join(':')).join(',')");
  await page.waitFor("document.querySelector('#sky').dataset.ready === '1'");
  await send("Emulation.setDeviceMetricsOverride", {width:960,height:540,deviceScaleFactor:1,mobile:false});
  check("星尘分批完成", await page.waitFor("document.querySelector('#dust').dataset.ready==='1'",10000));
  await wait(350);
  await shot("quiet");
  await move(390);
  check("移动唤醒", !(await quiet()));
  await shot("home");
  check("首页仅显示新版导航", await page.eval(`["nav","quick","brand","profile-link","map-tools"].every(id=>!document.getElementById(id).offsetWidth)
    && document.querySelectorAll('#liquid-dock [data-entry]').length===7
    && !!document.getElementById("island-brand").offsetWidth`));
  await page.click("#island-brand");
  await page.eval(`(()=>{const input=document.getElementById("route-search");input.value="机库";input.dispatchEvent(new Event("input"));})()`);
  check("灵动岛可检索航务二级入口", await page.eval("!!document.querySelector('[data-command=hangar]')"));
  await key("Escape");
  await page.click("#orders-open");
  await page.click("#minimize-orders");
  check("订单收纳到运行区",await page.eval("document.querySelector('#orders-pop').hidden && !!document.querySelector('.ag-running[data-entry=orders]')"));
  await page.click(".ag-running[data-entry=orders]");
  check("订单从运行区恢复",await page.waitFor("!document.querySelector('#orders-pop').hidden"));
  await key("Escape");
  // Pointer travel must not move the button out from under its original centre.
  await move(400);
  await wait(340);
  const orderCenter = await page.eval("(() => {const r=document.querySelector('#orders-open').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",...orderCenter});
  await wait(340);
  check("灵动岛悬停不移动订单入口",await page.eval(`(() => {
    const b=document.querySelector('#orders-open'),r=b.getBoundingClientRect();
    const x=${orderCenter.x},y=${orderCenter.y};
    return Math.abs(r.left+r.width/2-x)<.5 && b.contains(document.elementFromPoint(x,y));
  })()`));
  await move(410);
  await page.click('#liquid-dock [data-entry=explore]');
  check("探索直接进入时光记录，无需等待收回动画",await page.eval(`(() => {
    const folder=document.querySelector('#orbit-folder');
    if(!folder.open)return false;
    folder.querySelector('[data-entry=rank]').click();
    return !folder.open && document.querySelector('main').dataset.page==='rank';
  })()`));
  await page.click('[data-p=home]');
  await wait(200);
  const visibleNames = () => page.eval("Array.from(document.querySelectorAll('#map .map-label')).filter(e=>e.getBoundingClientRect().width>0).length");
  check("小窗中文全图 26 个星名", await visibleNames() === 26);
  const diagram = await coords();
  check("对比覆盖全部恒星", diagram.split(",").length === 26);
  await page.click("#projection");
  check("俯视投影使用独立坐标", diagram !== await coords());
  await page.click("#projection");
  check("示意投影可逆", diagram === await coords());
  await page.click("#orders-open");
  check("灵动岛订单可达", await page.eval("!document.querySelector('#orders-pop').hidden"));
  await key("Escape");
  await send("Emulation.setDeviceMetricsOverride", {width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await move(422);
  await shot("desktop");
  check("桌面全图 26 个星名", await visibleNames() === 26);
  await send("Emulation.setDeviceMetricsOverride", {width:960,height:540,deviceScaleFactor:1,mobile:false});
  await move(405);
  await wait(4300);
  check("静止后进入静谧", await quiet());
  await move(415);
  await key("i");
  await move(411);
  check("锁定不被移动唤醒", await quiet());
  await key("Escape");
  await key("k", 2);
  await key("i");
  await wait(4300);
  check("搜索焦点保护", await page.eval("document.activeElement.id==='route-search' && !document.body.classList.contains('locked')"));
  await key("Escape");
  const initial = await coords();
  await send("Input.dispatchMouseEvent", {type:"mouseWheel",x:420,y:260,deltaX:0,deltaY:-240});
  await wait(400);
  const zoomed = await coords();
  check("滚轮改变镜头", initial !== zoomed);
  await page.click("#overview");
  check("恢复全图", initial === await coords());
  await page.click("#restore-view");
  check("找回镜头", zoomed === await coords());
  await page.load(await page.eval("location.href"));
  await page.waitFor("document.querySelector('#sky').dataset.ready==='1'");
  await move(415);
  check("重启先展示全图", initial === await coords());
  await page.click("#restore-view");
  check("重启后主动恢复", zoomed === await coords());
  await page.click("#plan-link");
  await shot("plan");
  check("小窗规划星名避开图例与面板", await page.eval(`(() => {
    const obstacles = Array.from(document.querySelectorAll('#route-panel,#map-legend'), e => e.getBoundingClientRect());
    return Array.from(document.querySelectorAll('#map .map-label'), e => e.getBoundingClientRect())
      .every(r => !r.width || obstacles.every(b => r.right <= b.left || r.left >= b.right || r.top >= b.bottom || r.bottom <= b.top));
  })()`));
  await page.eval("document.querySelector('#to').selectedIndex=2; document.querySelector('#to').dispatchEvent(new Event('change'))");
  const destination = await page.eval("document.querySelector('#to').value");
  await page.click("#panel-toggle");
  await page.click("#panel-toggle");
  check("收展保留目的地", destination === await page.eval("document.querySelector('#to').value"));
  await key("Escape");
  await page.click("#restore-view");
  await page.click("#plan-link");
  await key("Escape");
  check("退出规划保留镜头", zoomed === await coords());
  await page.eval(`(${switchLanguage})("en")`);
  await page.click("#overview");
  await shot("english");
  check("小窗英文全图 26 个星名", await visibleNames() === 26);
  const timings = await page.eval(`(async()=>{
    const times=[];
    for(let i=0;i<24;i++){
      const t=performance.now();
      document.querySelector(i%2?'[data-p="home"]':'#plan-link').click();
      await new Promise(requestAnimationFrame);
      times.push(performance.now()-t);
    }
    return times;
  })()`);
  console.log("Route switch to next animation frame (ms)", JSON.stringify(timings));
  await page.eval(`(${switchLanguage})("zh")`);
  await send("Emulation.setDeviceMetricsOverride", {width:1100,height:720,deviceScaleFactor:1,mobile:false});
}
