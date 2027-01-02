import { chartLinks, conditions, interval, trafficLabel } from "../core/traffic.ts";
import type { Star, Vec2 } from "../core/coords.ts";
import { isEnglish, onLangChange } from "./lang.ts";

const tr=(zh:string,en:string)=>isEnglish()?en:zh;
const svgNS="http://www.w3.org/2000/svg";
export function trafficMap(stars:Star[],name:(s:Star)=>string,layer:SVGGElement,repaint:()=>void,locate:(from:string,to:string,side:number)=>void){
 const toggle=document.querySelector<HTMLButtonElement>("#star-traffic")!;
 const panel=document.getElementById("traffic-board")!;
 const entries=panel.querySelector<HTMLElement>(".traffic-list")!;
 const filters=panel.querySelectorAll<HTMLButtonElement>("[data-ahead]");
 const identities=new Map(stars.map(s=>[s.id,s]));
 const title=(id:string)=>name(identities.get(id)!);
 const buildLinks=()=>chartLinks(stars).map(p=>{
  const g=document.createElementNS(svgNS,"g"),line=document.createElementNS(svgNS,"line");
  const dot=document.createElementNS(svgNS,"circle");
  dot.setAttribute("r","3.5");
  g.append(line,dot);layer.append(g);
  return {p,g,line,dot};
 });
 let links:ReturnType<typeof buildLinks>=[];
 let ahead=0,shown=false,focus=-1,timer=0,compact=false;
 const reduce=panel.querySelector<HTMLButtonElement>("#traffic-fold")!;
 function highlight(index:number){
  focus=focus===index?-1:index;
  for(const [i,item] of links.entries()){
   item.g.classList.toggle("muted",focus!==-1&&focus!==i);
   item.g.classList.toggle("selected",focus===i);
  }
  for(const btn of entries.querySelectorAll("button"))
   btn.setAttribute("aria-pressed",String(Number(btn.dataset.lane)===focus));
 }
 function refresh(){
  if(!shown||document.hidden||!document.querySelector("#home.on"))return;
  const now=Date.now();
  const at=now+ahead*60000;
  const list=links.map(({p,g},i)=>{
   const c=conditions(p,at);
   g.dataset.level=String(c.level);
   return {p,c,i};
  }).sort((a,b)=>b.c.level-a.c.level||b.c.risk-a.c.risk);
  const fmt=(n:number)=>new Date(n).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",hour12:false});
  const affected=list.filter(x=>x.c.level).length;
  panel.querySelector("h3")!.textContent=tr("星际路况","Traffic")+" · "+fmt(at);
  panel.querySelector(".traffic-total")!.textContent=tr(list.length+" 条航道 · "+affected+" 条有事件",affected+" alerts / "+list.length+" lanes");
  for(const btn of filters)btn.setAttribute("aria-pressed",String(Number(btn.dataset.ahead)===ahead));
  const scroll=entries.scrollTop;
  entries.replaceChildren(...list.map(({i,p,c})=>{
   const btn=document.createElement("button");
   btn.type="button";btn.dataset.lane=String(i);btn.dataset.level=String(c.level);
   btn.setAttribute("aria-pressed",String(i===focus));
   btn.onclick=()=>{
    highlight(i);
    if(focus<0)return;
    const small=window.innerWidth<760;
    if(small&&!compact)reduce.click();
    locate(p.from,p.to,small?0:panel.offsetWidth+24);
   };
   const label=document.createElement("strong"),time=document.createElement("small");
   label.textContent=title(p.from)+" ↔ "+title(p.to);
   time.textContent=trafficLabel(c,isEnglish())+" · "+p.distanceLy.toFixed(2)+" ly · "+tr("风险 ","Risk ")+c.risk.toFixed(1)
     +(c.level?tr(" · 至 "," · to ")+fmt(c.until):"");
   btn.append(label,time);return btn;
  }));
  entries.scrollTop=scroll;
  repaint();
  window.clearTimeout(timer);
  timer=window.setTimeout(refresh,interval-Date.now()%interval+20);
 }
 function open(next:boolean){
  shown=next;panel.hidden=!next;
  toggle.setAttribute("aria-expanded",String(next));
  window.clearTimeout(timer);
  if(!next){layer.style.display="none";ahead=0;highlight(-1);return}
  if(!links.length)links=buildLinks();
  compact=false;panel.classList.remove("folded");reduce.textContent="−";
  refresh();

 }
 filters.forEach(b=>b.onclick=()=>{ahead=Number(b.dataset.ahead);refresh()});
 toggle.onclick=()=>open(!shown);
 panel.querySelector<HTMLButtonElement>("#traffic-off")!.onclick=()=>open(false);
 reduce.onclick=()=>{compact=!compact;panel.classList.toggle("folded",compact);reduce.textContent=compact?"+":"−"};
 document.addEventListener("visibilitychange",refresh);
 document.addEventListener("astra:page",refresh);
 onLangChange(refresh);
 layer.setAttribute("class","traffic-lines");
 return (page:string,project:(id:string)=>Vec2)=>{
  const visible=shown&&page==="home";
  if(layer.style.display!==(visible?"":"none"))layer.style.display=visible?"":"none";
  if(!visible)return;
  for(const {p,line,dot} of links){
   const a=project(p.from),b=project(p.to);
   line.setAttribute("x1",String(a.x));line.setAttribute("y1",String(a.y));
   line.setAttribute("x2",String(b.x));line.setAttribute("y2",String(b.y));
   dot.setAttribute("cx",String((a.x+b.x)/2));dot.setAttribute("cy",String((a.y+b.y)/2));
  }
 };
}
