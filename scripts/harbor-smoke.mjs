import { writeFileSync } from "node:fs";

export async function harborSmoke(page, cdp, session, check) {
  const send = (method, params) => cdp.send(method, params, session);
  const click = selector => page.click(selector);
  const dock = "JSON.parse(localStorage.getItem('astra:navigation:guest')).dock";
  const book = "JSON.parse(localStorage.getItem('astra:orders'))";
  await page.eval("localStorage.clear()");
  await page.reload();
  await send("Emulation.setDeviceMetricsOverride", {width:960,height:540,deviceScaleFactor:1,mobile:false});
  await click("#home-port");
  check("母港初始停靠", await page.eval(dock+"==='home' && document.querySelector('#harbor').open"));
  if (process.env.SHELL_SHOTS) {
    const {data} = await send("Page.captureScreenshot",{format:"png"});
    writeFileSync(process.env.SHELL_SHOTS+"/port.png",Buffer.from(data,"base64"));
  }
  await click("#depart");
  check("规划不移动", await page.eval(dock+"==='home' && !"+book+"?.current"));
  await click("#depart");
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
  await click("#my-ship");
  check("重载保留航行", await page.eval(book+".current?.elapsed>0 && "+dock+"==='home'"));
  await click("#depart");
  check("正式抵达木卫二",await page.waitFor(dock+"==='europa'",13000));
  await click("#leave-port");
  await click("#home-port");
  await click("#depart");
  check("母港不传送",await page.eval(dock+"==='europa' && !"+book+".current"));
  await click("#depart");
  check("正式返航",await page.waitFor(dock+"==='home' && "+book+".history[0].fromId==='europa' && "+book+".history[0].mode==='official'",13000));
  await click("#leave-port");
  await click("#sim-ship");
  check("模拟独立",await page.eval("document.querySelector('#vessel').getAttribute('visibility')==='hidden'"));
}
