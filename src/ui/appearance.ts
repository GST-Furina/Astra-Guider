import { readStored, writeStored } from "../core/store";
import { motion } from "./home-motion";
import { isEnglish } from "./lang";
import "./appearance.css";
import "./motion.css";
import { initTransitions, previewMotion } from "./transitions";

const defaults = { palette:"light", wallpaper:"", fit:"cover", motion:"normal",
  tempo:100, elastic:60, shine:65, drift:100, spatial:true,
  transparency:12, visibility:70, blur:0, edge:75 };
type Look = typeof defaults;

function restore(): Look {
  const look = { ...defaults };
  const saved = readStored("appearance");
  if (!saved && readStored("theme") === "dark") look.palette = "blue";
  try {
    const raw = JSON.parse(saved || "{}");
    if (["light","blue","dark","system"].includes(raw.palette)) look.palette = raw.palette;
    if (["cover","contain","fill"].includes(raw.fit)) look.fit = raw.fit;
    if (["normal","quick","off"].includes(raw.motion)) look.motion = raw.motion;
    if (typeof raw.wallpaper === "string") look.wallpaper = raw.wallpaper;
    if (typeof raw.spatial==="boolean") look.spatial=raw.spatial;
    for (const key of ["transparency","visibility","blur","edge","tempo","elastic","shine","drift"] as const) {
      if (Number.isFinite(raw[key])) look[key] = Math.max(key==="tempo"?60:0, Math.min(key==="blur"?30:key==="tempo"?160:key==="drift"?200:100,raw[key]));
    }
  } catch { /* Invalid preferences fall back to the built-in light palette. */ }
  return look;
}

function library(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const open = indexedDB.open("astra-wallpapers",1);
    open.onupgradeneeded = () => open.result.createObjectStore("media");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
}

function request<T>(db:IDBDatabase, mode:IDBTransactionMode, run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("media",mode);
    const op=run(tx.objectStore("media"));
    tx.oncomplete=()=>resolve(op.result);
    tx.onabort=()=>reject(tx.error);
  });
}

async function decode(file:File) {
  const video = file.type.startsWith("video/");
  const el = video ? document.createElement("video") : new Image();
  const url = URL.createObjectURL(file);
  try {
    if (el instanceof HTMLVideoElement) {
      el.muted=true;
      el.loop=true;
      el.playsInline=true;
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error("timeout")),15000);
        el.onloadeddata=()=>{clearTimeout(timer);resolve()};
        el.onerror=()=>{clearTimeout(timer);reject(Error("video"))};
        el.src=url;
      });
    } else {
      el.src=url;
      await el.decode();
    }
    return el;
  } catch (e) { URL.revokeObjectURL(url); throw e }
}

