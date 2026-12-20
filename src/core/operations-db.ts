import { execute, fresh, ranks, recoverPlayback, phase, type Command, type State } from "./operations";
import { ledger, owner } from "./captain";
import { loadNavigation } from "./navigation";
import { readStored, writeStored } from "./store";

import { loadBook, recoverArrival } from "./orders";
import { checkCommand, checkDeparture, officialTrip, reconcileArrival } from "./voyage-link";

// Synchronous liveness marker on exit, never a balance or position write.
// A crashed window can lose progress since the last heartbeat, but does not
// turn a non-offline trip into an offline one.
const session = crypto.randomUUID();
const heartbeatKey = (account: string) => "playback:" + account;
let pulse = 0;
let running: State | undefined;
function beat() {
  if (!running) return;
  const now = Date.now();
  writeStored(heartbeatKey(running.owner), session + "|" + now);
  if (!running.jobs.some(j => !j.offline && phase(j, now) === "running")) {
    clearInterval(pulse);
    pulse = 0;
    running = undefined;
  }
}
window.addEventListener("pagehide", beat);
document.addEventListener("visibilitychange", beat);

function watch(s: State) {
  if (running && running.owner !== s.owner) beat();
  clearInterval(pulse);
  running = s;
  if (s.jobs.some(j => !j.offline && j.session === session && !j.paused && j.boarded)) {
    pulse = window.setInterval(beat, 1000);
    beat();
  } else running = undefined;
}
function restored(s: State) {
  const [id, stamp] = (readStored(heartbeatKey(s.owner)) ?? "").split("|");
  return recoverPlayback(s, session, id, Number(stamp), Date.now());
}

export function currentOfficial(account: string) {
  return officialTrip(loadBook().current, account, loadNavigation(account).dock);
}

let db: Promise<IDBDatabase> | undefined;
function open() {
  return (db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("astra-flight-14", 1);
    request.onupgradeneeded = () => {
      for (const t of ["accounts", "legacy", "previous"])
        request.result.createObjectStore(t);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  }));
}
// Both booking paths use the same IndexedDB writer queue. Publish the legacy
// order synchronously inside the lock so a concurrent booking sees it.
export function departOfficial(account: string, dock: string, publish: () => void) {
  return writeAccount(undefined, undefined, { account, dock, publish });
}
export function transact(previous?: State, command?: Command) {
  return writeAccount(previous, command);
}
async function writeAccount(
  previous?: State,
  command?: Command,
  departure?: { account: string; dock: string; publish: () => void },
): Promise<State> {
  const account = owner(),
    key = account === "guest" ? "training" : "user:" + account;
  const base = await open();
  return new Promise((resolve, reject) => {
    const tx = base.transaction(
      ["accounts", "legacy", "previous"],
      "readwrite",
    );
    const table = tx.objectStore("accounts"),
      read = table.get(key);
    let next: State, error: unknown;
    tx.oncomplete = () => {
      watch(next);
      resolve(next);
    };
    tx.onabort = () => reject(error || tx.error || Error("Transaction failed"));
    read.onsuccess = () => {
      try {
        if (account !== owner() || readStored("schema") !== "1")
          throw Error("请重新打开 / Reopen");
        if (!recoverArrival()) throw Error("停靠同步失败 / Dock sync failed");
        const stored = read.result as State | undefined;
        if (stored && stored.owner !== account) throw Error("账户不符 / Account mismatch");
        const current = loadBook().current;
        const nav = loadNavigation(account);
        const old = stored && reconcileArrival(restored(stored), nav);
        if (departure) {
          if (departure.account !== account || departure.dock !== nav.dock || current)
            throw Error("航程已变更，请重开 / Reopen voyage");
          if (old) checkDeparture(old, nav.dock);
          if (old && old !== stored) table.put(old, key);
          next = old ?? fresh(account, Date.now(), -1, nav.dock);
          departure.publish();
          return;
        }
        if (command) checkCommand(command, !!officialTrip(current, account, nav.dock));
        if (
          previous &&
          (previous.owner !== account || !old || previous.rev !== old.rev)
        )
          throw Error("数据已变更，请重新打开 / Reopen to refresh");
        if (!old) {
          const backup = Object.fromEntries(
            [
              "astra:schema",
              "astra:ship",
              "astra:orders",
              "astra:navigation:" + account,
              "astra:demo-wallet:" + account,
            ].map((k) => [k, localStorage.getItem(k)]),
          );
          tx.objectStore("legacy").add(backup, key);
          const rank =
            account === "guest"
              ? -1
              : ranks.indexOf(ledger().card?.grade || "");
          next = fresh(
            account,
            Date.now(),
            rank,
            nav.dock,
          );
          if (nav.officialArrival?.owner === account) next.legacyArrival = nav.officialArrival.id;
          table.add(next, key);
        } else if (command && previous) {
          next = execute(old, command, Date.now());
          for (const j of next.jobs) {
            if (!j.offline && !j.paused && j.boarded) j.session = session;
          }
          tx.objectStore("previous").put(old, key);
          table.put(next, key);
        } else {
          next = old;
          if (next !== stored) table.put(next, key);
        }
      } catch (e) {
        error = e;
        tx.abort();
      }
    };
  });
}
export async function peekOperations(): Promise<State | undefined> {
  const account = owner(),
    db = await open();
  return new Promise((resolve, reject) => {
    const req = db
      .transaction("accounts", "readonly")
      .objectStore("accounts")
      .get(account === "guest" ? "training" : "user:" + account);
    req.onsuccess = () => resolve(account === owner() && req.result?.owner === account ? restored(req.result) : undefined);
    req.onerror = () => reject(req.error);
  });
}
