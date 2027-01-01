import { readStored, writeStored } from "../core/store";
import { foldSelector, wormSelector } from "./route-navigation";
import { openCourse } from "./course-view";
import { applyLang, isEnglish, onLangChange } from "./lang";
import { glassSettings } from "./prism";
import { pointerSettings, wirePointers } from "./pointers";
import "./surface.css";

const text=(zh:string,en:string)=>isEnglish()?en:zh;
const bound=(n:number,max:number)=>Math.max(6,Math.min(n,max-6));
type Point={x:number;y:number};
function saved():Point|undefined{
  try{
    const point=JSON.parse(readStored("island-position")??"null");
    if(Number.isFinite(point?.x)&&Number.isFinite(point?.y))return point;
  }catch{/* keep the default position */}
}

export function initSurface(root:HTMLElement,compact:(value:boolean)=>void) {
  wirePointers(document);
  let frame:Document|null=null,pure=false,anchor=saved(),savedCompact=false;
  let before:Point|undefined;
  const exit=document.createElement("button");
  exit.type="button";exit.id="pure-exit";
  exit.onclick=()=>{
    if(document.body.classList.contains("route-sky"))document.body.classList.remove("route-sky");
    else if(document.body.classList.contains("locked"))document.dispatchEvent(new Event("astra:unlock"));
    else frame?.getElementById("restore")?.click();
  };
  root.append(exit);
  const gear=document.createElement("button");gear.type="button";gear.id="astra-cog";
  gear.title=text("系统设置","Settings");gear.ariaLabel=gear.title;
  gear.innerHTML=`<svg viewBox="0 0 100 100" aria-hidden="true">
    <g fill="none" stroke="currentColor"><circle cx="50" cy="50" r="40" stroke-width="8" stroke-dasharray="10.4 10.54"/>
    <circle cx="50" cy="50" r="36" stroke-width="2"/><circle cx="50" cy="50" r="30"/>
    <circle cx="50" cy="50" r="24" stroke-dasharray="1 5"/>
    <ellipse cx="50" cy="50" rx="36" ry="12" transform="rotate(-38 50 50)"/></g>
    <path fill="currentColor" d="M50 30Q52 48 69 50Q52 52 50 70Q48 52 31 50Q48 48 50 30M78 9l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>
    <circle cx="69" cy="72" r="2" fill="currentColor"/></svg>`;
  gear.hidden=readStored("hide-gear")==="yes";
  root.append(gear);
  const dialog=document.createElement("dialog");
  dialog.id="astra-preferences";document.body.append(dialog);
  const homeBox=document.getElementById("unit")!.closest<HTMLElement>(".box")!;
  const placeholder=document.createComment("settings");
  dialog.onclose=()=>{if(!dialog.open&&placeholder.parentNode)placeholder.replaceWith(homeBox)};
  function button(label:string,action:()=>void){
    const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=action;return b
  }
  function settings(refresh=false){
    if(document.body.classList.contains("route-sky")){document.body.classList.remove("route-sky");syncPure()}
    if((dialog.open&&!refresh)||pure)return;
    const header=document.createElement("header");
    const title=document.createElement("strong");
    title.textContent=text("Astra 设置","Astra settings");
    const close=button("×",()=>dialog.close());close.ariaLabel=text("关闭","Close");
    header.append(title,close);
    const nav=document.createElement("section");
    const language=document.createElement("label"),lang=document.createElement("select");
    lang.id="settings-language";
    lang.add(new Option("简体中文","zh"));lang.add(new Option("English","en"));
    lang.value=isEnglish()?"en":"zh";
    lang.onchange=()=>applyLang(lang.value==="zh"?"zh":"en");
    language.append("语言 / Language",lang);nav.append(language);
    const worm=document.createElement("label");worm.append(text("虫洞穿越","Wormhole"),wormSelector());
    const fold=document.createElement("label");fold.append(text("舰载跃迁","Ship jump"),foldSelector());
    const hot=document.createElement("label"),check=document.createElement("input");
    check.id="corner-cog";
    check.type="checkbox";check.checked=!gear.hidden;
    check.onchange=()=>{gear.hidden=!check.checked;writeStored("hide-gear",gear.hidden?"yes":"no")};
    hot.append(text("左下角呼出齿轮","Corner shortcut"),check);
    const preview=button(text("试播虫洞穿越","Preview transit"),()=>{
      dialog.close();
      openCourse(["earth","europa"],undefined,true,undefined,true);
    });
    preview.disabled=!!document.querySelector(".course-window[open]");
    preview.id="preview-worm";
    const jump=button(text("试播跃迁","Preview jump"),()=>{
      dialog.close();openCourse(["proxima","earth"],undefined,true,undefined,"fold");
    });
    jump.disabled=preview.disabled;jump.id="preview-fold";
    const controls=document.createElement("div");controls.className="surface-actions";
    controls.append(preview,jump,button(text("镜头与导航","Navigation"),()=>document.getElementById("route-settings")?.click()),
      button(text("复位灵动岛","Reset island"),()=>{
        anchor=undefined;writeStored("island-position","");layout();
      }));
    controls.lastElementChild!.id="reset-island";
    nav.append(worm,fold,hot,controls);
    if(!placeholder.parentNode)homeBox.replaceWith(placeholder);
    dialog.replaceChildren(header,nav,glassSettings(),pointerSettings(),homeBox);
    if(!dialog.open)dialog.showModal();
    if(refresh)lang.focus();
  }
  gear.onclick=()=>settings();
  document.addEventListener("astra:settings",()=>settings());
  document.addEventListener("astra:language-settings",()=>{settings();dialog.querySelector<HTMLElement>("#settings-language")?.focus()});
  onLangChange(()=>{
    gear.title=gear.ariaLabel=text("系统设置","Settings");
    if(dialog.open)settings(true);
  });

  function layout(){
    if(!anchor){
      root.style.inset=root.style.margin="";
      root.removeAttribute("data-dragged");return
    }
    root.dataset.dragged="";
    const w=root.offsetWidth,h=root.offsetHeight;
    const left=bound(innerWidth*anchor.x-w/2,innerWidth-w);
    const top=bound(innerHeight*anchor.y-21,innerHeight-h);
    root.style.margin="0";root.style.inset=top+"px auto auto "+left+"px";
    root.classList.toggle("above",top>innerHeight*.55);
    root.classList.toggle("toward-left",left+w>innerWidth-180);
  }
  function syncPure(){
    const next=document.body.matches(".locked,.route-sky")||!!frame?.body.classList.contains("immersive");
    if(next===pure)return;
    pure=next;root.toggleAttribute("data-pure",pure);
    if(pure){
      before=anchor;savedCompact=root.hasAttribute("data-compact");
      const r=root.getBoundingClientRect();
      const x=r.left+r.width/2,y=r.top+21;
      const edge=Math.min(x,innerWidth-x,y,innerHeight-y);
      anchor={x:x/innerWidth,y:y/innerHeight};
      if(edge===y)anchor.y=0;
      else if(edge===innerHeight-y)anchor.y=1;
      else anchor.x=edge===x?0:1;
      exit.textContent=text("退出纯星图","Exit map");
      compact(true);
    }else{
      anchor=before;compact(savedCompact)
    }
    layout()
  }
  let drag:{id:number;ox:number;oy:number;startX:number;startY:number}|undefined;
  let moved=false;
  const bar=root.querySelector<HTMLElement>("#searchbar")!;
  bar.addEventListener("pointerdown",e=>{
    moved=false;
    if(e.button!==0||!e.isPrimary)return;
    const item=(e.target as Element).closest<HTMLElement>("#island-toggle,#island-brand,#island-context,#searchbar");
    if(!item||item===bar&&e.target!==bar)return;
    const r=root.getBoundingClientRect();
    drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,ox:r.left+r.width/2-e.clientX,oy:r.top+21-e.clientY};
    item.setPointerCapture(e.pointerId);
  });
  bar.addEventListener("pointermove",e=>{
    if(!drag||e.pointerId!==drag.id)return;
    if(!moved&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5)return;
    moved=true;root.classList.add("is-moving");
    anchor={x:(e.clientX+drag.ox)/innerWidth,y:(e.clientY+drag.oy)/innerHeight};layout()
  });
  bar.addEventListener("click",e=>{
    if(moved&&e.detail){e.preventDefault();e.stopImmediatePropagation();moved=false}
  },true);
  bar.addEventListener("lostpointercapture",()=>{
    drag=undefined;root.classList.remove("is-moving");
    if(moved&&!pure)writeStored("island-position",JSON.stringify(anchor))
  });
  function setFrame(doc:Document|null){
    frame=doc;if(doc)wirePointers(doc);syncPure()
  }
  new ResizeObserver(layout).observe(root);
  new MutationObserver(syncPure).observe(document.body,{attributes:true,attributeFilter:["class"]});
  window.addEventListener("resize",layout);
  window.addEventListener("keydown",e=>{
    if(e.code==="KeyI"&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.repeat&&
      (e.target as Element)?.closest?.("#island-toggle,#island-brand")){
      if(pure)exit.click();
      else if(!frame&&document.querySelector('main[data-page="home"]'))document.getElementById("immerse")?.click();
    }
    if(pure&&e.key==="Escape"&&root.hasAttribute("data-compact")){
      e.preventDefault();e.stopImmediatePropagation();exit.click();
    }
  },true);
  return {syncPure,setFrame}
}
