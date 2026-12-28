import { checkClock } from "./flight-rules";
import { newLab, runLab, type Lab } from "./lab";
import type { PartOffer } from "./equipment";
import { makeOffer, ensureAssetIds, valuation, type Offer } from "./market";
import { transferPart, transferShip, cr, execute, fresh, ranks, recoverPlayback, phase, type Command, type State } from "./operations";
import { ledger, owner, veteranService } from "./captain";
import { loadAccount } from "./account";
import { loadNavigation } from "./navigation";
import { readStored, writeStored } from "./store";

import { loadBook, recoverArrival } from "./orders";
import { checkCommand, checkDeparture, officialTrip, reconcileArrival } from "./voyage-link";

// Synchronous liveness marker on exit, never a balance or position write.
// A crashed window can lose progress since the last heartbeat, but does not
// turn a non-offline trip into an offline one.
const session = crypto.randomUUID();
// Guest training and the lab both name the pilot "guest", but run independent clocks.
function heartbeat(lab=false) {
  const key=(owner:string)=>lab?"lab-playback:v1":"playback:"+owner;
  let pulse=0, running:State|undefined, offset=0;
  function stop() {
    clearInterval(pulse);
    pulse=0;
    running=undefined;
  }
  function beat() {
    if(!running) return;
    const now=Date.now()+offset;
    writeStored(key(running.owner),session+"|"+now);
    if(owner()!==running.owner || !running.jobs.some(j=>!j.offline && !j.paused &&
      j.session===session && ["running","pickup"].includes(phase(j,now)))) stop();
  }
  window.addEventListener("pagehide",beat);
  document.addEventListener("visibilitychange",beat);
  function watch(s:State,delta=0) {
    if(running && running.owner!==s.owner) beat();
    stop();
    offset=delta;
    if(s.jobs.some(j=>!j.offline && j.session===session && !j.paused && (j.boarded || !!j.dispatch))) {
      running=s;
      pulse=window.setInterval(beat,1000);
      beat();
    }
  }
  function restored(s:State,delta=0) {
    const [id,stamp]=(readStored(key(s.owner))??"").split("|");
    return recoverPlayback(s,session,id,Number(stamp),Date.now()+delta);
  }
  return {watch,restored};
}
const {watch,restored}=heartbeat(), labPlayback=heartbeat(true);
function markPlayback(s:State) {
  for(const j of s.jobs)
    if(!j.offline && !j.paused && (j.boarded || !!j.dispatch)) j.session=session;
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
    request.onerror = () => { db=undefined;reject(request.error); };
    request.onsuccess = () => {
      request.result.onversionchange=()=>{request.result.close();db=undefined;};
      resolve(request.result);
    };
  }));
}
// Both booking paths use the same IndexedDB writer queue. Publish the legacy
// order synchronously inside the lock so a concurrent booking sees it.
export function departOfficial(account: string, dock: string, publish: () => void) {
  return writeAccount(undefined, undefined, { account, dock, publish });
}
interface Posting { seller:string; offer:Offer }
const prefix=(account:string)=>account==="guest"?"practice:":"offer:";
export async function browseShips(account:string):Promise<Offer[]> {
  const db=await open(), tag=prefix(account);
  return new Promise((resolve,reject)=>{
    const req=db.transaction("accounts").objectStore("accounts").getAll(IDBKeyRange.bound(tag,tag+"~"));
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(account===owner() ? (req.result as Posting[])
      .filter(x=>x.seller!=="user:"+account && !x.offer.review).map(x=>x.offer) : []);
  });
}

export async function browseParts(account:string):Promise<PartOffer[]> {
  if (account==="guest") return [];
  const db=await open();
  return new Promise((resolve,reject)=>{
    const req=db.transaction("accounts").objectStore("accounts").getAll(IDBKeyRange.bound("part:","part:~"));
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(account===owner() ? (req.result as {seller:string;offer:PartOffer}[])
      .filter(x=>x.seller!=="user:"+account).map(x=>x.offer) : []);
  });
}

