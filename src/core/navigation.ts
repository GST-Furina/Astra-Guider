import { STARS } from "../data/catalog.ts";
import { findTarget } from "../data/systems.ts";
import { loadAccount } from "./account.ts";
import type { VoyageOrder } from "./orders.ts";
import { CURRENT_SCHEMA_VERSION, readStored, SCHEMA_KEY, writeStored } from "./store.ts";

export const HOME = "home";
export interface NavigationState {
  readonly home: typeof HOME;
  dock: string;
  simulatedDock: string | null;
  lastView: { x: number; y: number; zoom: number; schematic?: boolean } | null;
}

const initial = (): NavigationState => ({ home: HOME, dock: HOME, simulatedDock: null, lastView: null });
const key = () => "navigation:" + (loadAccount().accountNo || "guest");
const supported = () => readStored(SCHEMA_KEY) === String(CURRENT_SCHEMA_VERSION);

function known(id: unknown): id is string {
  return typeof id === "string" && (id === HOME || STARS.some(s => s.id === id) || !!findTarget(id));
}

export function loadNavigation(): NavigationState {
  const state = initial();
  const raw = readStored(key());
  if (!raw) return state;
  try {
    const saved = JSON.parse(raw);
    if (known(saved?.dock)) state.dock = saved.dock;
    if (known(saved?.simulatedDock)) state.simulatedDock = saved.simulatedDock;
    const view = saved?.lastView;
    if (view && [view.x, view.y, view.zoom].every(Number.isFinite) && view.zoom > 0) {
      state.lastView = { x: view.x, y: view.y, zoom: view.zoom, ...(view.schematic === true ? { schematic: true } : {}) };
    }
  } catch {
    // Preserve unreadable storage. Never infer a dock from an old order.
  }
  return state;
}

export function initializeNavigation(): void {
  if (supported() && readStored(key()) === null) writeStored(key(), JSON.stringify(initial()));
}

export function recordArrival(order: VoyageOrder): void {
  if (!supported() || order.status !== "arrived" || !order.mode) return;
  const destination = order.subId || order.toId;
  if (!known(destination)) return;
  const state = loadNavigation();
  if (order.mode === "simulation") state.simulatedDock = destination;
  else if (order.mode === "official") state.dock = destination;
  else return;
  writeStored(key(), JSON.stringify(state));
}

export function rememberView(view: NonNullable<NavigationState["lastView"]>): void {
  if (!supported()) return;
  writeStored(key(), JSON.stringify({ ...loadNavigation(), lastView: view }));
}
