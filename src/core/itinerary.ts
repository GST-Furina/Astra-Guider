import type { AccountState } from "./account.ts";
import type { VoyageOrder } from "./orders.ts";
import { findTarget } from "../data/systems.ts";

export const solar = (id: string) => id === "home" || id === "sun" || findTarget(id)?.starId === "sun";
export const commander = (a: AccountState) => !!(a.verified && a.role === "captain" && a.command && a.accountNo);
export function validTrip(path: string[]) {
  return path.length >= 2 && path.every((id,i) => solar(id) && id !== path[i-1]);
}

// Both channels keep the active leg intact. The local demo has no server approval.
export function requestChange(o: VoyageOrder, target: string, a: AccountState) {
  if (o.mode !== "official" || o.status !== "flying" || o.owner !== (a.accountNo || "guest")
      || o.planKind !== "solar" || o.redirect || target === o.toId) return null;
  const stops = o.waypoints ?? [];
  const index = o.legIndex ?? 0;
  if (index > stops.length || !validTrip([o.fromId, ...stops, o.toId])) return null;
  const retained = index === stops.length ? [...stops, o.toId] : stops;
  if (retained.length > 12 || !validTrip([o.fromId, ...retained, target])) return null;
  return { order: { ...o, redirect: target }, channel: commander(a) ? "captain" : "demo" };
}

export function nextLeg(o: VoyageOrder): VoyageOrder | null {
  const stops = [...(o.waypoints ?? [])];
  const index = o.legIndex ?? 0;
  if (index === stops.length) {
    if (!o.redirect) return null;
    stops.push(o.toId);
  }
  const { redirect, ...rest } = o;
  return { ...rest, waypoints: stops, legIndex: index + 1, elapsed: 0, toId: redirect ?? o.toId };
}
