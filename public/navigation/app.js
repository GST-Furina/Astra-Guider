'use strict';
const icons={
 down:'M6 9l6 6 6-6',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',x:'M6 6l12 12M6 18 18 6',
 layers:'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
 tune:'M4 6h8m5 0h3M4 12h2m5 0h9M4 18h9m5 0h2M17 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M11 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 expand:'M9 4H4v5M15 4h5v5M4 15v5h5m6 0h5v-5',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
 swap:'M3 7h17l-4-4M21 17H4l4 4',
 play:'M6 4l13 8-13 8z',pause:'M8 5v14M16 5v14',skip:'M5 4l11 8L5 20zM19 5v14',
 plus:'M4 12h16M12 4v16',minus:'M4 12h16',nav:'M3 10 21 3l-7 18-3-8z',
 locate:'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v4m0 12v4M2 12h4m12 0h4M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 fit:'M5 9V5h4m6 0h4v4M5 15v4h4m6 0h4v-4M9 12h6M12 9v6',
 list:'M4 5h.2M4 12h.2M4 19h.2M9 5h11m-11 7h11m-11 7h11',
 orbit:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M18 5Q32 1 12 15T5 9',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5M12 7.5v.2',
 turn:'M6 21V10q0-4 4-4h11M15 1l6 5-6 5',turnL:'M18 21V10q0-4-4-4H3M9 1 3 6l6 5',forward:'M12 22V3M4 11l8-8 8 8',
 done:'M4 12l5 5L21 5',replay:'M3 12a9 9 0 1 1 3 7M3 4v8h8'
};
function icon(key){return '<i><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" fill="'+(['play','nav','skip'].includes(key)?'currentColor':'none')+'"><path d="'+icons[key]+'"/></svg></i>'}
for(const i of document.querySelectorAll('[data-i]'))i.outerHTML=icon(i.dataset.i);
const pref='astra-step15-preview-v1';
const defaults={auto:true,tiltLock:false,angle:35,anchor:65,labels:true,orbits:false,rings:false,gravity:false,traffic:false,effects:!reduce,show:'flow',policy:'smart',notice:'ask',pace:1,cinema:1,bias:1,locked:2.4,quality:"auto",units:"auto",cap:60};
Object.assign(defaults,{marker:'astra',markerSize:100,plume:'ice'});
let saved={};try{saved=JSON.parse(localStorage.getItem(pref))||{}}catch{}
const cfg={...defaults,...saved};
const state={scene:0,active:false,paused:true,preview:false,routes:[],r:null,rate:1,t:0,mode:0,lastMode:1,collapsed:false,immersive:false,cfg,bias:cfg.bias,lock:cfg.locked,seen:false,returnTo:null};
const s=state;
let opened='',notified='',timer,anchor=null,initialized=false;
function persist(){try{localStorage.setItem(pref,JSON.stringify(cfg))}catch{}}
function toast(message){clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=message;timer=setTimeout(()=>$('toast').hidden=true,2400)}
function closeMenu(){opened='';$('menu').hidden=true;$('bodyInfo').hidden=true}
function menu(key,title,items){
 if(opened===key){closeMenu();return}
 closeMenu();opened=key;$('menuTitle').textContent=title;$('options').replaceChildren(...items);$('menu').hidden=false;$('menu').scrollTop=0;
}
function choice(title,sub,on,fn){
 const b=document.createElement('button');b.className='choice'+(on?' on':'');b.innerHTML='<span>'+title+(sub?'<small>'+sub+'</small>':'')+'</span>';b.onclick=()=>{closeMenu();fn()};return b;
}
function note(str){const b=document.createElement('p');b.textContent=str;return b}
function option(key,title,values,min,max){
 const b=document.createElement('label');b.className='row';b.textContent=title;
 const a=document.createElement(values?'select':'input');
 if(values)for(const [k,v] of Object.entries(values))a.add(new Option(v,k));
 else a.type=min===undefined?'checkbox':'range';
 if(min!==undefined){a.min=min;a.max=max}
 if(a.type==='checkbox')a.checked=cfg[key];else a.value=cfg[key];
 a.oninput=()=>{
  cfg[key]=a.type==='checkbox'?a.checked:typeof defaults[key]==='number'?+a.value:a.value;
  if(key==='policy')flightTools.setTransit();
  if(key==='auto'&&!cfg.auto){s.lock=s.mode?cam.z:fit().z*2.4;cfg.locked=s.lock/fit().z}
  if(!s.active&&['cinema','pace','policy','units'].includes(key)) {
    if(s.scene===4)mission.setPace(cfg.pace);else build(s.scene,s.r.index);
  }
  persist();hud();
 };
 b.append(a);return b;
}
function preferences(){
 const items=[option('auto','智能缩放'),option('tiltLock','锁定倾角'),option('angle','巡航倾角',null,0,65),option('anchor','舰位高低',null,45,78)];
 items.push(...flightTools.wormOptions());
 items.push(...flightTools.markerOptions());
 if(!mission.fleet)items.push(...traffic.settings());
 if(!s.active)items.push(option('pace','航行节奏',paceNames),option('cinema','动画时长',['简短','标准','沉浸']));
 items.push(option('quality','画面质量',{auto:'自适应',low:'低',medium:'中',high:'高',ultra:'极高'}),option('cap','帧率上限',{30:'30',60:'60',90:'90',120:'120'}),option('units','距离单位',{auto:'自动',km:'公里',au:'天文单位',ly:'光年'}));
 items.push(option('policy','特殊动画',{smart:'智能播放',full:'完整播放',skip:'跳过动画 · 虫洞快掠'}),option('show','穿越视角',{flow:'连续过渡',map:'星图内',theater:'全屏穿越'}),option('notice','自由浏览时',{ask:'提前询问',auto:'自动观看',notify:'仅提醒',off:'忽略'}),option('effects','穿越与引擎特效'),
  choice('恢复默认设置','重置镜头、图层、节奏和动效',false,()=>{
   traffic.reset();Object.assign(cfg,defaults);flightTools.setWorm('original');s.bias=1;s.lock=fit().z*2.4;persist();
   if(!s.active){if(s.scene===4)mission.reset();else build(s.scene,s.r.index)}changeMode(s.active?1:0);toast('已恢复默认设置');
  }),choice('导航说明与数据来源','太阳系与近邻星图',false,about));
 menu('prefs','导航设置',items);
}
function about(){
 menu('about','导航说明',[
 note('正式启航写入当前账户订单，暂停保存进度。模拟试航和预览不改变正式停靠点。能耗为试算，私舰实际结算请使用航务中心。'),
 note('滚轮定点缩放，拖动浏览，点击天体近看。空格暂停，F 恢复跟随，I 切换沉浸模式，Esc 返回。'),
 note('星图为航线示意，天体尺寸、轨道、航路与卫星位置经布局处理。自选航程按模拟日期估算，预设场景采用 2026-12-28 的 JPL 近似轨道参数、星表及演示绕行系数。航速、耗能、交会和耗时均为试算。'),
 note('星空 · NASA SVS 2020 / ESA Gaia\n木卫二 · NASA / JPL-Caltech / SETI Institute, PIA19048\n行星纹理 · Solar System Scope, CC BY 4.0，已投影与调色\nwww.solarsystemscope.com/textures\ncreativecommons.org/licenses/by/4.0/\n舰船及游隙 · Astra Guider 原项目')
 ]);
}
function sceneMenu(){
 if(s.scene===4)return mission.editor();
 menu('scenes','选择试航场景',[choice('自选太阳系航线','编辑起点、终点与途经点',false,mission.editor),...scenes.slice(0,4).map((c,i)=>choice(c.name,c.hint,i===s.scene,()=>build(i)))]);
}
function build(id=0,index=0){
 if(id===4)return mission.render();
 mission.classic();
 s.scene=id;const scene=scenes[id];s.routes=scene.routes.map((r,j)=>route(id,j,cfg.pace,cfg.cinema));
 s.t=0;s.r=s.routes[index];s.rate=1;s.seen=false;s.returnTo=null;flightTools.setTransit();
 const [a,b]=scene.name.split(' → ');$('startName').textContent=a;$('endName').textContent=b;
 $('count').textContent=s.routes.length+' 条可选航线';$('paceName').textContent=paceNames[cfg.pace];
 $('routes').replaceChildren(...s.routes.map((r,j)=>{
  const btn=document.createElement('button');btn.className='route'+(index===j?' on':'');
  btn.style.setProperty('--c',r.color);btn.setAttribute('aria-pressed',j===index);
  btn.innerHTML='<b><i class="sample"></i>'+r.name+'</b><strong>'+clockText(remaining(r,0,1,cfg.policy))+'</strong><small>'+rangeText(r.km)+'<span>·</span>'+r.fuel+' kg</small>';
  btn.title=r.lane+' · 预计实际等待时间（分:秒）';btn.onclick=()=>selectRoute(j);return btn;
 }));
 changeMode(0);s.frame=frame(s.r,0);hud();
 if(initialized)draw(s.frame,0,true);
}
function selectRoute(j){
 if(s.active)return;
 if(s.scene===4)return mission.choose(j);
 s.r=s.routes[j];s.frame=frame(s.r,0);
 Array.from($('routes').children).forEach((b,i)=>{b.classList.toggle('on',j===i);b.setAttribute('aria-pressed',j===i)});
 closeMenu();hud()
}
function changeMode(i){
 refresh();
 const restoring=i>0&&i<4&&(s.mode===4||s.mode===0||s.orbit);
 s.orbit=null;s.peek=null;s.restoreTime=restoring&&!reduce?.58:0;
 if(i>0&&i!==4)s.lastMode=i;
 if(i===4&&s.returnTo){s.returnTo=null;$('event').hidden=true}
 if(i===4&&!s.active&&s.mode===0)cam.tilt=0;
 s.mode=i;$('viewName').textContent=viewModes[i];$('resume').hidden=!(s.active&&i===4);
 $('locate').style.color=[1,2,3].includes(i)?'#6af6e1':'';
 if(!cfg.auto&&i>0&&i<4){s.lock=cfg.locked*fit().z}
 if(i!==4)s.zoomTarget=undefined;
}
function changeLayout(){
 document.body.classList.toggle('running',s.active);document.body.classList.toggle('immersive',s.immersive);
 $('restore').hidden=!s.immersive;$('planner').hidden=s.active||s.collapsed;
 $('collapse').hidden=s.active;$('collapse').innerHTML=icon(s.collapsed?'right':'left');
 $('collapse').style.left=s.collapsed?'var(--pad)':'';
 $('instruction').hidden=$('flight').hidden=!s.active;
}
function start(preview=false){
 flightTools.reset();
 traffic.resetDemo();
 if(s.scene===4 && !preview && mission.official)return mission.confirmStart();
 s.active=true;s.preview=preview;s.t=0;s.paused=preview;s.seen=false;s.returnTo=null;if(s.scene!==4)s.rate=1;s.lastMode=1;
 s.entrySeed=Math.floor(Math.random()*1000000);
 $('ticks').innerHTML=s.r.parts.slice(1).map(p=>'<i style="left:'+p.t/s.r.total*100+'%"></i>').join('');
 changeLayout();changeMode(preview?0:1);closeMenu();sync();last=performance.now()
}
function exit(){
 if(mission.locked)return mission.close();
 flightTools.reset();
 traffic.resetDemo();
 s.active=false;s.paused=true;s.immersive=false;s.collapsed=false;s.t=0;s.returnTo=null;s.seen=false;
 $('event').hidden=true;$('toast').hidden=true;changeLayout();closeMenu();build(s.scene,s.r.index);
}
function sync(){
 s.t=clamp(s.t,0,s.r.total);
 if(s.t>=s.r.total-1e-7){s.paused=true;s.t=s.r.total}
 s.frame=frame(s.r,s.t);flightTools.position();hud()
}
function jump(t){
 if(flightTools.away)return;
 s.t=t;s.seen=false;s.returnTo=null;$('event').hidden=true;
 sync();if(s.mode!==4)draw(s.frame,0,true)
}
function playPause(){
 refresh();
 if(flightTools.toggle())return;
 if(mission.locked)return mission.toggle();
 if(s.t===s.r.total){
  if(s.scene===4&&mission.nextLeg()){last=performance.now();return}
  jump(0);s.paused=false
 }
 else s.paused=!s.paused;
 last=performance.now();hud()
}
function setText(id,t){const el=$(id);if(el.textContent!==t)el.textContent=t}
function hud(){
 setText('sector',scenes[s.scene].area);
 const finished=s.t>=s.r.total;
 setText('status',s.active?(finished?'已抵达':s.preview?'航线预览':s.paused?'已暂停':s.frame.label):'航线规划');
 if(!s.active)return;
 const r=s.r,f=s.frame,rem=remaining(r,s.t,s.rate*flightTools.factor(),cfg.policy),t=s.t;
 setText('eta',clockText(rem));setText('left',rangeText(r.km*(1-f.travelled)));
 const after=frame(r,Math.min(t+.005,r.total));
 const speed=Math.max(0,(after.travelled-f.travelled)*r.km/Math.max(1e-8,(after.elapsedDays-f.elapsedDays)*86400));
 setText('speedTitle',f.fx?'等效航速':'模拟航速');
 const actual=f.drive?f.drive*24*299792.458:speed*flightTools.factor();
 setText('speed',finished?'0 km/s':actual>29979?(actual/299792.458).toFixed(3)+' c':actual.toFixed(1)+' km/s');
 setText('elapsed',clockText(Math.floor(t))+' / '+clockText(r.total));setText('rate',s.rate+'×');
 $('seek').value=Math.round(10000*t/r.total);$('seek').style.setProperty('--prog',t/r.total*100+'%');
 const iconName=finished?'replay':s.paused?'play':'pause';
 if($('pause').dataset.name!==iconName){$('pause').dataset.name=iconName;$('pause').innerHTML=icon(iconName);$('pause').ariaLabel=finished?'重新试航':s.paused?'继续':'暂停'}
 const bend=wrap(r.at(f.f+.095).heading-f.ship.heading);
 const turn=finished?'done':f.fx?'orbit':Math.abs(bend)<.26?'forward':bend>0?'turn':'turnL';
 if($('maneuver').dataset.name!==turn){$('maneuver').innerHTML=icon(turn);$('maneuver').dataset.name=turn}
 setText('next',r.lane+'　·　'+Math.floor(s.t/r.total*100)+'%');
 setText('now',finished?'已抵达'+scenes[s.scene].name.split(' → ')[1]:f.label);
 setText('cue',finished?'试航结束 · 可重放任意航段':clockText(duration(f.p,s.rate*flightTools.factor(),cfg.policy)*(1-f.q))+' 后　'+f.next);
 $('skip').disabled=finished;
 if(s.scene===4)mission.hud();
 traffic.update(f);
 flightTools.hud();
}
function steps(){
 if(flightTools.away)return $('detour').click();
 if(s.scene===4)return mission.timeline();
 menu('steps',s.preview?'预览航段':'试航时间轴',[
 note(scenes[s.scene].name+'　·　'+rangeText(s.r.km)+'\n'+s.r.lane+'　·　预计消耗 '+s.r.fuel+' kg'),
 ...s.r.parts.map((p,i)=>choice((i+1)+'　'+p.label,clockText(p.t)+'　'+rangeText((frame(s.r,p.until).travelled-frame(s.r,p.t).travelled)*s.r.km),s.frame.i===i,()=>jump(p.t))),
 choice('抵达 · '+scenes[s.scene].name.split(' → ')[1],clockText(s.r.total),false,()=>jump(s.r.total)),
 note('点选航段跳转。时间轴使用标准播放进度，预计剩余随实际倍速更新。')]);
}
function watch(){
 s.returnTo={...cam};changeMode(1);$('event').hidden=true;
}
function backToMap(){
 const c=s.returnTo;if(!c)return;changeMode(4);Object.assign(cam,c);$('event').hidden=true
}
function checkEvent(){
 if(!s.active)return;
 const p=s.r.parts.find(p=>p.type!=='move');
 if(!p||cfg.policy==='skip'||s.t>=p.until){
  $('event').hidden=true;
  if(s.returnTo)backToMap();
  return;
 }
 if(s.mode!==4||s.seen||cfg.notice==='off'){
  if(s.mode!==4||cfg.notice==='off')$('event').hidden=true;
  return;
 }
 const rate=s.rate*flightTools.factor();
 const until=remaining(s.r,s.t,rate,cfg.policy)-remaining(s.r,p.t,rate,cfg.policy);
 if(until>5)return;
 s.seen=true;
 if(cfg.notice==='auto'){watch();return}
 $('event').hidden=false;$('event').innerHTML=p.label+(cfg.notice==='ask'?' <button id="watch">返回观看</button>':'')+' <button id="dismiss">关闭</button>';
 if($('watch'))$('watch').onclick=watch;$('dismiss').onclick=()=>$('event').hidden=true;
}
function locate(){changeMode(s.active?s.lastMode:3)}
function zoom(scale,x=W/2,y=H/2){
 if(s.mode===0)changeMode(4);
 if(s.mode===4){zoomAt(x,y,scale);return}
 if(cfg.auto){s.bias=cfg.bias=clamp(s.bias*scale,.005,18)}
 else{s.lock=clamp(s.lock*scale,fit().z*.05,160);cfg.locked=s.lock/fit().z}
 persist();
}
function pickBody(b){
 const el=$('bodyInfo');el.hidden=false;el.style.left=clamp(b.x+20,10,W-232)+'px';el.style.top=clamp(b.y+15,66,H-161)+'px';
 el.innerHTML='<div class="title"><h2>'+b.name+'</h2><button id="hideBody">'+icon('x')+'</button></div><p>'+b.info+'</p><button id="near">近看天体</button><button id="resetMap">全程概览</button>';
 $('near').onclick=()=>{closeMenu();changeMode(4);const o=moving?.id===b.id?moving:scenes[s.scene].bodies.find(x=>x.id===b.id)||scenes[s.scene].legs?.flatMap(l=>[l.from,l.to]).find(x=>x.id===b.id),box=fit();if(!o)return;Object.assign(cam,{cx:o.x,cy:o.y,x:box.x,y:box.y,z:Math.min(118,Math.min(W,H)*.26/o.r),a:0,tilt:0})};
 $('hideBody').onclick=closeMenu;$('resetMap').onclick=()=>{closeMenu();changeMode(0)}
}
function tap(x,y){
 if(flightTools.pick(x,y))return;
 const pt={x,y};
 for(const h of hitRoutes)if(h.w&&Math.abs(x-h.x)<h.w/2&&Math.abs(y-h.y)<15)return selectRoute(h.index);
 const b=hitBodies.findLast(b=>dist(b,pt)<Math.max(b.r,10));
 if(b)return pickBody(b);
 const hits=hitRoutes.filter(h=>h.points?.some(k=>dist(k,pt)<10));
 if(hits.length===1)selectRoute(hits[0].index);
 else if(hits.length)menu('common','此段可选航线',hits.map(h=>choice(s.routes[h.index].name,s.routes[h.index].lane,s.r.index===h.index,()=>selectRoute(h.index))));
}
canvas.onwheel=e=>{e.preventDefault();closeMenu();zoom(Math.exp(-clamp(e.deltaY,-220,220)*.0021),e.clientX,e.clientY)};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{closeMenu();canvas.setPointerCapture(e.pointerId);anchor={x:e.clientX,y:e.clientY,rotate:e.button===2||e.shiftKey,a:cam.a,tilt:cam.tilt,drag:false,p:world(e.clientX,e.clientY)}};
canvas.onpointermove=e=>{
 if(!anchor)return;
 if(!anchor.drag&&Math.hypot(e.clientX-anchor.x,e.clientY-anchor.y)<4)return;
 if(!anchor.drag){anchor.drag=true;canvas.style.cursor='grabbing'}
 const dx=e.clientX-anchor.x,dy=e.clientY-anchor.y;
 if(s.active&&s.mode>0&&s.mode<4){
  if(anchor.rotate){
   s.orbit={a:wrap(anchor.a+dx*.006),tilt:clamp(anchor.tilt-dy*.005,0,56*rad)};
   cam.a=s.orbit.a;cam.tilt=s.orbit.tilt;return;
  }
  if(Math.hypot(dx,dy)<clamp(Math.min(W,H)*.115,44,112)){
   s.peek={x:dx,y:dy};return;
  }
 }
 if(s.mode!==4)changeMode(4);
 if(anchor.rotate){
  cam.a=wrap(anchor.a+(e.clientX-anchor.x)*.006);
  cam.tilt=clamp(anchor.tilt-(e.clientY-anchor.y)*.005,0,56*rad);
  return;
 }
 const p=world(e.clientX,e.clientY);cam.cx+=anchor.p.x-p.x;cam.cy+=anchor.p.y-p.y
};
function releaseCamera(){s.peek=null;anchor=null;canvas.style.cursor='grab';refresh()}
canvas.onpointerup=e=>{if(anchor&&!anchor.drag&&!anchor.rotate)tap(e.clientX,e.clientY);releaseCamera()};
canvas.onpointercancel=canvas.onlostpointercapture=releaseCamera;
$('switch').onclick=$('endpoints').onclick=sceneMenu;
$('settings').onclick=$('prefs').onclick=preferences;
$('layers').onclick=()=>menu('layers','星图图层',[option('labels','天体名称'),option('orbits','近轨参考线与卫星交会'),option('rings','相对距离环'),option('gravity','引力范围示意'),option('traffic','模拟交通'),note('辅助环按本图尺度绘制，仅供导航示意。')]);
$('about').onclick=about;$('launch').onclick=()=>start();$('preview').onclick=()=>start(true);
$('collapse').onclick=()=>{s.collapsed=!s.collapsed;changeLayout()};
$('wide').onclick=$('restore').onclick=()=>{s.immersive=!s.immersive;changeLayout()};
$('close').onclick=closeMenu;
$('steps').onclick=steps;$('island').onclick=()=>s.active?steps():sceneMenu();
$('fit').onclick=()=>changeMode(0);$('locate').onclick=$('resume').onclick=locate;$('compass').onclick=()=>{if(s.mode===4){cam.a=0;cam.tilt=0}else changeMode(3)};
$('toChart').onclick=mission.close;
$('mode').onclick=()=>menu('modes','视角模式',viewModes.map((name,i)=>choice(name,['查看完整航程','倾斜视角 · 速度前瞻','舰首朝上','保持星图方向','滚轮定点缩放 · 右键拖动旋转与俯仰'][i],s.mode===i,()=>changeMode(i))));
$('plus').onclick=()=>zoom(1.45);$('minus').onclick=()=>zoom(1/1.45);
$('pause').onclick=playPause;$('exit').onclick=exit;
$('skip').onclick=()=>{if(!mission.locked)jump(s.frame.p.until)};
$('rate').onclick=()=>menu('rate','播放倍速',rates.map(n=>choice(n+'×',null,n===s.rate,()=>{if(mission.locked)mission.rate(n);else{s.rate=n;hud()}})));
$('seek').oninput=e=>!mission.locked&&jump(+e.target.value*s.r.total/10000);
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#menu,#settings,#prefs,#switch,#endpoints,#mode,#layers,#steps,#rate,#about,#island,#bodyInfo'))closeMenu()});
window.onkeydown=e=>{
 if(e.key==='Escape'){e.preventDefault();if(opened||!$('bodyInfo').hidden)closeMenu();else if(s.immersive)$('restore').click();else if(s.active)exit();else if(s.mode)changeMode(0);else $('toChart').click();return}
 if(e.target.matches('select,input:not(#seek)'))return;
 if(e.code==='Space'&&s.active&&!e.target.closest('button')){e.preventDefault();playPause()}
 if(['KeyQ','KeyE'].includes(e.code)){changeMode(4);cam.a=wrap(cam.a+(e.code==='KeyQ'?-1:1)*5*rad)}
 if(e.code==='KeyI')$('wide').click();if(e.code==='KeyF')locate();
 if(e.key==='+'||e.key==='=')zoom(1.45);if(e.key==='-')zoom(1/1.45);
};
let last=0,paintedAt=0,pendingFrame=0,sleeping=true;
// Inputs, host updates and camera easing share one outstanding frame.
function refresh(){
 if(!initialized||pendingFrame||document.hidden)return;
 if(sleeping){last=performance.now();sleeping=false}
 pendingFrame=requestAnimationFrame(tick)
}
for(const eventName of ['pointerdown','pointermove','wheel','click','input','keydown','resize']){
 window.addEventListener(eventName,e=>{if(eventName!=='pointermove'||anchor)refresh()},{passive:true,capture:true});
}
function tick(ms){
 pendingFrame=0;
 if(document.hidden)return;
 if(ms-paintedAt<(s.active&&!s.paused?1000/cfg.cap-1:29)){refresh();return}
 paintedAt=ms;const dt=Math.max(0,(ms-last)/1000);last=ms;
 if(!s.paused)time+=Math.min(.12,dt);
 if(s.active&&!s.paused&&flightTools.away)flightTools.advance(dt);
 else if(s.active&&!s.paused&&!mission.locked){
  s.t=advance(s.r,s.t,dt,s.rate*flightTools.factor(),cfg.policy);sync();checkEvent();if(s.scene===4 && s.paused)mission.nextLeg();
 }
 const easing=draw(s.frame,Math.min(.18,dt));
 if(!s.paused||easing)refresh();else sleeping=true;
}
document.addEventListener('visibilitychange',()=>{last=performance.now();refresh()});
if(window!==parent){document.body.classList.add('connecting');document.body.inert=true}
prepare().then(()=>{
 resize();changeLayout();s.lock=cfg.locked*fit().z;initialized=true;build();mission.connect();
 window.onresize=()=>{resize();if(!cfg.auto)s.lock=cfg.locked*fit().z;draw(s.frame,0,true)};
 document.body.dataset.ready='yes';last=performance.now();refresh()
}).catch(err=>{console.error(err);toast('资源加载失败，请重新打开试航包')});
