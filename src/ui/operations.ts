import { ports, market, nearestPort, planPort, portJob, portToken, portFrame, type Fill, type PortOrder } from "../core/ports";
import { fuelPrice, powerPrice } from "../core/energy";
import { allowances, planRescue, repairQuote, rescueFor, rescueFrame, rescueToken,
  type Rescue, type Service } from "../core/rescue";
import { reserves, refillPlan, fusionPlan, emergencyPlan, trial, kg6, gwh, fuelReserve } from "../core/energy";
import { loadNavigation } from "../core/navigation";
import { checkCommand } from "../core/voyage-link";
import { mountLocator } from "./locator";
import { subject, hostStar, frame } from "../core/locator";
import { focusSearchObject } from "./route";
import { owner } from "../core/captain";
import { currentOfficial, peekOperations, transact } from "../core/operations-db";
import { convert } from "../core/fx";
import {
  available, distance,
  day,
  display,
  elapsed,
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
  subscription,
  type State,
  type Mode,
  type Command,
} from "../core/operations";
import { isEnglish } from "./lang";
import "./operations.css";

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
  let stops: string[] = [];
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
  let fill: Fill="both", portReview:PortOrder | undefined;
  let service: Service = "tow", helper = -1, reviewed: Rescue | undefined;
  let selected = -1;
  let dispose = () => {};
  function tripLabel(j: Trip, now: number) {
    switch (phase(j, now)) {
      case "arrival": return t("待确认抵达", "Arrival pending");
      case "pickup": return t("等待登舰", "Awaiting boarding");
      case "stop": return t("到站待继续", "At stop") + " · " + loc(j.stops[j.nextStop ?? 0]);
      case "paused": return t("已暂停", "Paused");
      case "running": return t("航行中", "En route");
    }
  }
  function position(index: number) {
    const port=portJob(s,index);
    if (port) return t("补给单","Supply")+" #"+port.id+" · "+loc(port.port);
    const rescue = index >= 0 && rescueFor(s,index);
    if (rescue) return t("救援单","Rescue") + " #" + rescue.id + " · " + loc(rescue.from);
    const { dock, trip } = subject(s, index);
    if (!trip) return loc(dock);
    const now = Date.now(), at = frame(trip, now);
    if (phase(trip, now) === "stop") return tripLabel(trip, now);
    return tripLabel(trip, now) + " · " + loc(at.from) + " → " + loc(at.to);
  }
  const events: Record<string, [string,string]> = {
    book: ["已下单","Booked"], board: ["登舰","Boarded"], pause: ["暂停","Paused"],
    resume: ["继续航行","Resumed"], speed: ["调整倍速","Speed changed"],
    skipLeg: ["跳过本段","Leg skipped"], skip: ["跳过播放","Playback skipped"],
    continueLeg: ["继续下一段","Next leg"], finish: ["抵达结算","Arrival settled"],
    cancel: ["取消结算","Cancellation settled"],
    orderPort:["补给预订","Supply reserved"], cancelPort:["撤销补给","Supply cancelled"], finishPort:["补给结算","Supply settled"],
    refill: ["一键补满","Full resupply"], charge: ["母港充电","Shore power"],
    generate: ["聚变发电","Fusion"], battery: ["设备用电","Equipment load"],
    buy: ["燃料买入","Fuel purchase"], sell: ["燃料卖出","Fuel sale"],
    load: ["奖励燃料装载","Load fuel"], send: ["转移燃料","Transfer fuel"],
    loadAnti: ["反物质装载","Load antimatter"], unloadAnti: ["反物质卸回","Unload antimatter"],
    emergencyPower: ["应急发电","Emergency generation"], repair: ["整备","Service"],
    cover: ["维修险","Service cover"],
    dispatchRescue:["救援受理","Rescue requested"], cancelRescue:["救援撤销","Rescue cancelled"],
    skipRescue:["救援推演","Rescue simulation"], settleRescue:["救援结算","Rescue settled"],
  };
  function receipt(v?: Receipt) {
    if (v?.paidCR === undefined || v.paidIUC === undefined || v.energy === undefined ||
        v.playedMs === undefined || v.years === undefined) return "";
    return line(t("实际支付", "Paid"), money(v.paidCR) + " + " + display(v.paidIUC, 18) + " IUC") +
      line(t("燃料 / 电池放电", "Fuel / battery draw"), v.fuelKg + " kg · " + v.energy.toFixed(4) + " GWh") +
      (v.giftKg !== undefined ? line(t("受限 / 自购燃料 kg", "Restricted / paid kg"), v.giftKg + " / " + v.boughtKg) : "") +
      (v.fieldKg ? line(t("含磁约束聚变供电", "Incl. fusion for field"), v.fieldKg + " kg · " + v.fieldGWh?.toFixed(6) + " GWh") : "") +
      line(t("实际运行 / 任务年", "Playback / mission years"),
        (v.playedMs / 1000).toFixed(2) + " s / " + v.years.toFixed(6));
  }
  function controls(j: Trip, now: number) {
    const id = String(j.id), state = phase(j, now);
    const cancel = j.ship < 0 ? btn("cancel", t("取消", "Cancel"), false, id) : "";
    if (state === "pickup") return btn("board", t("接驾完成并登舰", "Meet & board"), true, id) + cancel;
    if (state === "stop") return btn("continueLeg", t("继续下一段", "Continue to next leg"), true, id) + cancel;
    if (state === "arrival")
      return line(t("结算金额", "Settlement"), money(j.fee) + " + " + display(j.split, 18) + " IUC") +
        (j.ship >= 0 ? line(t("待扣库存", "Inventory due"), j.kg + " kg · " + j.energy.toFixed(4) + " GWh") : "") +
        line(t("任务年", "Mission years"), j.years.toFixed(6)) +
        btn("finish", t("确认抵达并结算", "Confirm arrival & settle"), true, id);
    const canSkipLeg = !j.offline && j.stops.length > 0 && frame(j, now).leg < j.stops.length;
    const rates = ["1","2","4","8","16"];
    return '<div class="playback">' +
      btn(j.paused ? "resume" : "pause", j.paused ? t("继续", "Resume") : t("暂停", "Pause"), false, id) +
      '<label>' + t("倍速 ", "Speed ") + select("speed-" + id, rates, rates.map(x=>x+"×"), String(j.speed ?? 1)) + '</label></div>' +
      (canSkipLeg ? btn("skipLeg", t("跳过本段", "Skip leg"), false, id) : "") +
      btn("skip", limitMs(j) < j.ms ? t("跳至下一站", "Skip to stop") : t("跳至终点", "Skip to end"), false, id) + cancel;
  }
  function jobCard(j: Trip) {
    const now = Date.now(), state = phase(j, now);
    const fraction = elapsed(j, now) / j.ms;
    return '<article data-job="' + j.id + '" data-phase="' + state + '">' +
      line("#" + j.id + " " + modeNames()[modes.indexOf(j.mode)], loc(j.from) + " → " + loc(j.to)) +
      '<div class="opspath"><i id="ops-route' + j.id + '" style="left:' + (fraction * 94) + '%">➤</i></div><p>' +
      [j.from, ...j.stops, j.to].map(loc).join(" › ") + '</p>' +
      line(tripLabel(j, now), j.offline ? t("离线开启", "Offline enabled") : t("仅应用运行时", "App running only")) +
      '<progress id="ops-p' + j.id + '" max="' + j.ms + '" value="' + elapsed(j, now) + '"></progress>' +
      (state === "arrival" ? "" : line(t("冻结", "Hold"), money(j.fee) + " + " + display(j.split, 18) + " IUC")) +
      controls(j, now) + "</article>";
  }
  function portInfo(o:PortOrder) {
    return line(loc(o.port),o.fuel+" kg · "+o.power+" GWh") +
      line(t("燃料 / 电能费用","Fuel / power cost"),money(o.fuelCost)+" / "+money(o.powerCost)) +
      line(t("锁定总价","Locked price"),money(o.price));
  }
  function portCard(o:PortOrder) {
    const f=portFrame(o,Date.now()), id=String(o.id);
    return '<article data-port="'+id+'" data-phase="'+(f.ready?"ready":f.cancel?"prep":"flow")+'">' +
      line("#"+id+" · "+o.name,f.ready?t("待验收","Ready"):f.cancel?t("准备中","Preparing"):t("输送中","Transferring")) +
      portInfo(o) + '<progress max="1" value="'+f.progress+'"></progress> ' +
      (f.ready ? btn("finishPort",t("验收并结算","Accept & settle"),true,id) :
        '<output>'+f.seconds+' s</output> '+(f.cancel?btn("cancelPort",t("撤销补给","Cancel supply"),false,id):"")) + '</article>';
  }
  function station(id:string) {
    const m=market(s,id,Date.now());
    if (!m) return "";
    return line(t("可用库存","Available stock"),m.stock.fuel+" kg · "+m.stock.power+" GWh") +
      line(t("区域 / 供需","Region / demand"),m.p.region+"% × "+m.demand+"%") +
      line("CR/kg · CR/GWh",display(m.price(fuelPrice(1)))+" · "+display(m.price(powerPrice(1)))) +
      line(t("输送速度","Transfer rates"),m.p.kgRate+" kg/s · "+m.p.gridRate+" GWh/s");
  }
  function portMenu(dock:string) {
    const now=Date.now(), m=market(s,dock,now);
    if (!m) return line(t("最近可用港","Nearest available port"),loc(nearestPort(s,dock,now,distance))) +
      '<p>'+t("停靠后可在能源页补给。","Dock first, then open Energy.")+'</p>';
    let body=line(t("停靠港","Dock"),loc(dock))+station(dock)+select("fill",["both","reserve","fuel","power","small"],
      t("燃料与电池补满,燃料补至 100 吨并充电,只加燃料,只充电,少量补给 · 最多 1 吨和 0.48 GWh","Fill both,100 t reserve & power,Fuel only,Power only,Small · up to 1 t & 0.48 GWh").split(","),fill);
    try {
      const o=planPort(s,i,fill,now);
      portReview=o;
      body+=line(t("实际供应","Delivery"),o.fuel+" kg · "+o.power+" GWh")+
        line(t("合计 / 演示耗时","Total / demo time"),money(o.price)+" · "+(o.ms/1000).toFixed(2)+" s")+
        (o.price<=available(s)?btn("orderPort",t("锁价并补给","Reserve & supply"),true):'<p class="warn">'+t("可用 CR 不足","Insufficient CR")+'</p>');
    } catch {
      body+='<p>'+t("已满足目标或库存不足","Target reached or sold out")+'</p>';
    }
    return body+'<p>'+t("按库存上限供应。每日 UTC 00:00 补货，准备期 3 秒内可撤销，关闭后继续输送。","Stock limited. Restocks at 00:00 UTC. Cancel within 3 s. Runs offline.")+'</p>';
  }
  function entitlement(r: Rescue) {
    return {captain:t("舰长额度","Captain allowance"),platform:t("账户额度","Account allowance"),
      fleet:t("自有舰支援","Own fleet"),paid:t("自费 · 可欠款","Paid · debt allowed"),
      followup:t("同一事故 · 不重复计次","Same incident · no extra use")}[r.source];
  }
  function breakdown(r: Rescue) {
    const h = s.fleet[r.helper];
    const labels = t("出动,航行,物资,拖航","Dispatch,Transit,Supplies,Tow").split(",");
    return line(r.service==="tow"?t("拖航目的港","Tow destination"):t("补能参考港","Supply reference"),loc(r.destination ?? "home")) + line(t("保障方式","Coverage"),entitlement(r)) +
      line(t("补给","Delivery"),r.fuel + " kg · " + r.power + " GWh") +
      (r.helper >= 0 ? line(t("支援舰耗油","Responder burn"),r.burn + " kg") :
        '<details><summary>' + t("服务估值 · 演示价","Service values · demo") + '</summary>' +
          r.fees.map((v,k)=>line(labels[k],money(v))).join("") + '</details>') +
      (h && kg6(h.gift+h.bought-r.fuel-r.burn)<fuelReserve ? '<p class="warn">'+t("支援舰将低于 100 吨建议储备","Responder will drop below 100 t reserve")+'</p>' : "") +
      line(t("应付","Due"),money(r.due)) +
      (r.hold < r.due ? '<p class="warn">' + t("预计欠款 ","Estimated debt ") + money(r.due-r.hold) + '</p>' : "");
  }
  function rescueCard(r: Rescue) {
    const at = rescueFrame(r,Date.now()), id = String(r.id);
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
    const f = s.fleet[i], q = allowances(s,Date.now()), active = s.rescues ?? [];
    const candidates = names.map((_,k)=>k).filter(k=>k!==i);
    if (!candidates.includes(helper)) helper = -1;
    reviewed = undefined;
    let request = "";
    if (f && !portJob(s,i) && !rescueFor(s,i)) {
      request = '<label>' + t("救援方式","Service") + select("service",["tow","supply"],
        [t("拖航至最近安全港","Tow to nearest safe port"),t("原地最低补能","Minimum supply")],service) + '</label>' +
        '<label>' + t("支援方","Responder") + select("helper",["-1",...candidates.map(String)],
        [t("公共救援","Public rescue"),...candidates.map(k=>names[k])],String(helper)) + '</label>';
      try {
        const r = planRescue(s,i,service,helper,Date.now());
        reviewed = r;
        request += breakdown(r) + line(t("预计演示时间","Simulation time"),rescueFrame(r,r.start).remaining+" s") +
          btn("dispatchRescue",t("发出求救","Request rescue"),true);
      } catch (e) {
        const parts = (e as Error).message.split(" / ");
        request += '<p class="warn">' + esc(isEnglish() ? parts[1] ?? parts[0] : parts[0]) + '</p>';
      }
    }
    const insurance = f && !portJob(s,i) && !rescueFor(s,i) && !s.jobs.some(j=>j.ship===i) && !f.stored && !f.retire
      ? line(t("维修险","Repair coverage"), f.insured ? t("已投保","Covered") : t("未投保","Not covered")) +
        line(t("维修估价 / 可赔","Repair / covered"),money(repairQuote(f).loss)+" / "+money(repairQuote(f).benefit)) +
        (f.health<100 ? btn("repair",repairQuote(f).benefit ? t("申请理赔并整备","Claim & repair") : t("自费整备","Repair")) : "") : "";
    return box(t("求救与调度","Request assistance"),
      (f ? choose : '<p>'+t("暂无私舰。平台客运故障不消耗个人次数。","No vessel. Public transport faults do not use your allowance.")+'</p>') +
      line(t("可用次数 · 舰长 / 账户","Available · captain / account"),(q.captain===Infinity?"∞":q.captain)+" / "+q.platform) +
      request + '<p>' + t("人员位置不变。出发前可撤销，关闭后继续计时，确认完成才结算。","People stay in place. Cancel before departure. Runs offline and awaits settlement.") + '</p>') +
      box(t("救援进度","Response status"), (active.map(rescueCard).join("") ||
        '<p>'+t("暂无救援任务","No active rescue")+'</p>') + insurance +
        line(t("当前欠款","Debt"),money(s.debt)) +
        btn("tab",t("查看流水","Ledger"),false,"6") + (s.debt ? btn("tab",t("前往钱包","Wallet"),false,"4") : ""));
  }
  function render() {
    dispose();
    portReview=undefined;
    const active = currentOfficial(s.owner);
    const legacyRoute = active ? loc(active.from) + " → " + loc(active.to) : "";
    const oldDock = loadNavigation(s.owner).dock;
    const aboard = active && s.loc === oldDock && !s.jobs.some(j => j.mode !== "remote");
    const legacyName = t("旧版星舰", "Legacy ship");
    const legacyStatus = line(legacyName, legacyRoute || loc(oldDock));
    const f = s.fleet[i],
      names = s.fleet.map((v, k) => v.name + " · " + position(k)),
      ids = names.map((_, k) => String(k));
    const year = s.years + (Math.max(0, Date.now() - s.clock) * 10) / day;
    const tabs = t(
      "出行,星舰,能源,资格,钱包,会员,流水,定位,救援",
      "Travel,Fleet,Energy,License,Wallet,Plans,Ledger,Locate,Rescue",
    ).split(",");
    let content = "";
    const choose = select("ship", ids, names, String(i));
    const identity = ranks[s.active] || t("未执舰", "Inactive");
    if (tab === 8) content = rescuePanel(choose,names);
    if (tab === 0) {
      const priv = modes.indexOf(mode) >= 4;
      let review = "";
      try {
        checkCommand({ op: "book", mode }, !!active);
        const j = quote(s, mode, i, target, offline, Date.now(), stops);
        const remain = f ? f.gift + f.bought - j.kg : 0;
        const gap = combine && j.fee > available(s) ? j.fee - available(s) : 0n;
        review =
          line(t("预计任务年", "Mission years"), j.years.toFixed(5)) +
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
            : "") +
          btn("book", t("确认派遣", "Confirm"), true);
      } catch (e) {
        review = '<p class="warn">' + esc((e as Error).message.split(" / ")[isEnglish() ? 1 : 0] ?? (e as Error).message) + "</p>";
      }
      content =
        box(
          t("规划出行", "Book a trip"),
          select("mode", modes, modeNames(), mode) +
            (priv ? choose : "") +
            line(t("出发", "Origin"), loc(priv && f ? f.dock : s.loc)) +
            (stops.length
              ? line(t("停靠", "Stops"), stops.map(loc).join(" → ")) +
                btn("removeStop", t("撤回一站", "Undo stop"))
              : "") +
            select("target", locations, locations.map(loc), target) +
            (ports.some(p=>p.id===target) ? "<details><summary>"+t("目的港库存与单价","Destination stock & prices")+"</summary>"+station(target)+"</details>" : "") +
            (mode === "gate"
              ? ""
              : btn("addStop", t("加为停靠点", "Add stop"))) +
            '<label><input id="ops-offline" type="checkbox" ' +
            (offline ? "checked" : "") +
            ">" +
            t(
              " 退出应用后继续航行，到站等待确认",
              " Continue offline · confirm at each stop",
            ) +
            '</label><br><label><input type="checkbox" id="ops-combine" ' +
            (combine ? "checked" : "") +
            ">" +
            t(" CR 不足时用 IUC 补足", " Use IUC for shortfall") +
            "</label>" +
            review,
        ) +
        box(
          t("在途与接驾", "Active orders"),
          (s.portOrders ?? []).map(portCard).join("") +
          (s.rescues?.length ? btn("tab",t("救援进度","Rescue progress")+" · "+s.rescues.length,true,"8") : "") +
          (active ? "<article>" + legacyStatus + btn("old", t("查看旧版航程", "Open legacy trip")) + "</article>" : "") +
          (!s.log.some((e) => e.action === "starter")
            ? btn(
                "starter",
                t("领取基础礼包 · 10 CR", "Claim starter · 10 CR"),
                true,
              )
            : "") +
            (s.jobs.map(jobCard).join("") || (active || s.portOrders?.length || s.rescues?.length ? "" : "<p>" +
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
    }
    if (tab === 1) {
      content = box(
        t("舰队", "Fleet"),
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
          choose,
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
            (f.antiNg ? '<p class="warn">' + t("请先卸回反物质再封存或注销。","Unload antimatter before storage or retirement.") + '</p>' :
              btn("store", f.stored ? t("解封", "Release") : t("封存", "Store"))) +
            line(t("整备次数", "Services"), f.services?.length ?? 0) +
            (f.services?.length ? '<details><summary>' + t("整备记录","Service history") + '</summary>' +
              f.services.slice().reverse().map(x=>line(new Date(x.at).toLocaleDateString(),
                x.health + "% · " + x.age.toFixed(3) + " y · " + money(x.fee))).join("") + "</details>" : "") +
            btn("repair", t("整备 · 每点 0.1 CR", "Service · 0.1 CR/pt")) +
            btn(
              "cover",
              f.insured
                ? t("已投保", "Covered")
                : t("维修险 2 CR", "Cover 2 CR"),
            ) +
            btn(
              f.fold ? "detach" : "core",
              f.fold
                ? t("拆除 F-03", "Remove F-03")
                : f.spares
                  ? t("重新装配 F-03", "Refit F-03")
                  : t("安装 F-03 · 20 CR", "Fit F-03 · 20 CR"),
            ) +
            (f.spares
              ? btn("sellCore", t("回收备用核心 · 10 CR", "Sell spare · 10 CR"))
              : "") +
            (f.retire
              ? btn(
                  Date.now() < f.retire ? "undo" : "remove",
                  Date.now() < f.retire
                    ? t("撤销注销", "Undo")
                    : t("确认回收", "Recycle"),
                )
              : f.antiNg ? "" : btn("retire", t("申请注销", "Retire"))),
        );
    }
    if (tab === 2) {
      content = box(t("能源仓库", "Energy bank"),
        choose + line(t("奖励燃料", "Gift fuel"), s.bank + " kg") +
        line(t("电能", "Power"), gwh(s.electric) + " GWh") +
        line(t("反物质", "Antimatter"), s.anti + " mg") +
        line(t("暗物质", "Dark matter"), s.dark + " g") +
        line(t("化学推进剂", "Propellant"), s.chemical + " kg") +
        line(t("剩余舰长救援", "Captain aid"), allowances(s,Date.now()).captain));
      if (f) {
        const r = reserves(f), job = s.jobs.find(j => j.ship === i);
        const plan = refillPlan(s,f), fusion = fusionPlan(f), backup = emergencyPlan(f);
        const home = f.dock === "home", fuel = kg6(f.gift + f.bought);
        const hours = (n: number) => n.toFixed(1) + " h";
        const order=portJob(s,i);
        if (order) content+=box(t("外港补给","Port supply"),portCard(order));
        const locked = order || job || rescueFor(s,i) || f.stored || f.retire;
        content += box(esc(f.name),
          line(t("受限 / 自购 kg", "Restricted / bought kg"), f.gift + " / " + f.bought) +
          '<progress aria-label="kg" max="1000000" value="' + fuel + '"></progress>' +
          line(t("主电 / 隔离应急 GWh","Main / reserve GWh"), r.main + " / " + r.backup) +
          '<div class="power-bars"><progress aria-label="Main" max="9.6" value="' + r.main +
          '"></progress><progress aria-label="Reserve" max="2.4" value="' + r.backup + '"></progress></div>' +
          line(t("主电 · 正常 / 休眠", "Main · active / sleep"), hours(r.normalHours) + " / " + hours(r.sleepHours)) +
          line(t("应急 · 最低负载", "Emergency endurance"), hours(r.backupHours)) +
          line(t("舰载反物质 / 磁约束","Onboard AM / field"), r.mg + " mg · " + r.fieldKW + " kW") +
          (job ? line(t("任务预留","Reserved") + " #" + job.id,job.kg + " kg · " + job.energy + " GWh") : "") +
          (fuel - (job?.kg ?? 0) < fuelReserve ? '<p class="warn">' + t("低于 100 吨建议储备","Below 100 t reserve") + '</p>' : "") +
          (locked ? '<p class="warn">' + t("任务中、封存或待注销时不可调配。","Unavailable during missions, storage or retirement.") + '</p>' : ""));
        if (!locked) {
          content += box(t("燃料与补给", "Fuel & supplies"),
            (home ? line(t("仓库优先 · 补满费用","Bank first · refill cost"),money(plan.price)) +
              line(t("外购燃料 / 电能","Purchase"),plan.bought + " kg · " + plan.grid + " GWh") +
              (plan.gift + plan.bought + plan.grid + plan.stored > 0 ?
                btn("refill",t("一键补满燃料和电池","Fill tank & battery"),true) :
                '<p>' + t("燃料和电池已满","Tank and battery full") + "</p>") +
              line(t("买入 / 卖出 CR/kg","Buy / sell CR/kg"),"0.003298 / 0.0028")
              : portMenu(f.dock)) +
            (home || s.fleet.length>1 ? '<label>' + t("恒星燃料 kg","Stellar fuel kg") + input("kg",1000) + '</label>' : "") +
            (home ? btn("buy",t("买入","Buy")) + btn("sell",t("卖出","Sell")) + btn("load",t("装载奖励","Load gift")) : "") +
            (s.fleet.length > 1 ? select("dest",ids,names,String(i)) +
              btn("send",t("同站转移自购燃料","Transfer paid fuel")) : "") +
            (!home ? btn("tab",t("求救与调度","Request assistance"),false,"8") : ""));
          content += box(t("供电与磁约束","Power & containment"),
            (home && fusion.q > 0 ? btn("charge",t("母港充电","Shore power") + " · " + money(plan.electricity)) : "") +
            (fusion.q > 0 ? line(t("聚变补满","Fusion to full"),fusion.kg + " kg · " + hours(fusion.hours)) +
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
      const list = ranks.slice(0, 8);
      content =
        box(
          t("线上 VR · 模拟考核", "VR · Simulated exam"),
          line(t("永久认证", "Certification"), ranks[s.rank] || "—") +
            select(
              "rank",
              list.map((_, n) => String(n)),
              list,
              String(Math.min(7, Math.max(2, s.rank + 1))),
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
            ][question] +
            "</p>" +
            btn(
              "right",
              question
                ? t("等待充能", "Wait for charge")
                : t("约束与维生", "Containment & life support"),
              true,
            ) +
            btn(
              "wrong",
              question
                ? t("立即启动", "Jump now")
                : t("娱乐与照明", "Entertainment"),
            ) +
            "<p>" +
            t(
              "两道演示题。通过后立即补差，换卡不重发。",
              "Two demo questions. Upgrade bonus paid once.",
            ) +
            "</p>",
        ) +
        box(
          t("永久舰长卡", "Permanent cards"),
          line(t("激活中", "Active"), identity) +
            line(
              t("收藏", "Cards"),
              s.cards.map((x) => ranks[x]).join(", ") || "—",
            ) +
            ranks
              .slice(0, s.rank + 1)
              .map((r, n) => btn("card", r, n === s.active, String(n)))
              .join("") +
            btn("lock", t("冻结当前卡", "Lock card")) +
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
            line(t("信用", "Credit"), s.credit) +
            line(t("本月购入", "Monthly purchase"), s.boughtCR + " CR") +
            line(t("欠款", "Debt"), money(s.debt)) +
            btn("repay", t("还款", "Repay")),
        ) +
        box(
          "1 IUC = 1,000 CR",
          line(t("输入等值 CR", "Amount in CR"), "CR") +
            input("amount", 1) +
            select("source", ["USD", "CNY"], ["USD", "CNY"], "USD") +
            btn("topup", t("模拟购买 CR", "Simulate CR purchase")) +
            btn("exchange", "CR → IUC", true) +
            btn("reverse", "IUC → CR") +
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
            '<p id="ops-price"></p>' +
            btn("subscribe", t("购买或续订", "Buy / renew"), true),
        );
    if (tab === 6)
      content = box(
        t("订单与资产流水", "Transactions"),
        btn("download", t("导出记录", "Export log")) +
          s.log
            .map(
              (e) =>
                "<article>" +
                line(new Date(e.at).toLocaleString(), events[e.action] ? t(...events[e.action]) : e.action) +
                "<p>" +
                esc(e.voyage ? "#" + e.voyage.id + " · " + e.voyage.route.map(loc).join(" → ") : e.note) +
                "</p>" +
                receipt(e.voyage) +
                (e.port ? portInfo(e.port) : "") +
                (e.claim ? line(t("维修损失 / 赔付","Loss / covered"),money(e.claim.loss)+" / "+money(e.claim.benefit)) : "") +
                (e.rescue ? line(t("事故编号","Incident"),"#"+e.rescue.incident) + breakdown(e.rescue) +
                  line(t("已付 / 新增欠款","Paid / new debt"),money(e.rescue.paid)+" / "+money(e.rescue.debt)) : "") +
                line(t("余额变化", "Balance change"), money(e.cr) + " / " + display(e.iuc, 18) + " IUC") +
                "</article>",
            )
            .join(""),
      );
    if (tab === 7) {
      if (selected >= s.fleet.length) selected = -1;
      const { trip, dock } = subject(s, selected);
      const station = trip ? frame(trip, Date.now()).to : dock;
      content =
        '<div class="locator"><canvas aria-label="' +
        t("动态舰位示意图", "Position schematic") +
        '"></canvas><output></output></div>' +
        '<div class="loclist">' +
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
        btn(
          "focus",
          (trip
            ? t("首页查看航段终点星系", "Leg destination system")
            : t("在首页查看", "View system")) +
            " · " +
            loc(hostStar(station)),
        ) +
        legacyStatus + btn("old", t("旧版航程", "Legacy trip")) +
        btn("tab", t("返回出行", "Trips"), false, "0") +
        "</div>";
    }
    panel.innerHTML =
      '<div class="opsh"><strong>ASTRA　 /　' +
      t("航务中心", "Operations") +
      "</strong><span>" +
      esc(
        s.owner === "guest"
          ? t("游客练习 · 仅本机", "Guest practice")
          : t("本地模拟", "Local"),
      ) +
      " · " +
      identity +
      "</span>" +
      btn("close", "×") +
      '</div><div class="opsmeta">' +
      line(t("本人", "Person"), aboard ? legacyRoute : position(-1)) +
      line(t("可用", "Available"), money(available(s))) +
      line(t("个人星际年", "Personal year"), (10086 + year).toFixed(3)) +
      '</div><div class="opstabs">' +
      tabs.map((a, n) => btn("tab", a, tab === n, String(n))).join("") +
      "</div><div role=status>" +
      esc(hint) +
      '</div><div class="opsgrid">' +
      content +
      "</div>";
    if (tab === 7)
      dispose = mountLocator(panel.querySelector("canvas")!, s, selected, aboard && selected === -1 ? active : null);
    price();
  }
  function details(title: string, body: string) {
    return '<p class="detail">' + title + " · " + body + "</p>";
  }
  function price() {
    if (el("price"))
      try {
        el("price")!.textContent = money(
          subscription(get("tier"), get("term")),
        );
      } catch {
        el("price")!.textContent = "100 – 10,000";
      }
  }
  let timer = 0;
  async function save(c: Command) {
    if (busy) return;
    busy = true;
    try {
      s = await transact(s, c);
      document.dispatchEvent(new Event("astra:orders"));
      hint = c.op === "finish" ? t("抵达已结算，明细见流水", "Arrival settled. See ledger for details.")
        : c.op === "cancel" ? t("已取消，明细见流水", "Cancelled. See ledger for details.")
        : t("已记录", "Recorded");
      if (c.op === "book") { stops = []; offline = false; }
      if (c.op === "issue") i = s.fleet.length - 1;
      if (i >= s.fleet.length) i = 0;
    } catch (e) {
      hint = String(e);
    } finally {
      busy = false;
      render();
      if (c.op==="orderPort") panel.querySelector("[data-port]")?.scrollIntoView({block:"center"});
    }
  }
  panel.oninput = price;
  panel.onchange = (e) => {
    const key = (e.target as HTMLElement).id;
    if (key.startsWith("ops-speed-")) {
      void save({ op: "speed", n: Number(key.slice(10)), speed: Number((e.target as HTMLSelectElement).value) });
      return;
    }
    if (key === "ops-fill") fill=val("fill") as Fill;
    else if (key === "ops-service") service = val("service") as Service;
    else if (key === "ops-helper") helper = get("helper");
    else if (key === "ops-combine") combine = !!el("combine")?.checked;
    else if (key === "ops-mode") {
      mode = val("mode") as Mode;
      if (mode === "gate") stops = [];
    } else if (key === "ops-target") target = val("target");
    else if (key === "ops-ship") i = get("ship");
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
    if (op === "locate") {
      selected = n;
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
      const star = hostStar(trip ? frame(trip, Date.now()).to : dock);
      panel.close();
      focusSearchObject(star);
      return;
    }
    if (op === "addStop") {
      if (stops.length < 12) {
        stops.push(target);
        target = target === "earth" ? "europa" : "earth";
      }
      render();
      return;
    }
    if (op === "removeStop") {
      target = stops.pop() || target;
      render();
      return;
    }
    if (op === "close") {
      panel.close();
      return;
    }
    if (op === "tab") {
      tab = n;
      hint = "";
      question = 0;
      render();
      return;
    }
    if (op === "download") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              s.log,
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
      if (!question) {
        question = 1;
        render();
        el("rank")!.value = String(n);
        el("rank")!.disabled = true;
        return;
      }
      question = 0;
      op = "exam";
    }
    if (op === "subscribe") {
      n = get("term");
      to = val("tier");
    }
    if (op === "battery") n = get("mwh");
    if (op === "loadAnti" || op === "unloadAnti") n = get("am");
    if (op==="orderPort") {
      const o=portReview;
      if (!o || !danger(loc(o.port)+" · "+o.name+"\n"+o.fuel+" kg · "+o.power+" GWh · "+money(o.price))) return;
      void save({op,i,fill,portQuote:portToken(o),confirm:true});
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
    if (["exchange", "reverse", "topup"].includes(op)) n = get("amount");
    if (op === "name") name = val("name");
    if (op === "topup") {
      const source = val("source") === "CNY" ? "CNY" : "USD";
      to = source;
      const cost = convert(n * 100000, "USD", source);
      if (!cost) {
        hint = t("汇率缺失", "Missing rate");
        render();
        return;
      }
      name = cost.toFixed(2) + " " + source + " → " + n + " CR";
    }
    const prompt: Record<string, string> = {
      topup:
        t("独立模拟购币，不扣旧钱包 · ", "Simulated purchase only · ") + name,
      detach: t("拆下核心并存入本舰备件仓。", "Store core for reuse."),
      retire: t(
        "24 小时可撤销，同型冷却 30 天。",
        "24h undo, 30-day cooldown.",
      ),
      remove: t("永久回收？", "Recycle permanently?"),
      finishPort:t("确认接收补给并按锁定价格结算？","Accept supplies at the reserved price?"),
      settleRescue: t("确认救援结果并按报价结算？","Confirm rescue and settle the quoted amount?"),
      cancel: t("按接驾及已执行比例结算。", "Charge pickup plus progress."),
      book: t(
        "按预览执行，确认接受显示的储备风险。",
        "Accept quote and displayed reserve risk.",
      ),
      exchange:
        t("本地模拟验证并兑换", "Simulated verification and exchange") +
        " " +
        n +
        " CR",
      subscribe: el("price")?.textContent || "",
    };
    if (["refill","charge","generate","battery","loadAnti","unloadAnti","emergencyPower",
         "repair","buy","sell","load","send","cover"].includes(op)) {
      try {
        const preview = execute(s,{op,i,n,to,confirm:true},Date.now());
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
        if (op === "repair") rows.push(before.health + "% → 100% · " + t("保险赔付 ","Covered ") + money(repairQuote(before).benefit));
        if (op === "cover") rows.push(t("仅承保投保后新增的损伤。","Only new damage is covered."));
        if (after.gift+after.bought < fuelReserve) rows.push(t("低于 100 吨建议储备","Below 100 t reserve"));
        prompt[op] = rows.join("\n");
      } catch (err) {
        const msg = (err as Error).message.split(" / ");
        hint = isEnglish() ? msg[1] ?? msg[0] : msg[0];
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
      stops,
      confirm: true,
    });
  };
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
        data.jobs.length ||
        data.log.some((e) => e.action === "finish"))
    )
      void show(true);
    else legacy();
  };
  document.getElementById("ops-open")!.onclick = () => show(false);
  const show = async (locate: boolean) => {
    if (busy) return;
    busy = true;
    try {
      s = await transact();
      hint = "";
      stops = [];
      tab = i = question = 0;
      selected = -1;
      if (locate) {
        tab = 7;
        const own = subject(s, -1).trip;
        selected = own
          ? own.ship
          : (s.jobs.find((j) => j.ship >= 0)?.ship ??
            (s.fleet.length ? 0 : -1));
      }
      mode = "ride";
      target = s.loc === "earth" ? "europa" : "earth";
      fill="both";
      helper = -1;
      service = "tow";
      combine = offline = false;
      render();
      panel.showModal();
      timer = window.setInterval(() => {
        if (busy) return;
        const person = panel.querySelector(".opsmeta b");
        if (person && s.jobs.some(j => j.mode !== "remote" && j.boarded)) {
          const label = position(-1);
          if (person.textContent !== label) person.textContent = label;
        }
        if (tab===0 || tab===2) {
          for (const o of s.portOrders ?? []) {
            const card=panel.querySelector<HTMLElement>('[data-port="'+o.id+'"]');
            if (!card) continue;
            const f=portFrame(o,Date.now());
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
            const at = rescueFrame(r,Date.now());
            if (Number(card.dataset.stage) !== at.stage) card.outerHTML = rescueCard(r);
            else if (!at.ready) {
              card.querySelector("progress")!.value = at.progress;
              card.querySelector("output")!.textContent = at.remaining+" s";
            }
          }
        }
        if (tab !== 0) return;
        for (const j of s.jobs) {
          const bar = el("p" + j.id);
          if (bar) {
            const article = bar.closest("article")!;
            if (article.dataset.phase !== phase(j, Date.now())) {
              article.outerHTML = jobCard(j);
              continue;
            }
            if (article.dataset.phase !== "running") continue;
            const time = elapsed(j, Date.now());
            bar.value = String(time);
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
