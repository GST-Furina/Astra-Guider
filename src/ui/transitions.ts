import { motion } from "./home-motion.ts";
import { readStored, writeStored } from "../core/store.ts";

const ease="cubic-bezier(.19,.78,.23,1)";
const fade=[{opacity:0},{opacity:1}];
const active=new Set<Animation>();
const last=new WeakMap<Element,Animation>();

// All transitions are decorative. They never gate navigation or a business action.
export function enter(target:Element|null, frames:Keyframe[], duration=280, delay=0, curve=ease) {
  if(!target || motion.reduce) return;
  last.get(target)?.cancel();
  const quick=motion.quick;
  const animation=target.animate(quick?fade:frames,{
    duration:quick?125:duration/motion.speed, delay:quick?0:delay/motion.speed,
    easing:curve, fill:"backwards"
  });
  last.set(target,animation);
  active.add(animation);
  const forget=()=>active.delete(animation);
  animation.finished.then(forget,forget);
  return animation;
}

let endRouteReturn:(()=>void)|undefined;
function cancelTransitions() {
  endRouteReturn?.();
  active.forEach(a=>a.cancel());
  active.clear();
  document.querySelectorAll(".ag-flight-surface").forEach(e=>e.remove());
}

function cascade(parent:Element,selector:string,depth=false) {
  if(motion.quick || motion.reduce) return;
  const list=Array.from(parent.querySelectorAll(selector)).slice(0,20);
  list.forEach((el,i)=>{
    const shift=depth&&motion.space?"perspective(650px) translateZ(-45px) rotateX(7deg)":"none";
    enter(el,[{opacity:0,translate:"0 13px",transform:shift},{opacity:1,translate:"0 0",transform:"none"}],260,Math.min(115,i*24));
  });
}

type Source={left:number;top:number;icon:string;at:number;entry?:string};
let source:Source|undefined;
function remember(button:HTMLElement) {
  const img=button.querySelector("img");
  const r=(img??button).getBoundingClientRect();
  if(!r.width)return;
  source={entry:button.dataset.entry,left:r.left+r.width/2,top:r.top+r.height/2,icon:img?.src??"",at:performance.now()};
}
function origin(){
  const picked=source;
  source=undefined;
  return picked && performance.now()-picked.at<850 ? picked : undefined;
}

function transient(el:HTMLElement,frames:Keyframe[],duration:number) {
  el.classList.add("ag-flight-surface");
  el.ariaHidden="true";
  document.body.append(el);
  const a=enter(el,frames,duration);
  if(!a)el.remove();
  else a.finished.then(()=>el.remove(),()=>el.remove());
}

function connect(source:Source,title:HTMLElement) {
  const to=title.getBoundingClientRect();
  if(!source.icon || !to.width || to.top<0 || to.top>innerHeight) return;
  const icon=new Image();
  icon.src=source.icon;
  icon.alt="";
  const x=source.left-to.left-19,y=source.top-to.top-to.height/2;
  icon.style.left=to.left+4+"px";
  icon.style.top=to.top+to.height/2-15+"px";
  transient(icon,[
    {transform:"translate("+x+"px,"+y+"px) scale(1.3)",opacity:1},
    {transform:"translate("+x*.4+"px,"+(y*.4-20)+"px)",opacity:1,offset:.55},
    {transform:"none",opacity:0}
  ],340);
}

export function openWorkspace(panel:HTMLDialogElement,restored:boolean,overview:boolean) {
  const picked=origin();
  // Keep the island's restore gesture, even when resuming the overview.
  const instant=overview&&(!restored||picked?.entry==="ops");
  panel.toggleAttribute("data-instant",instant);
  panel.showModal();
  if(instant)return;
  const bar=document.querySelector("#island-resume")?.getBoundingClientRect();
  const from=restored&&bar?.width?{left:bar.left+bar.width/2,top:bar.top+bar.height/2}:picked;
  if(!from || !motion.space) {enter(panel,fade,160);return}
  const box=panel.getBoundingClientRect();
  const dx=from.left-box.left-box.width/2,dy=from.top-box.top-box.height/2;
  enter(panel,[
    {translate:dx+"px "+dy+"px",scale:.16,opacity:.1,borderRadius:"85px"},
    {scale:1+.009*motion.bounce,translate:"0 0",opacity:1,offset:.8},
    {scale:1,translate:"0 0",opacity:1}
  ],345);
}

