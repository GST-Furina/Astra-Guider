import { test } from "node:test";
import assert from "node:assert/strict";
import {newLab,runLab} from "../src/core/lab.ts";
import {cr,day} from "../src/core/operations.ts";
import {berthToken,berths} from "../src/core/hangar.ts";
const now=Date.UTC(2026,0,1);
test("lab rejects an account state and resets only its own revision",()=>{
  const a=newLab(now);
  const b=runLab(a,{op:"labFleet",n:2},now);
  const reset=runLab(b,{op:"labReset"},now);
  assert.equal(reset.pilot.rev,b.pilot.rev+1);
  assert.equal(reset.pilot.fleet.length,0);
  assert.equal(b.pilot.fleet.length,2);
  a.pilot.owner="account";
  assert.throws(()=>runLab(a,{op:"labReset"},now));
});
test("lab funds retain fractional CR and IUC independently",()=>{
  const a=runLab(newLab(now),{op:"labFunds",name:"7.350000000000001",to:"0.000000000000000001"},now);
  assert.equal(a.pilot.balance,cr(7.35)+1n);
  assert.equal(a.pilot.iuc,1n);
  for(const name of ["-2","1e8","0.0000000000000001","1000001",""])
    assert.throws(()=>runLab(a,{op:"labFunds",name,to:"0"},now));
});
test("lab rank and batch issue honor fleet limits atomically",()=>{
  const a=runLab(newLab(now),{op:"labRank",n:2},now);
  assert.throws(()=>runLab(a,{op:"labFleet",n:9},now));
  assert.equal(a.pilot.fleet.length,0);
  assert.throws(()=>runLab(a,{op:"labRank",n:9},now));
});
test("lab damage and energy respect parking locks",()=>{
  let a=runLab(newLab(now),{op:"labFleet",n:1},now);
  a=runLab(a,{op:"labShip",i:0,n:80,to:"drive"},now);
  a=runLab(a,{op:"labEnergy",i:0,n:25},now);
  assert.equal(a.pilot.fleet[0].health,20);
  assert.equal(a.pilot.fleet[0].power,3);
  a=runLab(a,{op:"parkBay",i:0,to:"H-1"},now);
  assert.throws(()=>runLab(a,{op:"labEnergy",i:0,n:100},now));
});
test("lab lease boundaries are forward only",()=>{
  let a=newLab(now);
  const to="station-tianshu";
  a=runLab(a,{op:"rentBay",to,n:7,confirm:true,berthQuote:berthToken(a.pilot,"rentBay",to,7)},now);
  const id=a.pilot.leases![0].id;
  for(const n of [-24,0,24]){
    a=runLab(a,{op:"labTime",to:id,n},now);
    assert.equal(a.offset,(7+n/24)*day);
    assert.equal(berths(a.pilot,now+a.offset).length,n<0?3:2);
    assert.throws(()=>runLab(a,{op:"labTime",to:id,n},now));
  }
});
test("lab benefits accrue over virtual time",()=>{
  const a=runLab(newLab(now),{op:"labPlan",n:2},now);
  const b=runLab(a,{op:"labTime",n:8760},now);
  assert.equal(b.pilot.tier,0);
  // Credit 700 is normal. The pilot earned both S-rank calendar and Pro anniversary awards.
  assert.equal(b.pilot.pending.length,0);
  assert.equal(b.pilot.balance,a.pilot.balance+cr(1000+30));
  assert.equal(b.pilot.annualBadges,1);
  assert.equal(runLab(b,{op:"labReset"},now).offset,0);
});
test("lab dealer listings settle once, no real marketplace required",()=>{
  const a=runLab(newLab(now),{op:"labMarket",n:2,i:85},now);
  const buy={op:"buyShip",n:85,tradeId:a.dealer.fleet[0].offer!.id,confirm:true};
  const b=runLab(a,buy,now);
  assert.equal(b.pilot.balance,cr(4915));
  assert.equal(b.dealer.fleet.length,1);
  assert.throws(()=>runLab(b,buy,now));
});
