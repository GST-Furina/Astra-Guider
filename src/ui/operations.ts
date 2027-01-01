import { openCourse } from "./course-view";
import { durationText as durationLabel } from "./flight-strip";
import { operationSnapshot } from "./home-actions";
import { navigateFromIsland, flightSource } from "./island-actions.ts";
import { fleetCourse, fleetPosition } from "../core/fleet-guidance";
import { enter, minimizeWorkspace, openWorkspace } from "./transitions";
import { motion } from "./home-motion";
import { berths, berthToken, expired, maxBays, expansionCR, rentalLimit, occupant, parkingIssue, rentCR, terms, realDay, type Berth } from "../core/hangar";
import { modules, models, installed, loadout, fitProblem, recycle, serviceCost, batteryLimit, tankLimit, reactorMW, type PartOffer } from "../core/equipment";
import { checkSeller, valuation, type Offer } from "../core/market";
import { yardJob, yardPlan, yardFrame, yardToken, yardIssue, damageOf, hasYard, type YardOrder } from "../core/yard";
import {publicYear} from "../core/flight-rules";
import {dispatchPower} from "../core/energy";
import { decisionIndex, type StopPlan, type StopAction } from "../core/stop-tasks";
import { changeTask, taskName, stationCard, stationRecord, pendingWork, workDescription } from "./stop-tasks";
import { pickupLeft } from "../core/dispatch";
import { localCruise, type DriveRequest, type DrivePlan, type Rhythm } from "../core/operations-drive";
import { previewMeeting, previewWork, previewQueue, previewReroute, type RerouteReceipt, completedStop, canUndo, planPrice, ticketKey, premium, retirementChecks } from "../core/operations";
import { ports, market, nearestPort, planPort, portJob, portToken, portFrame, portIssue, type Fill, type PortOrder } from "../core/ports";
import { fuelPrice, powerPrice } from "../core/energy";
import { allowances, starterRescueAvailable, planRescue, repairQuote, rescueFor, rescueFrame, rescueToken, rescueIssue,
  type Rescue, type Service } from "../core/rescue";
import { reserves, iucRefill, refillPlan, fusionPlan, emergencyPlan, trial, kg6, gwh, fuelReserve } from "../core/energy";
import { loadNavigation } from "../core/navigation";
import { checkCommand } from "../core/voyage-link";
import { mountLocator } from "./locator";
import { subject, hostStar, frame } from "../core/locator";
import { focusSearchObject } from "./route";
import { owner } from "../core/captain";
import type { Lab } from "../core/lab";
import { labTransaction, browseParts, browseShips, currentOfficial, peekOperations, transact } from "../core/operations-db";
import {
  available, distance,
  subscription, cr, restricted, day, creditBand, baseQuote,
  display,
  elapsed,
  playbackRates,
  canSteer, thrustSettings,
  playbackRemaining,
  meetingRemaining,
  execute,
  phase,
  limitMs,
  type Trip,
  type Receipt,
  limits,
  locationName,
  locations,
  parallel,
  plans,
  quote,
  ranks,

  type State,
  type Mode,
  type Command,
} from "../core/operations";
import { isEnglish } from "./lang";
import "./operations.css";
import {Bridge,categories,movable} from "./bridge"

const esc = (x: unknown) =>
  String(x)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const money = (x: bigint) => display(x) + " CR";
const t = (a: string, b: string) => (isEnglish() ? b : a);
const loc = (x: string) => locationName(x, isEnglish());
const btn = (id: string, label: string, primary = false, n = "") =>
  '<button type="button" data-op="' +
  id +
  '" data-val="' +
  n +
  '" class="' +
  (primary ? "primary" : "") +
  '">' +
  label +
  "</button>";
const line = (k: string, v: unknown) =>
  '<div class="pair"><span>' + k + "</span><b>" + esc(v) + "</b></div>";
const box = (title: string, body: string) =>
  "<section><h3>" + title + "</h3>" + body + "</section>";
const select = (
  id: string,
  values: string[],
  labels: string[],
  active: string,
) =>
  '<select id="ops-' +
  id +
  '" aria-label="' +
  id +
  '">' +
  values
    .map(
      (v, i) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (active === v ? "selected" : "") +
        ">" +
        esc(labels[i]) +
        "</option>",
    )
    .join("") +
  "</select>";
const input = (id: string, n: number) =>
  '<input type="number" min=1 step=1 aria-label="' +
  id +
  '" id="ops-' +
  id +
  '" value="' +
  n +
  '">';
const modes: Mode[] = [
  "seat",
  "ride",
  "charter",
  "rent",
  "pilot",
  "remote",
  "fold",
  "gate",
];
const modeNames = () =>
  t(
    "公共客运,即时叫船,私人包舰,租赁驾驶,私舰驾驶,远程调遣,私舰折跃,公共星门",
    "Public,Pickup,Charter,Rental,Pilot,Dispatch,Fold,Public gate",
  ).split(",");