export function minimizeWorkspace(box:DOMRect) {
  if(!motion.space)return;
  const target=document.getElementById("island-resume")?.getBoundingClientRect();
  if(!target?.width)return;
  const glass=document.createElement("div");
  Object.assign(glass.style,{left:box.left+"px",top:box.top+"px",width:box.width+"px",height:box.height+"px"});
  const x=target.left+target.width/2-box.left-box.width/2,y=target.top+target.height/2-box.top-box.height/2;
  transient(glass,[{opacity:.9,transform:"none"},{opacity:.45,transform:"translate("+x+"px,"+y+"px) scale(.05)"}],230);
}

export function enterHarbor(dialog:HTMLDialogElement,scene:HTMLElement) {
  const first=!readStored("port-intro");
  if(!motion.space){enter(dialog,fade,165);return}
  const time=first?690:395;
  enter(dialog,[{opacity:.35,scale:.955},{opacity:1,scale:1}],245);
  enter(scene,[{opacity:.25,scale:first ? .72 : .9},{opacity:1,scale:1}],time);
  enter(dialog.querySelector("footer"),[{opacity:.25,translate:"0 10px"},{opacity:1,translate:"0 0"}],225,55);
  if(!first)return;
  writeStored("port-intro","1");
  const sky=document.createElement("div");
  sky.className="port-warp";
  scene.append(sky);
  const zoom=enter(sky,[{opacity:0,scale:.45},{opacity:motion.shine,scale:1,offset:.38},{opacity:0,scale:1.9}],530,0,"ease-out");
  const remove=()=>sky.remove();
  if(zoom)zoom.finished.then(remove,remove);
  else remove();
}

export function previewMotion(layer:HTMLElement){
  if(motion.reduce)return;
  const t=motion.bounce;
  enter(layer,[{opacity:.3,scale:motion.space ? .96 : 1,translate:"0 12px"},{opacity:1,translate:"0 "+(-4*t)+"px",offset:.7},{translate:"0 0",opacity:1}],365);
  cascade(layer,"label");
}

function traceRoute(){
  const svg=document.querySelector("#map");
  if(!svg || document.querySelector("#system-view:not([hidden])"))return;
  const id=document.querySelector<HTMLSelectElement>("#from")?.value;
  const star=Array.from(svg.querySelectorAll<SVGCircleElement>("circle[data-star]")).find(c=>c.dataset.star===id);
  if(star) enter(star,[{stroke:"var(--go)",strokeWidth:0},{strokeWidth:5,offset:.35},{strokeWidth:0}],390);
  svg.querySelectorAll<SVGPathElement>(".plan.sel path.r").forEach((path,i)=>{
    const length=path.getTotalLength();
    if(length>0)enter(path,[{strokeDasharray:length+" "+length,strokeDashoffset:length},{strokeDasharray:length+" "+length,strokeDashoffset:0}],340,Math.min(i*65,210));
  });
}

// Retire the actual panels in place, keeping the common sky live and interactive.
// Only the route-specific SVG strokes need a snapshot before the map redraws.
function returnToSky(main:HTMLElement){
  const map=main.querySelector<SVGSVGElement>("#map")!;
  const system=!!main.querySelector("#system-view:not([hidden])");
  const ink=document.createElementNS(map.namespaceURI!,"g");
  ink.classList.add("ag-route-ink");
  ink.setAttribute("aria-hidden","true");
  if(!system){
    for(const layer of map.querySelectorAll(".route-ink,#ship")) ink.append(layer.cloneNode(true));
    ink.querySelectorAll("[id]").forEach(el=>el.removeAttribute("id"));
    map.append(ink);
  }
  main.classList.add("ag-route-return");
  const retiring=document.querySelectorAll<HTMLElement>("#nav,#rail,#route,#system-view:not([hidden]),#flight-hud:not([hidden]),#map-legend,#fit");
  const total=motion.quick?125:Math.min(300,Math.max(180,250/motion.speed));
  const animations:Animation[]=[];
  function run(el:Element,frames:Keyframe[],end:number,delay=0,curve=ease){
    const a=el.animate(frames,{id:"ag-route-"+(el.id||el.classList[0]),duration:total*(end-delay),delay:total*delay,easing:curve,fill:"both"});
    animations.push(a);
    return a;
  }
  const out=[{opacity:1},{opacity:0}];
  for(const el of retiring){
    el.classList.add("ag-retiring");
    el.inert=true;
    run(el,out,.77,0,"cubic-bezier(.3,0,.42,1)");
  }
  if(!system)run(ink,out,.75,0,"ease-in-out");
  if(motion.space)run(main.querySelector("#route-panel")!,[{translate:"0 0"},{translate:"-8px 0"}],.77,0,"ease-in-out");
  if(!motion.quick){
    const reveal=(el:Element,y:number,start:number)=>run(el,motion.space
      ? [{opacity:0,translate:"0 "+y+"px"},{opacity:1,translate:"0 0"}] : fade,1,start);
    reveal(main.querySelector("#liquid-dock")!,7,.23);
  }
  const sky=run(map.querySelector(".star-field")!,[{opacity:system?0:.47},{opacity:1}],1,0,"cubic-bezier(.2,.45,.25,1)");
  function finish(){
    if(endRouteReturn!==finish)return;
    endRouteReturn=undefined;
    animations.forEach(a=>a.cancel());
    ink.remove();
    main.classList.remove("ag-route-return");
    for(const el of retiring){
      el.classList.remove("ag-retiring");
      el.inert=document.body.classList.contains("locked") && el.matches("#rail,#nav");
    }
  }
  endRouteReturn=finish;
  sky.finished.then(finish,finish);
}

