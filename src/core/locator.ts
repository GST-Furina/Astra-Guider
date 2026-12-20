import {
  legEnds,
  elapsed,
  type State,
  type Trip,
} from "./operations.ts";
import { findTarget } from "../data/systems.ts";

export const hostStar = (id: string) =>
  id === "home" ? "sun" : (findTarget(id)?.starId ?? id);
export function subject(s: State, index: number) {
  const person = index === -1;
  const trip = s.jobs.find((j) =>
    person ? j.mode !== "remote" && j.boarded : j.ship === index,
  );
  const dock = person ? s.loc : s.fleet[index]?.dock;
  if (!dock) throw Error("Unknown vessel");
  return { dock, trip };
}
// Allocate the same total playback interval across stops in proportion to leg time.
// This is a visual interpolation; it never commits arrival or changes inventory.
export function frame(j: Trip, now: number) {
  const route = [j.from, ...j.stops, j.to];
  const ends = legEnds(j);
  const ms = elapsed(j, now);
  const leg = Math.max(0, ends.findIndex(end => ms <= end));
  const start = leg ? ends[leg - 1] : 0;
  const progress = (ms - start) / (ends[leg] - start);
  return { from: route[leg], to: route[leg + 1], leg, progress, ratio: ms / j.ms };
}
