import { openCourse, profileKey } from "./course-view";
import { loadNavigation } from "../core/navigation";
import { validTrip } from "../core/itinerary";
import { satellites, planetRadii, moonById } from "../data/solar";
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

  function load() {
    frame = document.createElement("iframe");
    frame.title = "太阳系近景";
    frame.src = "/navigation/solar.html";
    viewer.replaceChildren(frame);
    frame.focus();
  }
  function open(id = "sun") {
    if (viewer.open) return;
    start = known(id) ? id : "sun";
    viewer.showModal();
    load();
  }
  viewer.onclose = () => {
    if (viewer.open) return;
    viewer.replaceChildren();
    frame = undefined;
  };
  document.getElementById("open-solar")!.onclick = () => open();
  document.addEventListener("astra:chart", e => open((e as CustomEvent<string>).detail));
  window.addEventListener("message", e => {
    const dest = frame?.contentWindow;
    if (!viewer.open || !dest || e.source !== dest || e.origin !== location.origin) return;
    const { type, id, from, via } = e.data ?? {};
    const nav=loadNavigation();
    const stops=Array.isArray(via) && via.length<=12 && via.every(known) ? via : [];
    if (type === "chart-ready") {
      dest.postMessage({ type: "catalogue", planets, satellites, stations, planetRadii, start, profileKey:profileKey(), originId:nav.dock, simTimeMs:nav.simTimeMs??Date.now() }, location.origin);
    } else if (type === "chart-close") viewer.close();
    else if (type === "chart-back") load();
    else if (type === "chart-trial") {
      start = known(id) ? id : "sun";
      openCourse(["earth","europa"], undefined, true);
    } else if (type==="chart-custom" && known(from) && known(id) && validTrip([from,...stops,id])) {
      openCourse([from,...stops,id]);
    } else if (known(id) && type === "chart-official") {
      viewer.close();
      document.dispatchEvent(new CustomEvent("astra:solar-map", { detail: {id,stops} }));
    } else if (known(id) && type === "chart-simulate") {
      let result = planFromSearch("sun", id, false, false);
      if (result === "confirm" && window.confirm("替换当前模拟计划并清除已指定的虫洞？")) {
        result = planFromSearch("sun", id, false, true);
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
