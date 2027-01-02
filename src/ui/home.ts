import { initDock } from "./dock";
import { navigateFromIsland } from "./island-actions.ts";
import { OrbitMotion } from "./orbit-motion";
import { enter } from "./transitions";
import {actionArt} from "./astral";
import {
  homeActions,
  layout,
  saveLayout,
  label,
  node,
  position,
  energyStatus,
  progress,
  runAction,
  refreshHome,
  type Action,
} from "./home-actions";
import { owner } from "../core/captain";
import { closePop } from "./voyage";
import { onLangChange } from "./lang";
import { motion, spring } from "./home-motion";
import { elastic } from "./prism";
import "./home.css";
import "./surfaces.css";

const groups: Record<string, string[]> = {
  map: ["map", "projection", "restore", "immerse"],
  route: ["route", "travel", "sim", "orders"],
  ships: [
    "ships",
    "fleet",
    "locate",
    "myship",
    "hangar",
    "equipment",
    "market",
  ],
  port: ["port", "hangar", "energy", "rescue"],
  ops: [
    "ops",
    "orders",
    "energy",
    "license",
    "plans",
    "funds",
    "ledger",
    "lab",
  ],
  explore: ["explore", "saved", "rank", "projection"],
  me: ["me", "wallet", "settings", "resetDock"],
};