export function initAppearance(){
  const root=document.documentElement;
  const dark=matchMedia("(prefers-color-scheme: dark)");
  const reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const layer=document.createElement("div");
  layer.id="wall-layer";
  layer.ariaHidden="true";
  document.body.prepend(layer);
  const get=(id:string)=>document.getElementById(id)!;
  const buttons=document.querySelectorAll<HTMLButtonElement>("[data-palette]");
  const choice=get("wallpaper") as HTMLSelectElement;
  const picker=get("wall-file") as HTMLInputElement;
  const remove=get("remove-wall") as HTMLButtonElement;
  const status=get("look-status");
  const ranges=["transparency","visibility","blur","edge","tempo","elastic","shine","drift"] as const;
  const spatial=get("spatial") as HTMLInputElement;
  const custom=get("motion-custom");
  const options=get("motion-options");
  custom.onclick=()=>{
    options.hidden=!options.hidden;
    custom.setAttribute("aria-expanded",String(!options.hidden));
    if(!options.hidden) options.scrollIntoView({block:"nearest"});
  };
  get("motion-preview").onclick=()=>previewMotion(options);
  spatial.onchange=()=>{look.spatial=spatial.checked;apply()};
  let look=restore();
  let generation=0;
  let db:IDBDatabase;
  function apply(save=true){
    root.dataset.theme=look.palette==="system"?(dark.matches?"dark":"light"):look.palette;
    motion.reduce=reduce.matches||look.motion==="off";
    root.dataset.motion=motion.reduce?"off":look.motion;
    motion.quick=look.motion==="quick";
    motion.speed=look.tempo/100;
    motion.bounce=look.elastic/60;
    motion.space=look.spatial&&!motion.reduce&&!motion.quick;
    motion.shine=look.shine/100;
    motion.orbitSpeed=look.drift/100;
    spatial.checked=look.spatial;
    (get("motion-preview") as HTMLButtonElement).disabled=motion.reduce;
    root.dataset.spatial=String(motion.space);
    root.style.setProperty("--tempo",String(motion.speed));
    root.style.setProperty("--shine",String(motion.shine));
    root.style.setProperty("--surface-opacity",(100-look.transparency)+"%");
    root.style.setProperty("--edge-opacity",look.edge+"%");
    root.style.setProperty("--wall-blur",look.blur+"px");
    root.style.setProperty("--wall-fit",look.fit);
    layer.style.opacity=String(look.visibility/100);
    buttons.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.palette===look.palette)));
    for(const key of ranges){
      const input=get(key) as HTMLInputElement;
      input.value=String(look[key]);
      input.nextElementSibling!.textContent=input.value+(key==="blur"?" px":"%");
    }
    (get("wall-fit") as HTMLSelectElement).value=look.fit;
    (get("look-motion") as HTMLSelectElement).value=look.motion;
    choice.value=look.wallpaper;
    remove.disabled=!look.wallpaper;
    if(save) {
      const data=JSON.stringify(look);
      writeStored("appearance",data);
      if(readStored("appearance")!==data) status.textContent=isEnglish()?"Settings could not be saved.":"设置未能保存。";
    }
  }
  function display(el?:HTMLImageElement|HTMLVideoElement){
    const old=layer.firstElementChild as HTMLImageElement|HTMLVideoElement|null;
    if(old){if(old instanceof HTMLVideoElement) old.pause();URL.revokeObjectURL(old.src)}
    layer.replaceChildren(...(el?[el]:[]));
    root.toggleAttribute("data-wall",!!el);
    if(el instanceof HTMLVideoElement) void el.play().catch(()=>{status.textContent=isEnglish()?"Playback unavailable":"视频无法播放"});
  }
  function error(){
    choice.value=look.wallpaper;
    status.textContent=isEnglish()?"Cannot load wallpaper. Check the format and local storage.":"壁纸加载失败，请检查文件格式及本机存储空间。";
  }
  async function choose(id:string,file?:File){
    const version=++generation;
    status.textContent="";
    let el;
    try {
      if(id){
        const media:File=file??await request(db,"readonly",s=>s.get(id));
        if(!media||!/^((image\/(jpeg|png|gif|webp|avif))|(video\/(mp4|webm)))$/.test(media.type)) throw Error("format");
        el=await decode(media);
        if(file){
          await request(db,"readwrite",s=>s.add(file,id));
          choice.add(new Option(file.name,id));
        }
      }
      if(version!==generation){if(el) URL.revokeObjectURL(el.src);return}
      display(el);
      look.wallpaper=id;
      apply();
    } catch {
      if(el) URL.revokeObjectURL(el.src);
      if(version===generation){
        if(!file && id===look.wallpaper){look.wallpaper="";display();apply()}
        error();
      }
    }
  }
  buttons.forEach(b=>b.onclick=()=>{
    const previous=document.querySelector('.palettes button[aria-pressed=true]')?.getBoundingClientRect();
    const rect=b.getBoundingClientRect();
    look.palette=b.dataset.palette!;
    apply();
    if(previous&&!motion.reduce&&!motion.quick){
      const marker=document.createElement("i");
      marker.className="palette-marker";
      b.append(marker);
      const a=marker.animate([{translate:(previous.x-rect.x)+"px "+(previous.y-rect.y)+"px"},{translate:"0 0"}],
        {duration:235/motion.speed,easing:"cubic-bezier(.18,.8,.26,1)"});
      a.onfinish=a.oncancel=()=>marker.remove();
    }
  });
  for(const key of ranges){
    const input=get(key) as HTMLInputElement;
    input.oninput=()=>{look[key]=input.valueAsNumber;apply()};
  }
  get("wall-fit").onchange=event=>{look.fit=(event.target as HTMLSelectElement).value;apply()};
  get("look-motion").onchange=event=>{look.motion=(event.target as HTMLSelectElement).value;apply()};
  get("reset-look").onclick=()=>{look={...defaults};void choose("")};
  dark.onchange=reduce.onchange=()=>apply(false);
  choice.onchange=()=>void choose(choice.value);
  const upload=get("import-wall") as HTMLButtonElement;
  upload.disabled=true;
  upload.onclick=()=>picker.click();
  picker.onchange=()=>{
    const file=picker.files?.[0];
    picker.value="";
    if(file) void choose(crypto.randomUUID(),file);
  };
  remove.onclick=async()=>{
    const id=look.wallpaper;
    if(!id||!confirm(isEnglish()?"Remove this wallpaper from the library?":"从本机壁纸库移除这张壁纸？")) return;
    try{
      await request(db,"readwrite",s=>s.delete(id));
      Array.from(choice.options).find(o=>o.value===id)?.remove();
      if(look.wallpaper===id) void choose("");
    }catch{error()}
  };
  apply(false);
  initTransitions();
  void library().then(async database=>{
    db=database;
    const ids=await request(db,"readonly",s=>s.getAllKeys());
    for(const id of ids){
      const file:File=await request(db,"readonly",s=>s.get(id));
      choice.add(new Option(file.name,String(id)));
    }
    upload.disabled=false;
    if(look.wallpaper) await choose(look.wallpaper);
  }).catch(error);
}
