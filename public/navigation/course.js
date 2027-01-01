'use strict';
// Scene 4 receives only public transfer data. Orders and the official clock
// stay in the main window. A preview runs entirely on the local animation clock.
const mission=(()=>{
 let info, plan, leg=0, demo=true, finished=false, pending=false, committing=false;
 let places=new Map(),fleetState='',fleetWait=0,fleetRoad;
 const send=(type,data={})=>parent.postMessage({type,...data},location.origin);
 const locked=()=>!!plan?.locked;
 const name=id=>places.get(id)?.name||id;
 const sum=(legs,key)=>legs.reduce((a,b)=>a+b[key],0);
 const serial=date=>new Date(date).toISOString().slice(0,16).replace('T',' ');
 const get=(i=leg)=>plan.selected[i];
 function update(changes={},path=plan.path){
  if(locked()||committing)return;
  demo=false;
  pending=true;
  $('launch').disabled=true;
  send('course-plan',{profile:{...plan.profile,...changes},path});
 }
 function bodyFor(id,x,y){
  const p=places.get(id);
  const kind=p.kind==='sun'&&id!=='sun'?'red':['sun','planet'].includes(p.kind)?id:p.kind==='moon'?
    (['moon','io','europa'].includes(id)?id:'moon'):'port';
  const radius=kind==='sun'||kind==='red'?74:p.kind==='planet'?clamp(36*(p.radius/6371)**.38,25,82):
    kind==='port'?18:clamp(19*Math.sqrt(p.radius/1700),7,25);
  return body(id,p.name,x,y,radius,kind,
   (kind==='red'?'恒星位置与外观示意':p.radius?'半径约 '+p.radius.toLocaleString()+' km':'虚构设施')+
   (p.host!==id?' · '+name(p.host)+'轨道':'')+
   (p.kind==='moon'&&!['moon','europa'].includes(id)?' · 替代纹理':''));
 }
 // Both ends are fixed orbit-entry points. The three arcs share departure and
 // braking tangents. Their middle portions separate, even on very short hops.
 function geometry(row,index){
  const a=bodyFor(row.from,122,482),b=bodyFor(row.to,821,159);
  const bodies=[a,b];
  const add=(id,x,y)=>{if(!bodies.some(v=>v.id===id))bodies.push(bodyFor(id,x,y))};
  const from=places.get(a.id),to=places.get(b.id);
  if(row.local && from.host!==a.id && to.host!==b.id) add(from.host,468,158);
  else {
   if(from.host!==a.id)add(from.host,156,241);
   if(to.host!==b.id)add(to.host,780,440);
  }
  // Neighbouring legs share a transfer point in the same chart coordinates.
  const join=o=>[o.x-.42*(o.r+42),o.y-.91*(o.r+42)];
  const launch=index?join(a):[a.x+.72*(a.r+31),a.y-.72*(a.r+31)];
  const via=index<plan.selected.length-1;
  const arrival=via?join(b):[b.x-.75*(b.r+30),b.y+.67*(b.r+30)];
  const shared=[launch,[284,index?327:379]];
  const end=[via?[605,158-b.r*.55]:[664,249],arrival];
  const curves=[
   [...shared,[388,349],[487,346],[568,320],...end],
   [...shared,[392,462],[510,473],[599,382],...end],
   [...shared,[349,286],[465,252],[574,253],...end]
  ];
  for(const body of bodies){body.x+=699*index;body.y-=323*index}
  return {bodies,curves:curves.map(line=>line.map(([x,y])=>[x+699*index,y-323*index]))};
 }
 function makeRoute(row,points){
  const base=track(points),total=row.seconds;
  const line=row.bypassed?bypassLine(base,row.variant===1?-1:1):base;
  const at=t=>{
   const q=clamp(t)*512,i=Math.min(511,Math.floor(q));
   return mix(row.table[i],row.table[i+1],q-i);
  };
  const names=['驶离'+row.fromName,plan.fleet?'沿订单航线巡航':row.local?'近轨转移':'进入行星际航道',
    row.variant===1?'沿外弧减推滑行':row.variant===2?'通过快速航道':'调整进近航向','接入'+row.toName+'轨道'];
  // Stage changes follow the integrated displacement, including flybys.
  const reach=fraction=>{
   let lo=0,hi=1;
   for(let k=0;k<16;k++){const m=(lo+hi)/2;if(at(m)<fraction)lo=m;else hi=m}
   return (lo+hi)/2;
  };
  const bounds=[0,reach(.085),reach(row.local?.61:.72),reach(.925),1];
  const parts=names.map((label,i)=>{
   const a=bounds[i],b=bounds[i+1],from=at(a),end=at(b);
   return {label,t:a*total,until:b*total,duration:(b-a)*total,from,end,type:'move',
    motion:q=>end>from?clamp((at(mix(a,b,q))-from)/(end-from)):0};
  });
  const {period,host}=places.get(row.to);
  return {...row,scene:4,period,host,name:row.lane,lane:row.laneId+' · '+row.congestion,
    index:row.variant,parts,line,at:line.at,total,color:colors[row.variant]};
 }
 function showLeg(index){
  leg=index;
  const row=get(),geo=geometry(row,index);
  scenes[4]={name:row.fromName+' → '+row.toName,area:plan.fleet?'私舰航程':row.local?'近轨转移':'太阳系',
    from:row.from,to:row.to,bodies:geo.bodies,index,
    legs:plan.selected.map((item,i)=>{
     const data=geometry(item,i);
     const base=track(data.curves[item.variant]);
     return {line:item.bypassed?bypassLine(base,item.variant===1?-1:1):base,from:data.bodies[0],to:data.bodies[1]};
    })};
  s.scene=4;
  s.routes=plan.variants.map((list,i)=>makeRoute(i===row.variant?row:list[leg],geo.curves[i]));
  s.r=s.routes[row.variant];s.t=0;
  s.frame=frame(s.r,0);
  $('ticks').innerHTML=s.r.parts.slice(1).map(p=>'<i style="left:'+p.t/s.r.total*100+'%"></i>').join('');
 }
 function classic(){
  $('legTools').hidden=true;
  $('planner').classList.remove('custom');
  $('switch').textContent='切换航程 ⇄';
  $('seek').disabled=false;
  $('launch').disabled=false;
  $('launch').textContent='开始导航';
  $('exit').textContent='返回选线';
  $('skip').hidden=false;
  $('pause').hidden=false;
 }
 function render(){
  if(!plan)return;
  const continuing=locked()&&s.scene===4&&s.active&&!s.preview;
  const active=plan.live;
  const row=active?.leg??0;
  showLeg(row);
  const first=get(0),lastRow=plan.selected.at(-1);
  s.active=locked();s.paused=!active?.playing;s.preview=false;s.rate=plan.profile.rate;
  s.t=active?.elapsed??0;
  cfg.pace=plan.profile.pace;
  $('planner').classList.add('custom');
  $('switch').textContent='编辑航程 ⇄';
  $('legTools').hidden=false;
  $('drive').textContent=info.drives[plan.profile.drive]+' ›';
  $('journey').textContent=plan.selected.length+' 段 · 详情 ›';
  $('startName').textContent=first.fromName;
  $('endName').textContent=lastRow.toName;
  $('count').textContent='3 条航线 · '+(plan.path.length-2)+' 途经点';
  $('paceName').textContent=paceNames[plan.profile.pace];
  $('routes').replaceChildren(...s.routes.map((r,i)=>{
   const selected=r===s.r;
   const rows=selected?plan.selected:plan.variants[i];
   r.difference=Math.round((sum(rows,'seconds')-sum(plan.selected,'seconds'))/s.rate);
   const b=document.createElement('button');
   b.className='route'+(selected?' on':'');
   b.style.setProperty('--c',r.color);b.setAttribute('aria-pressed',String(selected));
   b.innerHTML='<b><i class="sample"></i>'+r.name+'</b><strong>'+clockText(sum(rows,'seconds')/s.rate)+'</strong>'+
    '<small>'+rangeText(sum(rows,'km'))+'<span>·</span>'+sum(rows,'fuel')+' kg<span>·</span>'+(r.incident||r.congestion)+'</small>';
   b.title=summary(rows);
   b.onclick=()=>choose(i);
   return b;
  }));
  $('launch').disabled=false;
  $('launch').textContent=info.official?'核对并启航':'开始模拟导航';
  $('seek').disabled=locked();$('skip').hidden=locked();$('pause').hidden=false;
  $('exit').textContent=plan.fleet?'返回航务':locked()?'暂停并返回':'返回选线';
  $('about').querySelector('span').textContent=plan.fleet?'私舰导航 · 航务订单计时':(info.official?'正式航行':'自由试航')+' · 模拟星历 '+serial(first.start).slice(0,10);
  s.returnTo=null;s.seen=false;
  changeLayout();
  if(!continuing)changeMode(locked()?1:0);
  sync();refresh();draw(s.frame,0,!continuing);
 }
 function choose(variant){
  if(!locked())update({variant,overrides:plan.profile.overrides.map(x=>({...x,variant}))});
 }
 // Integrate the same seeded speed samples used by the navigation clock.
 // This is a game estimate in a shared inertial frame, without gravity.
 function clocks(rows){
  let earth=0,ship=0;
  for(const r of rows){
   const t=r.days*86400/(r.table.length-1);
   earth+=r.days*86400;
   for(let i=1;i<r.table.length;i++){
    const beta=(r.table[i]-r.table[i-1])*r.km/t/299792.458;
    if(beta>=1)return '该速度超出舰钟估算范围';
    ship+=t*Math.sqrt(1-beta*beta);
   }
  }
  return '地球参考时间 '+(earth/3600).toFixed(3)+' h　·　舰上 '+(ship/3600).toFixed(3)+' h\n预计时差 '+Math.max(0,earth-ship).toFixed(3)+' 秒 · 仅估算航速影响';
 }
 function summary(rows=plan.selected){
  if(plan.fleet)return rows.map(row=>row.fromName).concat(rows.at(-1).toName).join(' → ')+'\n私舰订单 · 途经站与结算以航务中心为准';
  const duration=sum(rows,'seconds')/s.rate;
  return rows.map(row=>row.fromName).concat(rows.at(-1).toName).join(' → ')+
   '\n'+rangeText(sum(rows,'km'))+'　·　预计等待 '+clockText(duration)+'　·　'+s.rate+'×'+
   '\n推进剂 '+sum(rows,'fuel')+' kg　·　电力 '+sum(rows,'power').toFixed(3)+' GWh'+
   '\n模拟出发 '+serial(rows[0].start)+' UTC\n预计交会 '+serial(rows[0].start+sum(rows,'days')*86400000)+' UTC\n'+clocks(rows);
 }
 function confirmStart(){
  if(!plan||pending||committing||locked())return;
  menu('verify','正式航行',[
   note(summary()),note('按当前账户的模拟星历规划。推进剂与电力为试算，公共星舰暂不计费。确认后将创建航行订单。'),
   choice('确认启航','使用所选航线与推进方式',true,()=>{committing=true;$('launch').disabled=true;send('course-start')}),
   choice('继续选线','保留当前配置',false,()=>{})
  ]);
 }
 function picker(title,entries,current,fn){
  const row=document.createElement('label'),select=document.createElement('select');
  row.className='row';row.textContent=title;
  entries.forEach(([id,label])=>select.add(new Option(label,id)));
  select.value=String(current);select.onchange=()=>fn(select.value);row.append(select);
  return row;
 }
 function editor(){
  if(!plan||locked()||committing)return;
  let path=[...plan.path],undo=[],redo=[];
  function save(next){undo.push([...path]);redo=[];path=next;show()}
  function show(){
   const items=[];
   const options=info.list.map(v=>[v.id,v.name+(v.english?' · '+v.english:'')]);
   const search=document.createElement('input');search.type='search';search.placeholder='筛选天体、卫星与站点';search.className='filterStops';
   items.push(search);
   path.forEach((id,i)=>{
    const label=i===0?'起点':i===path.length-1?'终点':'途经 '+i;
    if(!i&&info.official){items.push(note('当前停靠　'+name(id)));return}
    const row=picker(label,options,id,v=>save(path.map((x,j)=>j===i?v:x)));
    row.classList.add('stopRow');
    if(i>0&&i<path.length-1){
     const remove=document.createElement('button');remove.textContent='×';remove.ariaLabel='移除途经点';
     remove.onclick=()=>save(path.filter((_,j)=>i!==j));row.append(remove);
     row.draggable=true;
     row.ondragstart=e=>e.dataTransfer.setData('text/plain',String(i));
     row.ondragover=e=>e.preventDefault();
     row.ondrop=e=>{e.preventDefault();const n=Number(e.dataTransfer.getData('text/plain'));
      if(Number.isInteger(n)&&n>0&&n<path.length-1){const next=[...path];next.splice(i,0,next.splice(n,1)[0]);save(next)}};
    }
    items.push(row);
   });
   search.oninput=()=>{
    const query=search.value.toLowerCase().trim();
    for(const el of items)if(el.matches('.stopRow')) {
     const select=el.querySelector('select'),id=select.value;
     select.replaceChildren(...options.filter(([key,text])=>key===id||text.toLowerCase().includes(query)).map(([key,text])=>new Option(text,key)));
     select.value=id;
    }
   };
   if(path.length<14)items.push(choice('＋ 添加途经点','最多 12 个，可拖动排序',false,()=>{
    const next=[...path];next.splice(-1,0,options.find(([id])=>!next.includes(id))[0]);save(next)
   }));
   if(undo.length)items.push(choice('撤销',null,false,()=>{redo.push(path);path=undo.pop();show()}));
   if(redo.length)items.push(choice('重做',null,false,()=>{undo.push(path);path=redo.pop();show()}));
   if(path.some((id,i)=>id===path[i-1]))items.push(note('相邻站点不能相同'));
   else items.push(choice('比较可行航线',path.map(name).join(' → '),true,()=>update({overrides:[],pace:cfg.pace},path)));
   if(!info.official)items.push(choice('切换预设场景','含星际折跃与黑洞穿越',false,()=>{demo=true;build(0);sceneMenu()}));
   closeMenu();menu('edit','编辑航程',items);
  }
  show();
 }
 function drivesMenu(){
  const opts=info.drives.map((label,i)=>[i,label]);
  const p=plan.profile, next=structuredClone(p);
  const items=[
   picker('默认推进',opts,p.drive,v=>next.drive=+v),
   picker('播放倍速',rates.map(n=>[n,n+'×']),p.rate,v=>next.rate=+v),
   note('离子推进节省推进剂，聚变推进缩短时间。自动推荐根据航线分配。')
  ];
  for(const [i,r] of plan.selected.entries()){
   const entry=next.overrides.find(x=>x.leg===i);
   const set=(field,value)=>{
    let o=next.overrides.find(x=>x.leg===i);
    if(!o){o={leg:i,drive:next.drive,variant:next.variant};next.overrides.push(o)}
    o[field]=value;
   };
   items.push(picker((i+1)+' · '+r.toName,[[-1,'沿用默认'],...opts],entry?.drive??-1,v=>{
    if(+v<0)next.overrides=next.overrides.filter(x=>x.leg!==i);else set('drive',+v)
   }));
   if(info.captain)items.push(picker('分段航道',plan.variants.map((a,j)=>[j,a[i].lane]),entry?.variant??p.variant,v=>set('variant',+v)));
  }
  items.push(choice('应用并重新试算','同步距离、用时与能源',true,()=>update(next)));
  const key='astra-course-presets-'+info.key;
  let saved=[];
  try{saved=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(saved))saved=[]}catch{}
  const max=info.captain?8:3;
  items.push(choice('保存分段配置','保留最近 '+max+' 套',false,()=>{
   try{localStorage.setItem(key,JSON.stringify([{title:plan.path.map(name).join(' → '),next},...saved].slice(0,max)));toast('配置已保存')}catch{toast('保存失败')}
  }));
  for(const item of saved){
   const btn=choice('应用已存配置','按航段顺序载入',false,()=>update(item.next));
   btn.querySelector('small').textContent=item.title;items.push(btn);
  }
  menu('drives','推进与节奏',items);
 }
 const forecast=r=>r.warning?(r.incident||'航道事件')+(r.warning===2?' · 受阻预警':' · 缓行预警'):r.congestion;
 function compareNext(){
  const index=leg,next=get(index+1),options=plan.upcoming;
  const details=r=>forecast(r)+' · '+r.driveName+' · '+clockText(r.seconds/s.rate)+' · '+r.fuel+' kg · '+r.power+' GWh · 风险指数 '+r.risk.toFixed(2);
  const items=options.map((r,i)=>{
   const selected=r.laneId===next.laneId;
   const button=choice(r.laneId+' '+r.lane+(selected?' · 已选':'')+(!i?' · 避险优先':''),details(r),selected,()=>{
    menu('verifyLane','确认调整下一段',[
     note(next.fromName+' → '+next.toName+'\n'+next.laneId+' → '+r.laneId+'\n'+details(r)),
     note('保留本段航行进度和全部停靠点。后续交会时间与用量将重新估算。'),
     choice('确认改用 '+r.laneId,null,true,()=>send('course-lane',{leg:index,laneId:r.laneId})),
     choice('返回比较',null,false,compareNext)]);
   });
   button.disabled=selected;
   return button;
  });
  menu('nextLane','下一段 · '+next.fromName+' → '+next.toName,[
   note('按预警等级、路况和风险排序，均为本地模拟。'),...items]);
 }
 function timeline(){
  const rows=plan.selected;
  const items=[note(summary())];
  if(locked()&&!finished&&plan.upcoming?.length&&get(leg+1)){
   const next=get(leg+1),best=plan.upcoming[0];
   const suggestion=next.warning>best.warning?' · 建议改用 '+best.laneId:'';
   items.push(choice('调整下一段航道',next.laneId+' · '+forecast(next)+suggestion,false,compareNext));
  }
  if(s.active&&!plan.fleet){
   const row=get(),fraction=s.t/row.seconds;
   const km=row.km*s.frame.travelled+sum(rows.slice(0,leg),'km');
   const spent=rows.slice(0,leg);
   const amount=key=>sum(spent,key)+row[key]*s.frame.travelled;
   items.push(note('当前星历 '+serial(row.start+row.days*fraction*86400000)+' UTC\n已航行 '+rangeText(km)+'　·　推进剂试算 '+amount('fuel').toFixed(1)+' kg　·　用电 '+amount('power').toFixed(3)+' GWh'));
  }
  for(const [i,r] of rows.entries()){
   const title=(i+1)+'　'+r.fromName+' → '+r.toName;
   const detail=plan.fleet?r.driveName+' · '+rangeText(r.km)+' · '+clockText(r.seconds/s.rate):r.laneId+' · '+r.lane+' · '+r.driveName+' · '+(r.bypassed?'旁路通行':forecast(r))+'\n'+clockText(r.seconds/s.rate)+' · '+rangeText(r.km)+' · '+r.fuel+' kg · 风险指数 '+r.risk.toFixed(2);
   const b=choice(title,detail,i===leg,()=>{
    if(locked())return;
    if(!s.active)start(true);
    s.paused=true;showLeg(i);jump(0);
   });
   if(locked())b.disabled=true;
   items.push(b);
  }
  if(s.active&&!locked())for(const p of s.r.parts)items.push(choice(p.label,clockText(p.t),p===s.frame.p,()=>jump(p.t)));
  if(plan.fleet&&fleetRoad)items.push(note('本段模拟路况 · '+fleetRoad.label+' · 风险指数 '+fleetRoad.risk.toFixed(2)+'。路况提示不会变更私舰订单。'));
  if(plan.fleet)items.push(note('返回航务中心办理经停、改航与结算。关闭此画面不改变订单状态。'));
  else if(locked())items.push(note(finished?'已停靠并更新账户位置。':'正式航行由订单计时。需要改航时，暂停返回后选择新终点。'));
  items.push(note('轨道位置与交会为估算，风险与路况为本地模拟。'));
  menu('trip','航程时间轴',items);
 }
 function hudInfo(){
  const row=get(),future=plan.selected.slice(leg+1);
  const total=sum(plan.selected,'seconds');
  if(plan.fleet){
   const status={paused:'已暂停',arrival:'待抵达结算',stop:'经停待确认',reroute:'改航待确认'};
   const wait=!['running','paused',''].includes(fleetState);
   setText('next',(leg+1)+'/'+plan.selected.length+' · '+row.laneId+' · '+row.driveName+(fleetRoad?' · '+fleetRoad.label:''));
   if(status[fleetState])setText('status',status[fleetState]);
   setText('eta',clockText(fleetWait));
   if(wait){setText('now',status[fleetState]);setText('cue','返回航务中心继续办理')}
   $('pause').hidden=wait;$('rate').disabled=wait;
   return;
  }
  const currentDate=row.start+row.days*86400000*s.t/row.seconds;
  const stamp=serial(currentDate).slice(0,10);
  const infoLine=(locked()?'正式航行':s.preview?'航线预览':'自由试航')+' · 模拟星历 '+stamp;
  const about=$('about').querySelector('span');
  if(about.textContent!==infoLine)about.textContent=infoLine;
  const left=row.seconds-s.t+sum(future,'seconds');
  setText('eta',clockText(left/s.rate/flightTools.factor()));
  setText('left',rangeText(row.km*(1-s.frame.travelled)+sum(future,'km')));
  setText('next',(leg+1)+'/'+plan.selected.length+'　'+row.laneId+' · '+(row.bypassed?'旁路':row.incident||row.congestion)+' · '+row.driveName);
  setText('elapsed',clockText(Math.floor(total-left))+' / '+clockText(total));
  if(!left)setText('cue',locked()?(finished?'正式航程已完成':'正在确认停靠'):'模拟航程结束 · 可重放');
  if(locked()){
   $('pause').hidden=finished;
   $('rate').disabled=finished;
   if(finished){setText('exit','返回星舰');setText('status','已停靠')}
  }
 }
 function nextLeg(){
  if(leg>=plan.selected.length-1)return false;
  showLeg(leg+1);s.paused=false;sync();refresh();return true;
 }
 function classicExit(){if(parent!==window)send('course-exit');else changeMode(0)}
 function connect(){
  if(parent===window)return;
  $('drive').onclick=drivesMenu;$('journey').onclick=timeline;
  window.addEventListener('message',e=>{
   if(e.source!==parent||e.origin!==location.origin)return;
   const m=e.data;
   if(m?.type==='course-init'){
    flightTools.setLibraryMarker(m.marker);
    info=m;places=new Map(m.list.map(p=>[p.id,p]));demo=m.demo;
    if(m.fleet){
     $('toChart').querySelector('b').textContent='‹ 航务';
     $('toChart').querySelector('em').textContent='私舰导航';
     $('toChart').title='返回航务中心';
    }else if(m.official){
     $('toChart').querySelector('b').textContent='‹ 星舰';
     $('toChart').querySelector('em').textContent='正式航行';
     $('toChart').title='暂停并返回星舰';
    }
   }
   if(m?.type==='bypass-confirmed')toast('已切入避险旁路 · 站点不变');
   if(m?.type==='lane-changed')toast('下一段已改用 '+m.lane+' · 航程已更新');
   if(m?.type==='course-error'){
    committing=false;$('launch').disabled=false;toast(m.error);
   }
   if(m?.type==='course-plan'){
    plan=m;committing=false;pending=false;document.body.removeAttribute('inert');document.body.classList.remove('connecting');
    if(!demo){closeMenu();render()}
    else if(new URLSearchParams(location.search).has('wormPreview'))flightTools.preview(new URLSearchParams(location.search).get('wormPreview')==='fold');
   }
   if(m?.type==='course-frame'&&locked()){
    if(plan.fleet){
     // A paused order is still polled. Wake up only for a changed snapshot.
     if(flightTools.away&&!m.playing&&leg===m.leg&&s.t===m.elapsed)return;
     if(flightTools.away)flightTools.reset();
     if(!m.playing&&s.paused&&leg===m.leg&&s.t===m.elapsed&&s.rate===m.rate&&s.throttle===m.throttle&&
       fleetState===m.fleetState&&fleetWait===m.wait&&fleetRoad?.until===m.road?.until&&
       fleetRoad?.risk===m.road?.risk&&fleetRoad?.label===m.road?.label)return;
     s.throttle=m.throttle;fleetState=m.fleetState;fleetWait=m.wait;fleetRoad=m.road;
    }
    if(leg!==m.leg)showLeg(m.leg);
    s.rate=m.rate;finished=m.arrived;s.paused=!m.playing;s.t=m.elapsed;
    sync();refresh();
   }
  });
  send('course-ready');
 }
 return {connect,render,editor,choose,classic,confirmStart,timeline,nextLeg,hud:hudInfo,close:classicExit,
  get official(){return !!info?.official},get locked(){return locked()},
  get fleet(){return !!plan?.fleet},
  get road(){return fleetRoad},
  get pilot(){return !!plan?.pilot},
  throttle:value=>send('course-throttle',{value}),
  bypass:()=>send('course-bypass',{leg,laneId:get().laneId}),
  rate:rate=>send('course-rate',{rate}),toggle:()=>send('course-toggle'),
  setPace:pace=>update({pace}),reset:()=>update({pace:1,drive:0,variant:0,rate:1,overrides:[]})};
})();
