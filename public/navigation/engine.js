'use strict';
// Independent display geometry and physical distance. Nothing in this file reads a browser clock.
const PI=Math.PI, TAU=2*PI, rad=PI/180, LY=9460730472580.8, AU=149597870.7;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)), mix=(a,b,x)=>a+(b-a)*x;
const smooth=x=>clamp(x)**2*(3-2*clamp(x));
const blend=(a,b,x)=>smooth((x-a)/(b-a));
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function slideEase(x){const p=clamp(x);return p<.5?4*p*p*p:1-(-2*p+2)**3/2}
function random(seed){return ()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)}
// JPL approximate planetary positions, table 1. Geometric Earth-Moon barycentre / Jupiter distance.
function position(elements,day){
  const [a,e,i,L,w,n]=elements[0].map((x,k)=>x+day/36525*elements[1][k]);
  const M=wrap((L-w)*rad);let E=M;
  for(let j=0;j<8;j++) E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
  const u=a*(Math.cos(E)-e),v=a*Math.sqrt(1-e*e)*Math.sin(E),p=(w-n)*rad;
  const x=u*Math.cos(p)-v*Math.sin(p), y=u*Math.sin(p)+v*Math.cos(p);
  return [x*Math.cos(n*rad)-y*Math.cos(i*rad)*Math.sin(n*rad),
    x*Math.sin(n*rad)+y*Math.cos(i*rad)*Math.cos(n*rad),y*Math.sin(i*rad)];
}
const emb=[[1.00000261,.01671123,-.00001531,100.46457166,102.93768193,0],[.00000562,-.00004392,-.01294668,35999.37244981,.32327364,0]];
const jov=[[5.202887,.04838624,1.30439695,34.39644051,14.72847983,100.47390909],[-.00011607,-.00013253,-.00183714,3034.74612775,.21252668,.20469106]];
const epoch=(Date.UTC(2026,11,28)-Date.UTC(2000,0,1,12))/86400000;
const departure=position(emb,epoch);
function jupiterDistance(days){return AU*Math.hypot(...position(jov,epoch+days).map((x,i)=>x-departure[i]))}
function body(id,name,x,y,r,kind=id,info=''){return {id,name,x,y,r,kind,info}}
const scenes=[
 {name:'地球 → 木卫二',area:'太阳系',from:'earth',to:'europa',hint:'跨行星导航',bodies:[
   body('earth','地球',128,500,39,'earth','太阳系 · 出发轨道'),
   body('moon','月球',216,549,11,'moon','地球的天然卫星'),
   body('mars','火星',331,214,23,'mars','太阳系 · 第四行星'),
   body('jupiter','木星',700,160,100,'jupiter','太阳系 · 第五行星'),
   body('io','木卫一',556,199,10,'io','木星 · 伽利略卫星'),
   body('ganymede','木卫三',899,93,14,'moon','木星 · 伽利略卫星'),
   body('europa','木卫二',812,302,13,'europa','木星 · 冰质卫星')],
   routes:[
    ['综合推荐','S026 · 木星进近',55,6.2,1.007,1.00,[[168,448],[295,361],[475,344],[579,301],[670,252],[755,252],[793,272]]],
    ['节能航线','S018 · 外弧巡航',69,8.2,1.059,.79,[[168,448],[295,361],[436,405],[589,459],[739,404],[782,329],[793,272]]],
    ['折跃优先','F007 · 火星外缘',38,3.4,1.032,1.24,[[168,448],[295,361],[392,258],[489,166],[573,124],[646,114],[745,158],[783,210],[793,272]],'fold']
   ]},
 {name:'地球 → 月球',area:'地月系统',from:'earth',to:'moon',hint:'短途交会',bodies:[
  body('earth','地球',176,432,137,'earth','近地轨道 · 出发点'),body('moon','月球',773,188,44,'moon','平均地月距离约 38.44 万公里')],
  routes:[['地月直航','S012 · 近月交会',20,1/24,1,.99,[[281,316],[420,217],[587,165],[686,181],[722,260]]],
   ['节能航线','S013 · 远端进近',27,1.6/24,1.094,.75,[[281,316],[420,310],[563,366],[682,327],[722,260]]]]},
 {name:'比邻星 → 地球',area:'近邻恒星',from:'proxima',to:'earth',hint:'跨恒星系返航',bodies:[
  body('proxima','比邻星',92,499,60,'red','红矮星 · 距太阳约 4.246 光年'),
  body('ab','南门二',334,149,27,'sun','半人马座 α'),
  body('sun','太阳',710,188,70,'sun','太阳系 · 主恒星'),
  body('earth','地球',831,249,13,'earth','太阳系 · 返航目的地'),
  body('moon','月球',852,238,3,'moon','地球的天然卫星')],
  routes:[['星际返航','G001 · 太阳系进近',90,365.25*74,1,1,[[156,447],[406,361],[639,324],[751,329],[816,293],[825,265]]],
   ['折跃优先','F002 · 星间折跃',42,365.25*39,1.056,1.21,[[156,447],[304,264],[412,201],[567,204],[705,279],[772,292],[825,265]],'fold']]},
 {name:'吕坦星 → 太阳系',area:'游隙回放',from:'luytens',to:'sun',hint:'黑洞穿越',bodies:[
   body('luytens','吕坦星',87,493,51,'red','游隙所在恒星系'),
   body('in','游隙入口',340,387,43,'portal','自然游隙 · 入口'),
   body('out','太阳系出口',658,226,38,'portal','指定回放出口'),
   body('sun','太阳',874,142,65,'sun','本次回放目的地')],
   routes:[['游隙穿越','吕坦星游隙 · 固定回放',32,365.25*27,1,.91,[[148,466],[238,419],[340,387],[658,226],[750,161],[828,206]],'worm']]}
];
// Cubic Hermite curves, indexed again by arc length so every channel samples the same track.
function track(points,portal=false){
 const p=points.map(([x,y])=>({x,y})), samples=[],knots=[];let length=0;
 for(let i=0;i<p.length-1;i++){
  knots.push(length);
  const a=p[i],b=p[i+1],before=p[i-1]||a,after=p[i+2]||b;
  for(let k=i?1:0;k<=80;k++){
   const q=k/80,t=q*q,u=t*q,point={};
   for(const d of ['x','y'])point[d]=portal&&i===2?mix(a[d],b[d],q):
     (2*u-3*t+1)*a[d]+(u-2*t+q)*(b[d]-before[d])*.48+(3*t-2*u)*b[d]+(u-t)*(after[d]-a[d])*.48;
   if(samples.length)length+=dist(samples.at(-1),point);
   samples.push({...point,length});
  }
 }
 knots.push(length);
 // Blend unit tangents across sample boundaries, including the ±π seam.
 // A paused frame and a reverse seek must give exactly the same pose.
 for(let i=0;i<samples.length;i++){
  const a=samples[Math.max(0,i-1)],b=samples[Math.min(i+1,samples.length-1)];
  samples[i].heading=Math.atan2(b.y-a.y,b.x-a.x);
 }
 function at(f){
  let lo=0,hi=samples.length-1,d=clamp(f)*length;
  while(hi-lo>1){let k=(hi+lo)>>1;if(samples[k].length<d)lo=k;else hi=k}
  const a=samples[lo],b=samples[hi],v=clamp((d-a.length)/(b.length-a.length||1));
  return {x:mix(a.x,b.x,v),y:mix(a.y,b.y,v),heading:wrap(a.heading+wrap(b.heading-a.heading)*v)};
 }
 return {samples,knots:knots.map(x=>x/length),length,at};
}
// Rejoin the original approach without moving the ship at the decision
// point. Progress remains the signed order's distance parameter.
function bypassLine(line,side){
 const point=f=>{
  const p=line.at(f),q=clamp((f-.38)/.43);
  const offset=side*line.length*.082*Math.sin(q*PI)**4;
  return {...p,y:p.y+offset};
 };
 const at=f=>{
  if(f<=.38||f>=.81)return line.at(f);
  const a=point(f-.0001),b=point(f+.0001);
  return {...point(f),heading:Math.atan2(b.y-a.y,b.x-a.x)};
 };
 return {...line,at,samples:line.samples.map(p=>({...at(p.length/line.length),length:p.length}))};
}
// Only the oblique camera can anticipate a turn. Never rotate the hull
// toward a distant waypoint or derive its bearing from screen displacement.
function followYaw(mode,heading,look){
 if(mode===3)return 0;
 const lead=mode===1?clamp(wrap(look-heading)*.35,-PI/20,PI/20):0;
 return wrap(-PI/2-heading-lead);
}
function screenBearing(ship,projectPoint){
 const p=projectPoint(ship);
 const q=projectPoint({x:ship.x+Math.cos(ship.heading),y:ship.y+Math.sin(ship.heading)});
 return Math.atan2(q.y-p.y,q.x-p.x);
}
const paceNames=['快速','标准','沉浸'];
const rates=[.25,.5,1,2,5,10,50,100];
const colors=['#54f3e2','#ffbf72','#ab9bff'];
function route(scene,index,pace=1,cinema=1){
 const [name,lane,seconds,days,ratio,cost,points,fx]=scenes[scene].routes[index],line=track(points,fx==='worm');
 const km=[jupiterDistance(days)+671100,384400,4.246*LY,12.348*LY][scene]*ratio;
 const fuel=Math.round([834,46,3654,1758][scene]*cost);
 const ordinary=(seconds-(fx?fx==='fold'?8:15:0))*[[20/55,1,120/55],[.4,1,2.25],[4/9,1,10/3],[.55,1,1.8]][scene][pace];
 const effect=fx?(fx==='fold'?[3,8,15]:[6,15,25])[cinema]:0;
 const parts=[];
 function add(label,end,duration,type='move',startStill=false,endStill=false){
  const from=parts.at(-1)?.end||0,t=parts.at(-1)?.until||0;
  const part={label,from,end,t,until:t+duration,duration,type,startStill,endStill};
  parts.push(part);
 }
 const leave=['驶离地球轨道','驶离地球轨道','离开比邻星系','靠近游隙入口'][scene];
 const arrive=['接入木卫二轨道','近月制动与交会','接入地球轨道','抵达太阳系'][scene];
 if(fx==='worm'){
  add(leave,line.knots[2],ordinary*.52,'move',true,true);
  add('穿越黑洞',line.knots[3],effect,'worm');
  add(arrive,1,ordinary*.48,'move',true,true);
 }else{
  const dep=Math.min([2,5,10][pace],ordinary*.25), landing=Math.min([3,6,12][pace],ordinary*.30);
  const travel=ordinary-dep-landing;
  add(leave,.095,dep,'move',true);
  if(fx){
   add('对准折跃航向',.32,travel*.42,'move',false,true);
   add('空间折跃',.72,effect,'fold');
   add('恢复巡航',.895,travel*.58,'move',true);
  }else{
   add(['穿过小行星带','地月转移','星际巡航',''][scene],.56,travel*.57);
   add([index===1?'沿外弧接近木星':'转入木星航道','调整近月航向','驶向太阳系',''][scene],.895,travel*.43);
  }
  add(arrive,1,landing,'move',false,true);
 }
 // Smooth, reproducible velocity perturbations. Integrate at build time, independent of frame rate.
 const rand=random(195+scene*59+index);
 const slope=i=>parts[i]?.type==='move'?(parts[i].end-parts[i].from)/parts[i].duration:0;
 for(const [i,s] of parts.entries()){
  if(s.type!=='move')continue;
  const steps=384,v=slope(i),left=s.startStill?0:Math.min(v,slope(i-1)),right=s.endStill?0:Math.min(v,slope(i+1));
  const seed=rand()*TAU;
  const a=[0]; let sum=0;
  for(let n=0;n<steps;n++){
   const q=(n+.5)/steps;
   sum+=Math.sin(PI*q)**2*(1+.03*Math.sin(q*TAU*2.5+seed));
   a.push(sum);
  }
  s.motion=q=>{let m=q*steps,j=Math.min(steps-1,Math.floor(m));
    const ripple=.03*Math.sin(q*PI)**2*Math.sin(q*TAU*2.5+seed)/(TAU*2.5);
    return (left*q+(right-left)*q*q*.5+(v-(left+right)*.5)*mix(a[j],a[j+1],m-j)/sum+ripple*Math.min(left,right))/v};
 }
 return {scene,index,name,lane,days,km,fuel,line,parts,fx,total:ordinary+effect,color:colors[index],at:line.at};
}
function phase(r,t){return r.parts.find(p=>p.until>t+1e-9)||r.parts.at(-1)}
function duration(p,rate,policy){
 if(p.type==='move')return p.duration/rate;
 // Fast passage has a short, readable map transit even at high playback rates.
 if(p.rapid)return p.type==='worm'?5.81:1.92;
 if(p.audition)return p.duration;
 if(policy==='skip')return 0;
 if(policy==='full')return p.duration;
 return Math.max(p.type==='worm'?3:1.5,p.duration/rate);
}
function remaining(r,t,rate,policy){
 return r.parts.reduce((v,p)=>v+duration(p,rate,policy)*clamp((p.until-t)/p.duration),0);
}
function advance(r,t,dt,rate,policy){
 for(const p of r.parts){
  if(t>=p.until-1e-9)continue;
  const real=duration(p,rate,policy),left=real*(p.until-t)/p.duration;
  if(real>0&&dt<left)return t+dt*p.duration/real;
  t=p.until;dt-=left;
 }
 return r.total;
}
function frame(r,t){
 const p=phase(r,t),q=clamp((t-p.t)/p.duration),fx=p.type!=='move',worm=p.type==='worm';
 const time=q*(worm?5.81:1.92);
 const u=fx?(p.rapid?(worm?blend(4.09,5.01,time):time<.95?0:1):slideEase((q-.23)/.54)):p.motion(q);
 const f=mix(p.from,p.end,u),ship=r.at(f),i=r.parts.indexOf(p);
 const label=t>=r.total?'已抵达':!fx?p.label:p.rapid?(worm?
  time<.84?'等待放行':time<1.67?'引力捕获':time<3.32?'航道点亮':time<4.09?'原地加速':time<5.01?'星图快掠':'出口稳定':
  time<.95?'空间压缩':time<1.31?'快速跃迁':'远端重现'):(worm?
   q<.12?'引力捕获':q<.23?'进入游隙':q<.77?'穿越黑洞':q<.9?'出口浮现':'恢复航向':
   q<.23?'折跃蓄能':q<.77?'空间折跃':'航向稳定');
 // More visual space and playback time for the final approach. Both mappings
 // are continuous, monotone, and independent of camera and playback speed.
 const fraction=clamp(t/r.total);
 const elapsedDays=r.days*(r.scene===0?1-(1-fraction)**1.7:r.scene===2?1-(1-fraction)**3:fraction);
 const travelled=r.scene===0?1-(1-f)**3:r.scene===2?1-(1-f)**4:f;
 const segmentName=r.scene===2&&label==='驶向太阳系'&&r.km*(1-travelled)<120*AU?'进入太阳系':label;
 const drive=worm&&p.rapid?blend(3.32,4.09,time)*(1-blend(5.01,5.63,time)):0;
 return {p,q,fx,worm,f,ship,label:segmentName,i,elapsedDays,travelled,time,drive,next:r.parts[i+1]?.label||'抵达目的地'};
}
// Schematic circular orbit. Phase zero is the planned encounter, not a measured ephemeris.
function satellite(r,f){
 if(r.scene===4&&r.period){
  const sc=scenes[4],dest=sc.bodies.find(b=>b.id===sc.to),host=sc.bodies.find(b=>b.id===r.host);
  if(!host)return null;
  const angle=TAU*(r.days-f.elapsedDays)/r.period;
  const dx=dest.x-host.x,dy=dest.y-host.y;
  return {...dest,x:host.x+dx*Math.cos(angle)-dy*Math.sin(angle),y:host.y+dy*Math.cos(angle)+dx*Math.sin(angle)};
 }
 if(r.scene>1)return null;
 const sc=scenes[r.scene],target=sc.bodies.find(b=>b.id===sc.to),parent=sc.bodies.find(b=>b.id===(r.scene?'earth':'jupiter'));
 const angle=(r.days-f.elapsedDays)*TAU/(r.scene?27.322:3.551);
 const dx=target.x-parent.x,dy=target.y-parent.y;
 return {...target,x:parent.x+dx*Math.cos(angle)-dy*Math.sin(angle),y:parent.y+dy*Math.cos(angle)+dx*Math.sin(angle)};
}
function rangeText(km){
 if(typeof state!=='undefined'){
  const u=state.cfg.units;
  if(u==='km')return Math.round(km).toLocaleString('en-US')+' km';
  if(u==='au')return +(km/AU).toPrecision(5)+' AU';
  if(u==='ly')return +(km/LY).toPrecision(5)+' ly';
 }
 if(km>LY*.025)return (km/LY).toFixed(3)+' 光年';
 if(km>AU*8)return (km/AU).toFixed(2)+' AU';
 if(km>1e8)return (km/1e8).toFixed(2)+' 亿公里';
 if(km>=1e4)return (km/1e4).toFixed(2)+' 万公里';
 return Math.max(0,km).toFixed(0)+' 公里';
}
function clockText(s){let a=Math.ceil(Math.max(0,s)-1e-6);return Math.floor(a/60)+':'+String(a%60).padStart(2,'0')}
if(typeof module!=='undefined')module.exports={track,bypassLine,followYaw,screenBearing,route,frame,phase,duration,advance,remaining,scenes,rates,jupiterDistance,clockText,rangeText,satellite};