export function initOperations(legacy: () => void) {
  const panel = document.createElement("dialog");
  panel.id = "ops14";
  document.body.append(panel);
  const ui=new Bridge()
  movable(panel)
  let ticket=false, settlement:Receipt|undefined, dispatched=false
  let focusJob=0
  let pendingToken:string|undefined, nextBoundary=Infinity, successHint="";
  let pendingFee:bigint|undefined
  function top(){panel.scrollTop=0;panel.querySelector(".bridge-body")?.scrollTo(0,0)}
  function switchTab(n:number){
    tab=n;hint="";question=0;ticket=false;settlement=undefined;render();top()
  }
  let dragIndex=-1,dragKind=""
  panel.ondragstart=e=>{
    const item=(e.target as Element).closest<HTMLElement>("[data-stop],[data-card]")
    if(!item)return
    dragKind=item.hasAttribute("data-stop")?"stop":"card"
    dragIndex=Number(item.dataset[dragKind]);e.dataTransfer?.setData("text/plain",dragKind)
  }
  panel.ondragend=()=>dragKind=""
  panel.ondragover=e=>{if(dragKind&&(e.target as Element).closest("[data-"+dragKind+"]"))e.preventDefault()}
  panel.ondrop=e=>{
    if(!dragKind||busy)return
    const item=(e.target as Element).closest<HTMLElement>("[data-"+dragKind+"]")
    if(!item)return;e.preventDefault()
    const n=Number(item.dataset[dragKind])
    if(dragKind==="stop")moveStop(dragIndex,n)
    else {const dest=ui.order.indexOf(n);ui.order.splice(dest,0,...ui.order.splice(ui.order.indexOf(dragIndex),1));ui.persist()}
    dragKind="";render()
  }
  let lab:Lab|undefined;
  let tucked: {account:string;tab:number;ship?:string;scroll:number;target:string;mode:Mode;offline:boolean;combine:boolean;stops:string[];tasks:StopPlan[];rhythm:Rhythm; assisted:string[]} | undefined;
  const clock=()=>Date.now()+(lab?.offset??0);
  let stops: string[] = [];
  let tasks:StopPlan[]=[],expandedTask=-1;
  let rhythm:Rhythm="standard", assisted=new Set<string>();
  function moveStop(from:number,to:number) {
    const active=tasks[expandedTask];
    stops.splice(to,0,...stops.splice(from,1));
    tasks.splice(to,0,...tasks.splice(from,1));
    expandedTask=tasks.indexOf(active);
  }
  let s: State,
    tab = 0,
    i = 0,
    mode: Mode = "ride",
    target = "earth",
    busy = false,
    combine = false,
    offline = false,
    hint = "",
    question = 0;
  const el = (id: string) =>
    panel.querySelector<HTMLInputElement>("#ops-" + id);
  const val = (key: string) => el(key)?.value || "";
  const get = (key: string) => Number(val(key));
  const danger = (text: string) => window.confirm(text);
  const rhythmLabels=()=>t("快速,标准,沉浸","Quick,Standard,Immersive").split(",");
  const rhythms:Rhythm[]=["fast","standard","immersive"];
  const segmentKey=(route:string[],k:number)=>[i,k,route[k],route[k+1]].join("|");
  function driveRequest():DriveRequest|undefined {
    const v=s.fleet[i];
    if(!v)return;
    const route=[v.dock,...stops,target];
    if(localCruise(mode,route))return {rhythm,assist:route.slice(1).map((_,k)=>assisted.has(segmentKey(route,k)))};
  }
  function driveOptions(plan?:Trip){
    const req=driveRequest();
    if(!req)return "";
    const route=[s.fleet[i].dock,...stops,target];
    return '<div class="ops-drive"><label>'+t("航行节奏","Pacing")+
      select("rhythm",rhythms,rhythmLabels(),rhythm)+'</label>'+
      req.assist.map((on,k)=>'<label><span>'+(k+1)+' · '+esc(loc(route[k]))+" → "+esc(loc(route[k+1]))+
        '</span>'+select("assist-"+k,["fusion","electric"],[t("聚变推进","Fusion"),t("电力辅助","Battery assist")],on?"electric":"fusion")+'</label>').join("")+
      (plan ? '<output>'+durationText(plan.ms/(plan.speed??1))+' · '+plan.kg+' kg · '+plan.energy.toFixed(3)+' GWh</output>':"")+
      '<small>'+t("电力辅助由主电池分担最多 20 MW，保留应急电量。","Battery assistance supplies up to 20 MW from main power only.")+'</small></div>';
  }
  function driveDetails(plan:DrivePlan){
    return line(t("航行节奏","Pacing"),rhythmLabels()[rhythms.indexOf(plan.rhythm)])+
      plan.segments.map((seg,k)=>line((k+1)+" · "+(seg.assisted?t("电力辅助","Battery assist"):t("聚变推进","Fusion")),
        seg.power ? seg.power.toFixed(4)+" GWh · "+t("节省 ","saved ")+seg.savedKg+" kg" : "0 GWh")).join("");
  }
  let leaseDock=ports[0].id,leaseDays=7,nextLeaseChange=Infinity;
  let partOffers:PartOffer[]=[];
  let product=0;
  let offers:Offer[]=[];
  let yardReview:YardOrder|undefined;
  let supplier="", delay=0;
  let fill: Fill="both", portReview:PortOrder | undefined;
  let service: Service = "tow", helper = -1, reviewed: Rescue | undefined;
  let selected = -1;
  let dispose = () => {};
  function tripLabel(j: Trip, now: number) {
    switch (phase(j, now)) {
      case "reroute": return t("等待执行改航","Ready to reroute");
      case "arrival": return t("待确认抵达", "Arrival pending");
      case "pickup": return pickupLeft(j,now)>0 ? t("接驾途中","Pickup en route") : t("等待登舰", "Awaiting boarding");
      case "stop": return t("到站待继续", "At stop") + " · " + loc(j.stops[decisionIndex(j)]);
      case "paused": return t("已暂停", "Paused");
      case "running": return j.request ? t("改航已排队","Reroute queued") : t("航行中", "En route");
    }
  }
  function position(index: number) {
    const vessel=s.fleet[index];
    if (vessel?.stored) return loc(vessel.dock)+" · "+(vessel.berth??t("免费封存","Free storage"));
    if (s.fleet[index]?.offer) return t("挂牌中","Listed")+" · HOME";
    const y=yardJob(s,index);
    if (y) return t("维修单","Service")+" #"+y.id+" · "+loc(y.dock);
    const port=portJob(s,index);
    if (port) return t("补给单","Supply")+" #"+port.id+" · "+loc(port.port);
    const rescue = index >= 0 && rescueFor(s,index);
    if (rescue) return t("救援单","Rescue") + " #" + rescue.id + " · " + loc(rescue.from);
    const { dock, trip } = subject(s, index);
    if (!trip) return loc(dock);
    const now = clock(), at = frame(trip, now);
    if (phase(trip, now) === "stop") return tripLabel(trip, now);
    const origin=trip.course?.bends.some(b=>b.leg===at.leg)?t("转向点","Turn point"):loc(at.from);
    return tripLabel(trip, now) + " · " + origin + " → " + loc(at.to);
  }
  const events: Record<string, [string,string]> = {
    exam:["通过认证","Certification passed"], card:["启用舰长卡","Card activated"], lock:["挂失舰长卡","Card suspended"],
    license:["折跃资格","Fold qualification"], starter:["基础礼包","Starter pack"], refresh:["核算权益","Benefits reviewed"],
    subscribe:["订阅","Membership"], freeze:["冻结订阅","Membership paused"], resumePlan:["恢复订阅","Membership resumed"],
    exchange:["兑换 IUC","Converted to IUC"], reverse:["兑换 CR","Converted to CR"], topup:["模拟购币","Simulated purchase"],
    redeemBase:["兑回模拟余额","Redeemed to local funds"], spendBase:["余额购币","Bought from local funds"],
    repay:["偿还欠款","Debt repaid"],
    queueReroute:["改航已排队","Reroute queued"],withdrawReroute:["已撤回改航","Reroute withdrawn"],
    applyReroute:["改航已执行","Reroute applied"],
    redirect:["改航已确认","Reroute confirmed"],
    meet:["人舰会合","Rendezvous"],resumePickup:["继续接驾","Resume pickup"],skipPickup:["跳至接驾点","Skip to pickup"],
    offlineDefault:["离线偏好","Offline preference"],
    book: ["已下单","Booked"], board: ["登舰","Boarded"], pause: ["暂停","Paused"],
    resume: ["继续航行","Resumed"], speed: ["调整倍速","Speed changed"],
    throttle: ["手动控速","Cruise speed"],
    speedAll: ["统一航程倍速","Playback synchronized"], speedIndependent: ["恢复独立倍速","Individual rates restored"],
    skipLeg: ["跳过本段","Leg skipped"], skip: ["跳过播放","Playback skipped"],
    startWork:["开始本站任务","Station work started"],finishWork:["本站任务已验收","Station tasks accepted"],
    skipWork:["跳过本站任务","Station tasks skipped"],
    continueLeg: ["继续下一段","Next leg"], finish: ["抵达结算","Arrival settled"],
    cancel: ["取消结算","Cancellation settled"],
    store:["母港封存切换","HOME storage changed"],parkBay:["入库停放","Parked"],releaseBay:["取舰","Retrieved"],
    authorizeRenewal:["预约续订","Schedule renewal"],cancelRenewal:["取消预约续订","Cancel renewal"],renewOnce:["到期续订","Renewal"],
    expandBay:["机库扩建","Hangar expansion"],rentBay:["租用泊位","Berth rental"],renewBay:["续租泊位","Berth renewal"],
    returnExcess:["超额退仓","Excess returned"],
    buyPart:["设备采购","Equipment purchase"],installPart:["安装设备","Module fitted"],stripPart:["拆卸入库","Module removed"],
    sellPart:["设备回收","Module recycled"],repairPart:["设备检修","Module serviced"],collectParts:["备件入库","Spares deposited"],
    listPart:["设备挂牌","Module listed"],withdrawPart:["设备撤牌","Listing withdrawn"],
    partSold:["设备售出","Module sold"],partBought:["购入二手设备","Used module purchased"],
    listShip:["星舰挂牌","Ship listed"],unlistShip:["撤销挂牌","Listing withdrawn"],
    shipSold:["星舰售出","Ship sold"],shipBought:["购入星舰","Ship purchased"],
    orderPort:["补给预订","Supply reserved"], cancelPort:["撤销补给","Supply cancelled"], finishPort:["补给结算","Supply settled"],
    refill: ["一键补满","Full resupply"], charge: ["母港充电","Shore power"],
    powerMode:["供电模式","Power mode"],
    generate: ["聚变发电","Fusion"], battery: ["设备用电","Equipment load"],
    buy: ["燃料买入","Fuel purchase"], sell: ["燃料卖出","Fuel sale"],
    load: ["奖励燃料装载","Load fuel"], send: ["转移燃料","Transfer fuel"],
    loadAnti: ["反物质装载","Load antimatter"], unloadAnti: ["反物质卸回","Unload antimatter"],
    emergencyPower: ["应急发电","Emergency generation"], repair:["进厂登记","Service booked"], cancelYard:["撤销维修","Service cancelled"], finishYard:["完工验收","Service completed"],
    contract:["签订补给合同","Supply contract"],endContract:["终止合同","End contract"],
    sellAll:["出售全部自购燃料","Sell all paid fuel"],
    custody:["母港托管","HOME custody"],endCover:["退保","Cancel cover"],
    retire:["申请注销","Retire"],undo:["撤销注销","Undo retirement"],remove:["回收","Recycle"],
    termCover:["百年维修险","100-year cover"],missionCover:["任务险","Mission cover"],
    depositAM:["外港托管","Port deposit"],collectAM:["外港提取","Port withdrawal"],
    refillIUC:["IUC 补满","IUC refill"],
    cover: ["维修险","Service cover"],
    dispatchRescue:["救援受理","Rescue requested"], cancelRescue:["救援撤销","Rescue cancelled"],
    skipRescue:["救援推演","Rescue simulation"], settleRescue:["救援结算","Rescue settled"],
  };
  function atChange(r: RerouteReceipt) {
    if(r.bend) return loc(r.position)+" → "+loc(r.bend.aim)+t(" · 本段里程 "," · Leg distance ")+(r.bend.fraction*100).toFixed(1)+"%";
    if(r.point==="gate") return loc(r.position)+t(" · 出门后常规飞行"," · Cruise after gate exit");
    if(r.point==="fold") return loc(r.position)+t(" · 本段折跃完成"," · After this fold leg");
    return loc(r.position)+" · "+r.flown+t(" 段已完成",r.flown===1?" leg completed":" legs completed");
  }
  function bendRows(r:RerouteReceipt):[string,string][] {
    const b=r.bend;
    if(!b)return [];
    const speed=(v:number)=>(v/1000).toFixed(2);
    return [
      [t("航向变化","Course change"),b.angle.toFixed(1)+"°"],
      [t("转向前后速度","Speed before / after"),speed(b.before)+" → "+speed(b.after)+" km/s"],
      [t("速度矢量变化","Velocity change"),speed(b.deltaV)+" km/s"],
      [t("调整耗油（已计入）","Maneuver fuel included"),b.turnKg+" kg"]
    ];
  }
  function queuedCard(j:Trip, ready:boolean) {
    const request=j.request!;
    const r=request.receipt,id=String(j.id);
    return '<div class="change-plan" aria-live="polite">'+
      '<strong>'+t(ready?"已到改航点":"改航已排队",ready?"Ready to reroute":"Reroute queued")+
      ' · v'+(j.version??1)+' → v'+r.version+'</strong>'+
      line(t("生效位置","Change point"),atChange(r))+
      line(t("计划路线","Planned route"),r.route.map(loc).join(" → "))+
      (r.bend?line(t("转向与耗油","Turn and fuel"),r.bend.angle.toFixed(1)+"° · "+r.bend.turnKg+" kg"):"")+
      line(t("全程燃料变化","Total fuel change"),(r.fuelDelta>0?"+":"")+r.fuelDelta+" kg")+
      (ready?btn("applyReroute",t("执行改航","Apply reroute"),true,id):"")+
      btn("withdrawReroute",t("撤回改航","Withdraw reroute"),false,id)+'</div>';
  }
  function rerouteRows(change: RerouteReceipt): [string,string][] {
    const diff=change.hold-change.oldHold;
    const signed=(v:number)=> (v>0?"+":"")+v;
    return [
      [t("原路线","Previous route"),change.oldRoute.map(loc).join(" → ")],
      [t("新路线","New route"),change.route.map(loc).join(" → ")],
      [t("改航位置","Reroute point"),atChange(change)],
      ...bendRows(change),
      [t("播放倍速","Playback"),change.speed+"×"],
      [t("冻结额","Hold"),money(change.oldHold)+" → "+money(change.hold)],
      [t("冻结额变化","Hold change"),(diff>0n?"+":"")+money(diff)],
      [t("全程用量变化","Total usage change"),signed(change.fuelDelta)+" kg · "+signed(change.energyDelta)+" GWh"]
    ];
  }
  function rerouteRecord(change: RerouteReceipt) {
    return '<details class="reroute-receipt"><summary>'+t("改航记录","Reroute record")+' · #'+change.id+' · v'+change.version+'</summary>'+
      rerouteRows(change).map(([k,v])=>line(k,v)).join("")+
      (change.requestId ? line(t("改航申请编号","Change request"),"#"+change.requestId) : "")+
      line(t("确认人","Confirmed by"),change.operator==="guest"?t("游客","Guest"):change.operator)+
      line(t("执行结果","Result"),change.status==="queued" ? t("提交时待执行","Queued at request time") :
        change.status==="withdrawn" ? t("已撤回，原路线保留","Withdrawn, original route kept") :
        t("已更新，等待继续","Changed and paused"))+'</details>';
  }
  function receipt(v?: Receipt) {
    if (v?.paidCR === undefined || v.paidIUC === undefined || v.energy === undefined ||
        v.playedMs === undefined || v.years === undefined) return "";
    return (v.reports?.length ? '<div class="station-summary">'+v.reports.map(stationRecord).join("")+'</div>' : "") +
      (v.propulsion?driveDetails(v.propulsion):"")+
      (v.meeting ? line(t("会合计划","Rendezvous"),"#"+v.meeting) : "")+
      (v.dispatch ? line(t("接驾","Pickup")+" · "+v.dispatch.id+" · "+loc(v.dispatch.from)+" → "+loc(v.route[0]), money(v.pickup??0n)) : "")+
      (v.version ? line(t("结算路线版本","Settled route version"),"v"+v.version) : "") +
      (v.turnKg!==undefined ? line(t("含转向耗油","Incl. maneuver fuel"),v.turnKg+" kg") : "") +
      line(t("实际支付", "Paid"), money(v.paidCR) + " + " + display(v.paidIUC, 18) + " IUC") +
      line(t("燃料 / 电池放电", "Fuel / battery draw"), v.fuelKg + " kg · " + v.energy.toFixed(4) + " GWh") +
      (v.giftKg !== undefined ? line(t("受限 / 自购燃料 kg", "Restricted / paid kg"), v.giftKg + " / " + v.boughtKg) : "") +
      (v.fieldKg ? line(t("含磁约束聚变供电", "Incl. fusion for field"), v.fieldKg + " kg · " + v.fieldGWh?.toFixed(6) + " GWh") : "") +
      line(t("实际运行 / 任务年", "Playback / mission years"),
        (v.playedMs / 1000).toFixed(2) + " s / " + v.years.toFixed(6));
  }

  function durationText(ms:number){
    const tenths=Math.ceil(ms/100);
    return tenths<100 ? tenths/10+" s" : Math.ceil(ms/1000)+" s";
  }
  function globalControl(){
    const values=playbackRates.map(String);
    const mode=s.globalSpeed;
    if(mode!==undefined && !values.includes(String(mode)))values.push(String(mode));
    return '<label class="ops-rate-scope">'+t("全局航程倍速","Fleet playback")+
      select("fleet-rate",["independent",...values],[t("各自调速","Independent"),...values.map(x=>x+"×")],String(mode??"independent"))+
      '</label>';
  }
  function rateControl(j:Trip,now:number){
    const state=phase(j,now);
    if(!["running","paused","pickup"].includes(state))return "";
    const rates=playbackRates.map(String), current=String(j.speed??1);
    if(!rates.includes(current))rates.push(current);
    const name=j.meeting?t("会合双方","Linked pair"):t("本航程","This trip");
    return '<div class="ops-play-time">'+(s.globalSpeed===undefined
      ? '<label>'+name+select("speed-"+j.id,rates,rates.map(x=>x+"×"),current)+'</label>'
      : '<span>'+t("全局","Fleet")+" · "+current+"×</span>")+
      (canSteer(j)?'<label>'+t("航速","Cruise")+select("thrust-"+j.id,thrustSettings.map(String),
        thrustSettings.map(v=>v?v*100+"%":t("系统","Auto")),String(j.throttle??0))+'</label>':"")+
      '<output class="flight-eta">'+tripETA(j,now)+'</output></div>';
  }
  function tripETA(j:Trip,now:number){
    if(j.meeting) {
      const ms=meetingRemaining(s.jobs,j.meeting,now);
      return ms===null?t("等待恢复航行","Awaiting resume"):t("双方到齐约 ","Meet in ")+durationText(ms);
    }
    const ms=playbackRemaining(j,now);
    if(!j.boarded && !ms)return t("可登舰","Ready to board");
    const label=!j.boarded?t("接驾","Pickup"):j.request?t("改航点","Course change")
       :limitMs(j)<j.ms?t("下一停靠站","Next stop"):t("抵达","Arrival");
    return label+(j.paused?t(" · 继续后 "," · on resume "):t(" · 剩余 "," · in "))+durationText(ms);
  }
  function pickupInfo(j:Trip,now:number,id:string,cancel:string){
    const left=pickupLeft(j,now), plan=j.dispatch;
    return (plan?line(plan.id+" · "+loc(plan.from)+" → "+loc(j.from),money(j.pickup)):"")+
      (plan && left ? '<div class="pickup-progress"><progress aria-label="'+t("接驾进度","Pickup progress")+'" max="'+plan.ms+'" value="'+(plan.ms-left)+'"></progress></div>'+
        (j.paused?btn("resumePickup",t("继续接驾","Resume pickup"),true,id):"")+
        btn("skipPickup",t("跳至接驾点","Skip to pickup"),!j.paused,id):
        btn("board", t("接驾已到 · 登舰", "Pickup ready · Board"), true, id))+cancel;
  }
  function meetingInfo(j:Trip,now:number,id:string){
    const group=s.jobs.filter(v=>v.meeting===j.meeting);
    const ready=group.every(v=>phase(v,now)==="arrival");
    const payment=group.reduce((x,v)=>x+v.fee,0n);
    const fuel=group.find(v=>v.ship>=0)?.kg??0;
    const active=phase(j,now)!=="arrival";
    return '<div class="meeting-status" data-ready="'+ready+'">'+
      line(t("会合点","Rendezvous"),loc(j.to))+
      line(t("客票 / 私舰用量","Fare / private fuel"),money(payment)+" · "+fuel+" kg")+
      group.map(v=>line(v.ship<0?t("本人","Person"):esc(s.fleet[v.ship].name),
        v.waiting?t("原地等待","Waiting here"):phase(v,now)==="arrival"?t("已到达","Arrived"):tripLabel(v,now)+
        (v.paused?"":" · "+durationText(playbackRemaining(v,now))))).join("")+
      (!active&&!ready?line(t("会合","Rendezvous"),t("已到达，等待另一方","Arrived · waiting for the other party")):"")+
      (ready?btn("finish",t("确认会合并结算","Meet & settle"),true,id):
        (active?btn(j.paused?"resume":"pause",j.paused?t("继续","Resume"):t("暂停","Pause"),false,id):"")+
        btn("skip",t("双方跳至会合点","Skip both to rendezvous"),true,id))+"</div>";
  }
  let meetAt="",meetToken="";
  function meetingForm(index:number,legacy:boolean){
    meetToken="";
    const v=s.fleet[index];
    if(!v || legacy || v.dock===s.loc || s.jobs.some(j=>j.ship===index||j.mode!=="remote"))return "";
    const others=locations.filter(x=>x!==s.loc&&x!==v.dock);
    if(!locations.includes(meetAt))meetAt=v.dock;
    let details="";
    try {
      const {person,craft,token}=previewMeeting(s,index,meetAt,offline,clock());
      meetToken=token;
      details=line(t("公共客运","Passenger")+(person.waiting?t(" · 原地等候"," · Stay"):""),money(person.fee))+
        line(esc(v.name)+(craft.waiting?t(" · 停靠等候"," · Stay"):""),craft.kg+" kg")+
        (!craft.waiting && kg6(v.gift+v.bought-craft.kg)<fuelReserve?'<p class="warn">'+t("抵达低于 100 吨建议储备","Below 100 t on arrival")+'</p>':"")+
        (person.fee>available(s)?'<p class="warn">'+t("可用 CR 不足","Insufficient CR")+'</p>':
          btn("meet",t("确认会合计划","Confirm rendezvous"),true,String(index)));
    }catch(err){
      const msg=(err as Error).message.split(" / ");
      details='<p class="warn">'+esc(isEnglish()?msg[1]??msg[0]:msg[0])+'</p>';
    }
    return '<div class="rendezvous">'+box(t("人舰会合","Rendezvous"),
      line(t("本人 / 舰船","Person / ship"),loc(s.loc)+" / "+loc(v.dock))+
      '<label>'+t("会合方式与地点","Destination")+select("meetAt",[v.dock,s.loc,...others],
        [t("去找舰船","Go to ship")+" · "+loc(v.dock),t("调舰接人","Recall ship")+" · "+loc(s.loc),
          ...others.map(x=>t("双方前往","Meet at")+" · "+loc(x))],meetAt)+'</label>'+
      '<label><input id="ops-offline" type="checkbox" '+(offline?"checked":"")+'>'+t(" 允许离线航行"," Continue offline")+'</label>'+details)+'</div>';
  }
  function controls(j: Trip, now: number) {
    const id = String(j.id), state = phase(j, now);
    const standby = j.ship >= 0 && j.paused && !j.elapsed;
    const cancel = j.ship < 0 || standby ? btn("cancel", t("取消订单", "Cancel order"), false, id) : "";
    if (j.meeting) return meetingInfo(j,now,id);
    if (state === "pickup") return pickupInfo(j,now,id,cancel);
    const passed=completedStop(j,now);
    if(state==="reroute") return queuedCard(j,true);
    const station=state==="stop"?stationCard(s,j,now):"";
    if(state==="stop" && pendingWork(j))return station;
    const mid=j.paused && !passed && !standby && state==="paused";
    const leg=mid?frame(j,now).leg:passed;
    const reroute=j.request ? queuedCard(j,false) : j.ship>=0 && !j.split && (passed || standby || mid)
      ? '<div class="reroute-edit"><label>'+t("改航终点","New destination")+select("redirect-"+id,locations,locations.map(loc),j.to)+'</label>'+
        (j.stops.length>leg+(mid && (j.mode==="fold" || j.legs) ? 1 : 0) ? '<label><input type="checkbox" id="ops-direct-'+id+'">'+t("跳过剩余途经点","Skip remaining stops")+'</label>' : "")+
        btn(mid?"queueReroute":"redirect",mid?t("预览改航","Preview reroute"):t("预览改航","Review reroute"),false,id)+
        '<span role="alert" class="change-feedback"></span></div>' : "";
    if (state === "stop") return station+reroute+btn("continueLeg", t("继续下一段", "Continue to next leg"), true, id) + cancel;
    if (state === "arrival")
      return line(t("结算金额", "Settlement"), money(j.fee) + " + " + display(j.split, 18) + " IUC") +
        (j.ship >= 0 ? line(t("待扣库存", "Inventory due"), kg6(j.kg-(j.debited?.kg??0)) + " kg · " + j.energy.toFixed(4) + " GWh") : "") +
        line(t("任务年", "Mission years"), j.years.toFixed(6)) +
        btn("finish", t("确认抵达并结算", "Confirm arrival & settle"), true, id);
    const canSkipLeg = !j.request && !j.offline && j.stops.some((_,k)=>k>=frame(j,now).leg && !j.legs?.[k].exit);
    return reroute+(j.ship>=0?btn("fleetGuide",t("2.5D 导航","2.5D guidance"),false,id):"")+'<div class="playback">' +
      btn(j.paused ? "resume" : "pause", standby ? t("出发", "Depart") : j.paused ? t("继续", "Resume") : j.ship>=0 && !j.split && !j.request ? t("暂停 / 改航","Pause / reroute") : t("暂停", "Pause"), false, id) +
      '</div>' +
      (canSkipLeg ? btn("skipLeg", t("跳过本段", "Skip leg"), false, id) : "") +
      btn("skip", j.request ? t("跳至改航点","Skip to change point") : limitMs(j) < j.ms ? t("跳至下一站", "Skip to stop") : t("跳至终点", "Skip to end"), false, id) + cancel;
  }
  function activity(){
    const watch=s.jobs.find(j=>j.id===focusJob && !j.waiting)??s.jobs.find(j=>!j.waiting)
    if(!watch)return ""
    const trips=s.jobs.filter(j=>!j.waiting)
    const chips=trips.length>1?trips.map(j=>btn("watch","#"+j.id,watch===j,String(j.id))).join(""):""
    return '<div class="watch-mode">'+chips+'<div class="bridge-segments">'+t("简洁,地图,沉浸","Simple,Map,Immersive").split(",").map((v,n)=>btn("view",v,n===ui.view,String(n))).join("")+'</div>'+btn("ring",ui.ring?t("进度条","Bar"):t("进度环","Ring"))+'</div>'+jobCard(watch)
  }
  function jobCard(j: Trip) {
    const now = clock(), state = phase(j, now);
    const fraction = elapsed(j, now) / j.ms;
    const path=[j.from,...j.stops,j.to].flatMap((id,k)=>[
      ...j.course?.bends.filter(b=>b.leg===k-1).map(()=>t("转向点","Turn point"))??[], loc(id)
    ]);
    return '<article data-job="' + j.id + '" data-phase="' + state + '">' +
      line("#" + j.id + " · v" + (j.version??1) + " " + modeNames()[modes.indexOf(j.mode)], loc(j.from) + " → " + loc(j.to)) +
      (ui.view===1?'<div class="locator live-locator"><canvas aria-label="'+t("实时航程","Route progress")+'"></canvas><output></output></div>':"")+
      '<div class="opspath flight-view-'+ui.view+'"><i id="ops-route' + j.id + '" data-left="' + (fraction * 94) + '">➤</i>'+[j.from,...j.stops,j.to].map((id,k,list)=>'<span data-left="'+(3+94*k/(list.length-1))+'" title="'+esc(loc(id))+'"></span>').join("")+'</div><p>' +
      path.join(" › ") + '</p>' +
      line(tripLabel(j, now), j.offline ? t("离线开启", "Offline enabled") : t("仅应用运行时", "App running only")) +
      rateControl(j,now)+
      '<div class="job-meter '+(ui.ring?'ring':'')+'" data-percent="'+fraction*100+'">'+(ui.ring?"":"<span>"+t("播放进度","Playback")+"</span>")+"<output>"+Math.floor(fraction*100)+'%</output><progress id="ops-p' + j.id + '" max="' + j.ms + '" value="' + elapsed(j, now) + '"></progress></div>' +
      (state === "arrival" ? "" : line(t("冻结", "Hold"), money(j.fee) + " + " + display(j.split, 18) + " IUC")) +
      controls(j, now) + "</article>";
  }
  let ledgerPeriod="all", ledgerAction="all";
  function ledgerRows() {
    const now=new Date(clock());
    const from=ledgerPeriod==="all"?-Infinity:Date.UTC(now.getUTCFullYear(),
      ledgerPeriod==="year"?0:now.getUTCMonth(),ledgerPeriod==="day"?now.getUTCDate():1);
    return s.log.filter(e=>e.at>=from && (ledgerAction==="all" || e.action===ledgerAction));
  }
  const localTime=(stamp:number)=>new Date(stamp).toLocaleString(isEnglish()?"en-US":"zh-CN",{timeZoneName:"short"});
  function hangarPanel(choose:string) {
    const now=clock(),all=berths(s,now),home=all.filter(b=>b.dock==="home");
    const leases=all.filter(b=>b.until!==undefined);
    const selectedPort=leases.filter(b=>b.dock===leaseDock),v=s.fleet[i];
    nextLeaseChange=Math.min(Infinity,...leases.flatMap(b=>[b.until!,b.until!-realDay]).filter(t=>t>now));
    const issue=v?parkingIssue(s,v):"";
    const warning=issue.split(" / ")[isEnglish()?1:0]??issue;
    const slot=(b:Berth)=>{
      const ship=occupant(s,b.id),late=expired(b,now),soon=b.until && b.until-now<=realDay;
      const canPark=v && !v.stored && !issue && !ship && !late && v.dock===b.dock;
      const tag=late?t("到期保管","Expired · protected"):soon?t("24 小时内到期","Due within 24 h"):
        ship?t("已停放","Occupied"):t("空闲","Vacant");
      return '<article class="bay '+(late||soon?"due":ship?"occupied":"vacant")+'">'+
        line(b.id+" · "+loc(b.dock),tag)+
        (ship?line(ship.name,ship.health+"% · "+ship.power+" GWh"):"")+
        (b.until?line(t("本地到期时间","Local expiry"),localTime(b.until)):"")+
        (ship?btn("releaseBay",t("免费取舰","Retrieve free"),true,b.id):
          canPark?btn("parkBay",t("停入","Park")+" · "+esc(v.name),true,b.id):"")+
        (b.until?btn("renewBay",t("续租 ","Extend ")+leaseDays+t(" 天"," d")+" · "+rentCR(b.dock,leaseDays)+" CR",false,b.id):"")+
        '</article>';
    };
    const summary=(rows:Berth[])=>rows.filter(b=>occupant(s,b.id)).length+" / "+rows.length;
    const fleet=box(t("停放管理","Parking"),
      (v?choose+line(t("实际停靠","Dock"),loc(v.dock))+
        (v.stored?(v.berth?line(t("所在泊位","Berth"),v.berth):btn("store",t("解除免费封存","Release storage"),true)):
        issue?'<p class="warn">'+esc(warning)+'</p>':v.dock==="home"?btn("store",t("HOME 免费封存","Free HOME storage")):
        '<p>'+t("仅能停入同港泊位，不会自动调舰。","Park at the current port only. No automatic travel.")+'</p>'):
        '<p>'+t("暂无私舰","No ships")+'</p>')+
      line(t("母港免费封存","Free HOME storage"),s.fleet.filter(x=>x.stored&&!x.berth).length)+
      line(t("私人泊位占用","Private occupancy"),summary(home))+
      line(t("租赁泊位占用","Rental occupancy"),summary(leases))+
      '<p>'+t("私人泊位不影响持舰上限，免费封存不占泊位。封存和入库期间不能派遣或交易。取舰不改变位置、能源或舰龄。","Free storage uses no bay. Bays do not increase fleet limits. Stored ships cannot fly or trade. Retrieval preserves location, stores and age.")+'</p>');
    const rental=box(t("外港租赁","Rent a berth"),
      select("leaseDock",ports.map(p=>p.id),ports.map(p=>loc(p.id)),leaseDock)+
      select("leaseDays",terms.map(String),terms.map(n=>n+t(" 个现实日",n===1?" real day":" real days")),String(leaseDays))+
      line(t("本港已租 / 上限","Leased / limit"),selectedPort.length+" / "+rentalLimit)+
      line(t("每日租金","Daily rate"),rentCR(leaseDock,1)+" CR")+
      (selectedPort.length<rentalLimit?btn("rentBay",t("预付租金","Prepay")+" · "+rentCR(leaseDock,leaseDays)+" CR",true,leaseDock):
        '<p>'+t("该港已满","Port limit reached")+'</p>')+
      '<p>'+t("按现实时间计租，不自动扣款。提前取舰可继续使用剩余租期。到期空位释放，有舰免费保管至取舰或续租。","Real time, no auto-renewal. Reuse until expiry. Empty slots lapse. Occupied slots stay protected until retrieval or renewal.")+'</p>');
    return fleet+rental+box(t("私人机库 · HOME","Private hangar · HOME"),home.map(slot).join("")+
      (home.length<maxBays?btn("expandBay",t("永久扩建一位","Add permanent bay")+" · "+expansionCR+" CR",false,"home"):t("已达上限","At capacity")))+
      box(t("全部租约","All leases"),leases.map(slot).join("")||'<p>'+t("暂无租约","No rentals")+'</p>');
  }
  function equipmentPanel(choose:string) {
    const v=s.fleet[i], k=models[product], spec=modules[k];
    const labels=t("初级折跃核心,聚变功率 +10%,燃料仓 +15%,电池容量 +25%","Fold core,Fusion +10%,Fuel tank +15%,Battery +25%").split(",");
    const label=(code:typeof k)=>code+" · "+labels[models.indexOf(code)];
    const reason=v?fitProblem(s,v,k):"";
    const warn=(msg:string)=>'<p class="warn">'+esc(msg.split(" / ")[isEnglish()?1:0]??msg)+'</p>';
    const busyShip=v && (v.offer || v.stored || v.retire || yardJob(s,i) || portJob(s,i) || rescueFor(s,i) || s.jobs.some(j=>j.ship===i));
    const shop=box(t("设备商店","Equipment shop"),
      (s.owner==="guest"?"":btn("equipment",t("刷新","Refresh")))+
      select("product",models.map((_,j)=>String(j)),models.map(label),String(product))+
      line(t("质量 / 空间","Mass / space"),spec.mass+" t · "+spec.space+" m³")+
      line(t("供电 / 散热","Draw / heat"),spec.draw+" MW · "+spec.heat+" MW")+
      (reason?warn(reason):"")+btn("buyPart",t("购入仓库","Buy to depot")+" · "+spec.price+" CR",true)+
      '<p>'+t("需 A−，本人及改装舰须在 HOME。设备先入仓，安装不补充能源。","A− and HOME required. Purchases go to the depot. Fitting adds no fuel or power.")+'</p>');
    const ship=box(t("改装工位","Refit bay"),!v?t("暂无星舰","No ship"):choose+
      line(t("燃料仓 / 电池 / 聚变","Tank / battery / fusion"),tankLimit(v)/1000+" t · "+batteryLimit(v)+" GWh · "+reactorMW(v)+" MW")+
      line(t("载重 / 空间 / 供电 / 散热","Mass / space / power / heat"),loadout(v).join("% · ")+"%")+
      (busyShip?warn(t("当前舰船不可改装","Vessel unavailable")):"")+
      (installed(v).map(code=>line(label(code),(v.parts?.find(m=>m.model===code)?.health??100)+"%")+
        (busyShip?"":btn("stripPart",t("拆下入库","Remove"),false,String(models.indexOf(code))))).join("")||'<p>'+t("未安装改件","No modules")+'</p>')+
      (!busyShip && (v.power>12 || kg6(v.gift+v.bought)>1000000)?
        btn("returnExcess",t("超额退仓","Return excess"))+
        '<p>'+t("仅退回超出基础容量的受限燃料和电量。实购燃料请在能源页转移或出售。","Return excess restricted fuel and power only. Transfer or sell purchased fuel under Energy.")+'</p>':"")+
      (v.spares?btn("collectParts",t("旧备件转入仓库","Deposit legacy spares")+" × "+v.spares):""));
    const depot=box(t("个人设备仓库","Personal depot")+" · "+(s.depot?.length??0),
      (s.depot??[]).map((m,j)=>{
        const id=String(j),bad=v?fitProblem(s,v,m.model):"";
        return '<article>'+line(label(m.model),m.health+"%")+
          (m.rewardFunded?line(t("奖励资助","Reward-funded"),t("仅可自用或受限回收","Personal use or restricted recycling")):"")+
          line(m.origin==="shop"?t("商店购入","Shop"):t("旧版设备","Legacy"),m.id.slice(0,8)+" · "+t("过户 ","Transfers ")+m.transfers)+
          (m.listing?line(t("挂牌价","Ask"),m.listing.ask+" CR")+btn("withdrawPart",t("撤牌","Withdraw"),false,id):
          (v && !busyShip?(bad?warn(bad):m.health<50?warn(t("需先检修","Service required")):btn("installPart",t("安装到当前舰","Fit to vessel"),true,id)):"")+
          (m.health<100?btn("repairPart",t("检修","Service")+" · "+serviceCost(m)+" CR",false,id):"")+
          btn("sellPart",t("回收","Recycle")+" · "+recycle(m)+" CR",false,id)+
          (s.owner==="guest"||m.rewardFunded?"":'<label>'+t("挂牌价 CR","Ask CR")+input("partAsk"+id,Math.max(1,Math.ceil(recycle(m))))+'</label>'+btn("listPart",t("挂牌出售","List"),false,id)))+'</article>';
      }).join("")||t("拆卸后可跨舰复用。","Removed modules can be reused on other ships."));
    const used=box(t("本机设备市场","Local equipment market"),s.owner==="guest"?
      t("访客可购买新品、维修和回收。账户间交易需正式账户。","Guest mode supports shopping, service and recycling. Sign in for trades."):
      partOffers.map((o,j)=>'<article>'+line(label(o.model),o.health+"% · "+o.part.slice(0,8))+
        btn("purchasePart",t("买入仓库","Buy to depot")+" · "+o.ask+" CR",true,String(j))+'</article>').join("")||t("暂无其他账户挂牌","No listings"));
    return shop+ship+depot+used;
  }
  function marketPanel(choose:string) {
    const v=s.fleet[i], guest=s.owner==="guest";
    let body=btn("market",t("刷新市场","Refresh listings"));
    if (v) {
      const q=valuation(v), o=v.offer;
      body+=choose+line("BlueSpace · "+(v.serial??"—"),v.health+"%")+
        line(t("参考估值","Estimate"),q.estimate+" CR")+
        line(t("累计任务年 / 已记录里程","Service years / recorded distance"),q.years.toFixed(2)+" y · "+q.ly.toFixed(5)+" ly")+
        line(t("维修 / 重建 / 过户","Services / rebuilds / transfers"),[q.repairs,q.rebuilds,v.transfers??0].join(" / "))+
        line(t("随舰实购燃料 / 电量","Included fuel / power"),v.bought+" kg · "+v.power+" GWh")+
        line(t("退回受限仓库","Returned to restricted bank"),v.gift+" kg")+
        line(t("已装改件","Installed"),installed(v).join(" · ")||"—");
      if (v.asset) body+=line(t("资产标识","Asset ID"),v.asset);
      if (o) {
        body+=line(t("挂牌价","Asking price"),o.ask+" CR")+
          (o.review?'<p class="warn">'+t("超出参考价的 50%–200%，暂停成交，请撤牌调整。","Outside 50–200% of estimate. Withdraw and reprice.")+'</p>':
           guest?(o.ask<=o.estimate?btn("demoSale",t("接受练习买家报价","Accept practice bid"),true):
             '<p>'+t("练习买家最多支付参考价。","Practice buyer pays up to estimate.")+'</p>'):"")+
          btn("unlistShip",t("撤销挂牌","Withdraw"));
      } else {
        try {
          checkSeller(s,v);
          body+='<label>'+t("自主报价 · 整数 CR","Ask · whole CR")+input("ask",q.estimate)+'</label>'+
            btn("listShip",t("确认挂牌","List vessel"),true);
        } catch(e) {
          const parts=(e as Error).message.split(" / ");
          body+='<p class="warn">'+esc(parts[isEnglish()?1:0]??parts[0])+'</p>';
        }
      }
    }
    return box(t("星舰估值与出售","Value & sell"),body+'<p>'+t("挂牌锁定该舰。成交时保留编号、改件与维修历史，清除原舰名和私人账单。","Listing locks this ship. Serial, modules and service history transfer. Name and private bills are removed.")+'</p>')+
      box(guest?t("练习市场","Practice market"):t("本机二手市场","Local resale market"),
        '<p>'+ (guest?t("仅限访客练习。模拟买家购入后按估值的 110% 向上取整再次挂牌。","Guest sandbox. Dealer relists at 110% of estimate, rounded up."):
        t("仅显示本机其他账户的公开挂牌，购买须在 HOME。","Other local accounts only. Purchase at HOME."))+'</p>'+
        (offers.map((o,k)=>'<article>'+line("BlueSpace · "+o.serial,o.ask+" CR")+
          line(t("资产标识","Asset ID"),o.asset)+line(t("健康度 / 改件","Health / module"),o.health+"% · "+(o.models?.join(" · ")||(o.fold?"F-03":"—")))+
          line(t("参考估值","Estimate"),o.estimate+" CR")+
          line(t("任务年 / 里程","Years / distance"),o.years.toFixed(2)+" y · "+o.ly.toFixed(5)+" ly")+
          line(t("维修 / 重建","Service / rebuild"),o.repairs+" / "+o.rebuilds)+
          line(t("实购燃料 / 电量","Fuel / power"),o.fuel+" kg · "+o.power+" GWh")+
          btn("buyShip",t("购买并过户","Buy & transfer"),true,String(k))+'</article>').join("")||
          '<p>'+t("暂无可购星舰","No vessels for sale")+'</p>'));
  }
  function yardInfo(o:YardOrder) {
    return line(o.serial+" · "+loc(o.dock),o.rebuild?t("船厂重建","Rebuild"):t("检修整备","Service"))+
      (o.reviewReason?'<p class="warn">'+esc(o.reviewReason.split(" / ")[isEnglish()?1:0])+t(" · 暂停赔付，可返回处理或放弃保单自付。"," · Claim on hold. Resolve or waive cover and self-pay.")+'</p>':"")+
      line(t("损失 / 保险抵扣","Loss / covered"),money(o.loss)+" / "+money(o.benefit))+
      line(t("自付 / 演示工期","Due / demo time"),money(o.fee)+" · "+(o.ms/1000).toFixed(1)+" s");
  }
  function yardCard(o:YardOrder) {
    const f=yardFrame(o,clock()),id=String(o.id);
    if (yardIssue(s,o)) return '<article class="warn">#'+id+' · '+t("维修对象已变化，请重新报价。","Service target changed. Request a new quote.")+
      btn("cancelYard",t("撤销并释放冻结","Cancel and release hold"),false,id)+'</article>';
    return '<article data-yard="'+id+'" data-phase="'+f.phase+'">'+
      line("#"+id+" · "+o.name,f.phase==="review"?t("核损审核","Review"):f.phase==="work"?t("施工中","In progress"):t("待验收","Ready"))+
      yardInfo(o)+'<progress max="1" value="'+f.progress+'"></progress> '+
      (f.phase==="ready"?btn("finishYard",t("验收并结算","Accept & settle"),true,id):
        '<output>'+f.seconds+' s</output> '+(f.phase==="review"?btn("cancelYard",t("撤销工单","Cancel service"),false,id):""))+'</article>';
  }
  function workshop() {
    const v=s.fleet[i],d=damageOf(v),o=yardJob(s,i);
    const head=line(t("舰体 / 推进 / 供电损伤","Hull / drive / power damage"),[d.hull,d.drive,d.power].join(" / "))+
      (!v.damage && v.health<100?'<p>'+t("旧记录按总损伤估算分项。","Estimated from legacy health.")+'</p>':"");
    if (o) return head+yardCard(o);
    if (v.health===100 && v.age<40) return head+line(t("下一次整备预警","Service warning in"),(40-v.age).toFixed(2)+" y");
    try {
      const q=yardPlan(s,i,clock());
      yardReview=q;
      return head+yardInfo(q)+
        (v.insured?line(t("承保起点 / 当前健康度","Insured baseline / current"),(v.coverHealth??100)+"% / "+v.health+"%"):"")+
        (q.rebuild?'<p>'+t("保留原编号、改件、库存和历史。","Serial, modules, stores and history retained.")+'</p>':"")+
        '<p>'+t("审核期可撤销，关闭后继续施工，验收后结算。","Cancel during review. Runs offline. Pay on acceptance.")+'</p>'+
        (available(s)>=q.fee?btn("repair",q.rebuild?t("申请重建","Request rebuild"):t("提交维修单","Request service"),true):t("可用 CR 不足","Insufficient CR"));
    } catch(e) {
      const parts=(e as Error).message.split(" / ");
      return head+'<p class="warn">'+esc(parts[isEnglish()?1:0]??parts[0])+'</p>'+
        (v.health<=20 && !hasYard(v.dock)?btn("tab",t("申请拖航","Request tow"),true,"8"):"");
    }
  }
  function portInfo(o:PortOrder) {
    return line(loc(o.port),o.fuel+" kg · "+o.power+" GWh") +
      line(t("燃料 / 电能费用","Fuel / power cost"),money(o.fuelCost)+" / "+money(o.powerCost)) +
      line(t("区域 × 供需","Region × demand"),o.region+"% × "+o.demand+"%")+
      line(t("合同截止","Contract until"),o.contractUntil?localTime(o.contractUntil):"—")+
      (o.freight?line(loc(o.port)+" → "+loc(o.destination!),money(o.freight)):"")+
      (o.delay?line(t("预约开始","Slot starts"),localTime(o.start)):"")+
      line(t("锁定总价","Locked price"),money(o.price));
  }
  function portCard(o:PortOrder) {
    const f=portFrame(o,clock()), id=String(o.id);
    if(portIssue(s,o))
      return '<article class="warn">'+t("无法交付","Delivery failed")+btn("cancelPort",t("撤销并释放冻结","Cancel and release hold"),false,id)+'</article>';
    return '<article data-port="'+id+'" data-phase="'+(f.ready?"ready":f.cancel?"prep":"flow")+'">' +
      line("#"+id+" · "+o.name,f.ready?t("待验收","Ready"):f.cancel?t("准备中","Preparing"):t("输送中","Transferring")) +
      portInfo(o) + '<progress max="1" value="'+f.progress+'"></progress> ' +
      (f.ready ? btn("finishPort",t("验收并结算","Accept & settle"),true,id) :
        '<output>'+f.seconds+' s</output> '+(f.cancel?btn("cancelPort",t("撤销补给","Cancel supply"),false,id):"")) + '</article>';
  }
  function station(id:string) {
    const m=market(s,id,clock());
    if (!m) return "";
    return line(t("可用库存","Available stock"),m.stock.fuel+" kg · "+m.stock.power+" GWh") +
      line(t("区域 / 供需","Region / demand"),m.p.region+"% × "+m.demand+"%") +
      line("CR/kg · CR/GWh",display(m.price(fuelPrice(1)))+" · "+display(m.price(powerPrice(1)))) +
      line(t("输送速度","Transfer rates"),m.p.kgRate+" kg/s · "+m.p.gridRate+" GWh/s");
  }
  function portMenu(dock:string) {
    const now=clock(), m=market(s,dock,now);
    if (!m) return line(t("最近可用港","Nearest available port"),loc(nearestPort(s,dock,now,distance))) +
      '<p>'+t("停靠后可在能源页补给。","Dock first, then open Energy.")+'</p>';
    const from=supplier||dock;
    const choices=ports.filter(p=>p.id!==dock);
    let body=line(t("停靠港","Dock"),loc(dock))+
      '<label>'+t("供应港","Supplier")+select("supplier",["",...choices.map(p=>p.id)],[t("本站","Local"),...choices.map(p=>loc(p.id))],supplier)+'</label>'+
      '<label>'+t("预约","Schedule")+select("delay",["0","60000","300000","3600000"],t("立即,1 分钟后,5 分钟后,1 小时后","Now,In 1 minute,In 5 minutes,In 1 hour").split(","),String(delay))+'</label>'+
      station(from)+select("fill",["both","reserve","fuel","power","small"],
      t("燃料与电池补满,燃料补至 100 吨并充电,只加燃料,只充电,少量补给 · 最多 1 吨和 0.48 GWh","Fill both,100 t reserve & power,Fuel only,Power only,Small · up to 1 t & 0.48 GWh").split(","),fill);
    try {
      const o=planPort(s,i,fill,now,supplier,delay,distance);
      portReview=o;
      if(o.freight)body+=line(t("含运费","Includes freight"),money(o.freight));
      body+=line(t("实际供应","Delivery"),o.fuel+" kg · "+o.power+" GWh")+
        line(t("合计 / 演示耗时","Total / demo time"),money(o.price)+" · "+(o.ms/1000).toFixed(2)+" s")+
        (o.price<=available(s)?btn("orderPort",t("锁价并补给","Reserve & supply"),true):'<p class="warn">'+t("可用 CR 不足","Insufficient CR")+'</p>');
    } catch {
      body+='<p>'+t("已满足目标或库存不足","Target reached or sold out")+'</p>';
    }
    return body+contractMenu(dock)+'<p>'+t("按库存上限供应。每日 UTC 00:00 补货，准备期 3 秒内可撤销，关闭后继续输送。","Stock limited. Restocks at 00:00 UTC. Cancel within 3 s. Runs offline.")+'</p>';
  }
  function contractMenu(dock:string){
    const now=clock(),until=s.contracts?.[dock]??0;
    return line(t("补给合同 · 供需系数封顶 100%","Contract · demand capped at 100%"),until>now?localTime(until):t("未签约","Inactive"))+
      (until>now?btn("endContract",t("终止合同","End contract")):btn("contract",t("签约 30 现实日 · 1 CR","30 real days · 1 CR")));

  }
  function entitlement(r: Rescue) {
    return {captain:t("舰长额度","Captain allowance"),platform:t("账户额度","Account allowance"),
      starter:t("基础礼包 · 一次救援体验","Starter pack · one rescue"),
      fleet:t("自有舰支援","Own fleet"),paid:t("自费 · 可欠款","Paid · debt allowed"),
      followup:t("同一事故 · 不重复计次","Same incident · no extra use")}[r.source];
  }
  function breakdown(r: Rescue) {
    const h = s.fleet[r.helper];
    const labels = t("出动,航行,物资,拖航","Dispatch,Transit,Supplies,Tow").split(",");
    return line(r.service==="tow"?t("拖航目的港","Tow destination"):t("补能参考港","Supply reference"),loc(r.destination ?? "home")) + line(t("保障方式","Coverage"),entitlement(r)) +
      line(t("补给","Delivery"),r.fuel + " kg · " + r.power + " GWh") +
      (r.fuel && r.source==="paid" ? '<p>'+t("欠款交付的燃料及奖励支付部分不可转售。","Fuel delivered on credit or paid for with rewards cannot be resold.")+'</p>' : "")+
      (r.helper >= 0 ? line(t("支援舰耗油","Responder burn"),r.burn + " kg") :
        '<details><summary>' + t("服务估值 · 演示价","Service values · demo") + '</summary>' +
          r.fees.map((v,k)=>line(labels[k],money(v))).join("") + '</details>') +
      (h && kg6(h.gift+h.bought-r.fuel-r.burn)<fuelReserve ? '<p class="warn">'+t("支援舰将低于 100 吨建议储备","Responder will drop below 100 t reserve")+'</p>' : "") +
      line(t("应付","Due"),money(r.due)) +
      (r.hold < r.due ? '<p class="warn">' + t("预计欠款 ","Estimated debt ") + money(r.due-r.hold) + '</p>' : "");
  }
  function rescueCard(r: Rescue) {
    const at = rescueFrame(r,clock()), id = String(r.id);
    const issue=rescueIssue(s,r);
    if(issue) return '<article class="warn">#'+id+' · '+esc(issue.split(" / ")[isEnglish()?1:0]??issue)+
      '<p>'+t("未执行，不扣费或救援次数。","No service delivered. No charge or allowance used.")+'</p>'+
      btn("cancelRescue",t("撤销并释放预留","Cancel and release hold"),false,id)+'</article>';
    const stages = t("响应,准备,航行,搜索,对接,拖航,待确认","Response,Prep,Transit,Search,Dock,Tow,Pending").split(",");
    return '<article class="rescue" data-rescue="' + id + '" data-stage="' + at.stage + '">' +
      line("#"+id+" · "+r.name,r.service==="tow" ? loc(r.from)+" → "+loc(r.destination ?? "home") : loc(r.from)) +
      line(r.helper < 0 ? t("公共救援","Public rescue") : r.responder,stages[at.stage]) +
      '<progress max="1" value="' + at.progress + '"></progress><div class="rescue-steps">' +
      r.stages.map((ms,k)=>ms ? '<span class="' + (k<at.stage ? "done" : k===at.stage ? "now" : "") + '">' + stages[k] + '</span>' : "").join("") +
      '</div>' + breakdown(r) +
      (at.ready ? btn("settleRescue",t("确认完成并结算","Confirm & settle"),true,id)
       : '<output>' + at.remaining + ' s</output> ' + btn("skipRescue",t("跳至待确认","Skip to review"),false,id) +
         (at.cancellable ? btn("cancelRescue",t("撤销求救","Cancel request"),false,id) : "")) +
      '</article>';
  }
  function rescuePanel(choose: string, names: string[]) {
    const f = s.fleet[i], q = allowances(s,clock()), active = s.rescues ?? [];
    const candidates = names.map((_,k)=>k).filter(k=>k!==i);
    if (!candidates.includes(helper)) helper = -1;
    reviewed = undefined;
    let request = "";
    if (f && !f.offer && !yardJob(s,i) && !portJob(s,i) && !rescueFor(s,i)) {
      request = '<label>' + t("救援方式","Service") + select("service",["tow","supply"],
        [t("拖航至最近安全港","Tow to nearest safe port"),t("原地最低补能","Minimum supply")],service) + '</label>' +
        '<label>' + t("支援方","Responder") + select("helper",["-1",...candidates.map(String)],
        [t("公共救援","Public rescue"),...candidates.map(k=>names[k])],String(helper)) + '</label>';
      try {
        const r = planRescue(s,i,service,helper,clock());
        reviewed = r;
        request += breakdown(r) + line(t("预计演示时间","Simulation time"),rescueFrame(r,r.start).remaining+" s") +
          btn("dispatchRescue",t("发出求救","Request rescue"),true);
      } catch (e) {
        const parts = (e as Error).message.split(" / ");
        request += '<p class="warn">' + esc(isEnglish() ? parts[1] ?? parts[0] : parts[0]) + '</p>';
      }
    }
    const insurance = f && !f.offer && !yardJob(s,i) && !portJob(s,i) && !rescueFor(s,i) && !s.jobs.some(j=>j.ship===i) && !f.stored && !f.retire
      ? line(t("维修险","Repair coverage"), f.insured ? t("已投保","Covered") : t("未投保","Not covered")) +
        line(t("维修估价 / 可赔","Repair / covered"),money(repairQuote(f).loss)+" / "+money(repairQuote(f).benefit)) +
        (f.health<100 ? btn("yard",t("查看维修与理赔","Service & claims"),true) : "") : "";
    return box(t("求救与调度","Request assistance"),
      (f ? choose : '<p>'+t("暂无私舰。平台客运故障不消耗个人次数。","No vessel. Public transport faults do not use your allowance.")+'</p>') +
      line(t("可用次数 · 舰长 / 账户","Available · captain / account"),(q.captain===Infinity?"∞":q.captain)+" / "+q.platform) +
      (starterRescueAvailable(s)?line(t("基础礼包 · 优先使用","Starter pack · used first"),t("1 次救援体验","1 rescue")):"")+
      request + '<p>' + t("人员位置不变。出发前可撤销，关闭后继续计时，确认完成才结算。","People stay in place. Cancel before departure. Runs offline and awaits settlement.") + '</p>') +
      box(t("救援进度","Response status"), (active.map(rescueCard).join("") ||
        '<p>'+t("暂无救援任务","No active rescue")+'</p>') + insurance +
        line(t("当前欠款","Debt"),money(s.debt)) +
        (s.debt ? btn("tab",t("前往钱包","Wallet"),false,"4") : ""));
  }
  function labPanel() {
    const number=(id:string,label:string,n:number,min=0,max=1000000)=>
      '<label>'+label+'<input id="ops-'+id+'" type="number" min="'+min+'" max="'+max+'" value="'+n+'"></label>';
    const funds=(id:string,label:string,value:string)=>
      '<label>'+label+'<input inputmode="decimal" id="ops-'+id+'" value="'+value+'"></label>';
    const pair=(a:string,b:string)=>'<div class="labpair">'+a+b+'</div>';
    const leases=(s.leases??[]).filter(b=>b.until !== undefined && b.until>clock()-day);
    const v=s.fleet[i];
    return box(t("资格与资产","License & funds"),
      '<label for="ops-grade">'+t("资格等级","License grade")+'</label>'+select("grade",["-1",...ranks.map((_,k)=>String(k))],[t("无资格","None"),...ranks],String(s.active))+
      btn("labRank",t("设置资格","Set license"))+
      pair(funds("cash","CR",display(s.balance)),funds("coins","IUC",display(s.iuc,18)))+
      btn("labFunds",t("覆盖余额","Replace balances"))+
      '<label for="ops-benefits">'+t("会员档位","Plan")+'</label>'+select("benefits",plans.map((_,k)=>String(k)),plans,String(s.tier))+
      btn("labPlan",t("设置福利 · 365 天","Set benefits · 365 days"))+
      line(t("待领福利","Pending rewards"),s.pending.length))+
      box(t("测试时间","Test clock"),
        line(t("当前时间","Now"),localTime(clock()))+
        number("hours",t("前进小时数","Hours forward"),24,1,8760)+
        btn("labTime",t("推进时间","Advance"),true)+
        (leases.length?'<label for="ops-lease">'+t("租约","Lease")+'</label>'+select("lease",leases.map(b=>b.id),leases.map(b=>b.id+" · "+localTime(b.until!)),leases[0].id)+
          [-24,0,24].map((x,k)=>btn("labJump",[t("到期前 24h","24h before"),t("到期","Expiry"),t("到期后 24h","24h after")][k],false,String(x))).join(""):
          '<p>'+t("在星舰页租用泊位后，可跳转至到期前后。","Rent a berth in Fleet to jump to expiry.")+'</p>')+
        '<p>'+t("仅推进测试档。退出后仍按现实时间走时。","Only this profile advances. Time keeps running after exit.")+'</p>')+
      box(t("舰队与故障","Fleet & faults")+" · "+s.fleet.length,
        number("count",t("新增 BlueSpace · 需 A− 和 HOME","Add BlueSpace · A− at HOME"),1,1,10)+btn("labFleet",t("添加星舰","Add ships"))+
        (v?'<label for="ops-ship">'+t("测试舰船","Test vessel")+'</label>'+select("ship",s.fleet.map((_,k)=>String(k)),s.fleet.map(f=>f.name),String(i))+
        line(t("健康度","Health"),v.health+"% · "+(v.gift+v.bought)+" kg · "+v.power+" GWh")+
        pair('<label for="ops-system">'+t("受损系统","Damaged system")+'</label>'+select("system",["hull","drive","power"],[t("舰体","Hull"),t("推进","Drive"),t("供电","Power")],"drive"),number("damage",t("总损伤","Damage"),30,0,100))+
        btn("labShip",t("覆盖损伤","Replace damage"))+
        number("energy",t("燃料与电量 %（赠送）","Fuel & power % (gift)"),50,0,100)+btn("labEnergy",t("覆盖能源","Replace energy")):""))+
      box(t("测试市场","Test market"),
        line(t("交易商在售","Dealer listings"),lab!.dealer.fleet.length)+
        pair(number("stock",t("数量","Stock"),2,0,8),number("askCR",t("单价 CR","Ask CR"),100,50,200))+
        btn("labMarket",t("替换交易商库存","Replace dealer stock"))+
        '<p>'+t("从星舰页进入交易。重置会清空测试舰队、租约、市场和流水，恢复初始时间与余额。","Trade from Fleet. Reset clears test ships, leases, market and ledger, restoring time and balances.")+'</p>'+
        btn("labReset",t("重置测试档","Reset test profile")));
  }
  function render() {
    const previousJob=panel.querySelector<HTMLElement>("[data-job]");
    const oldPhase=previousJob?.dataset.phase, oldJob=previousJob?.dataset.job;
    const showingTicket=!!panel.querySelector(".bridge-ticket");
    const wasCounting=!!panel.querySelector(".task-count");
    panel.classList.toggle("lab",!!lab);
    const oldLens=(panel.querySelector(".opstabs .tab-glass") ?? panel.querySelector(".opstabs .selected"))?.getBoundingClientRect();
    dispose();
    yardReview=undefined;
    portReview=undefined;
    const active = lab ? null : currentOfficial(s.owner);
    const legacyRoute = active ? loc(active.from) + " → " + loc(active.to) : "";
    const oldDock = lab ? "home" : loadNavigation(s.owner).dock;
    const aboard = active && s.loc === oldDock && !s.jobs.some(j => j.mode !== "remote");
    const legacyName = t("旧版星舰", "Legacy ship");
    const legacyStatus = line(legacyName, legacyRoute || loc(oldDock));
    const f = s.fleet[i],
      names = s.fleet.map((v, k) => v.name + (v.asset?" · "+v.asset.slice(0,8):"") + " · " + position(k)),
      ids = names.map((_, k) => String(k));
    const nowForExpiry=clock();
    nextBoundary=Math.min(...[tab===1?f?.retire:0,tab===2&&f?s.contracts?.[f.dock]:0]
      .map(x=>x??0).filter(x=>x>nowForExpiry));
    const year = s.years + (Math.max(0, clock() - s.clock) * 10) / day;
    const tabs = t(
      "出行,星舰,能源,资格,钱包,会员,流水,定位,救援",
      "Travel,Fleet,Energy,License,Wallet,Plans,Ledger,Locate,Rescue",
    ).split(",");
    tabs[13]=t("总览","Overview")
    panel.classList.toggle("folded",ui.folded)
    panel.classList.toggle("auto-nav",ui.auto)
    const before=panel.querySelector(".bridge-body")?.scrollTop??0
    const navOffset=panel.querySelector(".opstabs")?.scrollTop??0
    const oldScroll=panel.querySelector(".map-scroll")
    const mapOffset=[oldScroll?.scrollLeft??0,oldScroll?.scrollTop??0]
    let content = tab===12 && lab ? labPanel() : "";
    const choose = ids.length?select("ship", ids, names, String(i)):"";
    const identity = ranks[s.active] || t("未执舰", "Inactive");
    if (tab === 11) content=hangarPanel(choose);
    if (tab === 10) content=equipmentPanel(choose);
    if (tab === 9) content=marketPanel(choose);
    if (tab === 8) content = rescuePanel(choose,names);
    if (tab === 0 || tab===13) {
      const priv = modes.indexOf(mode) >= 4;
      let review = "";
      let preview:Trip|undefined,split=0n
      pendingToken=undefined;pendingFee=undefined
      try {
        checkCommand({ op: "book", mode }, !!active);
        const j = quote(s, mode, i, target, offline, clock(), stops,undefined,tasks,undefined,driveRequest());
        const remain = f ? f.gift + f.bought - j.kg : 0;
        const gap = combine && j.fee > available(s) ? j.fee - available(s) : 0n;
        preview=j;split=gap;pendingFee=j.fee;pendingToken=ticketKey(j,combine)
        review =
          (j.legs ? line(t("含飞越转向耗油","Incl. flyby turn fuel"),kg6(j.legs.reduce((sum,l)=>sum+l.turnKg,0))+" kg"):"")+
          (j.foldStats?line("F-03 · "+j.foldStats.range+" ly",j.foldStats.jumps+t(" 跳 · 等待 "," jumps · wait ")+(j.foldStats.jumps-1)*j.foldStats.wait+" h"):"")+
          line(t("预计任务年", "Mission years"), j.years.toFixed(5)) +
          line(t("航程播放 · 不含等待","Flight playback · excl. waits"),durationText(j.ms/(j.speed??1))+" · "+(j.speed??1)+"×")+
          (j.propulsion?driveDetails(j.propulsion):"")+
          (j.dispatch?line(j.dispatch.id+" · "+loc(j.dispatch.from)+" → "+loc(j.from),durationText(j.dispatch.ms/(j.speed??1)))+
            (j.dispatch.surcharge?line(t("含跨星系接驾","Incl. interstellar pickup"),money(cr(j.dispatch.surcharge))):""):"")+
          line(t("平台接驾", "Pickup"), money(j.pickup)) +
          line(t("预授权总额", "Total hold"), money(j.fee)) +
          (gap
            ? line(
                t("组合支付", "Split"),
                money(j.fee - gap) + " + " + display(gap, 18) + " IUC",
              )
            : "") +
          (priv
            ? line(t("库存消耗 kg", "Fuel kg"), j.kg) +
              line(
                t("燃料估值 CR", "Resource value CR"),
                (j.kg * 0.0034).toFixed(5),
              ) +
              (j.fieldKg ? line(t("含磁约束发电 kg", "Incl. containment kg"), j.fieldKg) : "") +
              line(t("抵达余量 kg", "Remaining kg"), remain.toFixed(3)) +
              line(t("电池消耗 / 主电余量", "Battery use / main left"), j.energy.toFixed(3) + " / " + (reserves(f).main - j.energy).toFixed(3) + " GWh") +
              (f.age + j.years >= 40 ? '<p class="warn">' + t("抵达时已进入整备预警期", "Service warning by arrival") + '</p>' : "") +
              (remain < 1e5
                ? '<p class="warn">' +
                  t("低于 100 吨建议储备", "Below 100 t reserve") +
                  "</p>"
                : "")
            : "");
      } catch (e) {
        review = '<p role="alert" class="warn">' + esc((e as Error).message.split(" / ")[isEnglish() ? 1 : 0] ?? (e as Error).message) + "</p>";
        if(tab===0 && priv && f && mode!=="remote" && s.loc!==f.dock)
          review+=btn("locate",t("前往会合","Open rendezvous"),true,String(i));
        // Offer only alternatives which pass the same routing and inventory checks.
        if(tab===0 && mode!=="remote" && !active && !s.jobs.some(j=>j.mode!=="remote")) {
          const options: string[]=[];
          for(const alt of ["pilot","fold","seat"] as const) {
            if(alt===mode || (!priv && alt!=="seat"))continue;
            try {
              const plan=quote(s,alt,i,target,offline,clock(),stops,undefined,tasks);
              if(plan.fee>available(s)+(combine?s.iuc:0n))continue;
              const idx=modes.indexOf(alt);
              options.push(btn("chooseMode",modeNames()[idx]+" · "+(plan.ship<0?money(plan.fee):plan.kg+" kg"),false,String(idx)));
            } catch { /* unavailable route */ }
          }
          if(options.length)review+='<div class="route-alternatives"><p>'+t("同一目的地的可行方案","Available for this destination")+'</p>'+options.join("")+'</div>';
        }
      }
      const activityPanel = box(
          t("在途与接驾", "Active orders"),
          globalControl()+
          (s.yardOrders ?? []).map(yardCard).join("") +
          (s.portOrders ?? []).map(portCard).join("") +
          (s.rescues?.length ? btn("tab",t("救援进度","Rescue progress")+" · "+s.rescues.length,true,"8") : "") +
          (active ? "<article>" + legacyStatus + btn("old", t("查看旧版航程", "Open legacy trip")) + "</article>" : "") +
          (!s.log.some((e) => e.action === "starter")
            ? btn(
                "starter",
                t("领取基础礼包 · ", "Claim starter · ")+(10+5*(s.veteranYears??0))+" CR",
                true,
              )
            : "") +
            (activity() || (active || s.yardOrders?.length || s.portOrders?.length || s.rescues?.length ? "" : "<p>" +
              t(
                "暂无航程。平台用船不会移动私舰。",
                "No trips. Hired rides leave private ships in place.",
              ) +
              "</p>")),
        ) +
        details(
          "SOL",
          t(
            "太阳系使用轨道半径差作示意。恒星间按星表直线计算，折跃按已测绘落点试算。",
            "Schematic radial distances and direct stellar routes. Surveyed fold points assumed.",
          ),
        );

      const from=priv&&f?f.dock:s.loc
      if(tab===13){
        const arrival=settlement&&!dispatched?'<section class="arrival-note '+(ui.muted||dispatched?'still':'')+'"><h3>'+t("抵达结算","Settlement")+' #'+settlement.id+'</h3><p>'+settlement.route.map(loc).join(" → ")+'</p>'+receipt(settlement)+btn("tab",t("查看流水","Ledger"),false,"6")+btn("dismissArrival",t("关闭","Dismiss"))+'</section>':""
        content=arrival+ui.dashboard(s,aboard?legacyRoute:position(-1),!!aboard,activityPanel)+btn("muteArrival",ui.muted?t("开启抵达动画","Enable arrivals"):t("关闭抵达动画","Disable arrival animation"))
      }else if(ticket&&preview){
        content=ui.ticket(preview,modeNames()[modes.indexOf(mode)]+(priv&&f?" · "+esc(f.name):"")+(mode==="remote"?t(" · 调舰不移人"," · Vessel only"):""),review,split,preview.fee-split<=available(s)&&split<=s.iuc)
      }else{
        ticket=false
        content='<div class="planner '+(ui.expanded?'chart-only':'')+'"><div>'+ui.chart([from,...stops,target])+btn("expandMap",ui.expanded?t("显示参数","Show options"):t("收起参数","Hide options"))+
        (ports.some(p=>p.id===target)?"<details><summary>"+t("目的港库存与单价","Destination stock & prices")+"</summary>"+station(target)+"</details>":"")+'</div>'+
        box(t("规划出行","Plan a trip"),line(t("出发","From"),loc(from))+ui.stopList(stops,tasks,mode,expandedTask)+
        '<label>'+t("目的地","Destination")+select("target", locations,locations.map(loc),target)+'</label>'+
        (mode==="gate"?"":btn("addStop",t("加为停靠点","Add stop")))+(stops.length?btn("removeStop",t("撤回一站","Undo stop")):"")+
        ui.fares(s,!!active,modes,modeNames(),mode,i,target,stops,offline,clock(),tasks)+
        (priv?choose:"")+
        driveOptions(preview)+
        '<label><input id="ops-offline" type="checkbox" '+(offline?"checked":"")+'>'+t(" 离线航行 · 到站等待确认"," Continue offline · confirm stops")+'</label>'+
        '<label><input id="ops-offline-default" type="checkbox" '+(s.offlineDefault?"checked":"")+'>'+t(" 新订单默认离线"," Default for new trips")+'</label><br><label><input type="checkbox" id="ops-combine" '+(combine?"checked":"")+'>'+t(" CR 不足时用 IUC 补足"," Use IUC for shortfall")+'</label>'+
        (preview?btn("preview",t("预览船票","Preview ticket"),true):review))+'</div>'+activityPanel
      }
    }
    if (tab === 1) {
      content = box(
        t("舰队", "Fleet"),
          btn("hangar",t("机库与泊位","Hangar"),true)+
          btn("equipment",t("设备与改装","Equipment"),true)+
          btn("market",t("估值与二手交易","Resale market"),true)+
        line(
          t("持舰", "Owned"),
          s.fleet.length + " / " + (limits[s.active] ?? 0),
        ) +
          line(t("并行", "Concurrent"), parallel[s.active] ?? 0) +
          btn(
            "issue",
            t("在 HOME 申请 BlueSpace", "Issue BlueSpace at HOME"),
            true,
          ) +
          "<p>" +
          t(
            "激活 A− 或更高等级，首次配发 1,000 吨受限燃料。",
            "Active A− or above. First issue includes 1,000 t restricted fuel.",
          ) +
          "</p>" +
          choose+(s.retired?.length?'<details><summary>'+t("回收历史","Retired vessels")+'</summary>'+s.retired.map(x=>line(esc(x.vessel.name),localTime(x.at)+" · "+x.vessel.gift+" kg")).join("")+"</details>":""),
      );
      if (f)
        content += box(
          esc(f.name),
          btn("locate", t("定位此舰", "Locate vessel"), false, String(i)) +
            line(t("位置", "Dock"), position(i)) +
            line(
              t("健康度 / 任务年", "Health / years"),
              f.health + "% / " + f.age.toFixed(2),
            ) +
            (f.age >= 50 ? '<p class="warn">' + t("已到 50 任务年整备周期", "50-year service due") + "</p>" : f.age >= 40
              ? '<p class="warn">' +
                t("临近或超过整备周期", "Maintenance due") +
                "</p>"
              : "") +
            '<input id="ops-name" maxlength="24" value="' +
            esc(f.name) +
            '">' +
            btn("name", t("命名", "Name")) +
            (!f.retire && f.bought && f.dock==="home"?btn("sellAll",t("出售全部自购燃料","Sell all paid fuel")):"")+
            (!f.retire && f.antiNg && f.dock==="home"?btn("custody",t("全部转入母港托管","Deposit all AM at HOME")):"")+
            (f.antiNg ? '<p class="warn">' + t("请先卸回反物质再封存或注销。","Unload antimatter before storage or retirement.") + '</p>' :
              f.berth || f.dock!=="home" ? (f.berth?line(t("泊位","Berth"),f.berth):"") :
              btn("store", f.stored ? t("解封", "Release") : t("免费封存", "Store free"))) +
            line(t("舰体编号","Serial"),f.serial ?? t("首次进厂登记","Assigned at service")) +
            line(t("整备次数", "Services"), f.services?.length ?? 0) +
            (f.services?.length ? '<details><summary>' + t("整备记录","Service history") + '</summary>' +
              f.services.slice().reverse().map(x=>line(new Date(x.at).toLocaleDateString(isEnglish()?"en-US":"zh-CN"),
                (x.rebuilt || x.order?.rebuild?t("重建 · ","Rebuilt · "):"")+x.health + "% · " + x.age.toFixed(3) + " y · " + (x.transferred?t("过户前","Prior owner"):money(x.fee)))).join("") + "</details>" : "") +
            btn("yard",t("维修与船厂","Shipyard"),true) +
            (f.retire?"":f.insured ? line(t("维修险","Insurance"),t("已投保","Covered"))+btn("endCover",t("退保","Cancel cover")) :
              btn("cover",t("维修险试算 · ", "Trial cover · ")+money(premium(f)))+
              btn("termCover",t("100 星际年 · ","100 personal years · ")+money(premium(f)*2n))+
              btn("missionCover",t("下次任务 · ","Next mission · ")+money(premium(f)/2n))) +
            (f.policy?line(t("保险期限","Policy term"),f.policy.kind==="term"?t("至星际年 ","Until year ")+(10086+f.policy.until!).toFixed(3):t("下次任务","Next mission")):"")+
            (f.claimPoints?line(t("待赔损伤上限","Pending claim limit"),f.claimPoints):"")+
            line(t("已装设备","Installed"),installed(f).join(" · ")||"—")+
            '<details><summary>'+t("注销清点","Retirement checks")+' · '+retirementChecks(s,i).filter(x=>!x[2]).length+t(" 项待办"," pending")+'</summary>'+
            retirementChecks(s,i).map(([zh,en,ok])=>line(t(zh,en),ok?"✓":t("待处理","Pending"))).join("")+
            line(t("回收受限燃料及电量","Forfeit restricted fuel and charge"),f.gift+" kg · "+f.power+" GWh")+
            line(t("自购燃料 / 反物质","Paid fuel / AM"),f.bought+" kg · "+(f.antiNg??0)+" ng")+"</details>"+
            (f.retire?line(t("撤销截止","Undo until"),localTime(f.retire)):"")+
            (f.retire
              ? btn(
                  canUndo(s,i,clock()) ? "undo" : "remove",
                  canUndo(s,i,clock())
                    ? t("撤销注销", "Undo")
                    : t("确认回收", "Recycle"),
                )
              : f.antiNg ? "" : btn("retire", t("申请注销", "Retire"))),
        );
    }
    if (tab===1 && f) content+=box(t("维修与船厂","Shipyard"),'<div id="ops-yard">'+workshop()+'</div>');
    if (tab === 2) {
      content = box(t("能源仓库", "Energy bank"),
        choose + line(t("奖励燃料", "Gift fuel"), s.bank + " kg") +
        line(t("电能", "Power"), gwh(s.electric) + " GWh") +
        line(t("反物质", "Antimatter"), s.anti + " mg") +
        line(t("暗物质", "Dark matter"), s.dark + " g") +
        line(t("化学推进剂", "Propellant"), s.chemical + " kg") +
        line(t("剩余舰长救援", "Captain aid"), allowances(s,clock()).captain));
      if (f) {
        const r = reserves(f), job = s.jobs.find(j => j.ship === i);
        const plan = refillPlan(s,f), fusion = fusionPlan(f), backup = emergencyPlan(f);
        const home = f.dock === "home", fuel = kg6(f.gift + f.bought);
        const hours = (n: number) => n.toFixed(1) + " h";
        const loads=dispatchPower(f), pendingKg=kg6((job?.kg??0)-(job?.debited?.kg??0));
        const priorities=t("磁约束,维生,通信定位,基础控制,任务,非必要","Containment,Life support,Comms,Control,Mission,Optional").split(",");
        const order=portJob(s,i);
        if (order) content+=box(t("外港补给","Port supply"),portCard(order));
        const locked = f.offer || yardJob(s,i) || order || job || rescueFor(s,i) || f.stored || f.retire;
        content += box(esc(f.name),
          line(t("受限 / 自购 kg", "Restricted / bought kg"), f.gift + " / " + f.bought) +
          '<progress aria-label="kg" max="'+tankLimit(f)+'" value="' + fuel + '"></progress>' +
          line(t("主电 / 隔离应急 GWh","Main / reserve GWh"), r.main + " / " + r.backup) +
          '<div class="power-bars"><progress aria-label="Main" max="'+(batteryLimit(f)-2.4)+'" value="' + r.main +
          '"></progress><progress aria-label="Reserve" max="2.4" value="' + r.backup + '"></progress></div>' +
          line(t("主电 · 正常 / 休眠", "Main · active / sleep"), hours(r.normalHours) + " / " + hours(r.sleepHours)) +
          line(t("应急 · 最低负载", "Emergency endurance"), hours(r.backupHours)) +
          '<details><summary>'+t("供电优先级 · ","Power priorities · ")+loads.kw+" kW</summary>"+
          loads.live.map((kw,k)=>line("P"+k+" · "+priorities[k],kw+" kW")).join("")+
          '<p>'+t("应急电量仅维持 P0–P3，休眠时关闭 P4–P5。","Backup powers P0–P3 only. Sleep sheds P4–P5.")+'</p></details>'+
          (f.foldReady&&f.foldReady>clock()?line(t("核心就绪","Drive ready"),localTime(f.foldReady)):"")+
          line(t("舰载反物质 / 磁约束","Onboard AM / field"), r.mg + " mg · " + r.fieldKW + " kW") +
          (job ? line(t("任务预留","Reserved") + " #" + job.id,pendingKg + " kg · " + job.energy + " GWh") : "") +
          (fuel - pendingKg < fuelReserve ? '<p class="warn">' + t("低于 100 吨建议储备","Below 100 t reserve") + '</p>' : "") +
          (locked ? '<p class="warn">' + t("任务中、封存或待注销时不可调配。","Unavailable during missions, storage or retirement.") + '</p>' : ""));
        if(locked && market(s,f.dock,clock())) content+=box(loc(f.dock),contractMenu(f.dock));
        if (!locked) {
          content += box(t("燃料与补给", "Fuel & supplies"),
            (!home&&market(s,f.dock,clock())?line(t("本站托管","Station custody"),(s.custodyNg?.[f.dock]??0)+" ng")+
              (f.antiNg?btn("depositAM",t("全部存入","Deposit all")):"")+
              (s.custodyNg?.[f.dock]?btn("collectAM",t("全部提取","Collect all")):""):"")+
            (home ? line(t("仓库优先 · 补满费用","Bank first · refill cost"),money(plan.price)) +
              line(t("外购燃料 / 电能","Purchase"),plan.bought + " kg · " + plan.grid + " GWh") +
              (plan.gift + plan.bought + plan.grid + plan.stored > 0 ?
                btn("refill",t("一键补满燃料和电池","Fill tank & battery"),true)+btn("refillIUC",t("补满 · ","Fill · ")+display(iucRefill(s,f),18)+" IUC") :
                '<p>' + t("燃料和电池已满","Tank and battery full") + "</p>") +
              line(t("买入 / 卖出 CR/kg","Buy / sell CR/kg"),"0.003298 / 0.0028")
              : portMenu(f.dock)) +
            (home || s.fleet.length>1 ? '<label>' + t("恒星燃料 kg","Stellar fuel kg") + input("kg",1000) + '</label>' : "") +
            (home ? btn("buy",t("买入","Buy")) + btn("sell",t("卖出","Sell")) + btn("load",t("装载奖励","Load gift")) : "") +
            (s.fleet.length > 1 ? select("dest",ids,names,String(i)) +
              btn("send",t("同站转移自购燃料","Transfer paid fuel")) : "") +
            (!home ? btn("tab",t("求救与调度","Request assistance"),false,"8") : ""));
          content += box(t("供电与磁约束","Power & containment"),
            line(t("待机与发电模式","Standby & generation"),f.powerMode==="sleep"?t("休眠 · P0–P3","Sleep · P0–P3"):t("正常","Normal")) +
            btn("powerMode",f.powerMode==="sleep"?t("恢复正常供电","Restore normal power"):t("休眠节电","Enter sleep mode")) +
            (home && fusion.q > 0 ? btn("charge",t("母港充电","Shore power") + " · " + money(plan.electricity)) : "") +
            (fusion.overload ? '<p class="warn">'+t("发电余量不足，请开启休眠或卸回反物质。","No charge margin. Select sleep or unload antimatter.")+'</p>' :
              fusion.q > 0 ? line(t("聚变补满","Fusion to full"),fusion.kg + " kg · " + hours(fusion.hours)) +
              btn("generate",t("聚变发电","Generate")) : "") +
            '<details><summary>' + t("设备用电与应急发电","Equipment & emergency power") + '</summary>' +
            '<label>' + t("设备用电 MWh","Load MWh") + input("mwh",100) + '</label>' + btn("battery",t("供电","Supply")) +
            '<p>' + t("试算 · 舰载反物质启用磁约束，按任务时长消耗聚变燃料。","Trial · onboard antimatter uses fusion fuel for containment during missions.") +
            " " + trial.baseKW + " kW + " + trial.perMgKW + " kW/mg · " + t("应急效率 ","Emergency efficiency ") + trial.efficiency*100 + "%</p>" +
            (home ? '<label>' + t("反物质 mg","Antimatter mg") + '<input id="ops-am" type="number" min="0.000001" step="0.000001" value="1"></label>' +
              btn("loadAnti", t("装舰","Load")) + btn("unloadAnti",t("卸回仓库","Unload")) : "") +
            (backup.used ? line(t("应急转换","Emergency"),backup.used/1e6 + " mg → " + backup.q + " GWh") +
              btn("emergencyPower",t("授权应急发电","Authorize generation")) : "") + '</details>');
        }
      }
    }
    if (tab === 3) {
      const promotion=s.rank===7;
      const list = ranks.slice(0, promotion ? 9 : 8);
      content =
        box(
          t("线上 VR · 模拟考核", "VR · Simulated exam"),
          line(t("永久认证", "Certification"), ranks[s.rank] || "—") +
            (s.rank===8 ? "<p>"+t("已完成 U 级特殊晋升。","U promotion complete.")+"</p>" : (
            select(
              "rank",
              list.map((_, n) => String(n)),
              list,
              String(Math.max(2, s.rank + 1)),
            ) +
            "<p>" +
            [
              t(
                "失去主电后，优先保障哪些负载？",
                "Power failure. Which loads first?",
              ),
              t(
                "折跃核心已冷却但尚未充能，可以启动吗？",
                "Core cool but not charged. Jump now?",
              ),
              t("会合双方只有一方抵达，能否提前转移人员？","Only one party has arrived. Is a transfer allowed?"),
            ][question] +
            "</p>" +
            btn(
              "right",
              question===2 ? t("等待双方抵达","Wait for both arrivals") : question
                ? t("等待充能", "Wait for charge")
                : t("约束与维生", "Containment & life support"),
              true,
            ) +
            btn(
              "wrong",
              question===2 ? t("直接转移","Transfer now") : question
                ? t("立即启动", "Jump now")
                : t("娱乐与照明", "Entertainment"),
            ) +
            "<p>" +
            (promotion ? t("SSS → U 特殊晋升 · 三道模拟题，奖励仅补差。","SSS → U promotion · three demo questions, difference paid once.") : t(
              "两道演示题。通过后立即补差，换卡不重发。",
              "Two demo questions. Upgrade bonus paid once.",
            )) +
            "</p>")),
        ) +
        box(
          t("永久舰长卡", "Permanent cards"),
          line(t("激活中", "Active"), identity) +
            line(
              t("收藏", "Cards"),
              s.cards.map((x) => ranks[x]+(s.lockedCards?.includes(x)?t("（挂失）"," (lost)"):"")).join(", ") || "—",
            ) +
            ranks
              .slice(0, s.rank + 1)
              .map((r, n) => btn("card", (s.lockedCards?.includes(n)?t("补发 ","Replace "):"")+r, n === s.active, String(n)))
              .join("") +
            (s.active>=0?btn("lock", t("挂失当前卡", "Report lost card")):"") +
            (s.cardVersions?.[s.active]?line(t("凭证末八位","Credential suffix"),s.cardVersions[s.active].slice(-8)):"") +
            "<p>" +
            t(
              "专项题 · 完成一次折跃后如何恢复？",
              "Specialty · Prepare a second jump?",
            ) +
            "</p>" +
            btn(
              "license",
              s.fold
                ? t("折跃资格已取得", "Qualified")
                : t("冷却和充能均达标", "Cool and charge"),
            ) +
            btn("wrong", t("直接连续启动", "Jump again")),
        );
    }

    if (tab === 4)
      content =
        box(
          t("模拟资产", "Local balance"),
          line("CR", display(s.balance)) +
            line("IUC", display(s.iuc, 18)) +
            line(t("冻结", "Hold"), money(s.balance - available(s))) +
            line(t("信用", "Credit"), s.credit+" · "+t("严重失信,较差,预警,正常,良好,优秀,卓越","Severe,Poor,Warning,Normal,Good,Excellent,Outstanding").split(",")[creditBand(s.credit)]) +
            (s.credit<600 || s.debt ? "<p>"+t("请清偿欠款并按时完成航程。信用恢复至 600 后可补发 365 天内的福利。","Clear debt and complete trips. Awards held for up to 365 days are released once credit reaches 600.")+"</p>":"") +
            (s.log.some(e=>e.action==="starter")?line(t("基础礼包","Starter pack"),s.veteranYears?t("老用户 · ","Veteran · ")+s.veteranYears+t(" 年"," years"):t("已领取","Claimed")):"") +
            line(t("奖励余额 · 不可用于玩家交易","Rewards · excluded from peer trades"),money(restricted(s,"cr"))+" · "+display(restricted(s,"iuc"),18)+" IUC")+
            line(t("本月购入", "Monthly purchase"), s.boughtCR + " CR") +
            line(t("欠款", "Debt"), money(s.debt)) +
            btn("repay", t("还款", "Repay")),
        ) +
        box(
          "1 IUC = 1,000 CR",
          line(t("输入等值 CR", "Amount in CR"), "CR") +
            input("amount", 1).replace("min=1 step=1","min=0.000001 step=0.000001") +
            select("source", ["USD", "CNY"], ["USD", "CNY"], "USD") +
            btn("topup", t("模拟购买 CR", "Simulate CR purchase")) +
            btn("exchange", "CR → IUC", true) +
            btn("reverse", "IUC → CR") +
            line(t("可兑回 CR","Redeemable CR"),display(available(s)>restricted(s,"cr")?available(s)-restricted(s,"cr"):0n)) +
            line(t("兑回余额 · 本机模拟","Local redemption balance"),display(s.baseCents?.USD??0n,2)+" USD · "+display(s.baseCents?.CNY??0n,2)+" CNY") +
            btn("redeemBase",t("兑回模拟余额","Redeem to local funds")) +
            btn("spendBase",t("用余额购买 CR","Buy CR with local funds")) +
            "<p>" +
            t(
              "本地演示兑换，无实际货币转账。旧钱包保持独立。",
              "Local exchange only. Legacy balances separate.",
            ) +
            "</p>",
        );
    if (tab === 5)
      content =
        box(
          t("订阅", "Membership"),
          line(t("当前等级", "Current"), plans[s.tier]) +
            line(
              t("累计订阅天数", "Subscription days"),
              (s.days / day).toFixed(2),
            ) +
            line(t("待补发福利", "Pending awards"), s.pending.length) +
            (s.best ? line(t("历史最高档位","Highest plan"),plans[s.best]):"") +
            (s.annualBadges ? line(t("年度徽章","Annual badges"),s.annualBadges):"") +
            (s.planBadges?.length ? line(t("纪念期限 · 星际年","Milestones · years"),s.planBadges.join(" · ")):"") +
            btn("refresh", t("核算权益", "Review benefits")) +
            line(
              t("剩余星际年", "Years left"),
              Math.max(0, s.valid - (s.freeze ? s.years : year)).toFixed(2),
            ) +
            btn(
              s.freeze ? "resumePlan" : "freeze",
              s.freeze
                ? t("恢复 · 至少冻结7天", "Resume after 7 days")
                : t("冻结", "Freeze"),
            ),
        ) +
        box(
          t("期限 · 100 至 10000 年", "Term · 100–10000 years"),
          select("tier", ["1", "2", "3"], plans.slice(1), String(s.tier || 1)) +
            input("term", 100) +
            (s.renewal?"":'<label>'+t("支付币种","Payment currency")+select("currency",["CR","IUC"],["CR","IUC"],"CR")+"</label>")+
            '<p id="ops-price" aria-live="polite"></p>' +
            (s.renewal?
              line(t("已授权一期","One term authorized"),plans[s.renewal.tier]+" · "+s.renewal.years+" y · "+display(s.renewal.cap,s.renewal.currency==="CR"?15:18)+" "+s.renewal.currency)+
              btn("cancelRenewal",t("取消预约续订","Cancel scheduled renewal")):
              btn("subscribe", t("购买或续订", "Buy / renew"), true)+
              (s.tier&&!s.freeze?'<p>'+t("按上方档位和年数，到期时续订或降级一次。关闭后下次打开航务处理，不补扣离线期间费用。","Renew or downgrade once at expiry. If closed, process on returning to Operations, without back charges.")+'</p>'+
              btn("authorizeRenewal",t("预约一期","Schedule one term")):"")),
        );
    if (tab === 6) {
      const rows=ledgerRows();
      const actions=Array.from(new Set(s.log.map(e=>e.action)));
      const net=rows.reduce((x,e)=>({cr:x.cr+e.cr,iuc:x.iuc+e.iuc}),{cr:0n,iuc:0n});
      content = box(
        t("订单与资产流水", "Transactions"),
        '<label>'+t("周期 · UTC ","Period · UTC ")+select("period",["all","day","month","year"],
          t("全部,今天,本月,本年","All,Today,This month,This year").split(","),ledgerPeriod)+'</label>'+
        '<label>'+t("类型 ","Activity ")+select("ledgerAction",["all",...actions],
          [t("全部","All"),...actions.map(k=>events[k]?t(...events[k]):k)],ledgerAction)+'</label>'+
        btn("download", t("导出记录", "Export log")) +
        line(rows.length+t(" 笔 · 净变动"," entries · Net change"),money(net.cr)+" / "+display(net.iuc,18)+" IUC")+
          rows
            .map(
              (e) =>
                "<article>" +
                line(localTime(e.at), events[e.action] ? t(...events[e.action]) : e.action) +
                "<p>" +
                esc(e.voyage ? "#" + e.voyage.id + " · " + e.voyage.route.map(loc).join(" → ")
                  : e.reroute ? e.reroute.route.map(loc).join(" → ") : e.note) +
                "</p>" +
                (e.station ? stationRecord(e.station):"") +
                (e.reroute ? rerouteRecord(e.reroute) : "") +
                (e.voyage?'<details class="voyage-receipt"><summary>'+t("查看航程凭证","Voyage receipt")+' · #'+e.voyage.id+'</summary>'+receipt(e.voyage)+'</details>':"") +
                (e.yard ? yardInfo(e.yard) : "") +
                (e.berth ? line(t("泊位","Berth"),loc(e.berth.dock)+" · "+e.berth.id)+
                  (e.berth.until?line(t("到期","Expiry"),localTime(e.berth.until)):"")+
                  (e.berth.days?line(t("现实天数","Real days"),e.berth.days):""):"") +
                (e.port ? portInfo(e.port) : "") +
                (e.claim ? line(t("维修损失 / 赔付","Loss / covered"),money(e.claim.loss)+" / "+money(e.claim.benefit)) : "") +
                (e.rescue ? line(t("事故编号","Incident"),"#"+e.rescue.incident) + breakdown(e.rescue) +
                  line(t("已付 / 新增欠款","Paid / new debt"),money(e.rescue.paid)+" / "+money(e.rescue.debt)) : "") +
                line(t("余额变化", "Balance change"), money(e.cr) + " / " + display(e.iuc, 18) + " IUC") +
                "</article>",
            )
            .join(""),
      );
    }
    if (tab === 7) {
      if (selected >= s.fleet.length) selected = -1;
      const { trip, dock } = subject(s, selected);
      const station = trip ? frame(trip, clock()).to : dock;
      content =
        '<div class="locator"><canvas aria-label="' +
        t("动态舰位示意图", "Position schematic") +
        '"></canvas><output></output></div>' +
        '<div class="loclist">' +
        (trip&&trip.ship>=0?btn("fleetGuide",t("2.5D 导航","2.5D guidance"),true,String(trip.id)):"")+
        btn("locate", t("我的位置", "My position"), selected === -1, "-1") +
        s.fleet
          .map((v, k) => btn("locate", esc(v.name), selected === k, String(k)))
          .join("") +
        "<p>" +
        t(
          "示意图 · 拖动平移，滚轮缩放，再点对象复位。接驾期间本人仍在出发地。",
          "Schematic · drag, scroll or select again to reset. You stay at origin until boarding.",
        ) +
        "</p>" +
        (lab ? "" : btn(
          "focus",
          (trip
            ? t("首页查看航段终点星系", "Leg destination system")
            : t("在首页查看", "View system")) +
            " · " +
            loc(hostStar(station)),
        ) +
        legacyStatus + btn("old", t("旧版航程", "Legacy trip"))) +
        "</div>"+meetingForm(selected,!!active);
    }
    panel.innerHTML =
      '<div class="opsh">'+btn("foldNav","☰")+'<strong>ASTRA　 /　' +
      t("航务中心", "Operations") +
      "</strong><span>" +
      esc(
        lab ? t("独立测试档","Test profile") : s.owner === "guest"
          ? t("游客练习 · 仅本机", "Guest practice")
          : t("本地模拟", "Local"),
      ) +
      " · " +
      identity +
      "</span>" +
      (s.owner==="guest" && tab!==12 ? btn("labOpen",t("测试控制台","Test console"),!!lab) : "") +
      (tab===12?btn("tab",t("返回总览","Overview"),false,"13"):"")+
      (lab ? btn("labExit",t("退出测试","Exit test")) : "") +
      (!ticket && !lab && !yardReview && !portReview && !reviewed && !question ? btn("minimize", t("收纳","Minimize")) : "") +
      btn("maximize","□")+btn("close", "×") +
      '</div><div class="bridge-shell">'+ui.sidebar(tab,tabs)+'<div class="bridge-body"><div class="opsmeta">' +
      line(t("本人", "Person"), aboard ? legacyRoute : position(-1)) +
      line(t("可用", "Available"), money(available(s))) +
      '<div class="pair"><span>'+t("公共 / 个人年","Public / personal")+'</span><b id="ops-years">'+publicYear(clock()).toFixed(3)+" / "+(10086+year).toFixed(3)+"</b></div>" +
      '</div><div role="status" class="'+(hint&&hint===successHint?"success":"warning")+'">' +
      esc(hint) +
      '</div><div class="opsgrid">' +
      content +
      "</div></div></div>";

    // Only animate tab changes. Live telemetry also redraws the workspace.
    if (panel.dataset.tab !== String(tab)) {
      panel.dataset.tab = String(tab);
      if (panel.open) {
        enter(panel.querySelector(".opsgrid"),[{opacity:.25,translate:"12px 0"},{opacity:1,translate:"0 0"}],215);
        if(!motion.quick)enter(panel.querySelector(".bridge-body .opsmeta"),[{opacity:.7},{opacity:1}],150);
      }
    }

    // Only enter a scene on a real transition, never on a telemetry update.
    const live=panel.querySelector<HTMLElement>("[data-job]");
    if (panel.open) {
      const ticketCard=panel.querySelector(".bridge-ticket");
      if(ticketCard && !showingTicket){
        enter(ticketCard,[{opacity:.35,transform:"translateY(12px) scale(.986)"},{opacity:1,transform:"none"}],250);
        enter(ticketCard.querySelector("footer"),[{opacity:0,translate:"0 5px"},{opacity:1,translate:"0 0"}],175,55);
      }
      if(live && (oldJob!==live.dataset.job || oldPhase!==live.dataset.phase ||
         wasCounting!==!!live.querySelector(".task-count"))){
        const scene=live.querySelector(".station-panel,.change-plan,.reroute-edit")??live.querySelector(".playback");
        if(live.dataset.phase==="running" && oldPhase!=="running"){
          enter(live.querySelector(".live-locator"),[{opacity:.6,transform:"scale(.987)"},{opacity:1,transform:"none"}],240);
        }
        enter(scene,[{opacity:.3,translate:"0 6px"},{opacity:1,translate:"0 0"}],205);
        if(!motion.quick && scene?.classList.contains("station-panel")) {
          enter(scene.querySelector(".task-heading"),[{opacity:0,translate:"-7px 0"},{opacity:1,translate:"0 0"}],180,45);
        }
      }
    }
    // WebView2 blocks inline style attributes in release builds. Apply numeric layout values via CSSOM.
    const plane=panel.querySelector<HTMLElement>(".chart-plane")
    if(plane){
      plane.style.minWidth=plane.dataset.width+"px"
      plane.style.minHeight=plane.dataset.height+"px"
      plane.querySelectorAll<HTMLElement>("[data-x]").forEach(point=>{
        point.style.left=point.dataset.x+"%"
        point.style.top=point.dataset.y+"%"
      })
    }
    panel.querySelectorAll<HTMLElement>(".opspath [data-left]").forEach(el=>el.style.left=el.dataset.left+"%")
    panel.querySelectorAll<HTMLElement>(".job-meter[data-percent]").forEach(el=>el.style.setProperty("--done",el.dataset.percent+"%"))
    panel.querySelector(".bridge-body")!.scrollTop=before
    panel.querySelector(".opstabs")!.scrollTop=navOffset
    panel.querySelector(".map-scroll")?.scrollTo(...mapOffset as [number,number])
    for(const [op,zh,en] of [["foldNav","折叠侧栏","Collapse"],["maximize","切换大小","Resize"],["close","关闭","Close"],["sizeCard","切换卡片宽度","Change width"],["moveCard","移至首位","Move first"],["pinTab","固定常用","Pin"]]){
      panel.querySelectorAll<HTMLButtonElement>('[data-op="'+op+'"]').forEach(b=>{b.title=t(zh,en);b.setAttribute("aria-label",b.title)})
    }
    const lens=panel.querySelector<HTMLElement>(".opstabs .selected")
    if(lens && oldLens?.height && !motion.reduce && !motion.quick){
      const delta=oldLens.top-lens.getBoundingClientRect().top;
      if(delta){
        const highlight=document.createElement("i");
        highlight.className="tab-glass";
        lens.prepend(highlight);
        enter(highlight,[{translate:"0 "+delta+"px"},{translate:"0 0"}],230);
      }
    }
    const liveMap=panel.querySelector<HTMLCanvasElement>(".live-locator canvas")
    if(liveMap){
      const watch=s.jobs.find(j=>j.id===focusJob && !j.waiting)??s.jobs.find(j=>!j.waiting)
      if(watch)dispose=mountLocator(liveMap,s,watch.ship,null,clock)
    }
    if(tab===7){
      const canvas=panel.querySelector("canvas")!;
      // Avoid allocating a GPU canvas for a page crossed during rapid keyboard navigation.
      const pending=window.setTimeout(()=>{
        if(canvas.isConnected && panel.open && tab===7)
          dispose=mountLocator(canvas,s,selected,aboard&&selected===-1?active:null,clock);
      },40);
      dispose=()=>clearTimeout(pending);
    }
    price();
  }
  function details(title: string, body: string) {
    return '<p class="detail">' + title + " · " + body + "</p>";
  }
  let planAt=0,planCost:bigint|undefined;
  function price() {
    if (el("price"))
      try {
        planAt=clock();
        const bill=planPrice(s,get("tier"),get("term"),s.years+Math.max(0,planAt-s.clock)*10/day);
        planCost=bill.price;
        const amount=val("currency")==="IUC" ? (n:bigint)=>display(n,18)+" IUC":money;
        el("price")!.textContent=amount(bill.price)+(bill.upgrade?t(" · 升级抵扣 "," · Upgrade credit ")+amount(bill.credit):"");
      } catch (error) {
        planCost=undefined;
        const msg=(error as Error).message.split(" / ");
        el("price")!.textContent=msg[isEnglish()?1:0]??msg[0];
      }
  }
  let timer = 0,renewAttempted=false;
  async function save(c: Command) {
    if (busy) return;
    busy = true;
    try {
      if(lab) {
        lab=await labTransaction(s.rev,c);
        s=lab.pilot;
        offers=lab.dealer.fleet.flatMap(v=>v.offer?[v.offer]:[]);
        if(c.op==="labReset") resetView();
        if(c.op==="labFleet") i=s.fleet.length-1;
      } else {
        s = c.op==="refresh" && (tab===9 || tab===10) ? await transact() : await transact(s, c);
        document.dispatchEvent(new Event("astra:orders"));
      }
      hint = c.op==="buyShip" ? t("过户完成，详见流水","Transfer completed. See ledger.") : c.op==="demoSale" ? t("已售出，受限燃料已退仓","Sold. Restricted fuel returned.") : c.op==="refresh" && (tab===9 || tab===10) ? "" : c.op === "finish" ? t("抵达已结算，明细见流水", "Arrival settled. See ledger for details.")
        : c.op === "withdrawReroute" ? t("已撤回，原航线保留","Withdrawn. Original route kept.")
        : c.op === "queueReroute" ? t("改航已排队，抵达改航点后等待确认","Queued. Confirm at the change point.")
        : c.op === "redirect" || c.op==="applyReroute" ? t("已改航并暂停，明细见流水","Rerouted and paused. See ledger.")
        : c.op === "cancel" ? t("已取消，明细见流水", "Cancelled. See ledger for details.")
        : t("已记录", "Recorded");
      if(c.op==="meet"){
        tab=13;focusJob=s.jobs.find(j=>j.meeting&&!j.waiting)?.id??0;settlement=undefined;offline=!!s.offlineDefault;
      }
      if(c.op==="offlineDefault")offline=!!s.offlineDefault;
      if(c.op==="book"){assisted.clear();stops=[];tasks=[];expandedTask=-1;offline=!!s.offlineDefault;ticket=false;tab=13;focusJob=s.jobs[s.jobs.length-1]?.id??0}
      if(c.op==="finish"){
        tab=13;const entry=s.log.find(v=>v.action==="finish"&&v.voyage?.id===c.n)
        settlement=entry?.voyage
        if(dispatched)hint=t("远程调遣已完成，本人位置未改变","Dispatch complete · your location is unchanged")
      }
      if (c.op==="buyShip") i=s.fleet.length-1;
      if (!lab && tab===10) partOffers=await browseParts(s.owner);
      if (!lab && tab===9) offers=await browseShips(s.owner);
      if (c.op === "issue") i = s.fleet.length - 1;
      if (i >= s.fleet.length) i = 0;
      if(c.op==="authorizeRenewal")renewAttempted=false;
      if(c.op==="renewOnce"){
        const failed=!s.tier;
        hint=failed?t("续订失败，未扣款，请检查余额或欠款。","Renewal failed. No charge. Check funds or debt."):t("已续订一期，授权结束。","Renewed once. Authorization ended.");
        successHint=failed?"":hint;
      }else successHint=hint;
    } catch (e) {
      hint = String(e);
    } finally {
      busy = false;
      render();
      if(["meet","book","finish","starter","cancel"].includes(c.op))top()
      if(c.op==="book"&&!ticket)panel.querySelector(".watch-mode")?.scrollIntoView({block:"start"})
      if(["startWork","finishWork","skipWork"].includes(c.op))
        panel.querySelector(hint!==successHint?'[role="status"]':".station-panel")?.scrollIntoView({block:"nearest"});
      if (tab===12 && hint) panel.querySelector('[role="status"]')?.scrollIntoView({block:"nearest"});
      if (tab===11 && hint) panel.querySelector('[role="status"]')?.scrollIntoView({block:"nearest"});
      if (tab===10 && hint!==t("已记录","Recorded") && hint) panel.querySelector('[role="status"]')?.scrollIntoView({block:"nearest"});
      if (c.op==="orderPort") panel.querySelector("[data-port]")?.scrollIntoView({block:"center"});
    }
  }
  panel.oninput = price;
  panel.onchange = (e) => {
    const key = (e.target as HTMLElement).id;
    if(key==="ops-rhythm" || key.startsWith("ops-assist-")){
      if(key==="ops-rhythm")rhythm=val("rhythm") as Rhythm;
      else {
        const k=Number(key.slice(11));
        const id=segmentKey([s.fleet[i].dock,...stops,target],k);
        if(val("assist-"+k)==="electric")assisted.add(id);
        else assisted.delete(id);
      }
      render();
      panel.querySelector<HTMLElement>("#"+key)?.focus({preventScroll:true});
      return;
    }
    if (key==="ops-fleet-rate") {
      void save(val("fleet-rate")==="independent"?{op:"speedIndependent"}:{op:"speedAll", speed:get("fleet-rate")});
      return;
    }
    if(key.startsWith("ops-wait-")) {
      const index=Number(key.slice(9));
      tasks[index].seconds=Number((e.target as HTMLSelectElement).value);
      render();el("wait-"+index)?.focus({preventScroll:true});
      return;
    }
    if (key.startsWith("ops-thrust-")) {
      void save({op:"throttle",n:Number(key.slice(11)),speed:Number((e.target as HTMLSelectElement).value)});
      return;
    }
    if (key.startsWith("ops-speed-")) {
      void save({ op: "speed", n: Number(key.slice(10)), speed: Number((e.target as HTMLSelectElement).value) });
      return;
    }
    if(key==="ops-period") ledgerPeriod=val("period");
    else if(key==="ops-ledgerAction") ledgerAction=val("ledgerAction");
    else if (key === "ops-leaseDock") leaseDock=val("leaseDock");
    else if (key==="ops-leaseDays") leaseDays=get("leaseDays");
    else if (key==="ops-product") product=get("product");
    else if(key==="ops-supplier") supplier=val("supplier");
    else if(key==="ops-delay") delay=get("delay");
    else if (key === "ops-fill") fill=val("fill") as Fill;
    else if (key === "ops-service") service = val("service") as Service;
    else if (key === "ops-helper") helper = get("helper");
    else if (key === "ops-combine") combine = !!el("combine")?.checked;
    else if (key === "ops-target") target = val("target");
    else if (key === "ops-ship") {i=get("ship");supplier="";delay=0;}
    else if (key === "ops-meetAt") meetAt=val("meetAt");
    else if (key === "ops-offline-default") {
      void save({op:"offlineDefault",offline:!!el("offline-default")?.checked});
      return;
    }
    else if (key === "ops-offline") {
      offline = !!el("offline")?.checked;
      return;
    } else return;
    hint = "";
    render();
  };
  panel.onclick = (e) => {
    const button = (e.target as HTMLElement).closest("button");
    if (!button || busy) return;
    let op = button.dataset.op!,
      n = Number(button.dataset.val),
      name = "",
      to = target;
    if(op==="fleetGuide"){guideVessel(n);return}
    if(op==="powerMode"){
      void save({op,i,to:s.fleet[i].powerMode==="sleep"?"normal":"sleep"});
      return;
    }
    if(op==="meet"){
      try {
        const {person,craft,token}=previewMeeting(s,n,meetAt,offline,clock());
        if(token!==meetToken){hint=t("请重新核对报价","Review the new quote");render();return}
        const low=!craft.waiting&&kg6(s.fleet[n].gift+s.fleet[n].bought-craft.kg)<fuelReserve;
        if(!danger([t("会合点","Rendezvous")+" · "+loc(meetAt),money(person.fee)+" · "+craft.kg+" kg",
          low?t("低于 100 吨储备","Below 100 t reserve"):"",
          t("立即出发，双方抵达后统一结算。","Depart now. Settle together on arrival.")].filter(Boolean).join("\n")))return;
        void save({op,i:n,to:meetAt,offline,confirm:true,ticketToken:token});
      }catch(e){hint=String(e);render()}
      return;
    }
    if(op==="editStop" || op==="task" || op==="resetTasks"){
      const key=button.dataset.action as StopAction;
      if(op==="editStop")expandedTask=expandedTask===n?-1:n;
      else if(op==="resetTasks")tasks[n]={actions:[]};
      else tasks[n]=changeTask(tasks[n],key);
      hint="";render();
      const editor=panel.querySelector<HTMLElement>('[data-editor="'+n+'"]');
      if(op==="editStop" && editor){
        enter(editor,[{opacity:0,transform:"translateY(-5px) scale(.985)"},{opacity:1,transform:"none"}],200);
        editor.scrollIntoView({block:"nearest"});
      }
      const focus=op==="task"?editor?.querySelector<HTMLButtonElement>('[data-action="'+key+'"]'):
        panel.querySelector<HTMLButtonElement>('[data-op="editStop"][data-val="'+n+'"]');
      focus?.focus({preventScroll:true});
      if(op==="task")enter(focus??null,[{transform:"scale(.96)"},{transform:"scale(1.025)",offset:.56},{transform:"none"}],205);
      return;
    }
    if(["startWork","finishWork","skipWork"].includes(op)){
      const j=s.jobs.find(j=>j.id===n);
      if(!j)return;
      const stopIndex=decisionIndex(j);
      const title=loc(j.stops[stopIndex])+" · "+taskName(j.tasks![stopIndex]);
      if(op==="startWork"){
        try{
          const {work,token}=previewWork(s,n,clock());
          if(danger([title,...workDescription(work),t("确认后预留费用与物资，完成后验收。","Reserve funds and stock now. Accept when ready.")].join("\n")))
            void save({op,n,confirm:true,ticketToken:token,waiveClaim:!!work.yard?.reviewReason});
        }catch(e){hint=String(e);render()}
      }else if(op==="finishWork"){
        if(j.work && (!j.work.fee || danger([title,...workDescription(j.work),t("确认验收并结算？","Accept and settle?")].join("\n"))))
          void save({op,n,confirm:true,requestId:j.work.id});
      }else if(danger(title+"\n"+t("跳过本站任务，保留本站航程？","Skip tasks and keep this leg?")))
        void save({op,n,confirm:true,stopIndex});
      return;
    }
    const startPaused = op === "bookPaused";
    if (startPaused) op = "book";
    if(op==="applyReroute" || op==="withdrawReroute"){
      const request=s.jobs.find(j=>j.id===n)?.request;
      if(request)void save({op,n,requestId:request.id,confirm:true});
      return;
    }
    if(op==="redirect" || op==="queueReroute"){
      to=val("redirect-"+n);
      try{
        const direct=!!el("direct-"+n)?.checked;
        const stops=direct ? [] : undefined;
        const queued=op==="queueReroute";
        const {next,receipt:change,token}=queued ? previewQueue(s,n,to,clock(),direct) : previewReroute(s,n,to,clock(),stops);
        const vessel=s.fleet[next.ship];
        const remaining=kg6(vessel.bought+vessel.gift-next.kg+(next.debited?.kg??0));
        const message=[
          (queued?t("改航排队","Queue reroute"):t("确认改航","Confirm reroute"))+" #"+n+" · v"+(change.version-1)+" → v"+change.version,
          ...rerouteRows(change).map(([k,v])=>k+"  "+v),
          t("新全程用量","New trip total")+"  "+next.kg+" kg · "+gwh(next.energy+(next.debited?.power??0))+" GWh",
          next.propulsion?t("新航段默认聚变推进，已飞用量保留。","New legs use fusion. Completed usage is retained."):"",
          t("预计剩余燃料","Estimated fuel left")+"  "+remaining+" kg",
          remaining<fuelReserve?t("低于建议储备","Below recommended reserve"):"",
          queued ? t("沿原航线飞至改航点并暂停，届时可执行或撤回。","Fly to the change point, then pause for your decision.")
            : t("确认后暂停，已飞航段保留，抵达时统一结算。","Pauses after confirmation. Completed legs stay on the route and settle at arrival.")
        ].filter(Boolean).join("\n");
        if(danger(message)) void save({op,n,to,stops,direct,confirm:true,ticketToken:token});
      }catch(e){
        const msg=(e as Error).message.split(" / ");
        hint=msg[isEnglish()?1:0]??msg[0];
        const feedback=panel.querySelector<HTMLElement>('[data-job="'+n+'"] .change-feedback');
        if(feedback)feedback.textContent=hint;
      }
      return;
    }
    if(op==="maximize"){panel.classList.toggle("maxed");return}
    if(op==="foldNav"||op==="autoNav"){
      if(op==="foldNav"){ui.folded=!ui.folded;ui.auto=false}else{ui.auto=!ui.auto;ui.folded=false}
      ui.persist();panel.classList.toggle("folded",ui.folded);panel.classList.toggle("auto-nav",ui.auto);return
    }
    if(op==="pinTab"||op==="sizeCard"){
      const list=op==="pinTab"?ui.favorites:ui.wide
      if(list.includes(n))list.splice(list.indexOf(n),1);else list.push(n)
      ui.persist();render();return
    }
    if(op==="moveCard"){ui.order=[n,...ui.order.filter(k=>k!==n)];ui.persist();render();return}
    if(op==="ring"||op==="view"||op==="muteArrival"){
      if(op==="ring")ui.ring=!ui.ring;else if(op==="view")ui.view=n;else ui.muted=!ui.muted
      ui.persist();render();return
    }
    if(op==="watch"){focusJob=n;render();return}
    if(op==="expandMap"){ui.expanded=!ui.expanded;render();return}
    if(op==="dismissArrival"){settlement=undefined;render();return}
    if(op==="point"){hint="";target=button.dataset.val!;render();return}
    if(op==="scope"){ui.scope=n;render();return}
    if(op==="sort"){ui.sort=n;render();return}
    if(op==="group"||op==="chooseMode"){
      hint="";
      mode=modes[op==="group"?categories[n][0]:n];render();return
    }
    if(["upStop","downStop","dropStop"].includes(op)){
      if(op==="dropStop"){stops.splice(n,1);tasks.splice(n,1);expandedTask=-1}
      else {const dest=n+(op==="upStop"?-1:1);if(dest>=0&&dest<stops.length)moveStop(n,dest)}
      render();return
    }
    if(op==="preview"||op==="backPlan"){ticket=op==="preview";hint="";render();top();return}
    if(op==="book"){
      if(!ticket||pendingFee===undefined)return
      try{
        if(ticketKey(quote(s,mode,i,target,offline,clock(),stops,undefined,tasks,undefined,driveRequest()),combine)!==pendingToken){hint=t("报价已变，请重新确认","Quote changed · review again");render();return}
      }catch(e){hint=String(e);ticket=false;render();return}
    }
    if(op==="finish")dispatched=s.jobs.some(j=>j.id===n && !j.meeting && j.mode==="remote")
    if(op==="labOpen" || op==="labExit") {
      void switchProfile(op==="labOpen");
      return;
    }
    if(lab && op.startsWith("lab")) {
      const num=(id:string)=>el(id)?.valueAsNumber??NaN;
      const actions:Record<string,Command>={
        labRank:{op,n:get("grade")},labPlan:{op,n:get("benefits")},
        labFunds:{op,name:val("cash"),to:val("coins")},
        labFleet:{op,n:num("count")},labTime:{op,n:num("hours")},
        labJump:{op:"labTime",to:val("lease"),n},
        labShip:{op,i,to:val("system"),n:num("damage")},
        labEnergy:{op,i,n:num("energy")},
        labMarket:{op,n:num("stock"),i:num("askCR")},labReset:{op}
      };
      if(op!=="labReset" || danger(t("清空独立测试档并恢复初始设置？游客练习档不受影响。","Reset only the test profile? Guest practice is unchanged."))) void save(actions[op]);
      return;
    }
    if (op==="hangar") {
      tab=11;
      const dock=s.fleet[i]?.dock;
      if (ports.some(p=>p.id===dock)) leaseDock=dock;
      hint="";
      render();
      top();
      return;
    }
    if (op==="parkBay" || op==="releaseBay") {
      to=button.dataset.val!;
      const ship=op==="releaseBay"?s.fleet.findIndex(v=>v.berth===to):i;
      if (ship>=0) void save({op,to,i:ship});
      return;
    }
    if (["expandBay","rentBay","renewBay"].includes(op)) {
      to=button.dataset.val!;
      const dock=op==="renewBay"?s.leases?.find(b=>b.id===to)?.dock:to;
      if (!dock) return;
      n=op==="expandBay"?0:leaseDays;
      const cost=n?rentCR(dock,n):expansionCR;
      const title=op==="expandBay"?t("永久扩建","Permanent bay"):op==="renewBay"?t("续租 ","Renew ")+to:t("新租","Rent");
      if (danger(title+" · "+loc(dock)+(n?" · "+n+t(" 个现实日",n===1?" real day":" real days"):"")+" · "+cost+" CR"))
        void save({op,to,n,confirm:true,berthQuote:berthToken(s,op,to,n)});
      return;
    }
    if (op==="equipment") {
      tab=10;
      partOffers=[];
      void save({op:"refresh"});
      return;
    }
    if (op==="returnExcess") {
      const v=s.fleet[i],kg=Math.min(v.gift,Math.max(0,kg6(v.gift+v.bought-1000000)));
      if (danger(t("退回个人仓库 ","Return to depot ")+kg+" kg · "+Math.max(0,gwh(v.power-12))+" GWh"))
        void save({op,i,confirm:true});
      return;
    }
    if (op==="purchasePart") {
      const o=partOffers[n];
      if (o && danger(o.model+" · "+o.health+"% · "+o.ask+" CR")) void save({op,n:o.ask,tradeId:o.id,confirm:true});
      return;
    }
    if (["buyPart","stripPart","collectParts","installPart","sellPart","repairPart","listPart","withdrawPart"].includes(op)) {
      const m=s.depot?.[n];
      const model=op==="buyPart"?models[product]:op==="stripPart"?models[n]:op==="collectParts"?"F-03":m?.model;
      if (!model) return;
      const ask=op==="listPart"?get("partAsk"+n):0;
      const msg=button.textContent+" · "+model+(op==="listPart"?" · "+ask+" CR":"")+
        (["stripPart","installPart","collectParts"].includes(op)?" · "+s.fleet[i].name:"");
      if (danger(msg)) void save({op,i,n:ask,model,tradeId:m?.id,to:m?.listing?.id,confirm:true});
      return;
    }
    if (op==="market") {
      tab=9;
      offers=[];
      void save({op:"refresh"});
      return;
    }
    if (op==="listShip") {
      const ask=get("ask"),v=s.fleet[i];
      if (danger(v.name+" · "+ask+" CR\n"+t("确认挂牌并锁定该舰？","List and lock this ship?")))
        void save({op,i,n:ask,confirm:true});
      return;
    }
    if (["demoSale","buyShip","unlistShip"].includes(op)) {
      const o=op==="buyShip"?offers[n]:s.fleet[i]?.offer;
      if (!o) return;
      const action=op==="unlistShip"?t("撤销挂牌","Withdraw listing"):op==="demoSale"?
        t("确认出售，过户后无法撤回","Sell and transfer permanently"):t("确认付款并接收星舰","Pay and accept vessel");
      if (danger(action+" · "+o.serial+" · "+o.ask+" CR"))
        void save({op,i,n:o.ask,tradeId:o.id,confirm:true});
      return;
    }
    if (op==="yard") {
      tab=1;
      render();
      el("yard")?.scrollIntoView({block:"center"});
      return;
    }
    if (op==="repair") {
      const y=yardReview;
      if (!y || !danger(y.name+" · "+(y.rebuild?t("重建","Rebuild"):t("整备","Service"))+"\n"+
        t("保险抵扣 ","Covered ")+money(y.benefit)+t(" · 自付 "," · Due ")+money(y.fee))) return;
      if(y.reviewReason&&!danger(t("放弃本次保单并全额自付？","Waive this policy and pay in full?")))return;
      void save({op,i,confirm:true,waiveClaim:!!y.reviewReason,yardQuote:yardToken(y)});
      return;
    }
    if (op === "locate") {
      selected = n;
      meetAt="";
      tab = 7;
      hint = "";
      render();
      return;
    }
    if (op === "old") {
      panel.close();
      legacy();
      return;
    }
    if (op === "focus") {
      const { trip, dock } = subject(s, selected);
      const star = hostStar(trip ? frame(trip, clock()).to : dock);
      panel.close();
      focusSearchObject(star);
      return;
    }
    if (op === "addStop") {
      if(stops.length===12){hint=t("最多 12 个停靠点","Up to 12 stops");render();return}
      if (stops.length < 12) {
        stops.push(target);tasks.push({actions:[]});
        target = target === "earth" ? "europa" : "earth";
      }
      render();
      return;
    }
    if (op === "removeStop") {
      target = stops.pop() || target;tasks.pop();expandedTask=-1;
      render();
      return;
    }
    if (op === "close") {
      panel.close();
      return;
    }
    if (op === "minimize" && !ticket && !lab && !yardReview && !portReview && !reviewed && !question) {
      const id = tab===13?"ops":["travel","fleet","energy","license","funds","plans","ledger","locate","rescue","market","equipment","hangar"][tab];
      if (id) {
        tucked={account:s.owner,tab,ship:s.fleet[i]?.asset,scroll:panel.querySelector(".bridge-body")?.scrollTop??0,target,mode,offline,combine,stops:[...stops],tasks:structuredClone(tasks),rhythm,assisted:[...assisted]};
        const rect=panel.getBoundingClientRect();
        panel.close();
        document.dispatchEvent(new CustomEvent("astra:minimize",{detail:id}));
        minimizeWorkspace(rect);
      }
      return;
    }
    if (op === "tab") {
      switchTab(n);
      return;
    }
    if (op === "download") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              ledgerRows(),
              (_, v) => (typeof v === "bigint" ? v.toString() : v),
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      a.download = "astra-ledger-fixed15-18.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    if (op === "wrong") {
      hint = t("未通过，请重试", "Retry");
      question = 0;
      render();
      return;
    }
    if (op === "right") {
      n = get("rank");
      if (n<=s.rank) {
        hint=t("已取得该等级或更高认证，可直接申卡。","Already certified. Apply for your card below.");
        question=0;
        render();
        return;
      }
      if (question < (n===8?2:1)) {
        question++;
        render();
        el("rank")!.value = String(n);
        el("rank")!.disabled = true;
        return;
      }
      question = 0;
      op = "exam";
    }
    if(op==="authorizeRenewal"){
      const tier=get("tier"),term=get("term"),currency=val("currency")==="IUC"?"IUC":"CR";
      try{
        if(tier>s.tier)throw Error(t("升级请使用立即购买","Use Buy to upgrade"));
        const cap=subscription(tier,term);
        if(danger(t("授权到期后仅扣一次，最高 ","Authorize a single renewal up to ")+display(cap,currency==="CR"?15:18)+" "+currency+" · "+plans[tier]+" · "+term+" y"))
          void save({op,to:String(tier),n:term,currency,planCost:cap,confirm:true});
      }catch(e){hint=String(e);render()}
      return;
    }
    if (op === "subscribe") {
      price();
      if(planCost===undefined)return;
      n = get("term");
      to = val("tier");
    }
    if (op === "battery") n = get("mwh");
    if (op === "loadAnti" || op === "unloadAnti") n = get("am");
    if (op==="orderPort") {
      const o=portReview;
      if (!o || !danger(loc(o.port)+" · "+o.name+"\n"+o.fuel+" kg · "+o.power+" GWh · "+money(o.price))) return;
      void save({op,i,fill,supplier,delay,portQuote:portToken(o),confirm:true});
      return;
    }
    if (op === "dispatchRescue") {
      if (!reviewed || !danger(reviewed.name + " · " + entitlement(reviewed) + "\n" +
        t("应付 ","Due ") + money(reviewed.due) + t(" · 关闭后继续救援"," · Runs offline"))) return;
      void save({op,i,service,helper,rescueQuote:rescueToken(reviewed),confirm:true});
      return;
    }
    if (["buy", "sell", "load", "send"].includes(op)) {
      n = get("kg");
      to = val("dest");
    }
    if (["exchange", "reverse", "topup", "spendBase", "redeemBase"].includes(op)) n = get("amount");
    if(op==="exchange" && !danger(t("模拟身份核验 · 确认本人操作？","Simulated verification · confirm account holder?")))return;
    if (op === "name") name = val("name");
    if (["topup","redeemBase","spendBase"].includes(op)) {
      const redeem=op==="redeemBase";
      to=val("source")==="CNY"?"CNY":"USD";
      try {
        if(!redeem && !Number.isInteger(n)) throw Error(t("购币请输入整数 CR","Enter whole CR for purchases"));
        const cents=baseQuote(n,to,redeem), base=display(cents,2)+" "+to;
        const sale=redeem?n+" CR → "+base:base+" → "+n+" CR";
        const purpose=redeem?t("兑回模拟余额，不可提现","Redeem to local funds only"):op==="spendBase"?
          t("扣除兑回余额购买 CR","Spend local redemption balance"):t("独立模拟购币，不扣旧钱包","Simulated purchase only");
        if(danger(purpose+" · "+sale)) void save({op,n,to,planCost:cents,confirm:true});
      } catch(e) {hint=String(e);render()}
      return;
    }
    const prompt: Record<string, string> = {
      lock:t("挂失后立即停用当前凭证，保留认证、资产和已用额度。","Suspend this credential now? Certification, assets and usage are retained."),
      card:s.lockedCards?.includes(n)?t("补发新凭证并激活，原凭证永久失效。","Replace and activate this card? Its old credential will stay invalid."):"",

      depositAM:t("全部转存本站，仅可在本站提取。","Deposit all. Withdraw only at this station."),
      collectAM:t("提取本站全部反物质并启动磁约束？","Withdraw all and activate containment?"),
      contract:t("本港 30 现实日内免供需加价，1 CR，不自动续费，不保证库存。","1 CR for 30 real days without demand surcharges here. No renewal or stock guarantee."),
      endContract:t("立即终止，不退款。已锁订单保持原价。","End now without refund. Existing reservations keep their price."),
      endCover:t("放弃本次承保及未理赔权益，不退款？","Cancel cover and forfeit pending benefits without refund?"),
      custody:t("将全部舰载反物质转入本人母港账户？","Deposit all onboard antimatter in your HOME account?"),
      reverse:(Number.isFinite(n)?display(cr(n),18):"—")+" IUC → "+n+" CR · "+t("确认兑换？","Confirm exchange?"),
      retire: (s.fleet[i]?.name??"")+" · "+t(
        "注销后锁定舰船，24 小时内可撤销。最终回收剩余受限燃料和电量，同型冷却 30 天。",
        "Lock ship for retirement. Undo within 24h. Recycling forfeits restricted fuel and power and starts a 30-day cooldown.",
      ),
      remove: t("永久回收舰船、剩余受限燃料及电量？", "Permanently recycle ship, restricted fuel and charge?"),
      finishYard:t("确认验收并结算维修费用？","Accept work and settle charges?"),
      finishPort:t("确认接收补给并按锁定价格结算？","Accept supplies at the reserved price?"),
      settleRescue: t("确认救援结果并按报价结算？","Confirm rescue and settle the quoted amount?"),
      cancel: s.jobs.some(j=>j.id===n && j.ship>=0)
        ? t("取消待命订单并解除预授权？未启用的单次航程险仍可使用。", "Cancel standby and release the hold? Unused mission cover remains available.")
        : t("取消订单？收取派舰费，跨星系接驾与航程按已执行比例结算。", "Cancel? The dispatch fee and completed portions of the pickup and trip are payable."),
      book: startPaused
        ? t("按预览下单并接受所示储备风险。星舰将在出发地待命，点击出发后才开始航行。", "Accept the quote and reserve risk. Your ship will wait at the origin until you depart.")
        : t(
        "按预览执行，确认接受显示的储备风险。",
        "Accept quote and displayed reserve risk.",
      ),
      exchange:
        t("本地模拟验证并兑换", "Simulated verification and exchange") +
        " " +
        n +
        " CR",
      cancelRenewal:t("取消下一期授权？","Cancel the scheduled renewal?"),
      subscribe: plans[Number(to)]+" · "+n+t(" 星际年 · "," years · ")+(el("price")?.textContent || ""),
    };
    if (["termCover","missionCover","refillIUC","refill","charge","generate","battery","loadAnti","unloadAnti","emergencyPower",
         "buy","sell","load","send","cover","sellAll"].includes(op)) {
      try {
        const preview = execute(s,{op,i,n,to,confirm:true},clock());
        const before = s.fleet[i], after = preview.fleet[i];
        const delta = (x:number) => (x>0 ? "+" : "") + x;
        const rows = [t(...events[op]) + " · " + before.name,
          t("余额变化 ","Balance change ") + money(preview.log[0].cr)];
        if (before.gift !== after.gift) rows.push(t("受限燃料 ","Restricted fuel ") + delta(kg6(after.gift-before.gift)) + " kg");
        if (before.bought !== after.bought) rows.push(t("自购燃料 ","Paid fuel ") + delta(kg6(after.bought-before.bought)) + " kg");
        if (before.power !== after.power) rows.push(t("电池 ","Battery ") + delta(gwh(after.power-before.power)) + " GWh");
        if (before.antiNg !== after.antiNg) rows.push(t("舰载反物质 ","Onboard AM ") + delta(((after.antiNg??0)-(before.antiNg??0))/1e6) + " mg");
        if (op === "loadAnti") rows.push(t("试算 · 磁约束负载 ","Trial · containment load ") +
          reserves(after).fieldKW + " kW · " + t("任务期间消耗聚变燃料","Uses fusion fuel during voyages"));
        if (op === "emergencyPower") rows.push(t("试算效率 ","Trial efficiency ") + trial.efficiency * 100 + "%");
        if (op === "charge" || op === "refill") {
          const plan = refillPlan(s,before);
          rows.push(t("仓库 / 外购电量 ","Bank / purchased ") + plan.stored + " / " + plan.grid + " GWh");
        }
        if (op === "send") rows.push("→ " + s.fleet[Number(to)].name);

        if(op==="refillIUC")rows.push(display(preview.log[0].iuc,18)+" IUC");
        if(op==="termCover"||op==="missionCover")rows.push(t("一次理赔。已投保的航程保障至结算。","One claim. Active trips remain covered through settlement."));
        if (op === "cover") rows.push(t("仅承保投保后新增的损伤。","Only new damage is covered."));
        if ((before.gift!==after.gift || before.bought!==after.bought) && after.gift+after.bought < fuelReserve) rows.push(t("低于 100 吨建议储备","Below 100 t reserve"));
        prompt[op] = rows.join("\n");
      } catch (err) {
        const msg = (err as Error).message.split(" / ");
        hint = isEnglish() ? msg[1] ?? msg[0] : msg[0];
        panel.querySelector('[role="status"]')!.className="warning";
        panel.querySelector('[role="status"]')!.textContent = hint;
        panel.querySelector('[role="status"]')!.scrollIntoView({block:"nearest"});
        return;
      }
    }
    if (prompt[op] && !danger(prompt[op])) return;
    void save({
      op,
      n,
      i,
      to,
      name,
      mode,
      offline,
      combine,
      ...(op==="subscribe"?{planAt,planCost,currency:val("currency")==="IUC"?"IUC":"CR"}:{}),
      startPaused,
      ticketToken:op==="book"?pendingToken:undefined,
      ticketFee: op==="book" ? pendingFee : undefined,
      stops,
      tasks:op==="book"?tasks:undefined,
      drive:op==="book"?driveRequest():undefined,
      confirm: true,
    });
  };
  function resetView() {
    renewAttempted=false;
    ledgerPeriod=ledgerAction="all";
    ui.load(lab?"lab:"+s.owner:"user:"+s.owner)
    ticket=false;settlement=undefined;focusJob=0;reviewed=undefined
    i=question=0;
    selected=helper=-1;
    stops=[];tasks=[];expandedTask=-1; offers=[]; partOffers=[];
    rhythm="standard";assisted.clear();
    combine=false;offline=!!s.offlineDefault;meetAt="";
    mode="ride"; supplier="";delay=0;fill="both"; service="tow";
    target=s.loc==="earth"?"europa":"earth";
    leaseDock=ports[0].id; leaseDays=7;
  }
  async function switchProfile(enter:boolean) {
    busy=true;
    try {
      if(enter && !lab) {
        lab=await labTransaction();
        s=lab.pilot;
        resetView();
      } else if(!enter) {
        s=await transact();
        lab=undefined;
        resetView();
      }
      tab=enter?12:0;
      hint="";
    } catch(e) {hint=String(e);}
    finally {busy=false;render();top();}
  }
  function guideVessel(id:number){
    const find=()=>panel.open?s.jobs.find(j=>j.id===id&&j.boarded&&j.ship>=0):undefined;
    const trip=find();
    if(!trip||busy||document.querySelector(".course-window[open]"))return;
    openCourse([trip.from,...trip.stops,trip.to],undefined,false,{
      trip:find,clock,control:async(op,speed)=>{if(find()&&!busy)await save({op,n:id,speed})}
    });
  }
  const displayedCourses=new WeakMap<Trip,ReturnType<typeof fleetCourse>>();
  flightSource("private",()=>{
    const state=panel.open?s:operationSnapshot();
    const inLab=panel.open&&!!lab;
    if(!state?.jobs.length||panel.open&&!inLab&&state.owner!==owner())return;
    const trip=subject(state,-1).trip??state.jobs.find(j=>j.ship>=0&&j.boarded&&!j.waiting);
    if(!trip||trip.ship<0)return;
    const now=panel.open?clock():Date.now();
    const f=fleetPosition(trip,now), vessel=state.fleet[trip.ship];
    const key=(inLab?"lab:":"fleet:")+state.owner+":"+trip.id+":"+trip.start;
    const canPlay=f.state==="running"||f.state==="paused";
    let speed=0;
    if(f.playing){
      let course=displayedCourses.get(trip);
      if(!course){course=fleetCourse(trip);displayedCourses.set(trip,course)}
      const {table,km,days}=course[f.leg];
      const i=Math.min(table.length-2,Math.floor(f.progress*(table.length-1)));
      speed=(table[i+1]-table[i])*(table.length-1)*km/(days*86400)*(trip.throttle??1);
    }
    const speedLabel=speed>29979?(speed/299792.458).toFixed(3)+" c":speed.toFixed(1)+" km/s";
    const act=(toggle:boolean)=>{
      const run=async ()=>{
        if(inLab&&!panel.open)return;
        if(!panel.open)await show(true);
        const j=s?.jobs.find(v=>v.id===trip.id);
        if(!panel.open||busy||!j||!!lab!==inLab||s.owner!==state.owner||j.start!==trip.start)return;
        if(!toggle)guideVessel(j.id);
        else if(phase(j,clock())===f.state)await save({op:f.playing?"pause":"resume",n:j.id});
      };
      if(panel.open||!document.querySelector("dialog[open]"))void run();
      else navigateFromIsland(run);
    };
    return {key,title:(vessel?.name??"")+" · "+(f.leg+1)+"/"+(trip.stops.length+1)+" "+loc(trip.to),
      notice:f.state==="reroute"?{title:t("已到改航点 · 舰长确认","Reroute ready · Captain review"),
        action:async()=>{
          if(!panel.open&&!inLab)await show(false,13);
          if(!panel.open||busy||!!lab!==inLab||state.owner!==s.owner||
            !s.jobs.some(j=>j.id===trip.id&&j.start===trip.start&&phase(j,clock())==="reroute"))return;
          tab=13;focusJob=trip.id;render();
          panel.querySelector<HTMLElement>('[data-op="applyReroute"][data-val="'+trip.id+'"]')?.focus();
        }}:undefined,
      speed:canPlay?speedLabel+" · "+(trip.speed??1)+"×":
        f.state==="arrival"?t("待结算","Pending"):t("待确认","Review"),
      eta:durationLabel(f.left),paused:!f.playing,progress:f.progress,locate:()=>act(false),
      toggle:canPlay?()=>act(true):undefined};
  });
  const shipButton = document.getElementById("my-ship")!;

  shipButton.onclick = async () => {
    if (busy || panel.open) return;
    const data = await peekOperations().catch(() => undefined);
    if (busy || document.querySelector("dialog[open]")) return;
    const account = owner();
    if (currentOfficial(account) && (!data || (data.loc === loadNavigation(account).dock &&
        !data.jobs.some(j => j.mode !== "remote")))) return legacy();
    if (
      data &&
      (data.fleet.length ||
        data.jobs.length)
    )
      void show(true);
    else legacy();
  };
  document.getElementById("ops-open")!.onclick = () => show(false,13);
  document.addEventListener("astra:operations-view", event => {
    const {tab, extra, asset} = (event as CustomEvent).detail;
    if (!Number.isInteger(tab) || tab < 0 || tab > 8 || document.querySelector("dialog[open]")) return;
    if (extra === "labOpen" && owner() !== "guest") return;
    void show(false, tab, extra, asset);
  });
  const show = async (locate: boolean, initial = 0, extra = "", asset?: string) => {
    if (busy || panel.open) return;
    busy = true;
    try {
      lab=undefined;
      s = await transact();
      resetView();
      hint = "";
      tab = initial;
      const restore = tucked?.account===s.owner && tucked.tab===initial && !asset && !locate && !extra ? tucked : undefined;
      tucked=undefined;
      if(restore){
        target=restore.target;mode=restore.mode;offline=restore.offline;combine=restore.combine;stops=restore.stops;tasks=restore.tasks;
        rhythm=restore.rhythm;assisted=new Set(restore.assisted);
        asset=restore.ship;
      }
      // The first Home snapshot can precede the one-time assignment of asset IDs.
      if (asset) i = Math.max(0, s.fleet.findIndex((v,k) => v.asset === asset ||
        (v.serial ? "legacy:"+v.serial : "legacy-index:"+k)===asset));
      if (locate) {
        tab = 7;
        const own = subject(s, -1).trip;
        selected = own
          ? own.ship
          : (s.jobs.find((j) => j.ship >= 0)?.ship ??
            (s.fleet.length ? 0 : -1));
      }
      render();
      openWorkspace(panel,!!restore,initial===13);
      panel.querySelector(".bridge-body")!.scrollTop=restore?.scroll??0;
      // Delegate to existing controls so all checks and market reads stay in one place.
      if (["hangar","market","equipment","labOpen"].includes(extra)) {
        queueMicrotask(() => {
          if (panel.open && s.owner === owner())
            panel.querySelector<HTMLButtonElement>('[data-op="'+extra+'"]')?.click();
        });
      }
      timer = window.setInterval(() => {
        if (busy) return;
        if ((tab===11 && clock()>=nextLeaseChange) || clock()>=nextBoundary) render();
        if(s.renewal&&!s.freeze && s.years+(clock()-s.clock)*10/day>=s.valid && !renewAttempted){
          renewAttempted=true;
          void save({op:"renewOnce"});
          return;
        }
        const years=el("years");
        if(years){
          const now=clock(),text=publicYear(now).toFixed(3)+" / "+(10086+s.years+Math.max(0,now-s.clock)*10/day).toFixed(3);
          if(years.textContent!==text)years.textContent=text;
        }
        const person = panel.querySelector(".opsmeta b");
        if (person && s.jobs.some(j => j.mode !== "remote" && j.boarded)) {
          const label = position(-1);
          if (person.textContent !== label) person.textContent = label;
        }
        if (tab===13 || tab===0 || tab===1) {
          for (const o of s.yardOrders ?? []) {
            const card=panel.querySelector<HTMLElement>('[data-yard="'+o.id+'"]');
            if (!card) continue;
            const f=yardFrame(o,clock());
            if (card.dataset.phase!==f.phase) card.outerHTML=yardCard(o);
            else if (f.phase!=="ready") {
              card.querySelector("progress")!.value=f.progress;
              card.querySelector("output")!.textContent=f.seconds+" s";
            }
          }
        }
        if (tab===13 || tab===0 || tab===2) {
          for (const o of s.portOrders ?? []) {
            const card=panel.querySelector<HTMLElement>('[data-port="'+o.id+'"]');
            if (!card) continue;
            const f=portFrame(o,clock());
            if (card.dataset.phase!==(f.ready?"ready":f.cancel?"prep":"flow")) card.outerHTML=portCard(o);
            else if (!f.ready) {
              card.querySelector("progress")!.value=f.progress;
              card.querySelector("output")!.textContent=f.seconds+" s";
            }
          }
        }
        if (tab === 8) {
          for (const r of s.rescues ?? []) {
            const card = panel.querySelector<HTMLElement>('[data-rescue="' + r.id + '"]');
            if (!card) continue;
            const at = rescueFrame(r,clock());
            if (Number(card.dataset.stage) !== at.stage) card.outerHTML = rescueCard(r);
            else if (!at.ready) {
              card.querySelector("progress")!.value = at.progress;
              card.querySelector("output")!.textContent = at.remaining+" s";
            }
          }
        }
        if (tab !== 0 && tab !== 13) return;
        for (const j of s.jobs) {
          const bar = el("p" + j.id);
          if (bar) {
            const article = bar.closest("article")!;
            const running=article.querySelector<HTMLElement>(".task-count");
            if(running && j.work){
              const left=Math.max(0,j.work.start+j.work.ms-clock());
              if(!left){render();break}
              running.querySelector("progress")!.value=j.work.ms-left;
              running.querySelector("output")!.textContent=Math.ceil(left/1000)+" s";
            }
            const pickup=article.querySelector(".pickup-progress");
            const eta=article.querySelector(".flight-eta");
            if(eta)eta.textContent=tripETA(j,clock());
            if(pickup && j.dispatch){
              const left=pickupLeft(j,clock());
              if(!left){render();break}
              pickup.querySelector("progress")!.value=j.dispatch.ms-left;
            }
            const pair=article.querySelector<HTMLElement>(".meeting-status");
            if(pair && pair.dataset.ready!==String(s.jobs.every(x=>x.meeting!==j.meeting || phase(x,clock())==="arrival"))){render();break}
            if (article.dataset.phase !== phase(j, clock())) {
              render();
              break;
            }
            if (article.dataset.phase !== "running") continue;
            const time = elapsed(j, clock());
            bar.value = String(time);
            const meter=bar.parentElement!
            meter.style.setProperty("--done",time/j.ms*100+"%")
            meter.querySelector("output")!.textContent=Math.floor(time/j.ms*100)+"%"
            el("route" + j.id)!.style.left = (time / j.ms) * 94 + "%";
          }
        }
      }, 300);
    } catch (e) {
      window.alert(String(e));
    } finally {
      busy = false;
    }
  };
  panel.onclose = () => {
    dispose();
    clearInterval(timer);
  };
}
