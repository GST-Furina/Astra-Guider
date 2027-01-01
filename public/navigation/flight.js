'use strict';
// The rail never retargets a swipe to a transport command. Native taps,
// keyboard input and the separate scrubber retain their own click handlers.
function liquidRail(bar) {
 const glass=$('liquid');
 let drag=null,focus,swiped=false,animation=0;
 let x=0,v=0,target=0,width=0,goalWidth=0,lastFrame=0;
 function spring(now){
  animation=0;
  if(!drag)return;
  const elapsed=clamp((now-lastFrame)/1000,0,.04);
  lastFrame=now;
  for(let k=0;k<5;k++){
   v+=(850*(target-x)-43*v)*elapsed/5;
   x+=v*elapsed/5;
  }
  width=mix(width,goalWidth,1-Math.exp(-elapsed*24));
  const stretch=Math.min(.32,Math.abs(v)/3900);
  glass.style.width=width+'px';
  glass.style.transform='translate3d('+x+'px,0,0) scale('+(1.04+stretch)+','+(1.09-stretch*.48)+')';
  if(Math.abs(v)+Math.abs(target-x)+Math.abs(width-goalWidth)>.08)animation=requestAnimationFrame(spring);
 }
 const sliding=new Set(['helm','detour','forecast','rate']);
 function clear(){
  cancelAnimationFrame(animation);animation=0;
  focus?.classList.remove('focus-lens');focus=null;
  bar.classList.remove('sliding');drag=null;
 }
 function lens(px,first=false){
  const b=bar.getBoundingClientRect();
  const candidates=[...bar.querySelectorAll('button:not(:disabled)')].filter(el=>el.offsetWidth);
  const nearest=candidates.map(el=>({el,r:el.getBoundingClientRect()}))
    .sort((a,b)=>Math.abs(px-a.r.left-a.r.width/2)-Math.abs(px-b.r.left-b.r.width/2))[0];
  if(!nearest)return;
  const {el,r}=nearest;
  if(focus!==el){focus?.classList.remove('focus-lens');focus=el;focus.classList.add('focus-lens')}
  const dx=clamp(px-r.left-r.width/2,-24,24);
  target=r.left-b.left+dx*.22;
  goalWidth=r.width+Math.abs(dx)*.34;
  glass.style.height=r.height+'px';glass.style.top=(r.top-b.top)+'px';
  glass.style.setProperty('--glow',clamp((px-r.left)/r.width)*100+'%');
  if(first){x=target;v=0;width=goalWidth*.9;lastFrame=performance.now();spring(lastFrame)}
  else if(!animation)animation=requestAnimationFrame(spring);
 }
 bar.addEventListener('pointerdown',e=>{
  if(e.button!==0||!e.isPrimary)return;
  swiped=false;
  const el=e.target.closest('button:not(:disabled)');
  if(!el)return;
  drag={id:e.pointerId,el,x:e.clientX,y:e.clientY};
  el.setPointerCapture(e.pointerId);
  if(!reduce){bar.classList.add('sliding');lens(e.clientX,true)}
 });
 bar.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  if(Math.hypot(drag.x-e.clientX,drag.y-e.clientY)>7)swiped=true;
  if(!reduce)lens(e.clientX);
 });
 bar.addEventListener('pointerup',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('button');
  const accept=swiped&&sliding.has(drag.el.id)&&sliding.has(el?.id)&&bar.contains(el);
  if(el!==drag.el)swiped=true;
  if(!reduce&&focus)focus.animate([{scale:'.94'},{scale:'1.08',offset:.48},{scale:'1'}],{duration:310,easing:'ease-out'});
  clear();
  if(accept)el.click();
 });
 bar.addEventListener('click',e=>{
  if(e.detail&&swiped){e.preventDefault();e.stopImmediatePropagation();swiped=false}
 },true);
 bar.addEventListener('lostpointercapture',clear);
 bar.addEventListener('pointercancel',clear);
 window.addEventListener('blur',clear);
}
liquidRail($('flight').querySelector('.controls'));

