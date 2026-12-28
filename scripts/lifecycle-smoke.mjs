// Uses the smoke runner's disposable Edge profile. Only lab:v1 receives fixtures.
export async function lifecycleSmoke(page,check) {
  await page.reload();
  if(!await page.waitFor("!!document.querySelector('[data-entry=ops]')&&!document.querySelector('#boot')",10000))throw Error("Dock not ready");
  const click=async(op,val)=>{
    const q='#ops14 [data-op="'+op+'"]'+(val===undefined?'':'[data-val="'+val+'"]');
    if(!await page.waitFor('!!document.querySelector('+JSON.stringify(q)+')',6000)) throw Error('missing '+q);
    await page.eval('(()=>{const b=document.querySelector('+JSON.stringify(q)+');window.oldButton=b;b.click()})()');
    if(!await page.waitFor('!window.oldButton.isConnected',5000))throw Error("no refresh: "+op);
  };
  await page.eval(`window.confirm=()=>true;document.querySelector('[data-entry=ops]').click()`);
  await click("labOpen");await click("labFleet");await click("tab",1);
  await click("cover");await click("endCover");await click("retire");await click("undo");
  await click("labExit");
  const db=fn=>page.eval(`new Promise((resolve,reject)=>{
    const r=indexedDB.open('astra-flight-14');
    r.onsuccess=()=>{
      const tx=r.result.transaction('accounts','readwrite'), t=tx.objectStore('accounts'),q=t.get('lab:v1');
      let result;
      q.onsuccess=()=>{const s=q.result.pilot,v=s.fleet[0];result=(${fn})();t.put(q.result,'lab:v1')};
      tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error)
    }
  })`);
  check("投保退保和撤销注销",await db('()=>{Object.assign(v,{antiNg:1,gift:10,bought:0.000001});return !v.retire&&!v.insured&&s.balance===4998000000000000000n}'));
  await click("labOpen");await click("tab",1);await click("custody");await click("sellAll");await click("labExit");
  check("母港托管和尾数出售",await db(`()=>{const ok=!v.bought&&!v.antiNg&&s.anti===0.000001&&v.gift===10;
    v.dock="station-tianshu";v.gift=999000;
    s.stocks={[v.dock]:{day:Math.floor(Date.now()/86400000),fuel:2000,power:48}};return ok}`));
  await click("labOpen");await click("tab",2);
  check("低库存天枢签约前",await page.eval("document.querySelector('#ops14').innerText.includes('4.15548 CR')"));
  await click("contract");await click("orderPort");await click("endContract");await click("finishPort");
  check("锁价后解约仍按原价结算",await db('()=>v.bought===1000&&!s.contracts[v.dock]&&s.log[0].cr===-3462900000000000n'));
  await click("labExit");
  await db('()=>{v.dock="home";return true}');
  await click("labOpen");await click("tab",1);await click("sellAll");await click("retire");
  await click("labOpen");await click("labTime");await click("tab",1);await click("remove");
  check("到期回收与历史记录",await db("()=>s.fleet.length===0&&s.retired.length===1"));
  await click("labOpen");await click("labReset");await click("labExit");
}
