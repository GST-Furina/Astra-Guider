import {isEnglish} from "./lang.ts";
import {elastic} from "./prism.ts";

const tr=(zh:string,en:string)=>isEnglish()?en:zh;
export function flightDeck(hud:HTMLElement,rate:HTMLSelectElement,eta:HTMLElement,cue:HTMLElement){
  const head=hud.querySelector<HTMLElement>(".hud-head")!;
  const toggle=hud.querySelector<HTMLButtonElement>("#hud-toggle")!;
  const grip=document.createElement("button"),sky=document.createElement("button");
  grip.id="flight-grip";sky.id="flight-sky";
  grip.type=sky.type="button";
  sky.className="pick small";
  const hint=document.createElement("span");
  hint.id="flight-summary";
  const preview=document.createElement("div");
  preview.id="speed-preview";preview.hidden=true;
  hud.prepend(grip,preview);
  head.insertBefore(sky,toggle);head.after(hint);
  const update=()=>{
    const turn=hud.querySelector<HTMLElement>("#hud-turn:not([hidden])");
    const value=(turn?.textContent||cue.textContent||"")+"   ·   "+eta.textContent;
    if(hint.textContent!==value)hint.textContent=value;
  };
  const observe=new MutationObserver(update);
  for(const item of [eta,cue,hud.querySelector("#hud-turn")!])observe.observe(item,{childList:true,attributes:true,attributeFilter:["hidden"]});
  const exit=()=>document.body.classList.remove("route-sky");
  sky.onclick=()=>{document.body.classList.add("route-sky");sky.blur()};
  document.addEventListener("astra:page",exit);
  document.addEventListener("astra:unlock",exit);
  new MutationObserver(()=>{if(hud.hidden)exit()}).observe(hud,{attributes:true,attributeFilter:["hidden"]});
  // The grabber changes playback speed, never the helm setting. Vertical
  // movement folds the deck and releasing a horizontal drag commits once.
  let drag:{id:number;x:number;y:number;start:number;selection:number;axis:"x"|"y"|""}|undefined;
  let suppress=false;
  grip.onclick=e=>{if(!suppress||!e.detail)toggle.click();suppress=false};
  grip.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    suppress=false;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:rate.selectedIndex,selection:rate.selectedIndex,axis:""};
    grip.setPointerCapture(e.pointerId);
    hud.classList.add("held-deck");
  };
  grip.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.axis){
      if(Math.hypot(dx,dy)<5)return;
      drag.axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
      suppress=true;
    }
    const strength=elastic();
    if(drag.axis==="y"){
      hud.style.translate="0 "+(32*Math.tanh(dy/58)*strength)+"px";
      drag.selection=Math.abs(dy)<20?0:Math.sign(dy);
    }else{
      const step=Math.min(46,hud.clientWidth/11);
      const next=Math.max(0,Math.min(rate.options.length-1,drag.start+Math.round(dx/step)));
      if(preview.hidden){
        preview.replaceChildren(...Array.from(rate.options,option=>{
          const stop=document.createElement("span");stop.textContent=option.text;return stop;
        }));
        preview.hidden=false;
      }
      drag.selection=next;
      Array.from(preview.children).forEach((el,i)=>el.classList.toggle("chosen",i===next));
      grip.style.setProperty("--slide",Math.tanh(dx/90)*26*strength+"px");
    }
  };
  function end(e:PointerEvent){
    const d=drag;
    if(!d||d.id!==e.pointerId)return;
    drag=undefined;
    const offset=hud.style.translate;
    hud.classList.remove("held-deck");hud.style.translate="";
    grip.style.removeProperty("--slide");preview.hidden=true;
    if(e.type==="pointerup"){
      if(d.axis==="x"&&rate.selectedIndex!==d.selection){
        rate.selectedIndex=d.selection;rate.dispatchEvent(new Event("change",{bubbles:true}));
      }
      if(d.axis==="y"&&d.selection!==0&&hud.classList.contains("collapsed")!==(d.selection>0))toggle.click();
    }
    if(offset&&elastic())hud.animate([{translate:offset},{translate:"0 0"}],{duration:340,easing:"cubic-bezier(.2,1.45,.4,1)"});
  }
  grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=end;
  return ()=>{
    grip.title=tr("上下拖动收展，左右滑动切换倍速","Drag up/down to expand or fold. Slide to change speed.");
    grip.ariaLabel=grip.title;
    sky.textContent=tr("纯星图","Sky");sky.title=tr("仅显示星图和灵动岛 · Esc 退出","Chart and island only · Esc to exit");
  };
}
