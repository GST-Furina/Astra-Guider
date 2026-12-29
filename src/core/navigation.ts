import { arrivalTime } from "./solar-course.ts";
import { STARS } from "../data/catalog.ts";
import { findTarget } from "../data/systems.ts";
import { loadAccount } from "./account.ts";
import type { VoyageOrder } from "./orders.ts";
import { CURRENT_SCHEMA_VERSION, readStored, SCHEMA_KEY, writeStored } from "./store.ts";

export const HOME = "home";
export interface NavigationState {
  readonly home: typeof HOME;
  dock: string;
  officialArrival?: { owner: string; id: string; from: string };
  simulatedDock: string | null;
  simTimeMs?: number;
  lastView: { x: number; y: number; zoom: number; angle?: number; tilt?: number; schematic?: boolean } | null;
}

const initial = (): NavigationState => ({ home: HOME, dock: HOME, simulatedDock: null, lastView: null });
const key = (owner = loadAccount().accountNo || "guest") => "navigation:" + owner;
const supported = () => readStored(SCHEMA_KEY) === String(CURRENT_SCHEMA_VERSION);

function known(id: unknown): id is string {
  return typeof id === "string" && (id === HOME || STARS.some(s => s.id === id) || !!findTarget(id));
}

export function loadNavigation(owner?: string): NavigationState {
  const state = initial();
  const raw = readStored(key(owner));
  if (!raw) return state;
  try {
    const saved = JSON.parse(raw);
    if (Number.isFinite(saved?.simTimeMs) && saved.simTimeMs>0 && saved.simTimeMs<Date.UTC(3000,0,1)) state.simTimeMs=saved.simTimeMs;
    if (known(saved?.dock)) state.dock = saved.dock;
    if (known(saved?.simulatedDock)) state.simulatedDock = saved.simulatedDock;
    const a = saved?.officialArrival;
    if (a && typeof a.owner === "string" && typeof a.id === "string" && a.id && known(a.from))
      state.officialArrival = { owner: a.owner, id: a.id, from: a.from };
    const view = saved?.lastView;
    if (view && [view.x, view.y, view.zoom].every(Number.isFinite) && view.zoom > 0) {
      state.lastView = { x: view.x, y: view.y, zoom: view.zoom,
        ...(Number.isFinite(view.angle) ? {angle: view.angle} : {}),
        ...(Number.isFinite(view.tilt) ? {tilt: Math.max(0, Math.min(Math.PI/3, view.tilt))} : {}),
        ...(view.schematic === true ? { schematic: true } : {}) };
    }
  } catch {
    // Preserve unreadable storage. Never infer a dock from an old order.
  }
  return state;
}

export function initializeNavigation(): void {
  if (supported() && readStored(key()) === null) writeStored(key(), JSON.stringify(initial()));
}

export function recordArrival(order: VoyageOrder): boolean {
  if (!supported() || order.status !== "arrived" || !order.mode) return false;
  const destination = order.subId || order.toId;
  if (!known(destination)) return false;
  const state = loadNavigation(order.owner);
  if (order.mode === "simulation") state.simulatedDock = destination;
  else if (order.mode === "official") {
    state.dock = destination;
    if (order.course && order.planKind==="solar") {
      state.simTimeMs = arrivalTime([order.fromId,...(order.waypoints??[]),order.toId],order.course);
    }
    delete state.officialArrival;
    if (order.owner && order.planKind === "solar" && !order.subId)
      state.officialArrival = { owner: order.owner, id: order.id, from: order.fromId };
  }
  else return false;
  const value = JSON.stringify(state);
  writeStored(key(order.owner), value);
  return readStored(key(order.owner)) === value;
}

export function rememberView(view: NonNullable<NavigationState["lastView"]>): void {
  if (!supported()) return;
  writeStored(key(), JSON.stringify({ ...loadNavigation(), lastView: view }));
}
