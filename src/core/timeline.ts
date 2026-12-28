import type { State } from "./operations.ts";
import type { VoyageOrder } from "./orders.ts";
import { ports } from "./ports.ts";

type Visit = { at: number; route: string[] };
const docks = new Set(["home", ...ports.map(p => p.id)]);

export function timeline(account: string, state: Pick<State,"owner"|"log"> | undefined, history: VoyageOrder[]) {
  const events: Visit[] = [];
  const log = state?.owner === account ? state.log : [];
  // Historical receipts predate the structured mode field. Only trust a matching booking.
  const bookings = new Map<number,string>();
  for (const e of log) {
    if (e.action !== "book") continue;
    const match = /^#(\d+) (seat|ride|charter|rent|pilot|fold|gate|remote) /.exec(e.note);
    if (match) bookings.set(Number(match[1]), match[2]);
  }
  for (const { action, voyage, at } of log) {
    if (action !== "finish" || !voyage || voyage.route.length < 2) continue;
    const mode = voyage.mode ?? bookings.get(voyage.id);
    if (mode && mode !== "remote") events.push({ at, route: voyage.route });
  }
  for (const order of history) {
    if (order.owner !== account || order.mode !== "official" || order.status !== "arrived") continue;
    events.push({ at: order.updatedAt, route: [order.fromId, ...order.waypoints ?? [], order.subId || order.toId] });
  }
  const arrivals = new Map<string,Visit[]>(), departures = new Map<string,Visit[]>();
  function add(groups: Map<string,Visit[]>, id: string, event: Visit) {
    const rows = groups.get(id);
    if (rows) rows.push(event);
    else groups.set(id,[event]);
  }
  for (const event of events.sort((a,b)=> b.at-a.at)) {
    const route = event.route;
    add(arrivals, route[route.length-1], event);
    if (docks.has(route[0])) add(departures,route[0],event);
  }
  return { arrivals, departures, total: events.length };
}
