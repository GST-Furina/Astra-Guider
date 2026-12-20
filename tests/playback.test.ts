import test from "node:test";
import assert from "node:assert/strict";
import { cr, day, elapsed, execute, fresh, legEnds, phase, recoverPlayback } from "../src/core/operations.ts";
import { frame } from "../src/core/locator.ts";

function pilot(offline = false, stops: string[] = []) {
  const s = execute(fresh("a", 0, 2), {op:"issue"}, 1);
  const booked = execute(s, {op:"book", mode:"pilot", to:"mars", offline, stops}, 100);
  booked.jobs[0].session = "first";
  return booked;
}

test("重开只恢复上次在线进度。错误会话和旧档不补关机时间", () => {
  const s = pilot();
  assert.equal(recoverPlayback(s, "first", "first", 2100, 5100), s);
  const next = recoverPlayback(s, "new", "first", 2100, day);
  assert.equal(next.jobs[0].elapsed, 2000);
  assert.equal(phase(next.jobs[0], day), "paused");
  assert.equal(elapsed(next.jobs[0], day * 2), 2000);
  assert.equal(recoverPlayback(next, "new", "first", 5100, day), next);
  assert.equal(recoverPlayback(s, "new", "other", 2100, day).jobs[0].elapsed, 0);
  delete s.jobs[0].session;
  assert.equal(recoverPlayback(s, "new", "first", 2100, day).jobs[0].elapsed, 0);
});

test("离线逐站等待，续航不补等待时间，没确认不扣库存或移动人员", () => {
  let s = pilot(true, ["earth","io"]);
  const n = s.jobs[0].id;
  const initial = structuredClone(s.fleet);
  for (let i = 0; i < 2; i++) {
    const j = s.jobs[0], now = day * (i+1);
    assert.equal(phase(j, now), "stop");
    assert.equal(frame(j,now).to,j.stops[i]);
    assert.equal(frame(j,now).progress,1);
    for (const op of ["finish","skip","resume","speed"])
      assert.throws(() => execute(s,{op,n},now));
    s = execute(s,{op:"continueLeg",n},now);
    assert.equal(elapsed(s.jobs[0],now),legEnds(j)[i]);
    assert.throws(() => execute(s,{op:"continueLeg",n},now));
  }
  assert.equal(phase(s.jobs[0],3*day),"arrival");
  assert.deepEqual(s.fleet,initial);
  assert.equal(s.loc,"home");
  const done = execute(s,{op:"finish",n},3*day);
  assert.equal(done.loc,"mars");
  assert.equal(done.fleet[0].dock,"mars");
  assert.ok(Math.abs(done.log[0].voyage!.playedMs!-s.jobs[0].ms)<0.001);
  assert.throws(()=>execute(done,{op:"finish",n},4*day));
});

test("倍速、跳过、正常播放的任务年、消耗及费用相同，实际播放时间独立", () => {
  const s = pilot(), j = s.jobs[0], n = j.id;
  assert.throws(()=>execute(s,{op:"finish",n},101));
  for (const speed of [0,-2,3,32]) assert.throws(()=>execute(s,{op:"speed",n,speed},100));
  const skip = execute(s,{op:"skip",n},100);
  assert.equal(skip.loc,"home");
  const done = execute(skip,{op:"finish",n},100);
  assert.equal(done.log[0].voyage?.playedMs,0);
  for (const speed of [1,2,4,8,16]) {
    const fast = execute(s,{op:"speed",n,speed},100);
    const end = execute(fast,{op:"finish",n},100+j.ms/speed);
    assert.deepEqual(end.fleet,done.fleet);
    assert.equal(end.balance,done.balance);
    assert.equal(end.log[0].voyage?.playedMs,j.ms/speed);
    assert.equal(end.log[0].voyage?.years,j.years);
    assert.ok(Math.abs(end.years-done.years)<1e-10);
  }
});
test("主动暂停优先于离线开关，恢复后仅计算运行时间", () => {
  const s = pilot(true), n = s.jobs[0].id;
  const pause = execute(s,{op:"pause",n},600);
  assert.equal(recoverPlayback(pause,"other","first",1000,day),pause);
  assert.equal(elapsed(pause.jobs[0],day),500);
  const resume = execute(pause,{op:"resume",n},day);
  const fast = execute(resume,{op:"speed",n,speed:4},day+100);
  assert.equal(elapsed(fast.jobs[0],day+200),1000);
  const skip = execute(fast,{op:"skip",n},day+200);
  const done = execute(skip,{op:"finish",n},day+200);
  assert.equal(done.log[0].voyage?.playedMs,700);
});
test("跳段停在航段边界，继续后位置从下一段推进", () => {
  const s = pilot(false,["earth"]);
  const n = s.jobs[0].id;
  const stopped = execute(s,{op:"skipLeg",n},200);
  assert.equal(phase(stopped.jobs[0],day),"paused");
  assert.equal(frame(stopped.jobs[0],day).to,"earth");
  const resumed = execute(stopped,{op:"resume",n},300);
  assert.equal(frame(resumed.jobs[0],301).from,"earth");
});
test("未登舰不推进，组合支付按冻结额结算一次", () => {
  const s = fresh("a",0);
  s.iuc = 10n ** 18n;
  s.balance = cr(0.01);
  const booked = execute(s,{op:"book",mode:"ride",to:"earth",offline:true,combine:true},1);
  const j = booked.jobs[0], n = j.id;
  assert.ok(j.split > 0n);
  assert.equal(elapsed(j,day),0);
  assert.equal(phase(j,day),"pickup");
  assert.throws(()=>execute(booked,{op:"skip",n},day));
  const boarded = execute(booked,{op:"board",n},day);
  const done = execute(boarded,{op:"finish",n},day*2);
  assert.equal(done.iuc,booked.iuc);
  assert.equal(done.balance,s.balance-j.fee);
  assert.equal(done.log[0].voyage?.paidIUC,j.split);
  assert.equal(done.log[0].voyage?.paidCR,j.fee);
  assert.throws(()=>execute(done,{op:"finish",n},day*3));
});