function button(text: string, fn: () => void) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.onclick = fn;
  return b;
}
function tile(a: Action) {
  const b = button("", () => runAction(a.id));
  b.className = "ag-slot";
  b.dataset.entry = a.id;
  const face = document.createElement("span"),
    icon = document.createElement("img"),
    caption = document.createElement("span");
  icon.src = actionArt(a.id,a.icon);
  icon.alt = "";
  caption.textContent = label(a.zh, a.en);
  b.title = caption.textContent;
  face.append(icon, caption);
  b.append(face);
  return b;
}
export function initHome() {
  const home = node("home"),
    bar = node("searchbar"),
    input = node("route-search") as HTMLInputElement;
  const dock = document.createElement("div"),
    menu = document.createElement("div"),
    folder = document.createElement("dialog");
  dock.id = "liquid-dock";
  menu.id = "dock-menu";
  menu.hidden = true;
  folder.id = "orbit-folder";
  dock.setAttribute("role", "navigation");
  const syncDock = initDock(dock, menu, closeMenu);
  document.body.append(folder);
  const brand = button("", () => input.focus()),
    orders = node("orders-open");
  const energy = button("", () => {
    const status = energyStatus();
    if (!status) return;
    navigateFromIsland(() => document.dispatchEvent(new CustomEvent("astra:operations-view", {detail:{tab:2,asset:status.asset}})));
  });
  energy.id = "island-energy";
  energy.hidden = true;
  energy.setAttribute("aria-live", "polite");
  bar.after(energy);
  brand.id = "island-brand";
  brand.innerHTML =
    'Astra Guider <span></span>';
  bar.prepend(brand);
  bar.append(orders);
  let tick = 0;
  const update = () => {
    clearTimeout(tick);
    const trip = progress();
    const state = energyStatus();
    energy.hidden = !state;
    if (state) {
      energy.classList.toggle("low", state.danger);
      if (energy.textContent !== state.text) energy.textContent = state.text;
      if (energy.title !== state.title) {
        energy.title = state.title;
        energy.setAttribute("aria-label", state.title + label(" · 打开能源中心", " · Open energy"));
      }
    }
    brand.querySelector("span")!.textContent = trip
      ? trip.text + " · " + trip.percent + "%"
      : position();
    const icon = dock.querySelector<HTMLElement>('[data-entry="ops"]>span');
    if (icon) {
      icon.classList.toggle("ag-trip", !!trip);
      icon.style.setProperty("--ag-done", (trip?.percent ?? 0) + "%");
    }
    if (trip && !document.hidden)
      tick = window.setTimeout(update, 1000);
    brand.title = label("全局搜索 · Ctrl K", "Search · Ctrl K");
    dock.setAttribute("aria-label", label("首页导航", "Home dock"));
  };
  bar.onclick = (e) => {
    if (e.target === bar || e.target instanceof SVGElement) input.focus();
  };
  let hold = 0, menuAnchor: HTMLButtonElement | undefined;
  let closeOrbit: (() => void) | undefined;
  let returnEntry = "";
  function closeMenu(restore = false) {
    clearTimeout(hold);
    menuAnchor?.setAttribute("aria-expanded", "false");
    menu.hidden = true;
    menu.replaceChildren();
    if (restore) menuAnchor?.focus({ preventScroll: true });
    menuAnchor = undefined;
  }
  function launch(id: string) {
    const anchor = menuAnchor ?? dock.querySelector<HTMLButtonElement>(":focus-visible");
    const fromKeyboard = document.activeElement?.matches(":focus-visible");
    closeMenu();
    node("atlas-close").click();
    navigateFromIsland(() => runAction(id));
    if (fromKeyboard && anchor && !home.classList.contains("on")) {
      returnEntry = anchor.dataset.entry ?? "";
      const target = id === "route" ? node("panel-toggle") : document.querySelector<HTMLButtonElement>("#nav [data-p].on");
      if (id !== "settings") target?.focus({ preventScroll: true });
    }
  }
  function orbit(ids: string[], anchor: HTMLElement) {
    const actions = homeActions();
    const list = ids
      .map((id) => actions.find((a) => a.id === id))
      .filter((a): a is Action => !!a);
    if (!list.length || folder.open) return;
    folder.replaceChildren();
    const back = button(label("‹  返回", "‹  Back"), () => exit()),
      core = document.createElement("div");
    core.className = "ag-core";
    folder.setAttribute("aria-label",anchor.title || label("探索","Explore"));
    core.setAttribute("aria-hidden","true");
    folder.append(back, core);
    const tip = document.createElement("p");
    tip.textContent = label(
      "拖动调整视角 · 滚轮旋转 · Ctrl + 滚轮缩放",
      "Drag to tilt · Scroll to rotate · Ctrl + scroll to zoom",
    );
    folder.append(tip);
    const tracks = (
      list.length > 5 ? [list.slice(0, 4), list.slice(4)] : [list]
    ).map((part) => {
      const ring = document.createElement("div");
      ring.className = "ag-ring";
      const arc = document.createElement("i");
      arc.className="ag-arc";
      ring.append(arc);
      folder.append(ring);
      const buttons = part.map((a) => {
        const b = tile(a);
        b.removeAttribute("title");
        b.onclick = () => exit(a.id);
        folder.append(b);
        return b;
      });
      return { ring, arc, buttons };
    });
    const r = anchor.getBoundingClientRect();
    folder.showModal();
    const orbit = new OrbitMotion(performance.now());
    let frame = 0, closing=false, previous="";
    let pointer = -1, lastX=0, lastY=0, proximity=0;
    // Reduced motion keeps manual input and resizing, without an idle RAF loop.
    function schedule() {
      if (!frame && !closing && folder.open) frame = requestAnimationFrame(draw);
    }
    const modeChanges = new MutationObserver(schedule);
    modeChanges.observe(document.documentElement, {attributes:true,attributeFilter:["data-motion"]});
    window.addEventListener("resize", schedule);
    closeOrbit = () => exit();
    folder.onclose = () => { if (!folder.open) exit() };
    function exit(id?: string) {
      if (closing) return;
      closing = true;
      closeOrbit = undefined;
      modeChanges.disconnect();
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      // Release the modal immediately. A selection must never wait for an outro.
      folder.close();
      // The island moves back to its previous host on the dialog's open mutation.
      // Keep it connected for commands that run synchronously on selection.
      queueMicrotask(() => { if (!folder.open) folder.replaceChildren(); });
      folder.onwheel=folder.onpointerdown=folder.onpointermove=null;
      folder.onpointerup=folder.onpointercancel=folder.onlostpointercapture=null;
      folder.onpointerleave=folder.oncancel=folder.onclose=null;
      folder.onkeydown=null;
      if(id)launch(id);
      else if(!motion.reduce && home.classList.contains("on"))enter(anchor.querySelector("img"),[{scale:.91,opacity:.68},{scale:1,opacity:1}],115);
    }
    folder.oncancel = e => {e.preventDefault();exit()};
    folder.onkeydown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const slots=tracks.flatMap(t=>t.buttons);
      const index=slots.indexOf(e.target as HTMLButtonElement);
      if (e.key==="Home") back.focus();
      else if (e.key==="End") slots[slots.length-1].focus();
      else if (e.key==="ArrowRight" || e.key==="ArrowLeft") {
        // Keep a stable cycle while the ring turns. Tab still follows DOM order.
        const step=e.key==="ArrowRight"?1:-1;
        const next=index<0 ? step===1?0:slots.length-1 : (index+step+slots.length)%slots.length;
        slots[next].focus();
      } else if (e.key==="ArrowDown" || e.key==="ArrowUp") {
        const slot=slots[index], ring=tracks.findIndex(t=>t.buttons.includes(slot));
        const next=ring<0 ? 0 : ring+(e.key==="ArrowDown"?1:-1);
        if (!tracks[next]) back.focus();
        else if (!slot) tracks[next].buttons[0].focus();
        else {
          const rect=slot.getBoundingClientRect();
          const distance=(b:HTMLButtonElement)=>{
            const other=b.getBoundingClientRect();
            return Math.hypot(other.x-rect.x,other.y-rect.y);
          };
          tracks[next].buttons.reduce((a,b)=>distance(a)<distance(b)?a:b).focus();
        }
      } else return;
      e.preventDefault();
    };
    folder.onwheel = e => {
      e.preventDefault();
      const unit=e.deltaMode===1?16:e.deltaMode===2?innerHeight:1;
      orbit.wheel((Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY)*unit,e.ctrlKey,performance.now());
      schedule();
    };
    folder.onpointerdown = e => {
      if (!e.isPrimary || e.button!==0 || (e.target as Element).closest("button")) return;
      orbit.start(performance.now());
      pointer=e.pointerId;
      lastX=e.clientX;
      lastY=e.clientY;
      folder.setPointerCapture(pointer);
    };
    folder.onpointerup = folder.onpointercancel = folder.onlostpointercapture = e => {
      if(e.pointerId!==pointer)return;
      pointer=-1;
      orbit.end(performance.now(),e.type!=="pointerup");
      proximity=0;
    };
    folder.onpointerleave=()=>{
      proximity=0;
      tracks.forEach(({arc})=>arc.style.opacity="0");
    };
    folder.onpointermove = e => {
      if (e.pointerId===pointer) {
        orbit.drag(e.clientX-lastX,e.clientY-lastY,performance.now());
        schedule();
        lastX=e.clientX;
        lastY=e.clientY;
        return;
      }
      const x=e.clientX-innerWidth/2,y=e.clientY-innerHeight/2+22;
      const d=Math.hypot(x/(innerWidth*.405),y/(innerHeight*.4));
      proximity=Math.max(0,Math.min(1,(1.31-d)/.34));
      if(motion.space){
        for(const {ring,arc} of tracks){
          const rx=parseFloat(ring.style.width)/2,ry=parseFloat(ring.style.height)/2;
          if(!(rx>0 && ry>0))continue;
          const theta=Math.atan2(y/ry,x/rx);
          const px=rx*Math.cos(theta),py=ry*Math.sin(theta);
          const weight=Math.max(0,1-Math.hypot(x-px,y-py)/125);
          arc.style.opacity=String(weight*motion.shine);
          arc.style.setProperty("--near-x",rx+px+"px");
          arc.style.setProperty("--near-y",ry+py+"px");
        }
        core.style.setProperty("--ax",(-x/innerWidth*10)+"px");
        core.style.setProperty("--ay",(-y/innerHeight*9)+"px");
      }
    };
    function draw(now: number) {
      frame = 0;
      if (!folder.open || closing) return;
      const locked=!!folder.querySelector(":scope > .ag-slot:is(:hover,:focus-visible)");
      orbit.step(now,proximity,locked,motion.reduce||motion.quick,motion.orbitSpeed);
      const {angle,tilt,scale}=orbit;
      if (!motion.reduce && !motion.quick) schedule();
      const state = [angle, tilt, scale, innerWidth, innerHeight].join();
      if (state === previous) return;
      previous = state;
      tracks.forEach(({ ring, buttons }, j) => {
        const rx=Math.min(innerWidth*.405*scale,innerWidth/2-66,innerHeight*.87*scale);
        // Keep the outer orbit clear of the top controls and the expanded Dock.
        const reserve=innerHeight<=660||innerWidth<=740?103:128;
        const ry=Math.min(Math.max(68,innerHeight/2-reserve),Math.max(innerHeight*.30,rx*tilt));
        const inner=!j && tracks.length===2;
        const radius=rx*(inner ? .53 : 1);
        const height=ry*(inner ? .53 : 1);
        core.style.width=Math.min(innerHeight*.19,160,Math.max(54,ry*1.06-88))+"px";
        ring.style.setProperty("--phase",(angle*(inner?1.42:1)/(2*Math.PI)+(inner ? .12 : .56))*100+"%");
        ring.style.width = radius * 2 + "px";
        ring.style.height = height * 2 + "px";
        buttons.forEach((b, i) => {
          const a =
            angle * (j ? 1 : 1.42) +
            (i * 2 * Math.PI) / buttons.length +
            (j ? 0.25 : 0);
          b.style.transform =
            "translate(" +
            radius * Math.cos(a) +
            "px," +
            height * Math.sin(a) +
            "px)";
          b.style.setProperty("--depth",String(1+.065*Math.sin(a)));
        });
      });
    }
    draw(performance.now());
    enter(folder,[{opacity:0},{opacity:1}],185);
    if(!motion.space)return;
    const dx=r.left+r.width/2-innerWidth/2,dy=r.top+r.height/2-innerHeight/2;
    enter(core,[
      {transform:"translate("+dx+"px,"+dy+"px) scale(.22) rotate(-22deg)",opacity:.3},
      {transform:"scale("+(1+.035*motion.bounce)+") rotate(1deg)",opacity:1,offset:.78},
      {transform:"none",opacity:1}
    ],400);
    tracks.forEach(({ring,buttons},j)=>{
      const trace=document.createElementNS("http://www.w3.org/2000/svg","svg");
      const path=document.createElementNS(trace.namespaceURI!,"ellipse");
      trace.classList.add("ag-trace");
      for(const key of ["cx","cy","rx","ry"])path.setAttribute(key,"50%");
      path.setAttribute("pathLength","1");
      trace.append(path);
      ring.append(trace);
      const drawRing=enter(path,[{strokeDashoffset:1,opacity:.1},{strokeDashoffset:0,opacity:.8,offset:.7},{strokeDashoffset:0,opacity:0}],430,25+j*40);
      if(drawRing)drawRing.onfinish=drawRing.oncancel=()=>trace.remove();
      enter(ring,[{scale:.52,opacity:0,rotate:"-14deg"},{scale:1,opacity:1,rotate:"0deg"}],370,35+j*45);
      buttons.forEach((button,i)=>{
        const offset=new DOMMatrix(button.style.transform);
        const start="translate("+(-offset.e*.48)+"px,"+(-offset.f*.48)+"px) scale(.5)";
        enter(button.firstElementChild,[
          {transform:start,opacity:0},
          {transform:"scale("+(1+.04*motion.bounce)+")",opacity:1,offset:.8},
          {transform:"none",opacity:1}
        ],310,50+j*40+i*14);
      });
    });
  }
  document.addEventListener("astra:explore", () =>
    orbit(
      [
        "rank",
        "saved",
        "locate",
        "route",
        "ships",
        "fleet",
        "orders",
        "settings",
        "wallet",
        "plans",
        "market",
        "hangar",
      ],
      dock.querySelector('[data-entry="explore"]') ?? brand,
    ),
  );
  let minimized = "",
    hiddenOrders = false,
    account = owner();
  const minimizeOrders = button("−", () => {
    closePop();
    hiddenOrders = true;
    render();
  });
  minimizeOrders.id = "minimize-orders";
  node("orders-tab-current").parentElement!.append(minimizeOrders);
  document.addEventListener("astra:minimize", (e) => {
    minimized = (e as CustomEvent<string>).detail;
    render();
  });
  const resume=button("",()=>{if(minimized) navigateFromIsland(() => launch(minimized))});
  resume.id="island-resume";
  resume.innerHTML='<img src="/atlas/astral-ops.svg" alt="">';
  bar.insertBefore(resume,orders);
  const watch = new MutationObserver(() => {
    if (node("ops14")?.hasAttribute("open") && minimized) {
      minimized = "";
      render();
    }
    if (!node("orders-pop").hidden && hiddenOrders) {
      hiddenOrders = false;
      render();
    }
  });
  watch.observe(node("orders-pop"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  queueMicrotask(() => {
    const panel = node("ops14");
    if (panel)
      watch.observe(panel, { attributes: true, attributeFilter: ["open"] });
  });
  function render() {
    if (account !== owner()) {
      returnEntry = "";
      minimized = "";
      hiddenOrders = false;
      account = owner();
    }
    resume.hidden=!minimized;
    resume.title=label("恢复航务中心","Restore operations");
    resume.ariaLabel=resume.title;
    minimizeOrders.title = label("收纳订单", "Minimize orders");
    minimizeOrders.setAttribute("aria-label", minimizeOrders.title);
    closeMenu();
    dock.replaceChildren();
    const lens=document.createElement("i");
    lens.className="dock-lens";lens.ariaHidden="true";dock.append(lens);
    const actions = homeActions(),
      lookup = (id: string) => actions.find((a) => a.id === id);
    let pins = layout()
      .map((p) =>
        p
          .split("+")
          .filter((id) => lookup(id))
          .join("+"),
      )
      .filter(Boolean);
    if (!pins.length)
      pins = ["map", "route", "ships", "port", "ops", "explore", "me"];
    let source = -1;
    const waves = pins.map((key, index) => {
      const ids = key.split("+"),
        multi = ids.length > 1;
      const a = multi
        ? {
            ...lookup(ids[0])!,
            id: key,
            zh: "文件夹",
            en: "Folder",
            icon: "Folder",
          }
        : lookup(key)!;
      const b = tile(a),
        face = b.firstElementChild as HTMLElement;
      let held = false;
      b.setAttribute("aria-controls", menu.id);
      b.setAttribute("aria-expanded", "false");
      const menuAt = () => {
        closeMenu();
        if (!b.isConnected || dock.hidden) return;
        menuAnchor = b;
        b.setAttribute("aria-expanded", "true");
        const add = (name: string, fn: () => void) =>
          menu.append(
            button(name, () => {
              closeMenu();
              fn();
            }),
          );
        for (const id of multi ? ids : (groups[key] ?? [key])) {
          const item =
            id === "restore"
              ? homeActions().find((a) => a.id === id)
              : lookup(id);
          if (!item) continue;
          const line = document.createElement("div");
          const go = button(
            id === "projection"
              ? node("projection").textContent!
              : label(item.zh, item.en),
            () => launch(id),
          );
          line.append(go);
          if (
            !pins.flatMap((k) => k.split("+")).includes(id) &&
            pins.length < 10 &&
            id !== "resetDock" &&
            id !== "lab" &&
            id !== "restore"
          ) {
            const pin = button("＋", () => saveLayout([...pins, id]));
            pin.title = label("固定至 Dock", "Pin to Dock");
            line.append(pin);
          }
          menu.append(line);
        }
        if (multi && pins.length + ids.length <= 11)
          add(label("解散文件夹", "Ungroup"), () =>
            saveLayout(pins.flatMap((k) => (k === key ? ids : [k]))),
          );
        if (pins.length > 1)
          add(label("从 Dock 移除", "Remove from Dock"), () =>
            saveLayout(pins.filter((k) => k !== key)),
          );
        add(label("恢复默认布局", "Reset Dock"), () => launch("resetDock"));
        menu.hidden = false;
        const box = b.getBoundingClientRect();
        menu.style.left =
          Math.max(
            6,
            Math.min(
              innerWidth - menu.offsetWidth - 6,
              box.left + box.width / 2 - menu.offsetWidth / 2,
            ),
          ) - dock.getBoundingClientRect().left + "px";
        menu.style.bottom = dock.offsetHeight + 14 + "px";
      };
      b.oncontextmenu = (e) => {
        e.preventDefault();
        clearTimeout(hold);
        menuAt();
      };
      b.onpointerdown = (e) => {
        clearTimeout(hold);
        held = false;
        if (!e.button)
          hold = window.setTimeout(() => {
            held = true;
            menuAt();
          }, 540);
      };
      b.onpointerup =
        b.onpointercancel =
        b.onpointerleave =
          () => clearTimeout(hold);
      b.onkeydown = (e) => {
        if (e.key === "ArrowUp" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          menuAt();
          menu.querySelector("button")?.focus();
        }
      };
      b.onclick = (e) => {
        if (held && e.detail) return;
        if (!motion.reduce && !motion.quick)
          face
            .querySelector("img")!
            .animate(
              [
                { rotate: "0deg" },
                { rotate: "0deg", scale: .93 },
                { rotate: "0deg" },
              ],
              240/motion.speed,
            );
        if (multi) orbit(ids, b);
        else launch(key);
      };
      b.draggable = true;
      b.ondragstart = (e) => {
        clearTimeout(hold);
        source = index;
        e.dataTransfer?.setData("text/plain", key);
      };
      b.ondragend = () => {
        source = -1;
        dock
          .querySelectorAll(".merge")
          .forEach((el) => el.classList.remove("merge"));
      };
      const merge = (e: DragEvent) => {
        const box = b.getBoundingClientRect();
        return (
          Math.abs(e.clientX - box.left - box.width / 2) < box.width * 0.22
        );
      };
      b.ondragover = (e) => {
        if (source < 0 || source === index) return;
        e.preventDefault();
        b.classList.toggle("merge", merge(e));
      };
      b.ondragleave = () => b.classList.remove("merge");
      b.ondrop = (e) => {
        e.preventDefault();
        if (source < 0 || source === index) return;
        const next = [...pins];
        if (merge(e)) {
          next[index] += "+" + next[source];
          next.splice(source, 1);
        } else next.splice(index, 0, ...next.splice(source, 1));
        saveLayout(next);
      };
      dock.append(b);
      const grow = spring(
          1,
          (z) => (face.style.transform = "scale(" + z + ")"),
        ),
        shift = spring(0, (x) => (face.style.translate = x + "px"));
      return (x?: number) => {
        const box = b.getBoundingClientRect(),
          d =
            x == null || motion.reduce || !box.width
              ? 10
              : (box.left + box.width / 2 - x) / box.width;
        const strength=elastic();
        grow(1 + strength*.16 * Math.exp(-d * d * 0.96));
        shift(strength*Math.min(6, box.width * 0.09) * d * Math.exp(-d * d * 0.42));
      };
    });
    for (const id of [minimized, hiddenOrders ? "orders" : ""]) {
      const action = lookup(id);
      if (!action) continue;
      const b = tile(action);
      b.classList.add("ag-running");
      b.title = label("恢复 · ", "Resume · ") + b.title;
      const preview = document.createElement("aside");
      preview.className = "ag-preview";
      b.onpointerenter = () => {
        const count = node("orders-badge").textContent;
        preview.textContent =
          b.title +
          " · " +
          (id === "orders"
            ? (count || "0") + label(" 项任务", " tasks")
            : position());
      };
      b.append(preview);
      b.onclick = () => launch(id);
      dock.append(b);
    }
    update();
    let dragging:{id:number;x:number;y:number;anchor:HTMLButtonElement;slide:boolean}|null=null;
    let center=0,stretch=0,press=0,visible=0;
    const paint=()=>{
      lens.style.opacity=String(Math.min(1,Math.max(0,visible)));
      lens.style.transform="translateX(calc("+center+"px - 50%)) scale("+(1+stretch-press*.06)+","+(1-press*.12)+")";
    };
    const track=spring(0,(x,v)=>{center=x;stretch=Math.min(.19,Math.abs(v)/4200)*elastic();paint()});
    const amount=spring(0,x=>{press=x*elastic();paint()});
    const fade=spring(0,x=>{visible=x;paint()});
    const over=(x:number,y:number)=>{
      const target=document.elementFromPoint(x,y)?.closest<HTMLButtonElement>(".ag-slot");
      return target?.parentElement===dock?target:null;
    };
    const point=(e:PointerEvent)=>{
      const b=over(e.clientX,e.clientY);
      waves.forEach(w=>w(b?e.clientX:undefined));
      if(!b){fade(0,0,!elastic());return}
      const box=b.getBoundingClientRect(),mid=box.x+box.width/2;
      const target=mid-dock.getBoundingClientRect().left+(e.clientX-mid)*.14*elastic();
      lens.style.width=box.width+"px";
      track(target,0,!elastic());fade(1,0,!elastic());
    };
    dock.onpointerdown=e=>{
      const anchor=over(e.clientX,e.clientY);
      if(!anchor||!e.isPrimary||e.button!==0||e.shiftKey)return;
      dragging={id:e.pointerId,x:e.clientX,y:e.clientY,anchor,slide:false};
      point(e);amount(1,0,!elastic());
    };
    dock.onpointermove=e=>{
      if(dragging&&dragging.id===e.pointerId&&!dragging.slide){
        const dx=Math.abs(e.clientX-dragging.x),dy=Math.abs(e.clientY-dragging.y);
        if(dx>3&&dx>dy){
          clearTimeout(hold);dragging.slide=true;
          dragging.anchor.draggable=false;dock.setPointerCapture(e.pointerId);
        }
      }
      if(source<0)point(e);
    };
    const release=()=>{
      if(dragging)dragging.anchor.draggable=true;
      dragging=null;amount(0,0,!elastic());fade(0,0,!elastic());waves.forEach(w=>w());
    };
    dock.onpointerleave=()=>{if(!dragging?.slide)release()};
    dock.onpointercancel=dock.onlostpointercapture=release;
    dock.ondragstart=release;
    dock.onpointerup=e=>{
      const select=dragging?.slide&&dragging.id===e.pointerId&&menu.hidden;
      release();
      if(select)over(e.clientX,e.clientY)?.click();
    };
    dock.ondragover=e=>{
      const b=over(e.clientX,e.clientY);
      if(b){lens.style.width=b.offsetWidth+"px";track(b.offsetLeft+b.offsetWidth/2,0,!elastic());fade(1,0,!elastic())}
    };
    dock.ondragend=release;
  }
  dock.onkeydown = (event) => {
    const buttons = Array.from(dock.querySelectorAll("button"));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const next = event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1
      : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : undefined;
    if (next === undefined) return;
    event.preventDefault();
    closeMenu();
    buttons[(next + buttons.length) % buttons.length].focus({ preventScroll:true });
  };
  menu.addEventListener("focusout", event => {
    if (event.relatedTarget instanceof Node && !menu.contains(event.relatedTarget)) closeMenu();
  });
  menu.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const items=Array.from(menu.querySelectorAll("button"));
    const index=items.indexOf(e.target as HTMLButtonElement);
    if (index<0) return;
    const next=e.key==="ArrowUp"?index-1:e.key==="ArrowDown"?index+1:
      e.key==="Home"?0:e.key==="End"?items.length-1:undefined;
    if (next===undefined) return;
    e.preventDefault();
    items[(next+items.length)%items.length].focus();
  };
  window.addEventListener("blur", () => closeMenu());
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!menu.contains(e.target as Node)) closeMenu();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !menu.hidden && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        closeMenu(true);
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  document.addEventListener("astra:dock", render);
  document.addEventListener("astra:home-data", update);
  document.addEventListener("astra:page", () => {
    closeOrbit?.();
    closeMenu();
    if (home.classList.contains("on") || account !== owner()) render();
    else update();
    if (home.classList.contains("on")) {
      if (returnEntry) {
        const button = Array.from(dock.querySelectorAll("button")).find(b => b.dataset.entry === returnEntry);
        button?.focus({ preventScroll: true });
        returnEntry = "";
      }
      void refreshHome();
    }
  });
  document.addEventListener("astra:orders", refreshHome);
  window.addEventListener("focus", refreshHome);
  document.addEventListener("visibilitychange", update);
  onLangChange(render);
  render();
  void refreshHome();
  return syncDock;
}
