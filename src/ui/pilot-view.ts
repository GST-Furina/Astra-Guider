import type { ShipSprite } from "../data/ships.ts";
import { isEnglish } from "./lang.ts";

// The same marker preferences are read by the embedded chart. This is
// presentation state only. Never change the active ship or the order.
const key="astra-step15-preview-v1";
const colors={ice:"#67e7ff",mint:"#65ffc6",iris:"#be92ff",gold:"#ffc568"};
const scales=[80,100,125,150];
function load():Record<string,unknown>{
  try{
    const value=JSON.parse(localStorage.getItem(key)??"{}");
    return value&&typeof value==="object"&&!Array.isArray(value)?value:{};
  }catch{return {}}
}
function preferences(){
  const prefs=load();
  const color=String(prefs.plume);
  return {
    shape:prefs.marker==="library"||prefs.marker==="outline"?prefs.marker:"astra",
    scale:scales.includes(Number(prefs.markerSize))?Number(prefs.markerSize):100,
    plume:Object.prototype.hasOwnProperty.call(colors,color)?color as keyof typeof colors:"ice" as const
  };
}
let prefs=preferences();
export let inPilotView=false;
export function pilotKey(){
  return inPilotView?[prefs.shape,prefs.scale,prefs.plume].join("."):"route";
}
export const markerLength=(length:number)=>inPilotView?48*prefs.scale/100:length;
export function markerGeometry(sprite:ShipSprite):{sprite:ShipSprite;length:number}{
  if(!inPilotView)return {sprite,length:0};
  const url=prefs.shape==="outline"?"/atlas/arrow.svg":"/atlas/voyager.svg";
  return {sprite:prefs.shape==="library"?sprite:{...sprite,url,w:38,h:46,hullLen:40,anchor:[.5,.5]},
    length:markerLength(48)};
}
export const plumeColor=()=>inPilotView?colors[prefs.plume]:"#8ecbff";

export function setPilotView(enabled:boolean){
  if(enabled)prefs=preferences();
  inPilotView=enabled;
  const root=document.querySelector<HTMLElement>("#stage")!;
  root.toggleAttribute("data-pilot-view",enabled);
  const toggle=document.getElementById("hud-pilot");
  if(toggle){
    toggle.textContent=enabled?(isEnglish()?"Route":"返回路线"):(isEnglish()?"2.5D Nav":"2.5D 导航");
    toggle.setAttribute("aria-pressed",String(enabled));
  }
}
export function markerSettings(refresh:()=>void){
  prefs=preferences();
  const group=document.createElement("fieldset"),title=document.createElement("legend");
  title.textContent=isEnglish()?"2.5D marker":"2.5D 导航舰标";
  group.append(title);
  const field=(id:string,name:string,options:string[],labels:string[],value:string)=>{
    const label=document.createElement("label"),select=document.createElement("select");
    select.id="pilot-"+id;
    options.forEach((v,i)=>select.add(new Option(labels[i],v)));
    select.value=value;
    select.onchange=()=>{
      const saved=load();
      saved[id]=id==="markerSize"?Number(select.value):select.value;
      try{localStorage.setItem(key,JSON.stringify(saved))}catch{return}
      prefs=preferences();
      if(inPilotView)refresh();
    };
    label.append(name,select);group.append(label);
  };
  const en=isEnglish();
  field("marker",en?"Shape":"样式",["astra","outline","library"],en?["Astra","Outline","Active ship"]:["Astra · 银翼","空心箭头","星舰库 · 当前外观"],prefs.shape);
  field("markerSize",en?"Scale":"尺寸",scales.map(String),scales.map(n=>n+"%"),String(prefs.scale));
  field("plume",en?"Trail":"尾焰与辉光",Object.keys(colors),en?["Ice","Mint","Iris","Amber"]:["冰蓝","翡翠","鸢紫","琥珀"],prefs.plume);
  const hint=document.createElement("small");
  hint.textContent=en?"The route chart keeps your active ship.":"仅在 2.5D 导航中生效。路线页沿用星舰库外观。";
  group.append(hint);
  return group;
}
