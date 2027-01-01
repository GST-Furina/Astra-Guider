import { switchLanguage } from "./settings-smoke.mjs";

export async function smokeCaptain(page) {
  await page.eval("localStorage.clear()");
  await page.reload();
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
  const result = await page.eval(`(async () => {
    const get=s=>{const e=document.querySelector(s);if(!e)throw Error("Missing "+s+" "+document.querySelector("section.on")?.innerText.slice(-180));return e};
    const click=s=>get(s).click();
    const enter=(s,v)=>{const e=get(s);e.value=v;e.dispatchEvent(new Event("input"));e.dispatchEvent(new Event("change"))};
    const check=(v,msg)=>{if(!v)throw Error(msg)};
    const account={accountNo:"demo",role:"user",verified:true,command:true,name:"Test"};
    localStorage.setItem("astra:account",JSON.stringify(account));
    click('[data-p="me"]');
    check(!document.querySelector(".captain-flip"),"ordinary user");
    account.role="captain";account.command=false;
    localStorage.setItem("astra:account",JSON.stringify(account));
    click('[data-p="me"]');
    check(!document.querySelector(".captain-flip"),"captain without clearance");
    for(let i=0;i<4;i++)click("#qualification .qual:last-of-type .row button");
    const thumbs=[...document.querySelectorAll(".captain-thumb img")];
    await Promise.all(thumbs.map(img=>img.decode()));
    check(thumbs.length===4&&thumbs.every(img=>img.src.includes("/thumb/")&&img.naturalWidth<=320),"HD thumbnails");
    enter("#qualification .captain-box input","Nova");
    check(!get(".signature-options input").checked && !document.querySelector(".card-signature"),"signature hidden by default");
    click(".signature-options input");
    check(get(".card-signature").lang==="en" || get(".card-signature").getAttribute("lang")==="en","default English signature");
    enter(".signature-options select:nth-child(3)","rose");
    click(".captain-flip");
    get(".signature-options input[type=text]").focus();
    enter(".signature-options input[type=text]","Fu");
    check(document.activeElement===get(".signature-options input[type=text]"),"signature typing focus");
    enter(".signature-options input[type=text]","Furina");
    click("#qualification .captain-box > button.pick.on");
    const data=()=>JSON.parse(localStorage.getItem("astra:demo-wallet:demo"));
    const first=data().card;
    check(first.nickname==="Nova"&&!document.querySelector(".card-signature"),"no owner on front");
    check(first.signature.spelling==="Furina"&&first.signature.ink==="rose","issued signature");
    click(".captain-flip");
    check(get(".card-signature text").textContent==="Furina","signature on reverse");
    click(".signature-options input");
    check(!document.querySelector(".card-signature")&&!data().card.signature.visible,"hidden after issue");
    click(".signature-options input");
    check(data().card.version===first.version && data().card.cvv===first.cvv,"signature independent of credentials");
    check(get(".captain-valid").textContent==="No Expiry","English validity on Chinese card");
    await get(".captain-art img").decode();
    check(get(".captain-no").offsetTop<get(".captain-valid").offsetTop,"number above validity strip");
    check(get(".captain-code").textContent==="••••••","masked");
    click(".captain-visual .captain-row button");
    const gallery=get(".captain-gallery[open]");
    check(get(".captain-gallery .captain-code").textContent==="••••••","masked gallery");
    click(".captain-gallery button");
    await get(".gallery-stage img").decode();
    check(get(".gallery-stage img").naturalHeight===1080,"HD front");
    const width=get(".gallery-stage .captain-art").offsetWidth;
    enter(".captain-gallery input","2");
    check(width>0&&get(".gallery-stage .captain-art").offsetWidth>width,"gallery zoom");
    click(".captain-gallery button:nth-child(2)");
    const detail=get(".gallery-stage img");
    await detail.decode();
    check(detail.src.includes("/chips/detail/")&&Math.min(detail.naturalWidth,detail.naturalHeight)===1024,"HD chip detail");
    gallery.close();
    click("#wallet-open");
    const topup=()=>{
      click('[data-view="topup"]');
      click("#wallet-body .pay-option");
      click("#wallet-body .pay-method");
      enter("#topup-currency","USD");
      enter("#topup-amount","100");
      click("#wallet-body .pay-primary");
      click("#pay-body .pay-primary");
      click("#pay-body .pay-primary");
    };
    topup();
    check(!document.querySelector("#pay-current"),"password bypass");
    click("#pay-body .pay-stage button");
    enter("#pc-set","000001");enter("#pc-set2","000001");
    click("#wallet-body .pay-box button");
    topup();
    const pay=()=>{
      enter("#pay-current","000002");click("#pay-body .pay-primary");
      check(!document.querySelector("#pay-body .pay-actions"),"wrong password");
      enter("#pay-current","000001");click("#pay-body .pay-primary");
      const ok=get("#pay-body .pay-actions .on");
      ok.click();ok.click();
      click("#pay-body .pay-primary");
    };
    pay();
    check(data().balances.USD===100,"topup");
    click("#wallet-back");
    const purchase=amount=>{
      enter("#purchase-currency","CNY");
      enter("#wallet-body .captain-box input",amount);
      click("#wallet-body .captain-box button");
      click("#pay-body .pay-primary");
    };
    purchase("1e-20");
    check(get("#pay-body .pay-primary").disabled&&get("#pay-body").innerText.includes("计算精度"),"precision warning");
    click("#wallet-open");
    for(const outcome of ["fail","cancel","stale"]){
      purchase("10");
      const before=data();
      click("#pay-body .pay-primary");
      enter("#pay-current","000001");click("#pay-body .pay-primary");
      if(outcome==="stale"){
        const stale=data();stale.card.version="rotated";
        localStorage.setItem("astra:demo-wallet:demo",JSON.stringify(stale));
      }
      click("#pay-body .pay-actions button:nth-child("+({fail:2,cancel:3,stale:1}[outcome])+")");
      check(get(".pay-result."+(outcome==="cancel"?"cancel":"fail")),outcome);
      check(data().balances.USD===before.balances.USD&&data().entries.length===before.entries.length,"no debit on "+outcome);
      if(outcome==="stale")localStorage.setItem("astra:demo-wallet:demo",JSON.stringify(before));
      click("#pay-body .pay-primary");
    }
    purchase("10");
    const network=i=>click("#pay-body .pay-option:nth-child("+i+")");
    for(const i of [1,2,3,4,7]){
      network(i);
      check(get("#pay-body .pay-method").disabled&&get("#pay-body .pay-primary").disabled,"restricted network "+i);
    }
    for(const i of [5,6]){
      network(i);click("#pay-body .pay-method");
      check(get("#pay-body select").value==="USD"&&!get("#pay-body .pay-primary").disabled,"allowed network "+i);
    }
    click("#pay-body .pay-primary");pay();
    check(data().balances.USD<100&&data().balances.USD>90,"purchase");
    click('[data-p="me"]');
    click("#qualification .captain-row button:last-child");
    click("#qualification .captain-box > button.pick.on");
    check(data().card.number===first.number&&first.cvv!==data().card.cvv,"reissue");
    check(data().entries.length===5,"history");
    click("#qualification details summary");
    enter("#qualification details select","card");
    const history=get(".captain-history");
    check(history.children.length===2&&history.innerText.includes("已失效")&&!history.innerText.includes(first.number),"filtered history");
    enter("#qualification details select","payment");
    // Base-36 DEMO order numbers may themselves contain FX.
    const payments=data().entries.filter(e=>e.kind==="payment" && e.id);
    const conversion=payments.reduce((text,e)=>text.replaceAll(e.id,""),history.innerText);
    check(conversion.includes("购汇 −")&&!conversion.includes("FX"),"localized conversion: "+conversion);
    const funds=data().balances.USD;
    click("#me .plan button");
    click("#pay-body .pay-primary");network(5);click("#pay-body .pay-method");
    click("#pay-body .pay-primary");pay();
    check(data().balances.USD===funds,"unpriced subscription");
    const id=data().entries[0].id;
    const at=Date.now();
    localStorage.setItem("astra:orders",JSON.stringify({history:[{id:"test",fromId:"sun",toId:"sirius",createdAt:at,updatedAt:at,status:"arrived"}]}));
    for(const lang of ["zh","en"]){
      if(lang==="en")(${switchLanguage})("en");
      click("#qualification details summary");
      for(const kind of ["all","payment","subscription"]){
        enter("#qualification details select",kind);
        const text=get(".captain-history").innerText;
        check(text.split(id).length===2,"subscription appears once in "+kind);
        if(kind==="all")check(text.includes(lang==="zh"?"太阳 → 天狼星 · 已抵达":"Sun → Sirius · Arrived")&&text.includes(new Date(at).toLocaleString(lang==="zh"?"zh-CN":"en-US")),"voyage locale "+lang);
      }
    }
    (${switchLanguage})("zh");
    return "signed, masked, verified, funded, precision, failures, cancellation, stale, networks, duplicate clicks, FX, reissue, subscription grouping, zh/en";
  })()`);
  await page.reload();
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
  await page.click('[data-p="me"]');
  await page.waitFor("document.querySelector('.captain-flip') && !document.querySelector('.card-signature')");
  await page.eval("document.querySelector('.captain-flip').click()");
  await page.waitFor("document.querySelector('.card-signature.writing text')?.textContent === 'Furina'");
  await page.eval("document.querySelector('#wallet-open').click()");
  await page.waitFor("document.querySelector('#pc-set') && document.querySelector('#wallet-body .captain-box')?.innerText.includes('USD')");
  console.log("Captain smoke:", result, "history, reload, password reset");
  return true;
}