const flightTools=(()=>{
 let library=null;
 function setLibraryMarker(sprite){
  if(!sprite?.url?.startsWith('/ships/')||!(sprite.hullLen>0))return;
  const bitmap=new Image();
  bitmap.onload=()=>{library={sprite,bitmap};refresh()};
  bitmap.src=sprite.url;
 }
 function markerOptions(){
  const shapes={astra:'Astra · 银翼',outline:'空心箭头'};
  if(library)shapes.library='星舰库 · 当前外观';
  return [
   option('marker','2.5D 导航舰标',shapes),
   option('markerSize','舰标大小',{80:'小 · 80%',100:'标准 · 100%',125:'大 · 125%',150:'特大 · 150%'}),
   option('plume','尾焰与辉光',{ice:'冰蓝',mint:'翡翠',iris:'鸢紫',gold:'琥珀'}),
   note('仅改变此导航画面。路线页使用星舰库中选定的舰船。')
  ];
 }
 function drawMarker(ctx,defaultIcon){
  ctx.lineJoin='round';
  if(cfg.marker==='library'&&library){
   const {sprite,bitmap}=library;
   const w=40*sprite.w/sprite.hullLen,h=40*sprite.h/sprite.hullLen;
   ctx.drawImage(bitmap,-sprite.anchor[0]*w,-sprite.anchor[1]*h,w,h);
  }else if(cfg.marker==='outline'){
   ctx.beginPath();ctx.moveTo(0,-21);ctx.lineTo(15,16);ctx.lineTo(0,8);ctx.lineTo(-15,16);ctx.closePath();
   ctx.fillStyle='#0b1d38de';ctx.fill();ctx.strokeStyle='#f5ffff';ctx.lineWidth=2.6;ctx.stroke();
  }else ctx.drawImage(defaultIcon,-19,-23,38,46);
 }
 const wormKey='astra:worm-view';
 let worm='original',manual=0,side=null,picking=false;
 try{if(localStorage.getItem(wormKey)==='rapid')worm='rapid'}catch{}
 let fold='original';
 try{if(localStorage.getItem('astra:fold-view')==='rapid')fold='rapid'}catch{}
 function setTransit(){
  for(const r of s.routes)for(const p of r.parts)if(p.type==='worm'){
   p.rapid=worm==='rapid'||(cfg.policy==='skip'&&!p.audition);
  }else if(p.type==='fold'){
   p.rapid=fold==='rapid'||(cfg.policy==='skip'&&!p.audition);
  }
 }
 function setWorm(value){
  worm=value==='rapid'?'rapid':'original';
  try{localStorage.setItem(wormKey,worm)}catch{}
  if($('worm-view'))$('worm-view').value=worm;
  setTransit();
  if(s.r){
   if(!s.active&&s.scene===3){
    const times=$('routes').querySelectorAll('strong');
    s.routes.forEach((r,i)=>{if(times[i])times[i].textContent=clockText(remaining(r,0,1,cfg.policy))});
   }
   sync();refresh()
  }
 }
 window.addEventListener('storage',e=>{if(e.key===wormKey)setWorm(e.newValue)});
 window.addEventListener('storage',e=>{if(e.key==='astra:fold-view'){fold=e.newValue==='rapid'?'rapid':'original';setTransit();sync();refresh()}});
 function wormOptions(){
  const label=document.createElement('label'),select=document.createElement('select');
  label.className='row';label.textContent='虫洞穿越';
  select.id='worm-view';select.add(new Option('快速掠过 · 星图流光','rapid'));select.add(new Option('原版动画 · 引力环','original'));
  select.value=worm;select.onchange=()=>setWorm(select.value);label.append(select);
  const entries=[label];
  const row=document.createElement('label'),jump=document.createElement('select');
  row.className='row';row.textContent='舰载跃迁';jump.id='fold-view';
  jump.add(new Option('快速跃迁 · 冰蓝压缩','rapid'));jump.add(new Option('原版动画 · 空间折跃','original'));jump.value=fold;
  jump.onchange=()=>{fold=jump.value;try{localStorage.setItem('astra:fold-view',fold)}catch{}setTransit();sync();refresh()};
  row.append(jump);entries.push(row);
  if(!mission.locked&&(!s.active||s.scene===3||s.r?.parts.some(p=>p.audition))&&s.scene!==4){
   entries.push(choice('试播虫洞穿越','使用当前穿越方式 · 不创建订单',false,()=>preview(false)));
   entries.push(choice('试播舰载跃迁','使用当前跃迁方式 · 不创建订单',false,()=>preview(true)));
  }
  return entries;
 }
 function preview(isFold=false){
  if(mission.locked)return;
  if(isFold)build(2,1);else build(3);
  start();changeMode((isFold?fold:worm)==='rapid'?0:1);
  const part=s.r.parts.find(p=>p.type===(isFold?'fold':'worm'));
  part.audition=true;setTransit();
  jump(part.t-1.15);refresh()
 }
 const allowed=()=>!mission.locked||mission.pilot;
 const factor=()=>mission.pilot?s.throttle||1:mission.locked?1:manual||1;
 const level=()=>mission.fleet?mission.road?.level??0:traffic.level;
 function reset(){manual=0;picking=false;side=null;s.offRoute=false;s.thrustFactor=1;$('seek').disabled=mission.locked}
 function adjust(value){
  if(!allowed())return;
  if(mission.pilot)mission.throttle(value);
  else{manual=value;sync();refresh()}
 }
 $('helm').onclick=()=>{
  const value=mission.pilot?s.throttle:manual;
  menu('helm','航速控制',[
   note('按航段计划速度调节 · 倍速独立设置。'+(mission.pilot?'私舰订单沿用原能耗和结算试算。':'')),
   ...[0,.5,.75,1,1.25,1.5].map(n=>choice(n?Math.round(n*100)+'%':'跟随系统',
    n&& !mission.pilot?'预计剩余 '+clockText(remaining(s.r,s.t,s.rate*n,cfg.policy)):null,n===(value||0),()=>adjust(n)))])
 };
 function begin(target,dock){
  if(!allowed()||s.frame.fx||s.t>=s.r.total||mission.locked&&!s.paused)return;
  const start={...s.frame.ship};
  side={start,target,dock,u:0,dir:1};
  picking=false;s.paused=false;changeMode(1);last=performance.now();sync();refresh();
 }
 function back(){if(!side)return;side.dir=-1;s.paused=false;last=performance.now();refresh()}
 function toggle(){
  if(!side)return false;
  if(side.u===1&&side.dir===1)back();else{s.paused=!s.paused;hud()}
  return true;
 }
 function pick(x,y){
  if(!picking)return false;
  picking=false;
  const target=world(x,y);
  if(dist(target,s.frame.ship)*cam.z<25){toast('请选取离星舰稍远的坐标');return true}
  begin(target,false);return true;
 }
 function position(){
  if(!side)return;
  const {start:a,target:b,u,dir}=side,k=smooth(u);
  s.frame.ship={x:mix(a.x,b.x,k),y:mix(a.y,b.y,k),heading:Math.atan2(b.y-a.y,b.x-a.x)+(dir<0?PI:0)};
 }
 function advanceSide(dt){
  side.u=clamp(side.u+side.dir*Math.min(dt,.16)*Math.min(4,s.rate)*factor()/4);
  if(side.dir>0&&side.u>=1){s.paused=true;toast(side.dock?'已临时停驻 · 继续可归航':'已悬停 · 继续可归航')}
  else if(side.dir<0&&side.u<=0){
   side=null;s.paused=mission.locked;toast(s.paused?'已回到主线 · 继续可恢复订单':'已回到原航线');
  }
  sync()
 }
 function paint(){
  if(!side)return;
  const p=project(side.start),q=project(side.target);
  const here=project(s.frame.ship),back=side.dir<0||side.u>=1;
  path([p,q],'#071a30',6);path([p,q],'#89bce08c',2);
  if(!back)path([here,q],'#88e3ff',2.5,[8,6]);
  path([here,p],back?'#66ffe2':'#a2d8f5aa',3,[7,5]);
  if(dist(here,p)>35){
   const angle=Math.atan2(p.y-here.y,p.x-here.x);
   for(let d=32;d<dist(here,p)-12;d+=42)chevron({x:here.x+Math.cos(angle)*d,y:here.y+Math.sin(angle)*d},angle,'#f4ffff',.78);
   circle(p.x,p.y,7,'#74ffe3',true);
   textAt(p.x,p.y+23,'归航汇合点','#9effec',12,'center');
  }
  circle(q.x,q.y,10,'#7beaff',true);circle(q.x,q.y,4,'#d0fbff');
  textAt(q.x,q.y-20-Math.max(0,34-dist(here,q)),side.dock?'临时停驻点':'临时坐标','#b7f8ff',13,'center')
 }
 $('detour').onclick=()=>{
  picking=false;
  if(side)return menu('detour','临时航线',[choice('返回原航线','保留目的地和途经点',false,back)]);
  if(!allowed())return;
  if(mission.pilot&&!s.paused)return menu('detour','偏航前暂停订单',[choice('暂停并待命','确认暂停后可选点或临停',false,playPause)]);
  if(!s.paused)playPause();
  menu('detour','临时脱离航线',[
   note('保留原航程。临停为本地导航演示，不办理入港和补给。'+(mission.pilot?'退出后私舰订单保持暂停。':'')),
   choice('选点偏航','在星图上点选临时坐标，Esc 取消',false,()=>{picking=true;toast('请点选坐标 · Esc 取消')}),
   choice('航道外临停','自动选择附近停驻点',false,()=>{
    const a=s.frame.ship,angle=a.heading+PI*.4,d=clamp(s.r.line.length*.15,24,100);
    begin({x:a.x+Math.cos(angle)*d,y:a.y+Math.sin(angle)*d},true)
   })
  ])
 };
 window.addEventListener('keydown',e=>{
  if(picking&&e.key==='Escape'){picking=false;e.stopImmediatePropagation();toast('已取消选点')}
 },true);
 document.addEventListener('pointerdown',e=>{
  if(picking&&!e.target.closest('canvas'))picking=false;
 },true);
 $('forecast').onclick=()=>{
  if(!$('lane-advice').hidden&&!$('lane-advice').disabled&&!side)return $('lane-advice').click();
  const info=mission.road?.label||s.r.incident||s.r.congestion||'模拟航道';
  menu('forecast','当前航道 · '+['安全','低风险','高风险'][level()],[
   note(info+' · '+s.r.lane),note(mission.fleet?'私舰路况为预报。改航需在航务中确认。':'有绕行窗口时可在此处预览旁路。'),
   ...(!mission.locked&&!side?traffic.settings():[]),
   ...(mission.pilot&&!s.paused?[choice('暂停待命','由舰长确认后续操作',false,playPause)]:[])
  ])
 };
 $('lane-key').onclick=()=>menu('key','航线图例',
  ['候选航线','安全','低风险','高风险','虫洞穿越','星舰跃迁'].map((label,i)=>{
   const el=note(label),line=document.createElement('i');line.className='lane-swatch';line.style.background=palette[i];el.prepend(line);return el
  }).concat(note('白色箭头指向前方 · 虚线表示备选或遮挡')))
 const palette=['#68c9ff','#44dfad','#ffcc59','#ff6076','#b58aff','#75ecff'];
 function hudInfo(){
  const role=mission.pilot?'captain':mission.locked?'passenger':'simulation';
  if(document.body.dataset.helm!==role)document.body.dataset.helm=role;
  s.thrustFactor=factor();s.offRoute=!!side;
  const phase=s.frame?.fx?(s.frame.p.type==='fold'?'fold':'wormhole'):'cruise';
  if($('flight').dataset.passage!==phase)$('flight').dataset.passage=phase;
  $('helm').hidden=$('detour').hidden=!allowed();
  $('helm').disabled=s.t>=s.r.total||s.frame.fx||!!side;
  $('detour').disabled=s.t>=s.r.total||s.frame.fx;
  setText('helm',(mission.pilot?s.throttle:manual)?Math.round(factor()*100)+'%':'航速');
  $('forecast').dataset.level=String(level());
  $('detour').toggleAttribute('data-away',!!side);setText('detour',side?'归航':'偏航');
  $('seek').disabled=mission.locked||!!side;
  $('steps').disabled=!!side;
  if(!side)return;
  $('skip').disabled=true;
  setText('now',side.dir<0?'返回原航线':side.u===1?(side.dock?'已临停':'已悬停'):'临时偏航');
  setText('cue','原航程已保留 · '+(side.dir<0?'正在汇合':side.u===1?'继续可归航':'可随时归航'));
  setText('speed',s.paused?'0 km/s':'偏航中');setText('eta','—');setText('left','—');
 }
 return {wormOptions,preview,setTransit,setWorm,reset,factor,level,position,pick,toggle,paint,hud:hudInfo,advance:advanceSide,
  markerOptions,drawMarker,setLibraryMarker,
  get beaconScale(){return [80,100,125,150].includes(cfg.markerSize)?cfg.markerSize/100:1},
  get plumeColor(){return ({mint:'#65ffc6',iris:'#be92ff',gold:'#ffc568'})[cfg.plume]||'#67e7ff'},
  get away(){return !!side},get palette(){return palette}};
})();