const clockStart=performance.now();
export function transact(previous?: State, command?: Command) {
  if(previous&&command){
    const now=Date.now();
    try{checkClock(previous.clock,now,performance.now()-clockStart)}
    catch(e){
      if(now<previous.clock||!window.confirm("请先核对系统时间，继续将按此时间结算。 / Verify system time before settling.\n"+new Date(now).toLocaleString())) throw e;
      checkClock(previous.clock,now,0,true);
    }
  }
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
      if(account!==owner()) return reject(Error("账户已切换 / Account changed"));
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
        const old = stored && ensureAssetIds(reconcileArrival(restored(stored), nav));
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
          const now=Date.now(), wallet=ledger(), profile=loadAccount();
          const data=Object.fromEntries(["schema","ship","pins","pins:schematic","unit","shipSize","lang","idle-map",
            "appearance","theme","currency","home-dock:"+account,"navigation:"+account,"demo-wallet:"+account]
            .map(k=>["astra:"+k,localStorage.getItem("astra:"+k)]));
          const book=loadBook();
          // Keep unassigned orders intact in the shared store, outside the account snapshot.
          const orders={current:book.current?.owner===account?book.current:null,
            history:book.history.filter(o=>o.owner===account)};
          const backup = {...data,"astra:orders":JSON.stringify(orders),"astra:account":JSON.stringify(profile),
            version:1,owner:account,createdAt:now};
          const backups=tx.objectStore("legacy");
          const saved=backups.getKey(key);
          saved.onsuccess=()=>{if(saved.result===undefined) backups.add(backup,key)};
          const rank =
            account === "guest"
              ? -1
              : ranks.indexOf(wallet.card?.grade || "");
          next = fresh(
            account,
            now,
            rank,
            nav.dock,
          );
          if (profile.verified && account!=="guest") next.veteranYears=veteranService(wallet.entries,now);
          if (nav.officialArrival?.owner === account) next.legacyArrival = nav.officialArrival.id;
          table.add(next, key);
        } else if (command && previous) {
          const equipment=command.op==="purchasePart";
          const tag=equipment?"part:":prefix(account);
          if (equipment && account==="guest") throw Error("需要正式账户 / Account required");
          if (equipment || command.op==="buyShip" || command.op==="demoSale") {
            const demo=command.op==="demoSale",id=command.tradeId;
            if (!command.confirm || !id || (demo && account!=="guest")) throw Error("Invalid trade");
            const posting=table.get(tag+id);
            posting.onsuccess=()=>{
              try {
                const row=posting.result as Posting|undefined;
                const otherKey=demo || account==="guest"?"demo:dealer":row?.seller;
                if (!otherKey || otherKey===key || (!demo && (!row || row.offer.id!==id || row.seller!==otherKey)))
                  throw Error("挂牌已失效 / Listing expired");
                const otherRead=table.get(otherKey);
                otherRead.onsuccess=()=>{
                  try {
                    if (account!==owner()) throw Error("账户已切换 / Account changed");
                    const now=Date.now();
                    let other=otherRead.result as State|undefined;
                    if (!other && demo) {
                      other=fresh("demo:dealer",now,8);
                      other.balance=cr(5000);
                    }
                    if (!other || (account==="guest" ? other.owner!=="demo:dealer" : "user:"+other.owner!==otherKey))
                      throw Error("卖方已变更 / Seller changed");
                    other=ensureAssetIds(other);
                    if (demo && !old.fleet.some(v=>v.offer?.id===id && v.offer.ask<=v.offer.estimate))
                      throw Error("练习买家仅接受参考价以内的报价 / Practice buyer pays up to estimate");
                    const {from,to}=(equipment?transferPart:transferShip)(demo?old:other,demo?other:old,id,command.n??0,now);
                    next=demo?from:to;
                    if (demo) {
                      const v=to.fleet[to.fleet.length-1];
                      const offer=makeOffer(to,v,Math.ceil(valuation(v).estimate*11/10));
                      v.offer=offer;
                      table.add({seller:otherKey,offer},tag+offer.id);
                    } else table.delete(tag+id);
                    const backup=tx.objectStore("previous");
                    backup.put(old,key);
                    backup.put(other,otherKey);
                    table.put(next,key);
                    table.put(demo?to:from,otherKey);
                  } catch(e) {error=e;tx.abort();}
                };
              } catch(e) {error=e;tx.abort();}
            };
            return;
          }
          next = execute(old, command, Date.now());
          if (command.op==="listPart") {
            const offer=next.depot!.find(m=>m.id===command.tradeId)!.listing!;
            table.add({seller:key,offer},"part:"+offer.id);
          }
          if (command.op==="withdrawPart") table.delete("part:"+command.to);
          if (account!=="guest" && command.op==="listShip") {
            const offer=next.fleet[command.i??0].offer!;
            if (!offer.review) table.add({seller:key,offer},tag+offer.id);
          }
          if (account!=="guest" && command.op==="unlistShip") table.delete(tag+command.tradeId);
          markPlayback(next);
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

// The simulation has one atomic record, including its market and clock.
// Only its isolated heartbeat may be shared across lab sessions.
export async function labTransaction(rev?:number, command?:Command):Promise<Lab> {
  const base=await open();
  return new Promise((resolve,reject)=>{
    const tx=base.transaction("accounts","readwrite");
    const store=tx.objectStore("accounts"), read=store.get("lab:v1");
    let next:Lab, error:unknown;
    tx.oncomplete=()=>{
      if(owner()!=="guest") return reject(Error("账户已切换 / Account changed"));
      labPlayback.watch(next.pilot,next.offset);
      resolve(next);
    };
    tx.onabort=()=>reject(error??tx.error);
    read.onsuccess=()=>{
      try {
        if(owner()!=="guest") throw Error("仅限游客 / Guests only");
        const now=Date.now(), old:Lab=read.result??newLab(now);
        if(old.pilot.owner!=="guest" || old.dealer.owner!=="lab:dealer") throw Error("Invalid lab");
        const pilot=ensureAssetIds(labPlayback.restored(old.pilot,old.offset));
        const dealer=ensureAssetIds(old.dealer);
        const recovered=pilot!==old.pilot || dealer!==old.dealer;
        old.pilot=pilot;
        old.dealer=dealer;
        if(command && (!read.result || old.pilot.rev!==rev)) throw Error("测试档已变化，请重开 / Reopen lab");
        next=command?runLab(old,command,now):old;
        if(command) markPlayback(next.pilot);
        if(command || !read.result || recovered) store.put(next,"lab:v1");
      } catch(e) { error=e;tx.abort(); }
    };
  });
}
