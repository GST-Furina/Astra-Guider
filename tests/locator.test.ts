import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh,execute,quote} from '../src/core/operations.ts';
import {frame,subject,hostStar} from '../src/core/locator.ts';

function setup(){
 const s=execute(fresh('test',1,2),{op:'issue'},2);
 s.balance=1000000000000000000n;
 return s;
}
test('Pickup does not change personal location before boarding; remote flight independent',()=>{
 let s=execute(setup(),{op:'book',mode:'remote',to:'europa',stops:['mars']},4);
 s=execute(s,{op:'book',mode:'ride',to:'earth'},5);
 assert.equal(subject(s,-1).trip,undefined);
 assert.equal(subject(s,0).trip?.to,'europa');
 const id=s.jobs[1].id;
 s=execute(s,{op:'board',n:id},6);
 assert.equal(subject(s,-1).trip?.to,'earth');
 s=execute(s,{op:'skip',n:id},7);
 s=execute(s,{op:'finish',n:id},8);
 assert.equal(subject(s,-1).dock,'earth');
 assert.equal(subject(s,0).trip?.to,'europa');
});
test('Pilot and ship share the same trip, peeking cannot mutate inventory or ledger',()=>{
 const s=execute(setup(),{op:'book',mode:'pilot',to:'earth'},3);
 const original=structuredClone(s);
 assert.equal(subject(s,-1).trip,subject(s,0).trip);
 frame(subject(s,0).trip!,99999);
 assert.deepEqual(s,original);
 assert.throws(()=>subject(s,5));
});
test('Leg progress follows task time through a stop and clamps to destination',()=>{
 const j=quote(setup(),'pilot',0,'home',false,10,['earth']);
 assert.equal(frame(j,10).leg,0);
 assert.equal(frame(j,10+j.ms*.51).from,'earth');
 assert.equal(frame(j,10+j.ms*.51).to,'home');
 assert.equal(frame(j,10+j.ms*2).progress,1);
 j.paused=true;j.elapsed=1234;
 assert.deepEqual(frame(j,6000),frame(j,8000));
});
test('Map resolves host stars and system targets',()=>{
 assert.equal(hostStar('europa'),'sun');assert.equal(hostStar('home'),'sun');assert.equal(hostStar('proxima'),'proxima');
 const j=quote(setup(),'remote',0,'proxima',false,10);
 assert.equal(frame(j,10+j.ms/2).ratio,.5);
})
