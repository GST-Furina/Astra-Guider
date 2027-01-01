import {glassDefaults,glassOptions,lensPixels,lightDefaults,lightRanges,modules,type Glass} from "../core/prism.ts";
import {readStored,writeStored} from "../core/store.ts";
import {motion} from "./home-motion.ts";
import {isEnglish} from "./lang.ts";
const key="prism-v1";
function stored(){
  try{return JSON.parse(readStored(key)??"{}")??{}}catch{return {}}
}
const saved=stored();
export const glass=glassOptions(saved.options);
const presets=new Map<string,Glass>();
if(Array.isArray(saved.presets))for(const entry of saved.presets){
  if(typeof entry?.name==="string"&&entry.name.trim())presets.set(entry.name,glassOptions(entry.options));
}
export const elastic=()=>glass.spring&&!motion.quick&&!motion.reduce?glass.bounce/100:0;
const targets={
  dock:"#liquid-dock",bar:"#nav,#rail,#map-tools,#tools,#zoom,.bar.glass",
  island:"#searchbar,#island-energy,#island-flight,#island.glass",flight:"#flight-hud,#flight",
  edge:"#fit,#system-back,#map-legend-toggle,#legend,#map-legend-items,#dock-menu,#mode.glass,#lane-key,#compass.glass",
  panels:"#route-panel,#ops14,#harbor,#guidance-settings,#astra-preferences,#menu.glass,#instruction.glass,#planner.glass",
  search:"#atlas-results,#orders-pop,#route-weather,#search-results"
};
const lenses=new WeakMap<Document,()=>void>();
// SVG filters are local to each WebView document. Rebuild the displacement
// texture only when a visible bar changes size, never in the flight loop.
function installLenses(doc:Document){
  const ns="http://www.w3.org/2000/svg";
  const svg=doc.createElementNS(ns,"svg");
  svg.setAttribute("width","0");svg.setAttribute("height","0");
  svg.style.cssText="position:absolute;pointer-events:none;overflow:hidden";
  svg.setAttribute("aria-hidden","true");
  doc.body.append(svg);
  const refreshers:(()=>void)[]=[];
  for(const id of ["liquid-dock","flight-hud","flight","searchbar"]){
    const bar=doc.getElementById(id);
    if(!bar)continue;
    const filter=doc.createElementNS(ns,"filter"),image=doc.createElementNS(ns,"feImage");
    const displace=doc.createElementNS(ns,"feDisplacementMap");
    filter.id="ag-bend-"+id;
    filter.setAttribute("color-interpolation-filters","sRGB");
    for(const [k,v] of Object.entries({x:"0",y:"0",width:"100%",height:"100%"})){
      filter.setAttribute(k,v);image.setAttribute(k,v);
    }
    image.setAttribute("preserveAspectRatio","none");image.setAttribute("result","lens");
    displace.setAttribute("in","SourceGraphic");displace.setAttribute("in2","lens");
    displace.setAttribute("xChannelSelector","R");displace.setAttribute("yChannelSelector","G");
    filter.append(image,displace);svg.append(filter);
    let old="",url="",job=0,generation=0;
    const update=()=>{
      clearTimeout(job);
      const w=bar.offsetWidth,h=bar.offsetHeight;
      const strength=glass.refraction&&glass.level&&bar.hasAttribute("data-prism")?glass.level:0;
      displace.setAttribute("scale",String(strength*(id==="liquid-dock"?10:6)));
      if(!w||!h||!strength){bar.style.removeProperty("--bend");return}
      const r=parseFloat(getComputedStyle(bar).borderTopLeftRadius)||22;
      const dims=[w,h,r].join(".");
      if(dims===old){bar.style.setProperty("--bend","url(#"+filter.id+")");return}
      bar.style.removeProperty("--bend");
      const token=++generation;
      job=window.setTimeout(()=>{
        if(!bar.isConnected||w*h>650000)return;
        const bitmap=doc.createElement("canvas");bitmap.width=w;bitmap.height=h;
        bitmap.getContext("2d")?.putImageData(new ImageData(lensPixels(w,h,r),w,h),0,0);
        bitmap.toBlob(blob=>{
          if(!blob||token!==generation||!bar.isConnected)return;
          if(url)URL.revokeObjectURL(url);
          url=URL.createObjectURL(blob);
          image.setAttribute("href",url);
          old=dims;
          if(glass.refraction&&glass.level)bar.style.setProperty("--bend","url(#"+filter.id+")");
        });
      },90);
    };
    new ResizeObserver(update).observe(bar);
    doc.defaultView?.addEventListener("pagehide",()=>{clearTimeout(job);generation++;if(url)URL.revokeObjectURL(url)});
    refreshers.push(update);
  }
  lenses.set(doc,()=>refreshers.forEach(fn=>fn()));
}
function applyLight(doc:Document){
  const root=doc.documentElement;
  const rgb=glass.lightColor.slice(1).match(/../g)!.map(c=>parseInt(c,16));
  root.style.setProperty("--light-rgb",rgb.join(" "));
  root.style.setProperty("--light-radius",glass.lightRadius+"px");
  root.style.setProperty("--light-knee",(65-glass.lightSoftness*.48)+"%");
  // Cap the tint even at maximum brightness. Never change foreground opacity.
  root.style.setProperty("--light-alpha",String(Math.min(.26,glass.lightStrength*.004*motion.shine)));
  root.toggleAttribute("data-local-light",glass.reflection&&!!glass.lightStrength&&!!motion.shine&&!motion.quick&&!motion.reduce);
}
function apply(doc:Document){
  const root=doc.documentElement;
  applyLight(doc);
  root.dataset.prismLevel=String(glass.level);
  root.toggleAttribute("data-prism-buttons",!!glass.level&&glass.buttons);
  root.toggleAttribute("data-glass-light",glass.environment);
  root.toggleAttribute("data-elastic",!!elastic());
  root.style.setProperty("--prism-opacity",glass.opacity+"%");
  root.style.setProperty("--prism-glint",String(glass.glow/100*(glass.level===1?.46:1)));
  for(const [module,selector] of Object.entries(targets)){
    for(const item of doc.querySelectorAll<HTMLElement>(selector)){
      const enabled=glass.level&&glass[module as keyof Glass];
      item.setAttribute("data-surface",module);
      if(enabled)item.dataset.prism=module;
      else item.removeAttribute("data-prism");
    }
  }
  lenses.get(doc)?.();
}
function refresh(lightOnly=false){
  for(const doc of [document,...Array.from(document.querySelectorAll("iframe"),f=>f.contentDocument)])
    if(doc?.documentElement)(lightOnly?applyLight:apply)(doc);
  document.dispatchEvent(new Event("astra:glass"));
}
export function wireGlass(doc:Document){
  const style=doc.createElement("link");style.rel="stylesheet";style.href="/atlas/prism.css";doc.head.append(style);
  let pending=0;
  const sync=()=>{if(!pending)pending=requestAnimationFrame(()=>{pending=0;apply(doc)})};
  doc.addEventListener("toggle",sync,true);
  doc.addEventListener("astra:page",sync);
  const pressed=new WeakMap<HTMLElement,Animation>();
  doc.addEventListener("pointerdown",e=>{
    const el=(e.target as Element)?.closest?.<HTMLElement>("button:enabled,[role=button],summary");
    const amount=elastic();
    if(!el||!amount||e.button||el.closest("#liquid-dock,#orbit-folder,#island-toggle,#island-brand,#astra-cog,.controls"))return;
    pressed.get(el)?.cancel();
    const anim=el.animate([{scale:"1"},{scale:String(1-.071*amount),offset:.24},
      {scale:String(1+.033*amount),offset:.6},{scale:"1"}],{duration:320/motion.speed,easing:"ease-out"});
    pressed.set(el,anim);
  },{capture:true,passive:true});
  if(doc===document)new MutationObserver(()=>refresh()).observe(doc.documentElement,{attributes:true,attributeFilter:["data-motion"]});
  queueMicrotask(()=>{installLenses(doc);apply(doc)});
}

