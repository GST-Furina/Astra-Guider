'use strict';
// This chart shares the spherical texture renderer with the trial. Distances in the
// catalogue are physical. The schematic coordinates below never feed voyage costs.
const solarBodies = new Map();
const sun = { id:'sun', nameZh:'太阳', nameEn:'Sun', x:0, y:0, moons:[] };
const directions = [-37,155,43,-112,-26,151,22,-149];
const radii = [113,151,188,222,285,357,436,514];
const chart = { x:0, y:0, angle:0, tilt:46*rad, zoom:1, inset:0 };
let chosen = sun, compare = false, touch = null, request = 0, flight = null, hits = [];
let timer, ready = false, nearSystem='', bridge=false, atFloor=0, hoverBody=null;
// A deterministic, schematic surface for bodies without published imagery.
// Shade a hemisphere once per body. Never imply that a Moon photograph is
// an observation of an extrasolar planet.
function schematicGlobe(id){
 let seed=37;
 for(const ch of id)seed=(Math.imul(seed,31)+ch.charCodeAt(0))>>>0;
 const tint=[[178,131,100],[167,170,185],[117,157,180],[182,163,133],[160,120,108]][seed%5];
 const n=320,globe=surface(n),g=globe.getContext('2d'),img=g.createImageData(n,n);
 const phase=(seed%997)*TAU/997;
 const field=new Float32Array(128*128);
 for(let i=0;i<field.length;i++){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  field[i]=seed/4294967296-.5;
 }
 const noise=(x,y)=>{
  const a=Math.floor(x),b=Math.floor(y),i=(b&127)*128,j=((b+1)&127)*128;
  const k=a&127,l=(a+1)&127,f=smooth(x-a);
  return mix(mix(field[i+k],field[i+l],f),mix(field[j+k],field[j+l],f),smooth(y-b));
 };
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1,z=Math.sqrt(1-u*u-v*v);
  if(!z)continue;
  const a=Math.atan2(u,z)+phase,b=Math.asin(v);
  let terrain=0;
  for(let k=1;k<=32;k*=2)terrain+=noise(a*k*3,b*k*3)/Math.pow(k,.68);
  const sun=Math.max(0,.62*z-.68*u-.38*v);
  const tone=(.09+sun**.72)*(1+terrain*.54);
  const i=(y*n+x)*4;
  for(let c=0;c<3;c++)img.data[i+c]=tint[c]*tone+(1-z)**4*[28,44,64][c];
  img.data[i+3]=255;
 }
 g.putImageData(img,0,0);
 return globe;
}
function neighbour(data){
 nearSystem=data.anchor.title;
 document.body.dataset.system=nearSystem;
 sun.nameZh=nearSystem;
 for(const id of ['trial','compare','official'])$(id).hidden=true;
 $('measure-from').parentElement.hidden=true;
 $('planets').ariaLabel='恒星系目标';
 $('simulate').textContent='模拟规划';
 solarTools.state.orbits=true;
 solarBodies.set('sun',sun);
 const bodies=[...data.near].sort((a,b)=>(a.orbitAu??Infinity)-(b.orbitAu??Infinity));
 bodies.forEach((b,i)=>{
  const r=bodies.length===1?235:mix(126,420,i/(bodies.length-1)),a=(i*137.508-32)*rad;
  Object.assign(b,{x:r*Math.cos(a),y:r*Math.sin(a),r,phase:a,moons:[],facts:data.facts[b.id],
   category:b.fictional?'虚构设施':'系外行星 · 轨道示意',texture:b.fictional?'':'schematic'});
  solarBodies.set(b.id,b);
  const btn=document.createElement('button');
  btn.dataset.planet=b.id;btn.textContent=b.nameZh;btn.onclick=()=>focusBody(b);
  $('planets').append(btn);
 });
 observations.nearby(data,bodies);
}
function enterChart(a){
 bridge=true;
 const d=dimensions();
 const goal={x:0,y:0,zoom:1,tilt:46*rad,angle:a.angle,inset:0};
 Object.assign(chart,{zoom:.15,angle:a.angle,tilt:clamp(a.tilt,0,1.1)});
 const v=vector(a.x-d.x,a.y-d.y,dimensions());
 chart.x=-v.x;chart.y=-v.y;
 travel(goal);
}
function zoomContext(){
 if(!ready||compare||!$('details').hidden)return;
 const n=hoverBody;
 const host=n?.planet?solarBodies.get(n.planet):null;
 $('area').textContent=n && chart.zoom>2.2 ? (host?host.nameZh+' / ':'')+n.nameZh :
  nearSystem?(solarBodies.size-1)+' 个目标':$('planets').children.length+' 行星 · '+Array.from(solarBodies.values()).filter(o=>o.planet).length+' 卫星';
}
const send = type => parent.postMessage({type,id:chosen.id},location.origin);
function announce(text){
 clearTimeout(timer); $('message').hidden=false; $('message').textContent=text;
 timer=setTimeout(()=>$('message').hidden=true,2600);
}
function catalogue({planets,satellites,planetRadii,facts}){
 sun.radiusKm=planetRadii.sun;
 solarBodies.set('sun',sun);
 planets.forEach((p,i)=>{
  const r=radii[i],a=directions[i]*rad;
  const b={...p,r,facts:facts[p.id],x:r*Math.cos(a),y:r*Math.sin(a),radiusKm:planetRadii[p.id],
   moons:satellites.filter(m=>m.planet===p.id).sort((u,v)=>u.axisKm-v.axisKm)};
  solarBodies.set(b.id,b);
  b.moons.forEach((m,j)=>{
   // Log distance plus rank separates close or co-orbital satellites. Golden-angle
   // spacing keeps tiny moons visible without implying a live ephemeris.
   const count=b.moons.length;
   const lo=Math.log(b.moons[0].axisKm), hi=Math.log(b.moons[count-1].axisKm);
   const fraction=count===1?.59:.6*j/(count-1)+.4*(Math.log(m.axisKm)-lo)/(hi-lo);
   const near=p.id==='saturn'?23:p.id==='jupiter'?19:p.id==='mars'?18:11;
   const d=mix(near,44,fraction);
   const t=j*2.39996323+.38+i*.24;
   Object.assign(m,{nameEn:m.name,r:d,x:b.x+Math.cos(t)*d,y:b.y+Math.sin(t)*d});
   solarBodies.set(m.id,m);
  });
  const btn=document.createElement('button'),thumb=surface(96,75);
  const c=thumb.getContext('2d');
  const size=clamp(25*(b.radiusKm/6371)**.15,19,36);
  drawGlobe(c,b.id,48,37,size);
  btn.dataset.planet=b.id; btn.append(thumb,b.nameZh);
  btn.onclick=()=>solarTools.measuring()?solarTools.point(0,0,b):focusBody(b);
  $('planets').append(btn);
 });
}
function drawGlobe(c,id,x,y,r){
 const rings=front=>{
  c.save();c.translate(x,y);c.rotate(-.29);c.scale(1,.27);
  for(const [k,w,tone] of [[1.3,.2,'#9d948b88'],[1.55,.32,'#e0cca3d9'],[1.8,.12,'#d3c6aee0'],[1.98,.13,'#af9f8ed1'],[2.1,.04,'#dac8a386']]){
   c.lineWidth=r*w;c.strokeStyle=tone;c.beginPath();c.arc(0,0,k*r,front?0:PI,front?PI:TAU);c.stroke();
  }
  c.restore();
 };
 if(id==='saturn')rings(false);
 if((nearSystem||solarBodies.get(id)?.landmark)&&!sprites[id])sprites[id]=schematicGlobe(id);
 const img=sprites[id]||sprites.moon;
 c.drawImage(img,x-r,y-r,2*r,2*r);
 if(id==='saturn')rings(true);
}
function dimensions(){
 const w=W-chart.inset, bottom=H<641?83:122, top=H<641?100:122;
 const tilt=Math.cos(chart.tilt);
 return {x:chart.inset+(w-40)/2,y:(H+top-bottom)/2,
  k:Math.max(.08,Math.min((W-132)/1024,(H-top-bottom)/(solarTools.state.spread?570:745)))*chart.zoom,
  c:Math.cos(chart.angle),s:Math.sin(chart.angle),tilt};
}
function screen(p,d){
 const dx=(p.x-chart.x)*d.k, dy=(p.y-chart.y)*d.k;
 return {x:d.x+d.c*dx-d.s*dy,y:d.y+(d.s*dx+d.c*dy)*d.tilt};
}
function vector(x,y,d){
 const u=x/d.k,v=y/(d.tilt*d.k);
 return {x:d.c*u+d.s*v,y:d.c*v-d.s*u};
}
function zoomBy(scale,x,y){
 if(compare)return;
 flight=null;
 const d=dimensions(),a=vector((x??d.x)-d.x,(y??d.y)-d.y,d);
 const old=chart.zoom;
 chart.zoom=clamp(old*scale,.05,1024);
 const floor=bridge?.22:.05;
 if(scale<1&&old<=floor+.00001&&atFloor&&performance.now()-atFloor>260&&!solarTools.measuring()){
  send('chart-close');return;
 }
 if(scale<1&&chart.zoom<=floor){
  chart.zoom=floor;
  if(!atFloor)atFloor=performance.now();
 }else atFloor=0;
 const target=atPoint(x??d.x,y??d.y)?.b;
 if(target&&scale>1)hoverBody=target;
 if(chart.zoom<3.2&&hoverBody?.planet)hoverBody=solarBodies.get(hoverBody.planet);
 if(chart.zoom<2.2&&chosen!==sun){
  chosen=sun;$('details').hidden=true;chart.inset=0;
  for(const btn of $('planets').children)btn.setAttribute('aria-current','false');
 }
 zoomContext();
 const fraction=1-old/chart.zoom;
 chart.x+=a.x*fraction;chart.y+=a.y*fraction;
 requestPaint();
}
function travel(target){
 const start={...chart};
 if(reduce){Object.assign(chart,target);flight=null}
 else flight={start,goal:{...start,...target},at:performance.now()};
 requestPaint();
}
function requestPaint(){
 if(!request)request=requestAnimationFrame(paint);
}
function paint(now){
 request=0;
 if(!ready)return;
 if(flight){
  const {start,goal,at}=flight;
  const p=smooth((now-at)/690);
  const far=dist(start,goal)>70 && Math.min(start.zoom,goal.zoom)>2;
  const t=far?blend(.16,.84,p):goal.zoom>start.zoom?1-(1-p)**3:p**3;
  for(const key of ['x','y'])chart[key]=mix(start[key],goal[key],t);
  for(const key of ['inset','angle','tilt'])chart[key]=mix(start[key],goal[key],p);
  chart.zoom=far?Math.exp(mix(Math.log(start.zoom),Math.log(goal.zoom),p)*(1-4*p*(1-p)))
   :Math.exp(mix(Math.log(start.zoom),Math.log(goal.zoom),p));
  if(p===1)flight=null;
  else requestPaint();
 }
 ctx.drawImage(stars,-(70+40*Math.sin(chart.angle+chart.x*.002))/dpr,-(70+35*Math.sin(chart.y*.003))/dpr,stars.width/dpr,stars.height/dpr);
 ctx.fillStyle='rgba(1,5,17,'+(1-solarTools.state.brightness/100)+')';ctx.fillRect(0,0,W,H);
 hits=[];
 if(compare){drawComparison();return}
 const d=dimensions(), visible=[], rings=[];
 const sc=clamp(Math.min(W/1100,H/710),.69,1.34);
 const orbit=(center,r,color)=>{
  if(r>Math.hypot(center.x,center.y/d.tilt)+Math.hypot(W,H/d.tilt))return;
  ctx.strokeStyle=color;
  ctx.beginPath();ctx.ellipse(center.x,center.y,r,r*d.tilt,0,0,TAU);ctx.stroke();
 };
 if(!nearSystem)solarTools.paint(d);
 const o=screen(sun,d);
 const limit=Math.min(W-chart.inset,H);
 const sunR=clamp(37*sc*chart.zoom**.51,3,limit*.38);
 for(const b of solarBodies.values()){
  const p=screen(b,d),sel=b===chosen;
  let size=sunR;
  if(b.extra){
   if(!solarTools.enabled(b)&&!(solarTools.state.transit||solarTools.state.lanes||solarTools.state.traffic)&&!solarTools.state.range)continue;
   if(!solarTools.enabled(b)&&b.landmark)continue;
   size=clamp((b.radiusKm?7:9)*sc*chart.zoom**.33,5,sel?38:16);
   if(sel&&b.radiusKm)size=clamp((18+Math.sqrt(b.radiusKm))*sc*chart.zoom**.32,8,limit*.22);
   if(b.orbitAu&&solarTools.state.orbits)orbit(o,b.r*d.k,'#7cd6e838');
  }else if(b.planet){
   if(chart.zoom<3.2)continue;
   const parent=solarBodies.get(b.planet);
   const near=screen(parent,d);
   const alpha=blend(3.2,5,chart.zoom);
   size=clamp((1.65+(b.planet==='earth'?15:9)*Math.sqrt(b.radiusKm/2600))*(chart.zoom/8)**.54*sc,2.2,limit*.24)*alpha;
   if(sel)size=Math.max(size,clamp(54*(chart.zoom/70)**.82,4,limit*.27));
   // Keep the closest moons outside the parent disc on tilted views.
   const major=b.radiusKm>400;
   if(solarTools.state.orbits&&(sel||major||chart.zoom>17))rings.push([near,b.r*d.k,sel?'#5ef2cf82':major?'#92c3f038':'#839ed619']);
  }else if(b!==sun){
   size=clamp(11*sc*(b.facts?.radiusEstimate||b.radiusKm/6371||1)**.46*chart.zoom**.43,2,limit*.3);
   if(sel&&b.moons.length<=2){
    const focus=b.id==='earth'?1.85:b.id==='mars'?1.65:2.4;
    size=Math.min(limit*.29,size*mix(1,focus,blend(2,7,chart.zoom)));
   }
   if(chart.zoom>3)size=Math.min(size,d.k*(b.id==='saturn'?9:b.id==='mars'?7:12));
   if(solarTools.state.orbits)orbit(o,b.r*d.k,sel||b.id===chosen.planet?'#70eada78':'#a6c9ff38');
  }
  const pad=size*(b===sun?3:b.id==='saturn'?2.2:1)+60;
  if(p.x< -pad||p.x>W+pad||p.y< -pad||p.y>H+pad)continue;
  visible.push({...p,b,size,sel});
 }
 for(const args of rings)orbit(...args);
 visible.sort((a,b)=>Number(a.sel)-Number(b.sel)||a.size-b.size);
 for(const v of visible){
  const {x,y,size:r,b,sel}=v;
  const glow=b===sun?3.15:1.36;
  if(r>5){
   const g=ctx.createRadialGradient(x,y,r*.87,x,y,r*glow);
   g.addColorStop(0,b===sun?'#ffb84cb0':sel?'#73ecff45':'#86ceff26');
   g.addColorStop(.45,b===sun?'#ff813829':'#4184ff0c');g.addColorStop(1,'#315bce00');
   ctx.fillStyle=g;ctx.fillRect(x-r*glow,y-r*glow,2*r*glow,2*r*glow);
  }
  if(b.extra&&!b.radiusKm||nearSystem&&b.fictional)solarTools.marker(b,x,y,r);
  else if(!b.planet||r>=4)drawGlobe(ctx,b.id,x,y,r);
  else circle(x,y,r,b.days<0?'#9db7dc':'#d4eaff');
  if(sel&&b!==sun){
   ctx.strokeStyle='#6fffe3bf';ctx.lineWidth=1.25;
   for(let i=0;i<4;i++){
    ctx.beginPath();ctx.arc(x,y,r+8,i*PI/2-.17,i*PI/2+.17);ctx.stroke();
   }
   ctx.lineWidth=1;
  }
  hits.push({x,y,r:Math.max(7,r),b});
 }
 drawLabels(visible);
 if(!nearSystem)solarTools.foreground(d,visible);
 $('scale').textContent=chart.zoom.toFixed(2)+'×';
 $('angles').textContent=Math.round(chart.angle/rad)+'° / '+Math.round(chart.tilt/rad)+'°';
 $('needle').style.transform='rotate('+chart.angle+'rad)';
}
function drawLabels(visible){
 const occupied=visible.filter(v=>v.size>5).map(({x,y,size})=>[x-size,y-size,x+size,y+size]);
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
 for(const {x,y,size,b,sel} of visible.reverse()){
  if(chart.zoom<.28&&b!==sun)continue;
  if(!sel&&solarTools.state.names==='off')continue;
  if(!sel&&solarTools.state.density==='low'&&(b.planet||b.extra))continue;
  if(b.planet&&!sel&&solarTools.state.density!=='high'&&(chart.zoom<4||b.radiusKm<90&&chart.zoom<15))continue;
  if(b===sun&&chart.zoom>4&&chosen!==sun)continue;
  const title=solarTools.caption(b);
  const extra=(W>610&&!b.planet&&b.moons.length&&chart.zoom>=.73&&chart.zoom<3)?'  · '+b.moons.length:'';
  const font=b.planet?12:sel?16:14;
  ctx.font=(b.planet?'500 ':'600 ')+font+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  const w=ctx.measureText(title+extra).width/2+6;
  const offset=size+(sel?24:17);
  for(const [u,v] of [[x,y+offset],[x,y-offset],[x+size+12+w,y],[x-size-12-w,y]]){
   if(u-w<chart.inset||u+w>W-10||v<65||(v<115&&(u+w>W-(W<=840?182:345)||u-w<207))||v>H-(H<641?82:117))continue;
   if(occupied.some(([l,t,r,h])=>u+w>l&&u-w<r&&v+10>t&&v-10<h))continue;
   occupied.push([u-w,v-11,u+w,v+11]);
   ctx.strokeStyle='#02091edb';ctx.lineWidth=4;ctx.strokeText(title+extra,u,v);
   ctx.fillStyle=sel&&b!==sun?'#6cffe1':b.planet?'#c6d8ec':'#f1f6ff';
   ctx.fillText(title,u-ctx.measureText(extra).width/2,v);
   if(extra){
    ctx.fillStyle='#88d7dc';ctx.font='12px system-ui';ctx.fillText(extra,u+ctx.measureText(title).width/2,v);
   }
   hits.push({x:u,y:v,w,r:12,b});
   break;
  }
 }
 ctx.lineWidth=1;
}
function drawComparison(){
 const bodies=Array.from(solarBodies.values()).filter(b=>b.kind==='planet');
 const total=bodies.reduce((sum,b)=>sum+b.radiusKm*2,0);
 const gap=Math.min(68,(W-90)/12);
 const k=Math.min((W-95-gap*8)/(total+130000),(H-290)/170000);
 let edge=20+(W-95-gap*8-k*(total+130000))/2;
 ctx.textAlign='center';ctx.textBaseline='middle';
 for(const b of bodies){
  const r=b.radiusKm*k;
  const pad=b.id==='saturn'?r*1.1:0;
  const x=edge+r+pad+gap/2,y=H*.46;
  drawGlobe(ctx,b.id,x,y,r);
  ctx.fillStyle='#f2f8ff';ctx.font='600 13px system-ui';ctx.fillText(b.nameZh,x,y+69911*k+31);
  if(W>830){
   ctx.fillStyle='#aac6de';ctx.font='12px system-ui';ctx.fillText(Math.round(b.radiusKm).toLocaleString('en-US'),x,y+69911*k+54);
  }
  edge+=2*(r+pad)+gap;
  hits.push({x,y,r:Math.max(13,r),b});
 }
}
function selectCompare(on){
 compare=on;
 $('compare').setAttribute('aria-pressed',String(on));
 $('caption').textContent=on?'同一比例 · 行星平均半径（km）':(solarTools.state.spread?'行星均匀展开':'行星方位按星历估算')+'　·　轨道压缩，卫星与设施位置示意';
 $('tip').textContent=on?'选择行星进入近景':'拖动平移　·　右键拖动旋转与俯仰　·　滚轮定点缩放';
 for(const id of ['north','reading'])$(id).hidden=on;
 $('plus').parentElement.hidden=on;
}
function showList(){
 const host=chosen.planet?solarBodies.get(chosen.planet):chosen;
 const q=$('query').value.toLowerCase().trim();
 const list=host.moons.filter(m=>[m.nameZh,m.name.toLowerCase(),String(m.no),m.nameZh.slice(0,2)+m.no].some(t=>t.includes(q)));
 $('moons').replaceChildren();
 for(const m of list){
  const btn=document.createElement('button'),name=document.createElement('span');
  name.textContent=m.name;btn.dataset.moon=m.id;
  btn.setAttribute('aria-current',String(m===chosen));
  btn.append(m.nameZh,name);btn.onclick=()=>focusBody(m);
  $('moons').append(btn);
 }
 if(!list.length)$('moons').textContent='无匹配卫星';
 $('moons').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
}
function focusBody(b){
 if(!ready)return;
 atFloor=0;hoverBody=b===sun?null:b;
 const same=(b.planet||b.id)===(chosen.planet||chosen.id);
 chosen=b;
 if(!nearSystem)solarTools.onFocus(b);
 else {
  $('date-panel').hidden=true;$('epoch-picker').setAttribute('aria-expanded','false');
  $('provenance').textContent=b.fictional?'虚构设施 · 位置示意':'NASA 系外行星档案 · 方位、外观与大小示意';
 }
 selectCompare(false);
 if(!same)$('query').value='';
 const host=b.planet?solarBodies.get(b.planet):b;
 $('details').hidden=b===sun;
 $('area').textContent=b===sun?'8 行星 · '+Array.from(solarBodies.values()).filter(o=>o.planet).length+' 卫星':(b.planet?host.nameZh+' / ':'')+b.nameZh;
 for(const btn of $('planets').children)btn.setAttribute('aria-current',String(btn.dataset.planet===host.id));
 if(nearSystem){
  $('caption').textContent=nearSystem+' · 轨道压缩，位置、外观与大小示意';
  if(b===sun)zoomContext();
 }
 if(b===sun){travel({x:0,y:0,zoom:1,angle:0,tilt:46*rad,inset:0});return}
 $('kind').textContent=b.category||(b.fictional?'太阳系  /  站点':b.planet?host.nameZh+'  /  天然卫星':'太阳系  /  行星');
 const en=document.createElement('span'); en.textContent=b.nameEn;
 $('name').replaceChildren(b.nameZh,en);
 const km=n=>n.toLocaleString('en-US',{maximumFractionDigits:3})+' km';
 const rows=b.radiusKm&&!b.diameter?[['半径约',km(b.radiusKm)]]:[];
 if(b.planet)rows.push(['轨道半长轴',km(b.axisKm)],['公转周期',Math.abs(b.days)+' 天 · '+(b.days<0?'逆行':'顺行')]);
 else if(b.altitude)rows.push(['轨道中心','地球']);
 else if(b.offset)rows.push(['距地球约',km(Math.abs(b.offset))]);
 else if(b.id==='home')rows.push(['距木星约','265,000 km']);
 else if(nearSystem){
  if(b.orbitAu)rows.push(['轨道半长轴',b.orbitAu+' AU']);
  if(b.periodDays)rows.push(['公转周期',b.periodDays+' 天']);
  if(b.fictional)rows.push(['类别',b.kind==='supply'?'补给站':'空间站']);
 }
 else rows.push([b.landmark?'平均日距约':'轨道半长轴',b.orbitAu+' AU']);
 observations.fields(b,rows);
 $('details').scrollTop=0;
 $('stats').replaceChildren();
 for(const [title,value] of rows){
  const line=document.createElement('div'),label=document.createElement('span');
  label.textContent=title;line.append(label,value);$('stats').append(line);
 }
 $('parent').hidden=!b.planet;
 $('parent').textContent='‹  返回'+host.nameZh;
 $('parent').onclick=()=>focusBody(host);
 $('catalogue').hidden=!host.moons.length;
 $('count').textContent='卫星 · '+host.moons.length;
 if(host.moons.length)showList();
 const inset=$('details').getBoundingClientRect().right+10;
 const available=Math.min((W-inset-66)/96,(H-(H<641?151:208))/76);
 const base=dimensions().k/chart.zoom;
 const zoom=b.extra?(b.diameter||b.radiusKm?28:b.id==='iss'?16:b.id==='home'?9:4.2):b.planet?Math.max(38,74/base):host.moons.length?clamp(available/base,5.5,13):18;
 travel({x:b.x,y:b.y,zoom,inset,tilt:Math.min(chart.tilt,48*rad)});
}
function turn(dx,dy){
 if(compare)return;
 flight=null;
 chart.angle=wrap(chart.angle+dx*.006);
 chart.tilt=clamp(chart.tilt-dy*.005,0,65*rad);
 requestPaint();
}
function atPoint(x,y){
 return hits.findLast(h=>h.w?Math.abs(x-h.x)<=h.w&&Math.abs(y-h.y)<12:Math.hypot(x-h.x,y-h.y)<=h.r);
}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
 if(touch||![0,2].includes(e.button))return;
 canvas.setPointerCapture(e.pointerId);
 touch={x:e.clientX,y:e.clientY,rotate:e.button===2||e.shiftKey,id:e.pointerId,drag:false};
};
canvas.onpointermove=e=>{
 if(!touch){canvas.style.cursor=atPoint(e.clientX,e.clientY)?'pointer':solarTools.measuring()?'crosshair':'grab';return}
 if(touch.id!==e.pointerId||compare)return;
 const dx=e.clientX-touch.x,dy=e.clientY-touch.y;
 if(!touch.drag&&Math.hypot(dx,dy)<3)return;
 touch.drag=true;touch.x=e.clientX;touch.y=e.clientY;
 canvas.style.cursor='grabbing';
 if(touch.rotate)turn(dx,dy);
 else{
  flight=null;
  const v=vector(dx,dy,dimensions());chart.x-=v.x;chart.y-=v.y;
  requestPaint();
 }
};
canvas.onpointerup=e=>{
 if(!touch||touch.id!==e.pointerId)return;
 const h=atPoint(e.clientX,e.clientY);
 if(!touch.drag&&!touch.rotate&&!solarTools.point(e.clientX,e.clientY,h?.b)&&h)focusBody(h.b);
 touch=null;canvas.style.cursor='grab';
};
canvas.onlostpointercapture=()=>touch=null;
canvas.onwheel=e=>{e.preventDefault();zoomBy(Math.exp(-clamp(e.deltaY*(e.deltaMode===1?16:1),-300,300)*.00235),e.clientX,e.clientY)};
$('plus').onclick=()=>zoomBy(1.55); $('minus').onclick=()=>zoomBy(1/1.55);
$('north').onclick=()=>travel({angle:0,tilt:0});
$('home').onclick=()=>focusBody(sun);
$('dismiss').onclick=()=>{ $('details').hidden=true; travel({inset:0}) };
$('compare').onclick=()=>{
 const value=!compare;
 focusBody(sun);
 if(value){flight=null;selectCompare(true);$('area').textContent='大小对比';requestPaint()}
};
$('query').oninput=showList;
$('official').onclick=()=>send('chart-official');
$('simulate').onclick=()=>send('chart-simulate');
$('back').onclick=()=>send('chart-close');
$('trial').onclick=()=>send('chart-trial');
window.onkeydown=e=>{
 if(e.target.matches('input,select')&&e.key!=='Escape')return;
 if(e.key==='Escape'){
  e.preventDefault();
  if(nearSystem&&!$('date-panel').hidden){$('epoch-picker').click();return}
  if(solarTools.escape())return;
  if(compare||chosen!==sun)focusBody(sun);else send('chart-close');
 }
 if(e.code==='KeyH')focusBody(sun);
 if(e.key==='0')$('north').click();
 if(e.key==='+'||e.key==='=')zoomBy(1.55);
 if(e.key==='-')zoomBy(1/1.55);
 if(['ArrowLeft','KeyQ'].includes(e.code))turn(-19,0);
 if(['ArrowRight','KeyE'].includes(e.code))turn(19,0);
 if(e.key==='ArrowUp')turn(0,-18);
 if(e.key==='ArrowDown')turn(0,18);
};
window.addEventListener('message',async e=>{
 if(e.origin!==location.origin||e.source!==parent)return;
 if(e.data?.type==='chart-busy')announce('当前航程进行中，原计划已保留');
 if(e.data?.type!=='catalogue'||ready)return;
 try{
  await prepare(e.data.near?'near':'solar');
  resize();
  if(e.data.near)neighbour(e.data);
  else {catalogue(e.data);solarTools.init(e.data)}
  ready=true;$('message').hidden=true;
  focusBody(solarBodies.get(e.data.start)||sun);
  if(e.data.anchor)enterChart(e.data.anchor);
  requestAnimationFrame(()=>send('chart-visible'));
  window.onresize=()=>{
   resize();
   if(!$('details').hidden)chart.inset=$('details').getBoundingClientRect().right+10;
   requestPaint();
  };
  document.body.dataset.ready='yes';
 }catch(error){console.error(error);$('message').textContent='星图加载失败，请返回星图后重试'}
});
send('chart-ready');
