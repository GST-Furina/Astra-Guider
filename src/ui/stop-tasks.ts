import { isEnglish } from "./lang";
import { available, display, locationName, previewWork, type State, type Mode, type Trip } from "../core/operations";
import { actions, canPlan, canSupply, decisionIndex, needsWork, optionsFor, reported, type StopAction, type StopPlan, type StopReport, type Work } from "../core/stop-tasks";

const t=(cn:string,en:string)=>isEnglish()?en:cn;
const loc=(id:string)=>locationName(id,isEnglish());
const labels:Record<StopAction,[string,string]>={
  flyby:["飞越","Flyby"],observe:["观测","Observe"],dock:["停靠","Dock"],refuel:["补给","Resupply"],
  repair:["维修","Repair"],overhaul:["整备","Service"],wait:["等待","Wait"],transfer:["中转","Transfer"]
};
const icon:Record<StopAction,string>={
  flyby:"M3 17Q9 6 21 7m-5-4 5 4-4 5M6 20h12",
  observe:"M2 12Q12-2 22 12Q12 26 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  dock:"M6 5v14h12V5m-6-2v11m-4-4 4 4 4-4",
  refuel:"M14 2 4 14h7l-1 8 10-13h-7Z",
  repair:"M14 5a5 5 0 0 0-1 6L4 19l2 2 9-8a5 5 0 0 0 6-6l-4 3-3-3 3-4Z",
  overhaul:"M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4m-6 2v4",
  wait:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2",
  transfer:"M4 8h16l-4-4m4 12H4l4 4"
};
const esc=(v:string)=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const money=(n:bigint)=>display(n)+" CR";
export const taskName=(p:StopPlan)=>p.actions.map(k=>t(...labels[k])+(k==="wait"?" "+p.seconds+"s":"")).join(" · ");
export function changeTask(plan:StopPlan,key:StopAction):StopPlan {
  const keep=new Set(plan.actions);
  if(keep.has(key))keep.delete(key);
  else {
    if(key==="flyby")for(const a of keep){if(a!=="observe")keep.delete(a)}
    else if(key!=="observe")keep.delete("flyby");
    keep.add(key);
  }
  return {actions:actions.filter(k=>keep.has(k)),...(keep.has("wait")?{seconds:plan.seconds??5}:{})};
}
export function stopEditor(id:string,mode:Mode,plan:StopPlan,index:number) {
  const choices=optionsFor(mode,id);
  const chips=choices.map(key=>'<button type="button" data-op="task" data-val="'+index+
    '" data-action="'+key+'" aria-pressed="'+plan.actions.includes(key)+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icon[key]+'"/></svg>'+t(...labels[key])+'</button>').join("");
  const note=!canPlan(mode)?t("选择私舰驾驶或远程调遣后可安排本站任务。","Select Own or Dispatch for stop tasks."):
    plan.actions.includes("flyby")?t("不停船，可同时观测。飞越时保留速度，转向另计用量。","Pass without stopping. Observation is available. Turns use fuel."):
    plan.actions.includes("refuel")?t("按到站库存报价。出发时仍须备足全程燃料。","Quoted at the stop. Carry enough fuel for the whole route."):
    plan.actions.includes("repair")||plan.actions.includes("overhaul")?t("维修和整备共用一张船厂工单，抵达后确认费用。","One service order covers repairs and service. Confirm the cost on arrival."):
    plan.actions.includes("transfer")?t("本站停留，核对或修改后续航线后再出发。","Pause here to confirm or change your onward route."):
    mode==="fold"?t("本段折跃结束后处理任务。","Tasks start after the fold leg."):
    !canSupply(id)?t("本站无补给。观测、等待等任务将在抵达时暂停。","No supplies here. Stop tasks pause the trip on arrival."):
    t("可组合任务。抵达时暂停，未设置则沿用原播放方式。","Combine tasks to stop here. Leave empty for normal playback.");
  return '<div class="task-editor" data-editor="'+index+'"><div class="task-heading"><b>'+t("本站任务","Stop tasks")+'</b>'+
    '<button type="button" data-op="resetTasks" data-val="'+index+'">'+t("清空","Clear")+'</button></div>'+
    (chips?'<div class="task-choices">'+chips+'</div>':'<button type="button" data-op="group" data-val="2">'+t("选择私舰","Select own ship")+'</button>')+
    (plan.actions.includes("wait")?'<label>'+t("实际等待","Wait duration")+' <select id="ops-wait-'+index+'">'+[5,15,30,60,300].map(n=>'<option value="'+n+'" '+(n===plan.seconds?'selected':'')+'>'+n+' s</option>').join("")+'</select></label>':"")+
    '<p>'+note+'</p></div>';
}
export function stopSummary(j:Trip) {
  if(!j.tasks)return j.stops.map(loc).join(" → ");
  return '<div class="station-summary">'+j.tasks.map((task,k)=>
    '<div><b>'+String(k+1).padStart(2,"0")+'　'+esc(loc(j.stops[k]))+'</b><span>'+(taskName(task)||t("默认","Default"))+
    (j.legs?.[k].exit?" · "+(j.legs[k].exit/1000).toFixed(2)+" km/s":"")+'</span></div>').join("")+'</div>'+
    (j.tasks.some(p=>p.actions.some(a=>["refuel","repair","overhaul"].includes(a)))?
      '<small>'+t("站内服务抵达后另行报价与结算。","Station services are quoted and billed separately at each stop.")+'</small>':"");
}
export function workDescription(w:Work){
  const fuel=w.port?.fuel??(w.home?w.home.gift+w.home.bought:0);
  const power=w.port?.power??(w.home?w.home.grid+w.home.stored:0);
  return [w.port||w.home?t("补给 ","Resupply ")+Number(fuel.toFixed(6))+" kg · "+Number(power.toFixed(4))+" GWh":"",w.yard?
    t("舰体健康 ","Health ")+w.yard.health+" → 100 · "+money(w.yard.fee):"",
    w.yard?.reviewReason?t("本次须自付，验收后现有保障终止。","Self-pay required. Acceptance ends current coverage."):"",
    t("预计用时 ","Duration ")+Math.ceil(w.ms/1000)+" s · "+money(w.fee)].filter(Boolean);
}
export function stationRecord(r:StopReport) {
  const info=[r.skipped?t("已跳过","Skipped"):taskName(r),r.speed?(r.speed/1000).toFixed(2)+" km/s":"",
    r.fuel!==undefined?"+"+r.fuel+" kg · +"+Number(r.power?.toFixed(4))+" GWh":"",
    r.serviceId?t("工单 #","Service #")+r.serviceId:"",r.fee?money(r.fee):""].filter(Boolean).join(" · ");
  return '<div class="station-record"><b>'+esc(loc(r.dock))+'</b><span>'+info+'</span></div>';
}
export function stationCard(s:State,j:Trip,now:number) {
  const k=decisionIndex(j), plan=j.tasks?.[k];
  if(!plan?.actions.length)return "";
  const btn=(op:string,label:string,primary=false)=>'<button type="button" data-op="'+op+'" data-val="'+j.id+'" class="'+(primary?"primary":"")+'">'+label+'</button>';
  const header='<div class="station-panel" data-station="'+k+'"><div class="task-heading"><b>'+esc(loc(j.stops[k]))+'</b><span>'+taskName(plan)+'</span></div>';
  const done=j.reports?.find(r=>r.index===k);
  if(done)return header+'<p>'+t(done.skipped?"本站任务已跳过":"本站任务已完成",done.skipped?"Tasks skipped":"Tasks complete")+'</p></div>';
  if(!needsWork(plan))return header+'<p>'+t("核对下一航段后继续，或在本站改航。","Check the next leg or change your route here.")+'</p></div>';
  let body="";
  if(j.work){
    const left=Math.max(0,j.work.start+j.work.ms-now);
    body='<p>'+workDescription(j.work).join("<br>")+'</p>'+
      (left?'<div class="task-count"><progress max="'+j.work.ms+'" value="'+(j.work.ms-left)+'"></progress><output>'+Math.ceil(left/1000)+' s</output></div>':
        btn("finishWork",t("验收并结算","Accept & settle"),true));
  }else{
    try{
      const {work}=previewWork(s,j.id,now);
      body='<p>'+workDescription(work).join("<br>")+'</p>'+
        (available(s)>=work.fee?btn("startWork",t("执行本站任务","Start tasks"),true):'<p>'+t("可用余额不足","Insufficient funds")+'</p>');
    }catch(e){
      const msg=(e as Error).message.split(" / ");
      body='<p>'+esc(msg[isEnglish()?1:0]??msg[0])+'</p>';
    }
    body+=btn("skipWork",t("跳过本站任务","Skip tasks"));
  }
  return header+body+'</div>';
}
export const pendingWork=(j:Trip)=>needsWork(j.tasks?.[decisionIndex(j)]) && !reported(j,decisionIndex(j));