function navigate(){
  let page=document.querySelector("main")?.dataset.page;
  let scheduled=0;
  const main=document.querySelector("main")!;
  let previous="",previousScroll=0,scroll=0;
  document.addEventListener("astra:before-page",()=>{scroll=main.scrollTop});
  document.addEventListener("astra:page",event=>{
    const next=(event as CustomEvent<string>).detail;
    const from=origin();
    if(next===page)return;
    cancelAnimationFrame(scheduled);
    cancelTransitions();
    const back=next==="home" || (next===previous && (page==="identity" || page==="pay" || page==="wallet"));
    if(back && next!=="home")main.scrollTop=previousScroll;
    previous=page??"";
    previousScroll=scroll;
    page=next;
    if(previous==="route" && next==="home" && !motion.reduce && !document.hidden){
      returnToSky(main);
      return;
    }
    if(motion.reduce||motion.quick)return;
    const section=document.getElementById(next);
    if(!section)return;
    if(back){
      enter(section,fade,Math.min(105,130*motion.speed));
      return;
    }
    const heading=section.querySelector<HTMLElement>("h1,.ship-head h2");
    if(from && heading && motion.space)connect(from,heading);
    if(next==="route"){
      enter(section.querySelector("#route-panel"),[{opacity:0,translate:"-22px 0"},{opacity:1,translate:"0 0"}],265);
      scheduled=requestAnimationFrame(traceRoute);
    }else if(next==="fleet"){
      cascade(section,".ship-card",true);
    }else if(next==="me"){
      cascade(section,".box");
    }else if(next!=="rank" && next!=="wallet"){
      enter(section,fade,175);
    }
  });
}

export function initTransitions(){
  navigate();
  document.addEventListener("visibilitychange",()=>{if(document.hidden) endRouteReturn?.()});
  const html=document.documentElement;
  new MutationObserver(()=>{if(motion.reduce||motion.quick)cancelTransitions()})
    .observe(html,{attributes:true,attributeFilter:["data-motion"]});
  document.addEventListener("click",event=>{
    const button=(event.target as Element).closest<HTMLElement>("[data-entry],#island-resume");
    if(button)remember(button);
    else if(event.isTrusted)source=undefined;
  },true);
  let lit:HTMLElement|null=null;
  function clear(){
    lit?.classList.remove("ag-lit");
    lit=null;
  }
  document.addEventListener("pointermove",e=>{
    const target=(e.target as Element).closest<HTMLElement>(".ag-slot,.pick,.wallet-card,.ship-card,.palettes button,.bridge-link,.bridge-card,#harbor button");
    if(lit!==target)clear();
    if(!target||motion.reduce||motion.quick||!motion.shine||target.matches(":disabled")){clear();return}
    lit=target;
    const box=target.getBoundingClientRect();
    target.style.setProperty("--glint-x",e.clientX-box.left+"px");
    target.style.setProperty("--glint-y",e.clientY-box.top+"px");
    target.classList.add("ag-lit");
  },{passive:true});
  document.addEventListener("pointerleave",clear);
  document.addEventListener("pointerout",e=>{
    if(lit && (!(e.relatedTarget instanceof Node)||!lit.contains(e.relatedTarget)))clear();
  });
  window.addEventListener("blur",clear);
}
