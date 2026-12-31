import { openCourse, profileKey } from "./course-view";
import { loadNavigation } from "../core/navigation";
import { courseOptions, profileOf } from "../core/solar-course";
import { validTrip } from "../core/itinerary";
import { satellites, planetRadii, moonById } from "../data/solar";
import facts from "../data/planet-details.json";
import { targetsFor } from "../data/systems";
import { planFromSearch } from "./route";
import "./solar.css";

// The renderer receives public catalogue rows only. Navigation requests re-enter the
// same planning flows as search. Opening a chart never creates an order.
export function initSolar() {
  const viewer = document.createElement("dialog");
  viewer.id = "solar-view";
  viewer.setAttribute("aria-label", "太阳系星图与模拟试航");
  document.body.append(viewer);
  const planets = targetsFor("sun").filter(p => p.kind === "planet");
  const stations=targetsFor("sun").filter(t=>t.kind!=="planet"&&t.kind!=="moon");
  const known = (id: unknown): id is string => typeof id === "string" &&
    (id==="home" || id==="sun" || stations.some(t=>t.id===id) || planets.some(p => p.id === id) || moonById.has(id));
  let frame: HTMLIFrameElement | undefined;
  let start = "sun";
  type Anchor = {star:string; title:string; x:number; y:number; angle:number; tilt:number};
  let anchor:Anchor|undefined;
  let fallback=0;
  function reveal() {
    clearTimeout(fallback);
    viewer.classList.remove("chart-loading");
  }
  function returnToMap() {
    const f=frame;
    if (!anchor || !f || matchMedia("(prefers-reduced-motion: reduce)").matches) return viewer.close();
    f.animate([{opacity:1,scale:1},{opacity:0,scale:.65}],{duration:260,fill:"forwards",easing:"ease-in"})
      .finished.then(()=>{if (f===frame && viewer.open) viewer.close()}).catch(()=>{});
  }

  function load() {
    frame = document.createElement("iframe");
    frame.title = anchor ? anchor.title+" · 恒星系" : "太阳系近景";
    viewer.ariaLabel=frame.title;
    if (anchor) {
      frame.style.transformOrigin=anchor.x+"px "+anchor.y+"px";
      viewer.classList.add("chart-loading");
      fallback=window.setTimeout(reveal,3200);
    }
    frame.src = "/navigation/solar.html";
    viewer.replaceChildren(frame);
    frame.focus();
  }
  function open(id = "sun", at?:Anchor) {
    if (viewer.open) return;
    anchor=at;
    start = known(id) ? id : "sun";
    viewer.showModal();
    load();
  }
  viewer.onclose = () => {
    if (viewer.open) return;
    anchor=undefined;
    reveal();
    viewer.replaceChildren();
    frame = undefined;
  };
  document.addEventListener("astra:zoom-system", e=>open("sun",(e as CustomEvent<Anchor>).detail));
  document.getElementById("open-solar")!.onclick = () => open();
  document.addEventListener("astra:chart", e => open((e as CustomEvent<string>).detail));
  window.addEventListener("message", e => {
    const dest = frame?.contentWindow;
    if (!viewer.open || !dest || e.source !== dest || e.origin !== location.origin) return;
    const { type, id, from, via } = e.data ?? {};
    const nav=loadNavigation();
    const stops=Array.isArray(via) && via.length<=12 && via.every(known) ? via : [];
    if (type === "chart-ready") {
      const near=anchor && anchor.star!=="sun" ? targetsFor(anchor.star) : undefined;
      dest.postMessage({ type: "catalogue", anchor, near, planets, facts, satellites, stations, planetRadii, start, profileKey:profileKey(), originId:nav.dock, simTimeMs:nav.simTimeMs??Date.now() }, location.origin);
    } else if(type==="chart-traffic"&&(!anchor||anchor.star==="sun")){
      const {links,utc}=e.data;
      if(!Number.isFinite(utc)||Math.abs(utc)>8e13||!Array.isArray(links)||links.length>48)return;
      const profile=profileOf({},utc);
      const rows=links.map(pair=>{
        if(!Array.isArray(pair)||pair.length!==2||!pair.every(known))return null;
        const {incident,warning,laneId,congestion,risk}=courseOptions(pair[0],pair[1],profile)[0];
        return {incident,warning,laneId,congestion,risk};
      });
      dest.postMessage({type:"traffic-data",rows,utc},location.origin);
    } else if (type==="chart-visible") reveal();
    else if (type==="chart-close") returnToMap();
    else if (anchor && anchor.star!=="sun" && type!=="chart-simulate") return;
    else if (type === "chart-back") load();
    else if (type === "chart-trial") {
      start = known(id) ? id : "sun";
      openCourse(["earth","europa"], undefined, true);
    } else if (type==="chart-custom" && known(from) && known(id) && validTrip([from,...stops,id])) {
      openCourse([from,...stops,id]);
    } else if (known(id) && type === "chart-official") {
      viewer.close();
      document.dispatchEvent(new CustomEvent("astra:solar-map", { detail: {id,stops} }));
    } else if (type === "chart-simulate" && (anchor?.star && anchor.star!=="sun" ? targetsFor(anchor.star).some(b=>b.id===id) : known(id))) {
      const star=anchor?.star??"sun";
      let result = planFromSearch(star, id, false, false);
      if (result === "confirm" && window.confirm("替换当前模拟计划并清除已指定的虫洞？")) {
        result = planFromSearch(star, id, false, true);
      }
      if (result === "ok") {
        viewer.close();
        document.getElementById("plan-link")!.click();
        document.querySelector("#route-panel .panel-body")!.scrollTop = 0;
      } else if (result !== "confirm") {
        dest.postMessage({ type: "chart-busy" }, location.origin);
      }
    }
  });
}
