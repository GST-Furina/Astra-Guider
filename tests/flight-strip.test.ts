import {test} from "node:test";
import assert from "node:assert/strict";
import {initFlightStrip} from "../src/ui/flight-strip.ts";
import {sources, type FlightStrip} from "../src/ui/island-actions.ts";

test("灵动岛在首页空闲、暂停和后台不轮询，恢复后只有一个时钟且不会误操作新订单",t=>{
  const pending=new Map<number,number>();
  let seq=0,compact=false,observe=()=>{},clicks=0;
  const page=Object.assign(new EventTarget(),{
    hidden:false,createElement:()=>({setAttribute(){},append(){},querySelector:(selector:string)=>selector==="#island-play"?play:{}})
  });
  const play={onclick:()=>{}};
  const root={dataset:{view:"home"},closest:()=>null,append(){},hasAttribute:()=>compact};
  const win=Object.assign(new EventTarget(),{
    setTimeout(_fn:()=>void,ms:number){pending.set(++seq,ms);return seq},
    clearTimeout(id:number){pending.delete(id)}
  });
  Object.assign(globalThis,{window:win,document:page,MutationObserver:class {
    constructor(fn:()=>void){observe=fn}
    observe(){}
  }});
  t.after(()=>{
    sources.delete("public");
    for(const key of ["window","document","MutationObserver"])Reflect.deleteProperty(globalThis,key);
  });
  let order:FlightStrip|undefined;
  sources.set("public",()=>order);
  const timers=()=>[...pending.values()];
  const wake=()=>page.dispatchEvent(new Event("astra:orders"));
  initFlightStrip(root as unknown as HTMLElement,()=>{});
  assert.deepEqual(timers(),[]);
  order={key:"A",title:"A",speed:"",eta:"",paused:true,progress:0,locate(){},toggle(){clicks++}};
  wake();
  assert.deepEqual(timers(),[]);
  order={...order,key:"B"};
  play.onclick();
  assert.equal(clicks,0);
  play.onclick();
  assert.equal(clicks,1);
  order={...order,paused:false};
  page.dispatchEvent(new Event("astra:simulation"));
  assert.deepEqual(timers(),[250]);
  wake();wake();
  assert.deepEqual(timers(),[250]);
  compact=true;
  observe();
  assert.deepEqual(timers(),[750]);
  page.hidden=true;
  page.dispatchEvent(new Event("visibilitychange"));
  wake();
  assert.deepEqual(timers(),[]);
  page.hidden=false;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(timers(),[750]);
  order=undefined;
  root.dataset.view="ops14";
  observe();
  assert.deepEqual(timers(),[500]);
  root.dataset.view="home";
  observe();
  assert.deepEqual(timers(),[]);
});
