import { enter } from "./transitions";
import { motion } from "./home-motion";
import { owner } from "../core/captain";
import { loadBook } from "../core/orders";
import { locationName } from "../core/operations";
import { peekOperations } from "../core/operations-db";
import { timeline } from "../core/timeline";
import { isEnglish, onLangChange } from "./lang";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

export function initTimeline() {
  const host = document.getElementById("rank-list")!;
  let version = 0;
  async function refresh() {
    const request = ++version;
    const entering=!host.childElementCount;
    host.replaceChildren();
    if (!document.querySelector("#rank.on")) return;
    const account = owner(), en = isEnglish();
    const label = (zh:string, english:string) => en ? english : zh;
    const name = (id:string) => id === "home" ? label("木星母港","Jupiter home port") : locationName(id,en);
    const date = new Intl.DateTimeFormat(en ? "en" : "zh-CN", {dateStyle:"medium", timeStyle:"medium"});
    try {
      const state = await peekOperations();
      if (version !== request || owner() !== account) return;
      const {arrivals, departures, total} = timeline(account,state,loadBook().history);
      const overview = element("div");
      overview.className = "box timeline-summary";
      overview.append(element("strong",label("到过 "+arrivals.size+" 个目的地 · 抵达 "+total+" 次",
        arrivals.size+" destinations · "+total+" arrivals")));
      overview.append(element("p",total ? label("按最近抵达时间排列，展开地点查看航程。","Newest first. Expand a place to see its journeys.")
        : label("完成第一次航程后，你的足迹会出现在这里。","Complete your first journey to see it here.")));
      host.append(overview);
      if(entering)enter(overview,[{opacity:.35,translate:"0 12px"},{opacity:1,translate:"0 0"}],260);
      let index=0;
      for (const group of [arrivals,departures]) {
        if (!group.size) continue;
        host.append(element("h2",group===arrivals ? label("目的地","Destinations") : label("港口出发","Port departures")));
        for (const [id,rows] of group) {
          const card = element("details"), head = element("summary");
          card.className = "box";
          head.append(element("strong",name(id)),element("span",String(rows.length)+label(" 次","")));
          const list = element("ol");
          for (const row of rows) {
            const item = element("li");
            item.append(element("time",label("抵达于 ","Arrived ")+date.format(row.at)),element("span",row.route.map(name).join(" → ")));
            list.append(item);
          }
          card.append(head,list);
          host.append(card);
          if(entering&&!motion.quick&&index<8)enter(card,[{opacity:.25,translate:"0 9px"},{opacity:1,translate:"0 0"}],205,45+index++*32);
        }
      }
      host.append(element("small",label("仅统计当前档案中保留的已完成个人航程。途经、模拟和远程调舰不计入。","Only completed personal journeys in this profile’s retained history count. Stops, simulations and remote dispatches are excluded.")));
    } catch {
      if (request === version) host.textContent = label("未能读取航程，请重新打开此页。","Could not load journeys. Reopen this page to retry.");
    }
  }
  document.addEventListener("astra:page",refresh);
  document.addEventListener("astra:home-data",()=>{ if (document.querySelector("#rank.on")) void refresh() });
  onLangChange(refresh);
  void refresh();
}
