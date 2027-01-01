import { readStored, writeStored } from "../core/store";
import { lightPosition } from "../core/prism.ts";
import { motion } from "./home-motion";
import { glass, wireGlass } from "./prism";
import { isEnglish } from "./lang";

type PointerSlot="normal"|"action"|"drag";
type PointerImage={name:string;png:string;x:number;y:number;size:number};
const key="pointer-library";
const slots:PointerSlot[]=["normal","action","drag"];
const selected:Record<PointerSlot,string>={normal:"astra",action:"astra",drag:"astra"};
let images:PointerImage[]=[];
let nearby=true;
try {
  const stored=JSON.parse(readStored(key)??"null");
  if(stored){
    nearby=stored.nearby!==false;
    for(const slot of slots)if(typeof stored.selected?.[slot]==="string")selected[slot]=stored.selected[slot];
    if(Array.isArray(stored.images))images=stored.images.filter((p:PointerImage)=>
      typeof p?.name==="string"&&typeof p.png==="string"&&p.png.startsWith("data:image/png;base64,")&&
      [p.x,p.y,p.size].every(Number.isInteger)&&p.size>=16&&p.size<=96);
  }
}catch{ /* An unreadable cursor library must not block boot. */ }

const urls:string[]=[];
function apply(doc:Document){
  const root=doc.documentElement;
  root.dataset.astraPointer="";
  for(const slot of slots){
    const fallback=slot==="normal"?"default":slot==="action"?"pointer":"move";
    const index=images.findIndex(p=>p.name===selected[slot]);
    const img=images[index];
    const builtIn=slot==="drag"?"url(/atlas/astra-grab.svg) 16 16":"url(/atlas/astra-pointer.svg) 3 2";
    const value=selected[slot]==="system"?fallback:(img&&urls[index]?
      "url("+urls[index]+") "+img.x+" "+img.y:builtIn)+", "+fallback;
    root.style.setProperty("--pointer-"+slot,value);
  }
}
function update(){
  for(const url of urls)URL.revokeObjectURL(url);
  urls.length=0;
  for(const p of images){
    try{
      const bytes=Uint8Array.from(atob(p.png.split(",")[1]),c=>c.charCodeAt(0));
      urls.push(URL.createObjectURL(new Blob([bytes],{type:"image/png"})));
    }catch{urls.push("")}
  }
  for(const doc of [document,...Array.from(document.querySelectorAll("iframe"),f=>f.contentDocument)])if(doc)apply(doc);
}

const installed=new WeakSet<Document>();
export function wirePointers(doc:Document){
  if(installed.has(doc))return;
  installed.add(doc);
  // Use the same bundled stylesheet in WebView2 and its embedded charts.
  const style=doc.createElement("link");
  style.rel="stylesheet";style.href="/atlas/pointers.css";doc.head.append(style);
  if(doc===document)update();else apply(doc);
  wireGlass(doc);
  // Sample only the pointer's immediate neighbourhood. This also avoids
  // lighting controls behind a modal dialog, a clipped list or another page.
  // Only paint UI backgrounds. Map hit targets, including buttons on the
  // flight chart, must never become a tint layer over astronomical features.
  const chart="#map,#system-map,.map-star,.chart-plane,.locator,.bridge-chart,canvas,[data-star]";
  const surfaces="[data-prism],#glass-sample,main section.on:not(#route) .box:not(.timeline-summary),#ops14 .opsh,#ops14 .opstabs,#ops14 .bay,#harbor header,#harbor footer,#astra-preferences>header";
  const actions="button:enabled,a,summary,select:enabled,[role=button]";
  let lit=new Set<HTMLElement>(),panel:HTMLElement|null=null,x=0,y=0,pending=0;
  function unlight(el:HTMLElement,attribute:string){
    el.removeAttribute(attribute);
    for(const prop of ["--near-x","--near-y","--near-weight"])el.style.removeProperty(prop);
  }
  const clear=()=>{
    cancelAnimationFrame(pending);pending=0;
    if(panel)unlight(panel,"data-lit-surface");
    panel=null;
    for(const item of lit)unlight(item,"data-astra-near");
    lit.clear()
  };
  function paint(){
    pending=0;
    if(!doc.documentElement.hasAttribute("data-local-light")){clear();return}
    const hit=doc.elementFromPoint(x,y);
    if(!hit){clear();return}
    const surface=hit.closest(chart)?null:hit.closest<HTMLElement>(surfaces);
    const active=surface&&(surface.id==="glass-sample"||surface.hasAttribute("data-prism")||
      glass.level&&glass.panels&&!surface.closest("[data-surface]:not([data-prism])"))?surface:null;
    const next=new Set<HTMLElement>();
    const step=glass.radius*.8;
    if(nearby)for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1],[.66,.66],[.66,-.66],[-.66,.66],[-.66,-.66]]){
      const point=dx||dy?doc.elementFromPoint(x+dx*step,y+dy*step):hit;
      const item=point?.closest<HTMLElement>(actions);
      if(item&&item!==active&&!item.matches(":focus-visible,[aria-disabled=true],[data-surface],#astra-cog")&&!item.closest(chart+",[inert]"))next.add(item);
    }
    const measure=(item:HTMLElement)=>{
      const r=item.getBoundingClientRect();
      const [px,py]=lightPosition(x,y,r,item.offsetWidth,item.offsetHeight);
      const distance=Math.hypot(Math.max(0,r.left-x,x-r.right),Math.max(0,r.top-y,y-r.bottom));
      return {item,px,py,distance};
    };
    // Read all layout before writing styles. Keep the center in pointer
    // coordinates even on a nearby control, with no snap to its corners.
    const boxes=Array.from(next,measure);
    if(active)boxes.push(measure(active));
    if(panel&&panel!==active)unlight(panel,"data-lit-surface");
    panel=active;
    for(const item of lit)if(!next.has(item))unlight(item,"data-astra-near");
    for(const {item,px,py,distance} of boxes){
      item.style.setProperty("--near-x",px+"px");
      item.style.setProperty("--near-y",py+"px");
      item.style.setProperty("--near-weight",String(Math.max(0,1-distance/glass.radius)));
      item.toggleAttribute(item===panel?"data-lit-surface":"data-astra-near",true);
    }
    lit=next;
  }
  doc.addEventListener("pointermove",e=>{
    if(!glass.reflection||!glass.lightStrength||motion.reduce||motion.quick||e.pointerType!=="mouse"||e.buttons){clear();return}
    x=e.clientX;y=e.clientY;
    if(!pending)pending=requestAnimationFrame(paint);
  },{passive:true,capture:true});
  doc.addEventListener("pointerleave",clear);
  doc.addEventListener("pointercancel",clear,true);
  doc.addEventListener("pointerdown",clear,true);
  doc.addEventListener("scroll",clear,true);
  doc.addEventListener("astra:page",clear);
  doc.addEventListener("visibilitychange",clear);
  doc.addEventListener("toggle",clear,true);
  doc.defaultView?.addEventListener("resize",clear);
  doc.defaultView?.addEventListener("blur",clear);
}

