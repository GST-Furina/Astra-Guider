import {flightDeck} from "./flight-deck.ts";
import {flightVisuals} from "./express.ts";
import { priorities, rates, standardGuidance, type Guidance, type PlaySettings, type Priority } from "../core/route-guidance.ts";
import { readStored, writeStored } from "../core/store.ts";
import { isEnglish } from "./lang.ts";
import { inPilotView, markerSettings, setPilotView } from "./pilot-view.ts";

type Preferences = Guidance & PlaySettings & {
  priority:Priority;
  notice:"ask"|"auto"|"notify"|"off";
};
const defaults:Preferences = {...standardGuidance,pace:"standard",effects:"smart",rate:1,priority:"balanced",notice:"ask",cruiseSpeed:0};
const key="route:flight-settings";
const styles=["oblique","heading","fixed"] as const;
const paces=["quick","standard","immersive"] as const;
const effects=["smart","full","skip"] as const;
const notices=["ask","auto","notify","off"] as const;
function loadSettings():Preferences {
  const next={...defaults};
  try {
    const p=JSON.parse(readStored(key)??"{}");
    for (const field of ["auto","locked"] as const) if(typeof p[field]==="boolean")next[field]=p[field];
    if(priorities.includes(p.priority))next.priority=p.priority;
    if(styles.includes(p.style))next.style=p.style;
    if(paces.includes(p.pace))next.pace=p.pace;
    if(notices.includes(p.notice))next.notice=p.notice;
    if(effects.includes(p.effects))next.effects=p.effects;
    if(rates.includes(p.rate))next.rate=p.rate;
    const numeric=(n:number,a:number,b:number,d:number)=>Number.isFinite(n)?Math.min(b,Math.max(a,n)):d;
    next.bias=numeric(p.bias,.05,20,1);
    next.zoom=numeric(p.zoom,.05,160,3);
    next.tilt=numeric(p.tilt,0,60,35);
    next.anchor=numeric(p.anchor,40,78,65);
  } catch { /* Ignore an unreadable setting without touching the order book. */ }
  return next;
}
export const guidance = loadSettings();
guidance.foldView=readStored("fold-view")==="rapid"?"rapid":"original";
function setFoldView(value:string){
  guidance.foldView=value==="rapid"?"rapid":"original";
  writeStored("fold-view",guidance.foldView);
  document.querySelectorAll<HTMLSelectElement>("select[data-fold-view]").forEach(s=>s.value=guidance.foldView!);
  document.dispatchEvent(new Event("astra:worm-view"));
}
export function foldSelector(){
  const s=document.createElement("select");s.dataset.foldView="";
  s.add(new Option(tr("快速跃迁 · 冰蓝压缩","Rapid · compression"),"rapid"));
  s.add(new Option(tr("原版动画 · 空间折跃","Original · fold"),"original"));
  s.value=guidance.foldView!;s.onchange=()=>setFoldView(s.value);return s;
}
guidance.wormView=readStored("worm-view")==="rapid"?"rapid":"original";
export function setWormView(mode:string) {
  guidance.wormView=mode==="rapid"?"rapid":"original";
  writeStored("worm-view",guidance.wormView);
  for(const box of document.querySelectorAll<HTMLSelectElement>("select[data-worm-view]"))box.value=guidance.wormView;
  document.dispatchEvent(new Event("astra:worm-view"));
}
if(typeof window!=="undefined")window.addEventListener("storage",event=>{
  if(event.key==="astra:worm-view")setWormView(event.newValue??"original");
  if(event.key==="astra:fold-view")setFoldView(event.newValue??"original");
});
export function wormSelector(){
  const box=document.createElement("select");
  box.dataset.wormView="";
  box.add(new Option(isEnglish()?"Fast fly-through":"快速掠过 · 星图流光","rapid"));
  box.add(new Option(isEnglish()?"Original animation":"原版动画 · 引力环","original"));
  box.value=guidance.wormView??"original";
  box.onchange=()=>setWormView(box.value);
  return box;
}
export const saveGuidance = ()=>writeStored(key,JSON.stringify(guidance));
const tr=(zh:string,en:string)=>isEnglish()?en:zh;
const labels = [
  ["综合推荐","Balanced"],["耗时优先","Fastest"],["节能优先","Energy"],["费用优先","Cost"],
  ["距离最短","Distance"],["安全优先","Safety"],["折跃优先","Fold"],["虫洞优先","Gates"],
  ["避免特殊航段","Fewer transfers"],["途经补给","Supplies"],["观光优先","Scenic"]
] as const;
type Actions={
  changed:(rerank:boolean)=>void;
  setRate:(rate:number)=>void;
  setView:(view:string)=>void;
  currentZoom:()=>number;
  busy:()=>boolean;
  inspectTraffic:()=>void;
  togglePilot:()=>void;
};
export function setupNavigation(hud:HTMLElement,panel:HTMLElement,actions:Actions) {
  void import("./route-navigation.css");
  const create=(s:string)=>{
    const b=document.createElement("button");
    b.type="button";b.className="pick small";b.textContent=s;
    return b;
  };
  const label=(first:string,control:HTMLElement)=>{
    const item=document.createElement("label");
    item.append(first,control);
    return item;
  };
  const row=document.createElement("div");
  row.id="route-pref";
  const sort=document.createElement("select");
  sort.id="route-priority";
  const settings=create("");
  settings.id="route-settings";
  const openHud=create("");
  openHud.id="hud-camera";
  const pilot=create("");
  pilot.id="hud-pilot";
  pilot.onclick=actions.togglePilot;
  const play=create("");
  play.id="pilot-play";
  play.onclick=()=>document.getElementById("go")?.click();
  hud.querySelector(".hud-head")!.append(pilot,play);
  const traffic=create("");
  traffic.id="route-traffic";
  traffic.onclick=actions.inspectTraffic;
  row.append(sort,traffic,settings);
  panel.querySelector(".ctl.sub")!.after(row);
  hud.querySelector(".hud-head")!.insertBefore(openHud,hud.querySelector("#hud-toggle"));
  const rate=document.createElement("select");
  rate.id="hud-rate";
  for(const v of rates)rate.add(new Option(v+"×",String(v)));
  const views=document.createElement("select");
  const thrust=document.createElement("select");
  thrust.id="hud-thrust";
  thrust.onchange=()=>{
    guidance.cruiseSpeed=Number(thrust.value);
    actions.changed(false);
  };
  views.id="hud-view";
  const switches=hud.querySelector(".hud-scales")!;
  switches.after(rate,thrust,views);
  const next=document.createElement("div");
  next.id="hud-direction";
  const eta=document.createElement("span");
  eta.id="hud-eta";
  const cue=document.createElement("span");
  cue.id="hud-cue";
  next.append(cue,eta);
  const road=document.createElement("div");
  road.id="hud-road";
  road.hidden=true;
  const turn=document.createElement("div");
  turn.id="hud-turn";turn.hidden=true;
  hud.querySelector(".hud-body")!.prepend(next,turn,road);
  const deck=flightDeck(hud,rate,eta,cue);
  const alert=document.createElement("div");
  alert.id="hud-event";
  alert.hidden=true;
  alert.setAttribute("role","status");
  hud.append(alert);
  let lastView="free";
  function mode(newMode:string) {
    lastView=newMode;
    views.value=newMode;
  }
  function refresh() {
    sort.disabled=actions.busy();
    sort.value=guidance.priority;
    rate.value=String(guidance.rate);
    thrust.value=String(guidance.cruiseSpeed||0);
    views.value=lastView;
  }
  function localize() {
    deck();
    sort.ariaLabel=tr("航线排序偏好","Route preference");
    sort.replaceChildren(...priorities.map((v,i)=>new Option(tr(labels[i][0],labels[i][1]),v)));
    traffic.textContent=tr("路况","Traffic");
    settings.textContent=tr("导航设置","Settings");
    openHud.textContent=tr("设置","Settings");
    setPilotView(inPilotView);
    rate.ariaLabel=tr("播放倍速","Playback speed");
    thrust.ariaLabel=tr("模拟巡航速度","Cruise speed");
    thrust.replaceChildren(new Option(tr("自动航速","Auto speed"),"0"),...[.5,.75,1,1.25,1.5].map(n=>new Option(n*100+"%",String(n))));
    views.ariaLabel=tr("跟随视角","Camera");
    views.replaceChildren(
      new Option(tr("倾斜跟随","Oblique"),"oblique"),new Option(tr("正向跟随","Heading"),"heading"),
      new Option(tr("固定方向","North up"),"fixed"),new Option(tr("全程概览","Overview"),"overview"),
      new Option(tr("自由浏览","Free"),"free"));
    refresh();
  }
  sort.onchange=()=>{
    if(actions.busy())return refresh();
    guidance.priority=sort.value as Priority;
    saveGuidance();actions.changed(true);
  };
  rate.onchange=()=>actions.setRate(Number(rate.value));
  views.onchange=()=>actions.setView(views.value);
  const dialog=document.createElement("dialog");
  dialog.id="guidance-settings";
  document.body.append(dialog);
  function open(){
    const title=document.createElement("strong");
    title.textContent=tr("导航设置","Navigation");
    const shut=create("×");
    shut.ariaLabel=tr("关闭","Close");
    shut.onclick=()=>dialog.close();
    const head=document.createElement("div");
    head.append(title,shut);
    dialog.replaceChildren(head);
    function update(){
      saveGuidance(); refresh(); actions.changed(false);
    }
    function select(field:"pace"|"effects"|"style"|"notice",title:string,values:readonly string[],text:string[]){
      const box=document.createElement("select");
      box.id="guidance-"+field;
      values.forEach((v,i)=>box.add(new Option(text[i],v)));
      box.value=guidance[field];
      box.onchange=()=>{
        if(field==="style")actions.setView(box.value);
        else Object.assign(guidance,{[field]:box.value});
        update();
      };
      dialog.append(label(title,box));
    }
    const en=isEnglish();
    select("style",tr("默认跟随","Follow mode"),styles,en?["Oblique","Heading","North up"]:["倾斜","正向","固定方向"]);
    select("pace",tr("航行节奏","Flight pace"),paces,en?["Quick","Standard","Immersive"]:["快速","标准","沉浸"]);
    select("effects",tr("特殊动画","Transfers"),effects,en?["Smart","Full","Skip · map transit"]:["智能播放","完整播放","跳过长动画 · 星图快掠"]);
    const worm=wormSelector();
    dialog.append(label(tr("虫洞穿越","Wormhole"),worm));
    dialog.append(label(tr("舰载跃迁","Ship jump"),foldSelector()));
    const quality=document.createElement("select");quality.id="flight-quality";
    [tr("自适应","Adaptive"),tr("轻量","Light"),tr("精细","High")].forEach((t,i)=>quality.add(new Option(t,["auto","low","high"][i])));
    quality.value=flightVisuals.quality;
    quality.onchange=()=>writeStored("flight-quality",flightVisuals.quality=quality.value);
    const shake=document.createElement("input");shake.type="checkbox";shake.id="flight-shake";
    shake.checked=flightVisuals.shake;
    shake.onchange=()=>{flightVisuals.shake=shake.checked;writeStored("flight-shake",shake.checked?"on":"off")};
    dialog.append(label(tr("粒子画质","Particle quality"),quality),label(tr("轻微出跃震动","Subtle exit shake"),shake));
    select("notice",tr("自由浏览时","While exploring"),notices,en?["Ask","Auto-watch","Notify","Off"]:["提前询问","自动观看","仅提醒","忽略"]);
    for (const field of ["auto","locked"] as const) {
      const check=document.createElement("input");
      check.id="guidance-"+field;check.type="checkbox";check.checked=guidance[field];
      check.onchange=()=>{
        if(field==="auto"&&!check.checked)guidance.zoom=actions.currentZoom();
        guidance[field]=check.checked;
        update();
      };
      dialog.append(label(field==="auto"?tr("智能缩放","Smart zoom"):tr("锁定倾角","Lock tilt"),check));
    }
    for(const field of ["tilt","anchor"] as const) {
      const box=document.createElement("span");
      const slider=document.createElement("input"),readout=document.createElement("output");
      slider.id="guidance-"+field;slider.type="range";
      slider.min=field==="tilt"?"0":"40";slider.max=field==="tilt"?"60":"78";
      slider.value=String(guidance[field]);
      const display=()=>readout.textContent=slider.value+(field==="tilt"?"°":"%");
      slider.oninput=()=>{guidance[field]=Number(slider.value);display();update()};
      display();box.append(slider,readout);
      dialog.append(label(field==="tilt"?tr("巡航倾角","Tilt"):tr("舰位高度","Vessel position"),box));
    }
    const message=document.createElement("p");
    message.textContent=tr("轻拖松手回正，拖远自由浏览，按 F 恢复跟随。右键拖动环绕星舰，滚轮调整远近。虚线光标预示约 2 秒后的航迹。","Drag a little to peek, farther to explore. F restores tracking. Right-drag to orbit, scroll to zoom. The dashed marker looks about 2 seconds ahead.");
    const reset=create(tr("恢复默认","Reset defaults"));
    reset.id="guidance-reset";
    reset.onclick=()=>{
      const priority=actions.busy()?guidance.priority:defaults.priority;
      Object.assign(guidance,defaults,{priority});
      setWormView("original");
      setFoldView("original");
      flightVisuals.quality="auto";flightVisuals.shake=true;
      writeStored("flight-quality","auto");writeStored("flight-shake","on");
      saveGuidance();actions.setRate(1); actions.setView(guidance.style);
      actions.changed(!actions.busy());open();
    };
    dialog.append(markerSettings(()=>actions.changed(false)),message,reset);
    if(!dialog.open)dialog.showModal();
  }
  settings.onclick=openHud.onclick=open;
  document.addEventListener("astra:worm-view",()=>actions.changed(false));
  localize();
  return {localize,refresh,mode,alert,cue,eta,rate,road,play,turn};
}
