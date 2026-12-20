import { writeFileSync } from "node:fs";

export async function harborSmoke(page, cdp, session, check) {
  const send = (method, params) => cdp.send(method, params, session);
  const click = selector => page.click(selector);
  // Compare the actual SVG nose (-Y) with the course, independent of camera pan.
  const aligned = (ship, path) => page.eval(`(() => {
    const vessel = document.querySelector('${ship}');
    const course = document.querySelector('${path}');
    if (!course || !vessel || !vessel.getClientRects().length) return false;
    const a = course.getPointAtLength(0), b = course.getPointAtLength(course.getTotalLength());
    const m = vessel.getCTM(), line = course.getCTM();
    const p = a.matrixTransform(line), q = b.matrixTransform(line);
    const dx = q.x - p.x, dy = q.y - p.y;
    return (-m.c*dx - m.d*dy) / (Math.hypot(m.c,m.d)*Math.hypot(dx,dy)) > 0.99999;
  })()`);
  const dock = "JSON.parse(localStorage.getItem('astra:navigation:guest')).dock";
  const book = "JSON.parse(localStorage.getItem('astra:orders'))";
  await page.eval("localStorage.clear()");
  await page.reload();
  if (!await page.waitFor("!!document.querySelector('#harbor') && !document.querySelector('#boot')", 8000))
    throw Error("Harbor not ready after reload");
  await send("Emulation.setDeviceMetricsOverride", {width:960,height:540,deviceScaleFactor:1,mobile:false});
  // Create the operations account before the first legacy voyage so this
  // verifies reconciliation, not just the initial dock of a new account.
  await click("#ops-open");
  check("航务本人初始位置", await page.waitFor("document.querySelector('#ops14[open] .opsmeta')?.textContent.includes('HOME')", 5000));
  await click('#ops14 [data-op="close"]');
  await click("#home-port");
  check("母港初始停靠", await page.eval(dock+"==='home' && document.querySelector('#harbor').open"));
  check("母港使用 C06 原图", await page.waitFor("document.querySelector('#home-scene img').naturalWidth===1672 && document.querySelector('#home-scene').clientHeight>0 && !document.querySelector('#harbor svg').clientWidth", 5000));
  if (process.env.SHELL_SHOTS) {
    const {data} = await send("Page.captureScreenshot",{format:"png"});
    writeFileSync(process.env.SHELL_SHOTS+"/port.png",Buffer.from(data,"base64"));
  }
  await click("#depart");
  check("规划切回航行图", await page.eval("document.querySelector('#home-scene').hidden && document.querySelector('#harbor svg').clientWidth>0"));
  check("规划不移动", await page.eval(dock+"==='home' && !"+book+"?.current"));
  await click("#depart");
  await page.waitFor(book+".current?.status==='flying'", 3000);
  check("正式出港舰首沿航线", await aligned("#vessel","#course"));
  const pos = "document.querySelector('#vessel').getAttribute('transform')";
  const before = await page.eval(pos);
  const move = (type,x,buttons) => send("Input.dispatchMouseEvent",{type,x,y:220,buttons,button:"left",clickCount:1});
  await move("mousePressed",460,1);
  await move("mouseMoved",540,1);
  await move("mouseReleased",540,0);
  check("拖动脱离",await page.eval("document.querySelector('#track').ariaPressed==='false'"));
  await click("#track");
  check("恢复跟随与实时位置",await page.eval("document.querySelector('#track').ariaPressed==='true'") && before!==await page.eval(pos));
  await click("#leave-port");
  await page.reload();
  if (!await page.waitFor("!!document.querySelector('#harbor') && !document.querySelector('#boot')", 8000))
    throw Error("Harbor not ready after reload");
  await click("#ops-open");
  check("旧单占用本人并可从航务中心恢复", await page.waitFor("!!document.querySelector('#ops14[open] [data-op=old]') && !document.querySelector('#ops14 [data-op=book]')", 5000));
  await click("#ops14 [data-op=old]");
  check("重载保留航行", await page.eval(book+".current?.elapsed>0 && "+dock+"==='home'"));
  await click("#depart");
  check("正式抵达木卫二",await page.waitFor(dock+"==='europa'",13000));
  await click("#leave-port");
  await click("#ops-open");
  check("旧单抵达同步航务本人位置", await page.waitFor("/木卫二|Europa/.test(document.querySelector('#ops14[open] .opsmeta')?.textContent)", 5000));
  await click('#ops14 [data-op="close"]');
  await click("#home-port");
  await click("#depart");
  check("母港不传送",await page.eval(dock+"==='europa' && !"+book+".current"));
  await click("#depart");
  check("返航舰首反向对齐", await aligned("#vessel","#course"));
  check("正式返航",await page.waitFor(dock+"==='home' && "+book+".history[0].fromId==='europa' && "+book+".history[0].mode==='official'",13000));
  await click("#leave-port");
  await click("#sim-ship");
  check("模拟独立",await page.eval("document.querySelector('#vessel').getAttribute('visibility')==='hidden'"));
  await click("#leave-port");
  const select = (selector, value) => page.eval(`(() => {
    const el = document.querySelector('${selector}');
    el.value = '${value}';
    el.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await click("#plan-link");
  await select("#from","sun");
  await select("#to","proxima");
  await click("#go");
  check("模拟航行舰首与当前投影航线一致", await aligned("#ship","#map .plan.sel path"));
  await click("#projection");
  check("切换投影后舰首仍与航线一致", await aligned("#ship","#map .plan.sel path"));
  await click("#projection");
  await click("#stop");
  await select("#to","sirius");
  await select("#sim-stops select","barnard");
  await select("#sim-stops select","proxima");
  await click("#sim-stops div button:nth-of-type(2)");
  await click("#go");
  check("模拟航行按调整后的顺序保存", await page.eval(book+".current?.waypoints?.join() === 'proxima,barnard'"));
  await click("#stop");
  await click('[data-p="home"]');
  await click("#my-ship");
  await select("#official-stops select","io");
  await select("#official-stops select","europa");
  await select("#destination","mars");
  await click("#depart");
  await click("#depart");
  await click("#depart");
  await select("#redirect","europa");
  await click("#change-course");
  check("拒绝相邻重复，保留原航程",await page.eval("!"+book+".current.redirect && "+book+".current.toId==='mars'"));
  await select("#redirect","jupiter");
  await click("#change-course");
  if (process.env.SHELL_SHOTS) {
    const {data} = await send("Page.captureScreenshot",{format:"png"});
    writeFileSync(process.env.SHELL_SHOTS+"/reroute.png",Buffer.from(data,"base64"));
  }
  await click("#change-course");
  check("改航等待当前段结束",await page.eval(book+".current.redirect==='jupiter' && "+book+".current.toId==='mars'"));
  await click("#leave-port");
  await page.reload();
  if (!await page.waitFor("!!document.querySelector('#harbor') && !document.querySelector('#boot')", 8000))
    throw Error("Harbor not ready after reload");
  await click("#my-ship");
  await click("#depart");
  check("重开改航订单后已续飞", await page.eval("document.querySelector('#harbor').open && document.querySelector('#depart').textContent==='暂停'"));
  check("段末改航保留第二站",await page.waitFor(book+".current?.legIndex===1 && "+book+".current.toId==='jupiter' && "+book+".current.waypoints[1]==='europa'",13000));
  check("依次飞完并归档",await page.waitFor(dock+"==='jupiter' && "+book+".history[0].waypoints.join()==='io,europa'",24000));
}
