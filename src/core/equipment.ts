import type { State, Vessel } from "./operations.ts";

// BlueSpace trial envelope: tonnes, cubic metres, MW supply and MW cooling.
export const modules = {
  "F-03": {price:20, mass:40, space:35, draw:45, heat:45, grade:2},
  "R-10": {price:16, mass:25, space:25, draw:20, heat:50, grade:2},
  "T-15": {price:12, mass:45, space:50, draw:10, heat:5, grade:2},
  "B-25": {price:14, mass:30, space:30, draw:30, heat:15, grade:2},
} as const;
export type Model=keyof typeof modules;
export const models=Object.keys(modules) as Model[];
export interface Part {
  rewardFunded?:boolean; id:string; model:Model; origin:"shop"|"legacy"; health:number; transfers:number;
  listing?:PartOffer;
}
export interface PartOffer {id:string; part:string; model:Model; health:number; ask:number}
export function part(model:Model,origin:Part["origin"]="shop"):Part {
  if (!models.includes(model)) throw Error("未知设备 / Unknown module");
  return {id:crypto.randomUUID(),model,origin,health:100,transfers:0};
}
export const equipped=(v:Vessel,k:Model)=>k==="F-03"?v.fold:!!v.parts?.some(m=>m.model===k);
export const installed=(v:Vessel)=>models.filter(k=>equipped(v,k));
export const batteryLimit=(v:Vessel)=>equipped(v,"B-25")?15:12;
export const tankLimit=(v:Vessel)=>equipped(v,"T-15")?1150000:1000000;
export const reactorMW=(v:Vessel)=>equipped(v,"R-10")?330:300;
export const recycle=(m:Part)=>modules[m.model].price*m.health/200;
export const serviceCost=(m:Part)=>modules[m.model].price*(100-m.health)/200;

export function loadout(v:Vessel,extra?:Model) {
  const all=installed(v);
  if(extra && !all.includes(extra)) all.push(extra);
  const sum=(key:"mass"|"space"|"draw"|"heat")=>all.reduce((n,k)=>n+modules[k][key],0);
  return [sum("mass"),sum("space"),sum("draw"),sum("heat")];
}
export function fitProblem(s:State,v:Vessel,k:Model) {
  if (!models.includes(k)) return "未知设备 / Unknown module";
  if (v.dock!=="home" || s.loc!=="home") return "本人和舰船须在 HOME / Meet vessel at HOME";
  if (v.health<=20) return "需先重建 / Rebuild first";
  if (s.active<modules[k].grade || (k==="F-03" && !s.fold)) return "需要 A−，F-03 另需折跃资格 / A− and fold licence for F-03";
  if (equipped(v,k)) return "同型插槽已占用 / Slot occupied";
  const [mass,space,draw,heat]=loadout(v,k);
  if (mass>100) return "结构载重超限 / Mass limit exceeded";
  if (space>100) return "安装空间不足 / Space limit exceeded";
  if (draw>100) return "供电不足 / Power limit exceeded";
  if (heat>100) return "散热不足 / Cooling limit exceeded";
  return "";
}
export function removePart(v:Vessel,k:Model) {
  if (!equipped(v,k)) throw Error("未安装 / Not installed");
  if (k==="B-25" && v.power>12) throw Error("请先降至 12 GWh / Reduce power to 12 GWh first");
  if (k==="T-15" && Math.round((v.gift+v.bought)*1e6)>1e12)
    throw Error("请先降至 1000 吨 / Reduce fuel to 1000 t first");
  const m=v.parts?.find(x=>x.model===k);
  if (v.parts) v.parts=v.parts.filter(x=>x.model!==k);
  if (k==="F-03") v.fold=false;
  return m ?? part(k,"legacy");
}
