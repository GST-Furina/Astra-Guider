'use strict';
// Physical AU vectors and compressed display coordinates stay separate. Measuring
// an object always uses its vector, even when the uncluttered layout is selected.
const solarTools=(()=>{
 const DAY=86400000;
 const toggles={
  lanes:'航道网',traffic:'实时路况 · 本地模拟',rings:'距离环',orbits:'天体轨道',
  gravity:'引力范围',transit:'公交线路图 · 示意',hazard:'危险空域',
  radiation:'辐射强度',stations:'站点与母港',landmarks:'矮行星与观测地标'
 };
 const defaults={...Object.fromEntries(Object.keys(toggles).map(k=>[k,false])),
  names:'zh',density:'normal',brightness:80,epoch:'now',custom:'',ghosts:false,spread:true,unit:'auto',
  velocity:1000,budget:1600,burn:120,cutoff:24,returnTrip:false,range:false,anchor:'earth'};
 const state={...defaults},panels={'layer-panel':'layers','date-panel':'epoch-picker','range-panel':'reach','measure-panel':'layers'};
 const landmarks=[
  {id:'ceres',nameZh:'谷神星',nameEn:'Ceres',radiusKm:476,orbitAu:2.8,period:1682,category:'矮行星',source:'https://science.nasa.gov/dwarf-planets/ceres/'},
  {id:'pluto',nameZh:'冥王星',nameEn:'Pluto',radiusKm:1188.5,orbitAu:39,period:248*365.25,category:'矮行星',source:'https://science.nasa.gov/dwarf-planets/pluto/'},
  ...['L1','L2'].map((key,i)=>({id:'earth-'+key,nameZh:i?'日地 L2 · 韦布附近':'日地 L1',nameEn:'Sun–Earth '+key,
    offset:(i?1:-1)*1500000,category:'拉格朗日点',source:'https://science.nasa.gov/mission/webb/orbit/'})),
  ...observations.objects
 ];
 const links=[['mercury','venus'],['venus','earth'],['earth','moon'],['earth','mars'],['earth','station-tianshu'],
   ['mars','station-tianshu'],['station-tianshu','supply-yuanxing'],['supply-yuanxing','jupiter'],['jupiter','home'],
   ['home','europa'],['jupiter','mothership-ark'],['mothership-ark','saturn'],['saturn','titan'],['saturn','uranus'],['uranus','neptune']];
 let roadData=[],forecastTime;
 function fetchRoads(){
  if(!state.traffic||!data||document.hidden)return;
  const utc=state.epoch==='now'?Date.now():date;
  if(Math.floor(utc/300000)===Math.floor(forecastTime/300000))return;
  forecastTime=utc;
  parent.postMessage({type:'chart-traffic',links,utc},location.origin);
 }
 window.addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='traffic-data'||e.data.utc!==forecastTime)return;
  roadData=e.data.rows;update();
 });
 document.addEventListener('visibilitychange',fetchRoads);
 setInterval(fetchRoads,15000);
 const transit=['earth','station-tianshu','supply-yuanxing','home','mothership-ark','titan'];
 let data,key,date,panel='',nodes=[],previous=[],next=[],reachable=[],localNow,bodyList=[];
 const get=id=>solarBodies.get(id);
 const distance=(p,q)=>SolarOrbit.distance(p.xyz,q.xyz);
 const stamp=t=>new Date(t).toISOString().slice(0,10);
 const caption=b=>state.names==='en'?b.nameEn:b.nameZh;
 const enabled=b=>!b.extra||chosen===b||state[b.landmark?'landmarks':'stations']||nodes.includes(b)||state.range&&state.anchor===b.id;
 function hash(value){
  let seed=7;
  for(const c of value)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  return seed;
 }
 function formatKm(km){
  if(state.unit==='ls')return (km/299792.458).toFixed(2)+' 光秒';
  if(state.unit==='au'||(state.unit==='auto'&&km>1e7))return (km/AU).toFixed(km>1e7?3:7)+' AU';
  return Math.round(km).toLocaleString('en-US')+' km';
 }
 function persist(){
  try{localStorage.setItem(key,JSON.stringify(state))}catch{}
 }
 function showPanel(id){
  panel=id;
  for(const [name,button] of Object.entries(panels)){
   $(name).hidden=name!==panel;
   $(button).setAttribute('aria-expanded',String(panels[panel]===button));
  }
  canvas.style.cursor=panel==='measure-panel'?'crosshair':'grab';
  update();
 }
 function toggle(id){showPanel(panel===id?'':id)}
 function reflect(){
  for(const k of Object.keys(toggles))$('toggle-'+k).checked=state[k];
  for(const k of ['traffic','radiation'])$(k).setAttribute('aria-pressed',String(state[k]));
  $('reach').setAttribute('aria-pressed',String(state.range));
  for(const k of ['spread','ghosts'])$(k).checked=state[k];
  $('return-trip').checked=state.returnTrip;
  for(const k of ['names','density','unit','brightness','velocity','budget','burn','cutoff','anchor'])$(k).value=state[k];
  $('custom-date').value=state.custom||stamp(Date.now());
 }
 function applyDate(){
  localNow=Date.now();
  const inputDate=Date.parse(state.custom+'T00:00:00Z');
  date=state.epoch==='sim'?data.simTimeMs:state.epoch==='custom'?inputDate:localNow;
  if(!Number.isFinite(date)||!SolarOrbit.position('earth',date)){
   date=localNow;
   state.epoch='now';
  }
  $('epoch-picker').querySelector('span').textContent=({sim:'模拟',now:'现实',custom:'自选'})[state.epoch]+' · '+stamp(date);
  $('custom-date').disabled=state.epoch!=='custom';
  const yr=new Date(date).getUTCFullYear();
  $('epoch-status').textContent='UTC '+new Date(date).toISOString().slice(0,16).replace('T',' ')+(yr<1800||yr>2050?' · 宽时段估算':' · 近似星历');
  for(const b of document.querySelectorAll('[data-date]'))b.setAttribute('aria-pressed',String(b.dataset.date===state.epoch));
  $('caption').textContent=(state.spread?'行星均匀展开':'行星方位按星历估算')+'　·　轨道压缩，卫星与设施位置示意';
  const days=date/DAY-10957.5;
  for(const b of solarBodies.values()){
   if(b===sun){b.xyz=[0,0,0];continue}
   if(b.planet||b.id==='home'){
    const host=get(b.planet||'jupiter'),semi=(b.axisKm||265000)/AU;
    const angle=TAU*(days/(b.days||.9)+hash(b.id)%360/360);
    b.xyz=[host.xyz[0]+semi*Math.cos(angle),host.xyz[1]+semi*Math.sin(angle),host.xyz[2]];
    // Spread is only a rendering aid. Physical coordinates stay unchanged.
    const theta=state.spread?b.phase:-angle;
    b.x=host.x+b.r*Math.cos(theta);b.y=host.y+b.r*Math.sin(theta);
   }else if(b.altitude){
    const earth=get('earth'),a=TAU*days*16+b.longitude,km=earth.radiusKm+b.altitude;
    b.xyz=[earth.xyz[0]+km/AU*Math.cos(a),earth.xyz[1]+km/AU*Math.sin(a),earth.xyz[2]];
    const theta=state.spread?b.longitude:-a;
    b.x=earth.x+b.r*Math.cos(theta);b.y=earth.y+b.r*Math.sin(theta);
   }else if(b.offset){
    const earth=get('earth'),ang=Math.atan2(earth.y,earth.x);
    const scale=1+b.offset/AU/Math.hypot(...earth.xyz);
    b.xyz=earth.xyz.map(x=>x*scale);
    b.x=earth.x+Math.cos(ang)*Math.sign(b.offset)*46;
    b.y=earth.y+Math.sin(ang)*Math.sign(b.offset)*46;
    // Webb is shown at the nominal L2 distance. Separate its icon from L2,
    // without inventing an instantaneous position for the halo orbit.
    if(b.id==='webb'){b.x-=17*Math.sin(ang);b.y+=17*Math.cos(ang)}
   }else{
    const angle=b.landmark?(days/b.period+hash(b.id)%360/360)*TAU:hash(b.id)%360*rad+days*TAU/(365.25*b.orbitAu**1.5);
    b.xyz=SolarOrbit.position(b.id,date)||[b.orbitAu*Math.cos(angle),b.orbitAu*Math.sin(angle),0];
    const theta=state.spread?b.phase:-Math.atan2(b.xyz[1],b.xyz[0]);
    b.x=b.r*Math.cos(theta);b.y=b.r*Math.sin(theta);
   }
  }
  if(chosen!==sun&&!$('details').hidden){
   flight=null;chart.x=chosen.x;chart.y=chosen.y;
  }
  update();
 }
 function init(config){
  data=config;
  key='astra:solar-display:1:'+data.profileKey;
  try{
   const saved=JSON.parse(localStorage.getItem(key))||{};
   for(const [k,v] of Object.entries(defaults))if(typeof saved[k]===typeof v)state[k]=saved[k];
  }catch{}
  if(!['now','sim','custom'].includes(state.epoch))state.epoch='now';
  if(!state.custom)state.custom=stamp(Date.now());
  for(const b of solarBodies.values()){
   const host=b.planet?get(b.planet):sun;
   b.phase=Math.atan2(b.y-host.y,b.x-host.x);
  }
  const facilities=[...data.stations,{id:'home',kind:'port',nameZh:'木星母港',nameEn:'Home Port',fictional:true}];
  [...facilities,...landmarks].forEach((item,i)=>{
   const landmark=!!item.category;
   const b={...item,landmark,extra:true,moons:[],r:item.ring??[222,254,299,16,237,551,0,0][i],phase:item.longitude??[.1,2.1,4,2,-.53,2.94,0,0][i]};
   solarBodies.set(b.id,b);
   const btn=document.createElement('button'),description=document.createElement('span');
   btn.className='object';btn.dataset.object=b.id;description.textContent=b.category||'虚构设施';btn.append(b.nameZh,description);
   btn.onclick=()=>{showPanel('');focusBody(b)};
   $('objects').append(btn);
  });
  bodyList=[...solarBodies.values()].sort((a,b)=>Number(!!a.planet)-Number(!!b.planet));
  for(const b of bodyList){
   const label=b.nameZh+' · '+b.nameEn;
   $('anchor').add(new Option(label,b.id));
   $('pick-node').add(new Option(label,b.id));
  }
  if(!get(state.anchor))state.anchor='earth';
  $('pick-node').value=get(data.originId)?data.originId:'earth';
  for(const url of new Set(['https://ssd.jpl.nasa.gov/planets/approx_pos.html','https://ssd.jpl.nasa.gov/planets/phys_par.html',
    'https://en.wikipedia.org/wiki/List_of_natural_satellites',...landmarks.map(b=>b.source),
    'https://www.nasa.gov/missions/station/iss-research/why-do-research-on-the-international-space-station/',
    'https://www.solarsystemscope.com/textures/','https://creativecommons.org/licenses/by/4.0/',
    'https://svs.gsfc.nasa.gov/4851/','https://science.nasa.gov/image-detail/pia19048-europa-stunning-surface/'])){
    const p=document.createElement('p');p.textContent=url;$('sources').append(p);
  }
  $('sources').prepend('星空 NASA SVS / ESA Gaia，木卫二 NASA / JPL-Caltech / SETI Institute。Solar System Scope 纹理经球面投影与调色，CC BY 4.0。其余小天体用替代材质。辐射、引力及路况为游戏示意。');
  for(const [id,title] of Object.entries(toggles)){
   const label=document.createElement('label'),input=document.createElement('input');
   input.id='toggle-'+id;input.type='checkbox';label.append(input,title);
   input.onchange=()=>{state[id]=input.checked;reflect();update()};
   $('layer-list').append(label);
  }
  for(const id of ['traffic','radiation'])$(id).onclick=()=>{state[id]=!state[id];reflect();update()};
  for(const id of ['names','density','unit','brightness','anchor']){
   $(id).oninput=()=>{state[id]=id==='brightness'?+$(id).value:$(id).value;update()};
  }
  for(const id of ['velocity','burn','budget','cutoff']){
   const el=$(id);
   el.oninput=()=>{if(el.value)state[id]=clamp(+el.value,+el.min,+el.max);update()};
   el.onchange=()=>el.value=state[id];
  }
  $('return-trip').onchange=()=>{state.returnTrip=$('return-trip').checked;update()};
  $('restore-layers').onclick=()=>{
   const {epoch,custom}=state;
   Object.assign(state,defaults,{epoch,custom});
   reflect();applyDate();announce('已恢复默认图层');
  };
  $('epoch-picker').onclick=()=>toggle('date-panel');
  $('layers').onclick=()=>toggle('layer-panel');
  $('reach').onclick=()=>{state.range=true;reflect();toggle('range-panel')};
  $('reach-from').onclick=()=>{state.anchor=chosen.id;state.range=true;reflect();showPanel('range-panel')};
  $('range-off').onclick=()=>{state.range=false;reflect();showPanel('')};
  $('range-map').onclick=()=>showPanel('');
  for(const el of document.querySelectorAll('[data-date]'))el.onclick=()=>{state.epoch=el.dataset.date;state.spread=false;reflect();applyDate()};
  for(const id of ['spread','ghosts'])$(id).onchange=()=>{
   state[id]=$(id).checked;
   if(state[id])state[id==='spread'?'ghosts':'spread']=false;
   reflect();applyDate()
  };
  $('custom-date').onchange=()=>{
   if(!$('custom-date').value||!$('custom-date').validity.valid){reflect();announce('日期需在公元 1 至 3000 年内');return}
   state.custom=$('custom-date').value;applyDate();
  };
  $('measure').onclick=()=>showPanel('measure-panel');
  $('measure-from').onclick=()=>{showPanel('measure-panel');edit([chosen])};
  $('append-node').onclick=()=>append(get($('pick-node').value));
  $('clear').onclick=()=>edit([]);
  $('undo').onclick=()=>{if(previous.length){next.push(nodes);nodes=previous.pop();update()}};
  $('redo').onclick=()=>{if(next.length){previous.push(nodes);nodes=next.pop();update()}};
  $('snap').onclick=()=>edit(nodes.map(n=>n.free||n.landmark?nearest(n):n).filter((x,i,all)=>x!==all[i-1]));
  $('end-measure').onclick=()=>showPanel('');
  $('measured-trial').onclick=()=>submit(false);
  $('measured-official').onclick=()=>submit(true);
  reflect();applyDate();
 }
 function estimate(km){
  return {days:km/state.velocity/86400,kg:km/AU*state.burn};
 }
 function calculateReach(){
  const b=get(state.anchor),reserve=state.returnTrip?2/.8:1;
  const max=Math.min(state.budget*AU/state.burn,state.cutoff*86400*state.velocity)/reserve;
  reachable=bodyList.filter(obj=>b!==obj&&!obj.landmark&&distance(b,obj)<=max);
  const total=document.createElement('strong');
  total.textContent='约 '+formatKm(max)+' · '+reachable.length+' 个目标';
  $('reachable').replaceChildren(total);
  for(const target of reachable.slice().sort((a,c)=>distance(b,a)-distance(b,c)).slice(0,5)){
   const btn=document.createElement('button'),info=document.createElement('span');
   info.textContent=formatKm(distance(b,target));btn.className='object';btn.append(target.nameZh,info);
   btn.onclick=()=>{showPanel('');focusBody(target)};
   $('reachable').append(btn);
  }
 }
 function edit(value){
  previous.push(nodes);if(previous.length>36)previous.shift();
  next=[];nodes=value;update();
 }
 function append(b){
  if(nodes.at(-1)===b){announce('请添加不同的相邻位置');return}
  if(nodes.length>=14){announce('最多添加 12 个途经点');return}
  edit([...nodes,b]);
 }
 function nearest(p){
  const choices=bodyList.filter(b=>!b.landmark);
  return choices.reduce((a,b)=>distance(p,a)<distance(p,b)?a:b);
 }
 function submit(official){
  if(nodes.length<2 || nodes.some(b=>b.free||b.landmark))return;
  const ids=nodes.map(b=>b.id);
  if(official&&ids[0]!==data.originId)ids.unshift(data.originId);
  if(ids.length>14||!get(ids[0]))return;
  parent.postMessage({type:official?'chart-official':'chart-custom',id:ids.at(-1),via:ids.slice(1,-1),from:ids[0]},location.origin);
 }
 function measure(){
  let length=0;
  $('measure-nodes').replaceChildren();
  nodes.forEach((node,i)=>{
   const row=document.createElement('div'),desc=document.createElement('span'),remove=document.createElement('button');
   let section=i?distance(node,nodes[i-1]):0;
   length+=section;desc.textContent=i?formatKm(section):'起点';
   remove.textContent='×';remove.title='移除第 '+(i+1)+' 个点';
   remove.onclick=()=>edit(nodes.filter((_,j)=>j!==i).filter((x,j,all)=>x!==all[j-1]));
   row.append((i+1)+'  '+node.nameZh,desc,remove);$('measure-nodes').append(row);
  });
  $('total').textContent=formatKm(length);
  const {days,kg}=estimate(length);
  $('calculation').textContent=state.velocity+' km/s · 约 '+(days<1?(days*24).toFixed(2)+' 小时':days.toFixed(2)+' 天')+' · '+kg.toFixed(2)+' kg';
  const free=nodes.some(b=>b.free||b.landmark);
  const prepend=nodes[0]?.id!==data.originId;
  $('snap').hidden=!free;
  $('measured-trial').disabled=nodes.length<2||free;
  $('measured-official').disabled=nodes.length<2||free||!get(data.originId)||(prepend&&nodes.length>13);
  $('measure-note').textContent=free?'自由点和观测地标仅供测距，吸附后可转为航线。':
   '独立直线试算，参数在「可达」中调整。'+(prepend&&get(data.originId)?'正式规划会从'+get(data.originId).nameZh+'先前往第 1 点。':'');
  $('undo').disabled=!previous.length;
  $('redo').disabled=!next.length;
  $('clear').disabled=!nodes.length;
 }
 function update(){
  persist();
  if(state.range)calculateReach();
  if(panel==='measure-panel')measure();
  const text=[];
  if(state.traffic){
   fetchRoads();
   text.push('本地模拟 · 综合推荐　青色通行　橙色缓行　红色受阻');
   const events=roadData.map((r,i)=>r?.warning||r?.congestion==='缓行'?{...r,i}:null).filter(Boolean).sort((a,b)=>b.warning-a.warning);
   for(const r of events.slice(0,3)){
    const [a,b]=links[r.i].map(get);
    text.push(r.laneId+' · '+a.nameZh+' → '+b.nameZh+' · '+(r.incident||r.congestion));
   }
  }
  if(state.radiation)text.push('辐射示意 · 橙色越深强度越高');
  if(state.hazard)text.push('红色虚线 · 碎片风险区示意');
  if(state.transit)text.push('紫色 · 公交线路示意');
  if(state.rings)text.push('虚线环 · 距太阳 1 / 5 / 10 / 30 AU');
  if(state.range)text.push(get(state.anchor).nameZh+'可达 · '+reachable.length+' 个目标');
  $('legend').replaceChildren(...text.map(title=>{const el=document.createElement('span');el.textContent=title;return el}));
  $('legend').hidden=!text.length;
  requestPaint();
 }
 // Piecewise inverse for a point chosen on the ecliptic. Do not infer depth from
 // pixels or the rendered radius of an object.
 function radial(r,reverse=false){
  const table=[[0,0],...data.planets.map((p,i)=>[radii[i],p.orbitAu]),[551,39],[578,43],[605,45.8],[650,68]];
  const k=Number(reverse);
  let i=1;
  while(i<table.length-1 && table[i][k]<r)i++;
  const a=table[i-1],b=table[i];
  return mix(a[1-k],b[1-k],(r-a[k])/(b[k]-a[k]));
 }
 function point(x,y,b){
  if(panel!=='measure-panel'){showPanel('');return false}
  if(b){append(b);return true}
  const d=dimensions(),v=vector(x-d.x,y-d.y,d);
  const pos={x:v.x+chart.x,y:v.y+chart.y};
  const mag=Math.hypot(pos.x,pos.y),k=mag?radial(mag)/mag:0;
  append({...pos,xyz:[pos.x*k,-pos.y*k,0],free:true,nameZh:'自由点'});
  return true;
 }
 function line(a,b,color,width=1,dash=[]){
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
 }
 function ring(center,r,d,c,dash=[]){
  ctx.strokeStyle=c;ctx.lineWidth=1;ctx.setLineDash(dash);
  ctx.beginPath();ctx.ellipse(center.x,center.y,r*d.k,r*d.k*d.tilt,0,0,TAU);ctx.stroke();
 }
 function paint(d){
  const o=screen(sun,d);
  ctx.save();
  if(state.rings)for(const r of [1,5,10,30])ring(o,radial(r,true),d,'#86f7f693',[6,5]);
  if(state.gravity)for(const b of getPlanets())ring(screen(b,d),18+Math.sqrt(b.radiusKm/120),d,'#e4c485a6',[4,5]);
  if(state.ghosts)for(const b of getPlanets()){
   const [x,y]=SolarOrbit.position(b.id,localNow),r=Math.hypot(x,y);
   const p=screen({x:b.r*x/r,y:-b.r*y/r},d);
   line(p,screen(b,d),'#ccdeff73',1,[2,4]);
   ctx.setLineDash([]);circle(p.x,p.y,7,'#bbdeffb3',true);
  }
  if(state.hazard){
   for(const r of [228,253])ring(o,r,d,'#ff8b99ac',[5,7]);
   ctx.lineWidth=25*d.k*d.tilt;ctx.strokeStyle='#ee4c7d21';ctx.setLineDash([]);
   ctx.beginPath();ctx.ellipse(o.x,o.y,240*d.k,240*d.k*d.tilt,0,0,TAU);ctx.stroke();
  }
  if(state.radiation){
   for(const [id,size] of [['sun',142],['jupiter',58]]){
    const p=screen(get(id),d),r=size*d.k;
    if(p.x+r<0||p.x-r>W||p.y+r<0||p.y-r>H)continue;
    const g=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
    g.addColorStop(0,'#ff550080');g.addColorStop(.48,'#ff844543');g.addColorStop(1,'#ff9b5900');
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
   }
  }
  if(state.lanes||state.traffic){
   for(const [i,[from,to]] of links.entries()){
    const a=get(from),b=get(to);
    if(!a||!b||chart.zoom<3.2&&(a.planet||b.planet||a.id==='home'||b.id==='home'))continue;
    const p=screen(a,d),q=screen(b,d);
    const row=roadData[i],level=row?.warning||(row?.congestion==='缓行'?1:0);
    const color=state.traffic?['#58e8bea9','#ffba58db','#ff6476ed'][level]:'#78bdff99';
    line(p,q,color,state.traffic?2:1.4,state.traffic&&level?[6,3]:[]);
    if(state.traffic&&level)circle((p.x+q.x)/2,(p.y+q.y)/2,level===2?4:3,color);
    if(dist(p,q)>135&&chart.zoom>1.35){
     const theta=Math.atan2(q.y-p.y,q.x-p.x);
     const x=(p.x+q.x)/2,y=(p.y+q.y)/2;
     ctx.save();ctx.translate(x,y);ctx.rotate(theta);
     ctx.beginPath();ctx.moveTo(-5,-4);ctx.lineTo(2,0);ctx.lineTo(-5,4);ctx.stroke();ctx.restore();
     textAt(x,y-14,state.traffic&&row?row.laneId+' '+(row.incident||row.congestion):'S'+String(i+1).padStart(3,'0'),color,11);
    }
   }
  }
  if(state.transit)for(let i=1;i<transit.length;i++){
   const a=screen(get(transit[i-1]),d),b=screen(get(transit[i]),d);
   line(a,b,'#cdacffcf',3,[10,5]);ctx.setLineDash([]);
   circle(b.x,b.y,5,'#cdacff');
  }
  ctx.restore();
 }
 function foreground(d,visible){
  ctx.save();
  if(state.range){
   const ref=get(state.anchor);
   for(const v of visible)if(v.b===ref||reachable.includes(v.b)){
    ctx.lineWidth=1.8;circle(v.x,v.y,v.size+5,v.b===ref?'#ffedc0':'#79fbe6',true);
   }
  }
  if(panel==='measure-panel'){
   const projected=nodes.map(p=>screen(p,d));
   projected.forEach((p,i)=>{
    if(i){
     const q=projected[i-1];
     line(p,q,'#010b17da',5);
     line(p,q,'#ffdc8f',2,[7,4]);
     if(dist(p,q)>135)textAt((p.x+q.x)/2,(p.y+q.y)/2-12,formatKm(distance(nodes[i],nodes[i-1])),'#ffdc8f',12);
    }
   });
   ctx.setLineDash([]);
   projected.forEach((p,i)=>{circle(p.x,p.y,10,'#9e6522');textAt(p.x,p.y,String(i+1),'#fff',11)});
  }
  ctx.restore();
 }
 function getPlanets(){return data.planets.map(p=>get(p.id))}
 function marker(b,x,y,size){
  ctx.save();ctx.translate(x,y);ctx.strokeStyle=b.landmark?'#edf4ff':'#63ebdf';
  ctx.lineWidth=1.6;ctx.fillStyle=b.landmark?'#435676':'#105366';
  ctx.beginPath();for(let i=0;i<6;i++){
   const t=i*TAU/6;ctx.lineTo(Math.cos(t)*size,Math.sin(t)*size);
  }
  ctx.closePath();ctx.fill();ctx.stroke();
  textAt(0,0,b.id==='webb'?'W':b.id==='iss'?'ISS':b.offset?'L':b.id==='home'?'H':b.landmark?'◇':b.kind==='supply'?'+':'✦','#dcffff',clamp(size,9,20));
  ctx.restore();
 }
 function onFocus(b){
  if(panel)showPanel('');
  $('provenance').textContent=b.fictional?'虚构设施 · 位置示意':b.landmark?(b.id==='webb'?'NASA · 仅按 L2 近似测距，图标错开显示':'NASA · 观测参考，位置与外观示意'):b.planet?
   (['europa','moon'].includes(b.id)?'卫星轨道相位示意':'替代纹理 · 卫星轨道相位示意'):'JPL · 近似星历';
  $('official').parentElement.hidden=!!b.landmark;
  $('simulate').hidden=b.id==='home';
 }
 function escape(){if(!panel)return false;showPanel('');return true}
 return {init,paint,foreground,state,enabled,caption,point,marker,onFocus,escape,
   measuring:()=>panel==='measure-panel',dismiss:()=>{if(panel)showPanel('')}};
})();