export function glassSettings(){
  const en=isEnglish(),tr=(zh:string,eng:string)=>en?eng:zh;
  const box=document.createElement("section");box.id="glass-settings";
  const header=document.createElement("strong");header.textContent=tr("外观与交互 · 液态玻璃","Appearance · Liquid glass");
  const status=document.createElement("small");status.setAttribute("role","status");
  const advanced=document.createElement("details"),summary=document.createElement("summary");
  summary.textContent=tr("模块、折射与手感","Surfaces, optics and response");advanced.append(summary);
  const fields=document.createElement("div");fields.className="glass-fields";advanced.append(fields);
  const level=document.createElement("select");level.id="glass-level";
  [tr("关闭","Off"),tr("轻柔","Soft"),tr("明显","Vivid")].forEach((s,i)=>level.add(new Option(s,String(i))));
  const line=document.createElement("label");line.append(header,level);box.append(line,advanced,status);
  const lighting=document.createElement("details"),title=document.createElement("summary");
  title.textContent=tr("鼠标局部光亮","Pointer lighting");
  lighting.id="glass-lighting";lighting.append(title);advanced.before(lighting);
  const controls:HTMLInputElement[]=[];
  function save(){
    refresh();
    const data=JSON.stringify({options:glass,presets:Array.from(presets,([name,options])=>({name,options}))});
    writeStored(key,data);
    status.textContent=readStored(key)===data?tr("已应用并保存到本机","Saved on this device"):tr("存储空间不足，仅本次生效","Session only · storage unavailable");
  }
  level.onchange=()=>{glass.level=Number(level.value);save()};
  const labels=en?["App bar","Dock","Island","Flight bar","Edge controls","Panels","Buttons","Search & popovers","Rim refraction","Ambient tint","Elastic feedback"]:
    ["应用栏","Dock 栏","灵动岛","航行栏","边缘控件","大型面板","按钮","搜索与浮窗","边缘折射","航行环境光","弹性反馈"];
  ([...modules,"refraction","environment","spring"] as const).forEach((k,i)=>{
    const label=document.createElement("label"),input=document.createElement("input");
    input.type="checkbox";input.id="glass-"+k;input.dataset.key=k;
    input.onchange=()=>{glass[k]=input.checked;save()};
    controls.push(input);label.append(labels[i],input);fields.append(label);
  });
  for(const [k,type,text] of [["reflection","checkbox",tr("跟随鼠标","Follow pointer")],
    ["lightColor","color",tr("光亮颜色","Light color")]] as const){
    const label=document.createElement("label"),input=document.createElement("input");
    input.type=type;input.id="glass-"+k;input.dataset.key=k;
    input.oninput=()=>{
      if(k==="reflection")glass.reflection=input.checked;
      else glass.lightColor=input.value;
      refresh(true);
    };
    input.onchange=save;controls.push(input);label.append(text,input);lighting.append(label);
  }
  for(const [k,name,min,max] of [["opacity",tr("底色浓度","Opacity"),35,95],["glow",tr("边缘高光","Rim light"),0,100],
    ["radius",tr("靠近范围","Proximity"),12,80],["bounce",tr("按压弹性","Bounce"),0,130],
    ["lightRadius",tr("光亮半径","Light radius"),...lightRanges.lightRadius],
    ["lightStrength",tr("光亮强度","Intensity"),...lightRanges.lightStrength],
    ["lightSoftness",tr("边缘柔和度","Softness"),...lightRanges.lightSoftness]] as const){
    const row=document.createElement("label"),slider=document.createElement("input"),out=document.createElement("output");
    slider.type="range";slider.id="glass-"+k;slider.dataset.key=k;slider.min=String(min);slider.max=String(max);
    const local=k in lightRanges;
    slider.dataset.unit=k==="radius"||k==="lightRadius"?" px":"%";
    slider.oninput=()=>{glass[k]=Number(slider.value);out.value=slider.value+slider.dataset.unit;refresh(local)};
    slider.onchange=save;controls.push(slider);row.append(name,slider,out);(local?lighting:advanced).append(row);
  }
  const sample=document.createElement("div");
  sample.id="glass-sample";sample.textContent=tr("在这里移动鼠标预览","Move the pointer here to preview");
  const reset=action(tr("恢复默认光亮","Reset pointer lighting"),()=>{
    Object.assign(glass,lightDefaults);display();save();
  });
  reset.id="glass-light-reset";lighting.append(sample,reset);
  const select=document.createElement("select"),name=document.createElement("input");
  select.id="glass-presets";select.ariaLabel=tr("预设","Presets");
  name.id="glass-name";name.maxLength=24;name.placeholder=tr("新预设名称","Preset name");name.ariaLabel=name.placeholder;
  function display(chosen=""){
    level.value=String(glass.level);
    for(const c of controls){
      const k=c.dataset.key as keyof Glass;
      if(c.type==="checkbox")c.checked=!!glass[k];
      else {c.value=String(glass[k]);if(c.type==="range")c.nextElementSibling!.textContent=c.value+c.dataset.unit}
    }
    select.replaceChildren(new Option(tr("个人预设","Saved presets"),""));
    for(const k of presets.keys())select.add(new Option(k,k));
    select.value=chosen;
  }
  function action(title:string,fn:()=>void){
    const btn=document.createElement("button");btn.textContent=title;btn.onclick=fn;return btn;
  }
  const row=document.createElement("div");row.className="surface-actions";
  select.onchange=()=>{const p=presets.get(select.value);if(p){Object.assign(glass,p);name.value=select.value;display(select.value);save()}};
  row.append(select,name,action(tr("保存预设","Save"),()=>{
    const k=name.value.trim();if(!k){name.focus();return}
    presets.set(k,{...glass});display(k);save();
  }),action(tr("恢复默认","Defaults"),()=>{Object.assign(glass,glassDefaults);name.value="";display();save()}));
  row.lastElementChild!.id="glass-reset";
  advanced.append(row);display();return box;
}
