'use strict';
// This is a simulation. A bypass uses lateral clearance within the current
// corridor. It never books an extra stop or changes the order's schedule.
const traffic=(()=>{
 const banner=$('lane-advice');
 let auto=false, demo=false, active=null, last=null;
 function resetDemo(){
  if(last?.base){last.r.line=last.base;last.r.at=last.base.at}
  active=last=null;demo=false;banner.hidden=true;
 }
 function settings(){
  const label=document.createElement('label'),toggle=document.createElement('input');
  label.className='row';label.textContent='自动避险 · 本次导航';
  toggle.type='checkbox';toggle.id='auto-avoid';toggle.checked=auto;
  toggle.onchange=()=>{auto=toggle.checked;if(s.active)update(s.frame)};
  label.append(toggle);
  const rows=[label,note('仅在模拟高风险时自动切入旁路。保持原站点和航行时间，普通缓行仍需确认。')];
  if(s.active&&!mission.locked&&!s.r.parts.some(p=>p.type!=='move')){
   rows.push(choice('避险演练','从本段起点模拟前方航道受阻',false,()=>{
    resetDemo();demo=true;s.paused=true;
    jump(s.r.total*.21);
   }));
  }
  return rows;
 }
 function reset(){auto=false}
 function accept(a){
  if(!a||a!==active||a.r!==s.r||a.decision||s.frame.f>=.36||s.frame.f<.045){
   toast('路况已更新，保持当前航线');return;
  }
  a.decision=true;
  if(mission.locked){
   mission.bypass();update(s.frame);return;
  }
  a.base=a.r.line;a.r.line=a.alt;a.r.at=a.alt.at;
  a.used=true;s.frame=frame(a.r,s.t);
  toast(auto&&a.level===2?'已启用自动避险 · 站点不变':'切入避险旁路 · 站点不变');
  update(s.frame);refresh();
 }
 banner.onclick=()=>{
  const a=active;
  if(!a||a.used||a.decision)return;
  if(!s.paused)playPause();
  menu('bypass','前方路况 · 本地模拟',[
   note((demo?'碎片漂移演练':s.r.incident||'航道事件')+' · '+(a.level===2?'航道受阻':'航道缓行')+' · '+(s.r.laneId||s.r.lane)+'\n青色虚线为建议旁路，将在进近前汇回主线。\n目的地、途经点、预计时间和用量试算不变。\n选择后可继续航行。'),
   choice('确认绕行','避开标记空域',false,()=>accept(a)),
   choice('保持原航线','本段不再提醒',false,()=>{a.decision=true;update(s.frame)})]);
 };
 function update(f){
  const r=s.r;
  if(!last||last.r!==r){
   const level=mission.fleet?0:demo?2:r.bypassed?Math.max(1,r.warning):r.warning??0;
   last={r,level,used:r.bypassed,decision:false};
  }
  const a=last;
  const visible=a.level&&f.f>=.045&&f.f<.81;
  active=visible?a:null;
  if(!visible||a.decision&&!a.used){banner.hidden=true;return}
  if(!a.used&&f.f<.36){
   if(!a.alt)a.alt=bypassLine(r.line,r.variant===1?-1:1);
   if(auto&&a.level===2){accept(a);return}
  }
  banner.hidden=!a.used&&f.f>=.36;
  banner.disabled=!!a.used;
  banner.dataset.level=a.used?'clear':String(a.level);
  const label=a.used?'旁路通行 · 进近前汇合':(demo?'演练 · ':'')+(a.level===2?'航道受阻':'前方缓行')+'　查看绕行 ›';
  if(banner.textContent!==label)banner.textContent=label;
 }
 function paint(f){
  const a=active;
  if(!s.active||!a||a.r!==s.r||a.used||s.immersive||f.f>.67)return;
  const p=project(a.r.at(.595)), radius=clamp(p.z*24,10,60);
  ctx.save();
  if(!a.decision&&a.alt&&f.f<.36){
   const preview=Array.from({length:61},(_,i)=>project(a.alt.at(.38+.43*i/60)));
   path(preview,'#061327aa',5);
   path(preview,'#75fce8',2.4,[7,5]);
  }
  circle(p.x,p.y,radius,'#ff883544');
  circle(p.x,p.y,radius,'#ffc380',true);
  circle(p.x,p.y,8,'#ffb969');
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 13px system-ui';ctx.fillStyle='#42240f';
  ctx.fillText('!',p.x,p.y);
  ctx.restore();
 }
 return {settings,update,paint,reset,resetDemo,
  get level(){return last?.r===s.r?(last.used?0:last.level):0}};
})();
