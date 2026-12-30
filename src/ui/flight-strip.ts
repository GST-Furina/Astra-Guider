import { sources, type FlightStrip } from "./island-actions.ts";
import { isEnglish } from "./lang";

export function durationText(seconds:number) {
  const n=Math.max(0,Math.ceil(seconds));
  return (n>=3600?Math.floor(n/3600)+":":"")+String(Math.floor(n/60)%60).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
}
const tr=(zh:string,en:string)=>isEnglish()?en:zh;
function fromChart(root:HTMLElement): FlightStrip|undefined {
  const doc=root.closest("dialog.course-window")?.querySelector("iframe")?.contentDocument;
  if (!doc || !doc.body?.classList.contains("running")) return;
  const text=(id:string)=>doc.getElementById(id)?.textContent??"";
  const pause=doc.getElementById("pause"), seek=doc.querySelector<HTMLInputElement>("#seek");
  if (!pause||!seek) return;
  const key="map:"+text("sector")+":"+text("startName")+":"+text("endName");
  const paused=pause.dataset.name==="play";
  const done=pause.hidden||pause.dataset.name==="replay";
  return {key,title:text("status")+" · "+text("now"),speed:text("speed"),eta:text("eta"),
    progress:Number(seek.value)/10000,paused,
    toggle:done?undefined:(expected)=>{if(paused===expected)pause.click()},
    locate:()=>{doc.getElementById("locate")?.click();doc.defaultView?.focus()}};
}

// Read the owning clock. Never accumulate elapsed time from UI ticks, which
// are deliberately throttled and can be suspended while the window is hidden.
export function initFlightStrip(root:HTMLElement,collapse:()=>void) {
  const strip=document.createElement("div");
  strip.id="island-flight";
  strip.hidden=true;
  strip.innerHTML='<div><strong></strong><small></small></div><button type="button" id="island-play"></button><button type="button" id="island-locate"></button><progress max="1"></progress>';
  const title=strip.querySelector("strong")!, info=strip.querySelector("small")!;
  const bar=strip.querySelector("progress")!;
  const play=strip.querySelector<HTMLButtonElement>("#island-play")!;
  const locate=strip.querySelector<HTMLButtonElement>("#island-locate")!;
  root.append(strip);
  let last:FlightStrip|undefined;
  function read(){
    const chart=fromChart(root);
    if(chart)return chart;
    if(root.closest("dialog.course-window"))return;
    for(const id of ["public","simulation","private"]){
      const value=sources.get(id)?.();
      if(value)return value;
    }
  }
  function write(node:HTMLElement,value:string){
    if(node.textContent!==value)node.textContent=value;
  }
  function refresh(){
    if(document.hidden)return;
    const now=read();
    last=now;
    if(strip.hidden===!!now)strip.hidden=!now;
    const frame=root.closest("dialog.course-window")?.querySelector("iframe");
    frame?.contentDocument?.body?.toggleAttribute("data-flight-strip",!!now&&!root.hasAttribute("data-compact"));
    if(!now)return;
    write(title,now.title);
    if(title.title!==now.title)title.title=now.title;
    const percent=Math.floor(now.progress*100);
    write(info,now.speed+"  ·  "+tr("剩余 ","ETA ")+now.eta+"  ·  "+percent+"%");
    if(bar.value!==now.progress)bar.value=now.progress;
    if(bar.ariaLabel!==now.title)bar.ariaLabel=now.title;
    if(play.hidden===!!now.toggle)play.hidden=!now.toggle;
    write(play,now.paused?tr("继续","Resume"):tr("暂停","Pause"));
    write(locate,tr("导航","Guide"));
    locate.title=tr("返回导航并跟随","Return to guidance");
  }
  play.onclick=()=>{
    const live=read();
    if(last&&last.key===live?.key&&live.paused===last.paused)live.toggle?.(last.paused);
    refresh();
  };
  locate.onclick=()=>{
    const live=read();
    if(live&&last?.key===live.key){
      collapse();
      live.locate();
    }
  };
  for(const type of ["visibilitychange","astra:orders","astra:home-data","astra:page"])
    document.addEventListener(type,refresh);
  new MutationObserver(refresh).observe(root,{attributes:true,attributeFilter:["data-compact","data-view"]});
  window.setInterval(refresh,250);
  refresh();
}