export function pointerSettings(){
  const en=isEnglish(),box=document.createElement("section");
  const label=(zh:string,english:string)=>en?english:zh;
  const status=document.createElement("small");status.setAttribute("role","status");
  function save(){
    const data=JSON.stringify({images,selected,nearby});
    writeStored(key,data);update();
    status.textContent=readStored(key)===data?label("已保存在本机","Saved locally"):label("本次生效，存储空间不足","In use for this session only");
  }
  const head=document.createElement("strong");
  head.textContent=label("指针与靠近反馈","Pointers and highlights");
  const hover=document.createElement("input");hover.type="checkbox";hover.checked=nearby;
  hover.id="pointer-near";
  hover.onchange=()=>{nearby=hover.checked;save()};
  const row=(title:string,control:HTMLElement)=>{
    const l=document.createElement("label");l.append(title,control);box.append(l)
  };
  box.append(head);row(label("附近可点击项发光","Nearby highlights"),hover);
  const menus=slots.map((slot,i)=>{
    const select=document.createElement("select");select.id="pointer-"+slot;
    select.onchange=()=>{selected[slot]=select.value;save()};
    row((en?["Default","Clickable","Dragging"]:["常规指针","可点击项","拖动与抓取"])[i],select);
    return select;
  });
  function populate(){
    for(const [i,menu] of menus.entries()){
      menu.replaceChildren(new Option("Astra","astra"),new Option(label("Windows 默认","Windows default"),"system"),
        ...images.map(p=>new Option(p.name,p.name)));
      menu.value=selected[slots[i]];
    }
  }
  populate();
  const file=document.createElement("input");file.type="file";file.accept=".cur,.ico,.png,.webp,.svg,.gif";file.id="pointer-file";
  const size=document.createElement("select");
  size.id="pointer-size";
  for(const n of [24,32,48,64,96])size.add(new Option(n+" px",String(n)));
  size.value="32";
  const spot=document.createElement("canvas");
  spot.width=spot.height=96;spot.id="pointer-spot";
  const context=spot.getContext("2d")!;
  let image:HTMLImageElement|undefined,x=0,y=0;
  const preview=()=>{
    context.clearRect(0,0,96,96);if(!image)return;
    context.drawImage(image,0,0,96,96);
    const step=96/+size.value;
    context.beginPath();context.arc((x+.5)*step,(y+.5)*step,4,0,2*Math.PI);
    context.strokeStyle="#ff865e";context.lineWidth=2;context.stroke();
    status.textContent=label("点击预览设置热点","Click to set hotspot")+" ("+x+", "+y+")";
  };
  size.onchange=()=>{x=y=0;preview()};
  spot.onclick=e=>{x=Math.floor(e.offsetX*+size.value/spot.clientWidth);y=Math.floor(e.offsetY*+size.value/spot.clientHeight);preview()};
  file.onchange=async()=>{
    image=undefined;preview();
    const source=file.files?.[0];if(!source)return;
    if(source.size>2*1024*1024){status.textContent=label("文件上限 2 MB","2 MB maximum");return}
    const url=URL.createObjectURL(source),im=new Image();
    try{
      im.src=url;await im.decode();
      if(source!==file.files?.[0])return;
      image=im;x=y=0;preview()
    }catch{status.textContent=label("无法解码，请尝试透明 PNG","Could not decode. Try PNG.")}
    finally{URL.revokeObjectURL(url)}
  };
  const use=document.createElement("button");use.type="button";use.textContent=label("保存并设为常规指针","Save as default");
  use.onclick=()=>{
    if(!image||!file.files?.[0])return;
    const temp=document.createElement("canvas");temp.width=temp.height=+size.value;
    temp.getContext("2d")!.drawImage(image,0,0,temp.width,temp.height);
    const name=file.files[0].name+" · "+temp.width+"px";
    const p={name,png:temp.toDataURL(),x,y,size:temp.width};
    images=images.filter(entry=>entry.name!==name).concat(p);
    selected.normal=name;save();populate();
  };
  const tools=document.createElement("details"),summary=document.createElement("summary");
  summary.textContent=label("导入静态光标","Import static cursor");
  tools.append(summary,file,size,spot,use);box.append(tools,status);
  return box;
}
