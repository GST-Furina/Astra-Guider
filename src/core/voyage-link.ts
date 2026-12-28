import { buildSystemFlight, frameOf, initialState } from "./flight.ts";
import { findTarget } from "../data/systems.ts";
import { locations, type Command, type State } from "./operations.ts";
import { validTrip } from "./itinerary.ts";
import type { VoyageOrder } from "./orders.ts";
import type { NavigationState } from "./navigation.ts";

export function solarLeg(from: string, to: string, seed: number, elapsed = 0) {
  const radius = (id: string) => findTarget(id === "home" ? "jupiter" : id)?.orbitAu ?? 0;
  const state = initialState(buildSystemFlight(Math.abs(radius(from) - radius(to)), seed, { from, to }));
  state.t = Math.min(elapsed, state.flight.duration);
  return state;
}

export function officialTrip(order: VoyageOrder | null, account: string, dock: string) {
  if (!order || order.owner !== account || order.mode !== "official" ||
      order.planKind !== "solar" || order.status !== "flying" || order.fromId !== dock)
    return null;
  const path = [order.fromId, ...(order.waypoints ?? []), order.toId];
  if (!validTrip(path)) return null;
  const leg = order.legIndex ?? 0;
  if (!Number.isInteger(leg) || leg < 0 || leg >= path.length - 1) return null;
  const from = path[leg], to = path[leg + 1];
  const f = frameOf(solarLeg(from, to, order.createdAt + leg, order.elapsed));
  return { from, to, leg, legs: path.length - 1, progress: f.pathT, ratio: f.overall };
}

// Consume a confirmed arrival only once, even after the person travels elsewhere.
// Existing divergent saves stay separate. A legacy hull never becomes a private vessel.
export function reconcileArrival(s: State, nav: NavigationState): State {
  const a = nav.officialArrival;
  if (!a || a.owner !== s.owner || a.id === s.legacyArrival || !locations.includes(nav.dock)) return s;
  const onboard = s.loc === a.from && !s.jobs.some(j => j.mode !== "remote");
  return { ...s, loc: onboard ? nav.dock : s.loc, legacyArrival: a.id, rev: s.rev + 1 };
}

export function checkDeparture(s: State, dock: string) {
  if (s.jobs.some(j => j.mode !== "remote"))
    throw Error("本人已有航程或接驾订单 / Personal trip or pickup active");
  if (s.loc !== dock)
    throw Error("请先到旧版星舰停靠点会合 / Meet the legacy ship first");
}

export function checkCommand(c: Command, active: boolean) {
  if (active && ((c.op === "book" && c.mode !== "remote") || ["meet","issue","returnExcess","buyPart","installPart","stripPart","sellPart","listPart","purchasePart","repairPart","collectParts","listShip","buyShip","demoSale"].includes(c.op) || c.op === "board"))
    throw Error("请先完成旧版正式航程 / Finish the legacy voyage first");
}
