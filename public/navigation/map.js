'use strict';
const $=id=>document.getElementById(id),canvas=$('sky'),ctx=canvas.getContext('2d',{alpha:false});
let W=0,H=0,dpr=1,stars,hitBodies=[],hitRoutes=[],sprites={},images={};
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement?.dataset.motion==='off'||
 (typeof window!=='undefined'&&window.frameElement?.ownerDocument?.documentElement?.dataset.motion==='off');
const cam={cx:480,cy:330,x:0,y:0,z:1,a:0,tilt:0};
let moving=null;
const viewModes=['全程概览','2.5D 跟随','正向跟随','固定方向跟随','自由浏览'];
let time=0;
function surface(w,h=w){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
async function prepare(view='course'){
 // Neighbouring systems draw synthetic planets. Only the central star and
 // backdrop are shared, so avoid decoding every solar and flight asset.
 const near=view==='near',course=view==='course';
 const textures={};
 await Promise.all(Object.entries(TEXTURES).map(async ([key,url])=>{
  if(near&&key!=='stars'&&key!=='sun')return;
  if(!course&&(key==='ship'||key==='portal'))return;
  const im=new Image();im.src=url;await im.decode();textures[key]=im;
 }));
 // Keep only images that are needed after rasterisation (incl. resize).
 images={stars:textures.stars};
 if(course){images.ship=textures.ship;images.portal=textures.portal}
 const w=1280,h=640;
 // Sample the spherical textures once, retaining limb shading as we zoom.
 const keys=near?['sun']:['earth','jupiter','moon','mars','sun','io',...(course?['red']:[]),
  ...(textures.saturn?['mercury','venus','saturn','uranus','neptune']:[])];
 for(const key of keys){
  const lum=key==='sun'||key==='red',earth=key==='earth',gas=key==='jupiter';
  const im=textures[key==='red'?'sun':key==='io'?'moon':key],N=gas||earth?560:384;
  const tex=surface(w,h).getContext('2d');tex.drawImage(im,0,0,w,h);
  const rgb=tex.getImageData(0,0,w,h).data;
  let clouds;
  if(earth){tex.drawImage(textures.clouds,0,0,w,h);clouds=tex.getImageData(0,0,w,h).data}
  const sphere=surface(N),c=sphere.getContext('2d'),pixels=c.createImageData(N,N);
  const gains=key==='io'?[1.6,1.08,.65]:key==='red'?[1.3,.52,.42]:[1,1,1];
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
   const i=(y*N+x)*4,u=(x+.5)*2/N-1,v=(y+.5)*2/N-1,r=u*u+v*v;
   if(r>1)continue;
   const z=Math.sqrt(1-r),sx=Math.floor(((Math.atan2(u,z)/TAU+(earth?.6:gas?.39:.5)+1)%1)*w),sy=Math.floor((Math.asin(v)/PI+.5)*h),j=(sy*w+sx)*4;
   const light=lum?1.18-.24*r:.13+1.05*Math.sqrt(clamp(.64*z-.68*u-.39*v));
   const rim=(1-z)**2*clamp(1-u-v,0,1);
   for(let k=0;k<3;k++){
    let val=rgb[j+k]*gains[k];if(earth)val=mix(val*(k===2?1.28:1),255,clouds[j]/300);
    pixels.data[i+k]=val*light+(earth?[55,145,245][k]:54)*rim+(k===2&&!lum?8:0);
   }
   pixels.data[i+3]=255*clamp((1-r)*N/3);
  }
  c.putImageData(pixels,0,0);sprites[key]=sphere;
 }
 if(near)return;
 const euro=surface(600),c=euro.getContext('2d');c.arc(300,300,300,0,TAU);c.clip();
 c.fillStyle='#04070f';c.fillRect(0,0,600,600);
 c.drawImage(textures.europa,48,74,1184,872,0,0,600,442);
 const shadow=c.createLinearGradient(0,248,0,449);
 shadow.addColorStop(0,'#09112400');shadow.addColorStop(.96,'#04070f');
 c.fillStyle=shadow;c.fillRect(0,0,600,600);sprites.europa=euro;
}
function resize(){
 W=innerWidth;H=innerHeight;dpr=Math.min(devicePixelRatio,1.75);
 canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
 const s=stars=surface(canvas.width+140,canvas.height+140),b=s.getContext('2d'),w=s.width,h=s.height;
 b.fillStyle='#040a17';b.fillRect(0,0,w,h);
 b.save();b.translate(w/2,h/2);b.rotate(-.47);b.globalAlpha=.58;
 const m=w*Math.sin(.47)+h*Math.cos(.47)+4;b.drawImage(images.stars,-m,-m/2,m*2,m);b.restore();
 for(const [x,y,r,color] of [[.47,.5,.5,'#13346868'],[.84,.27,.39,'#462e6045'],[.29,.83,.44,'#0b405561']]){
  const g=b.createRadialGradient(w*x,h*y,0,w*x,h*y,r*w);g.addColorStop(0,color);g.addColorStop(1,'#08132700');b.fillStyle=g;b.fillRect(0,0,w,h)
 }
 const rnd=random(675);
 for(let n=0;n<w*h/480;n++){
  const x=rnd()*w,y=rnd()*h,v=rnd()**5;
  b.fillStyle='rgba(217,232,255,'+(.14+v*.77)+')';b.beginPath();b.arc(x,y,.34+v*.88,0,TAU);b.fill();
  if(v>.975){const g=b.createRadialGradient(x,y,0,x,y,7);g.addColorStop(0,'#bee5ff99');g.addColorStop(1,'#4783ff00');b.fillStyle=g;b.fillRect(x-7,y-7,14,14)}
 }
}
function narrowPlan(){return W<715&&!state.active&&!state.collapsed&&!state.immersive&&state.mode===0}
function fit(){
 const left=state.active||state.collapsed||state.immersive?22:Math.min(W*.49,$('planner').getBoundingClientRect().right+42);
 const top=state.immersive?10:66,bottom=state.immersive?10:state.active?155:60,right=state.immersive?10:80;
 const all=state.scene===4&&state.mode===0?(scenes[4]?.legs.length||1)-1:0;
 if(narrowPlan()){
  const start=$('planner').getBoundingClientRect().right+7,end=W-60;
  return {cx:471.5+699*all*.5,cy:320.5-323*all*.5,x:(start+end)*.5,y:(top+H-bottom)*.5,
   z:Math.min((end-start)/535,(H-bottom-top-26)/(960+770*all)),a:-1.138,tilt:0};
 }
 return {cx:480+699*all*.5,cy:330-323*all*.5,x:(left+W-right)*.5,y:(top+H-bottom)*.5,
  z:Math.min((W-left-right)/(960+699*all),(H-bottom-top)/(650+323*all)),a:0,tilt:0};
}
function axes(c=cam){return {cos:Math.cos(c.a),sin:Math.sin(c.a),v:Math.cos(c.tilt),k:.58*Math.sin(c.tilt)/H}}
let ax;
function project(p,c=cam,b=c===cam?ax:axes(c)){
 const u=(p.x-c.cx)*c.z,v=(p.y-c.cy)*c.z,dx=u*b.cos-v*b.sin,dy=u*b.sin+v*b.cos;
 const factor=1/Math.max(.38,1-b.k*dy);
 return {x:c.x+dx*factor,y:c.y+dy*b.v*factor,z:c.z*factor};
}
function world(x,y,c=cam){
 const {cos,sin,v,k}=axes(c);
 const delta=y-c.y;
 const dy=delta*Math.max(.38/v,1/Math.max(.01,v+k*delta));
 const dx=(x-c.x)*Math.max(.38,1-k*dy);
 return {x:c.cx+(dx*cos+dy*sin)/c.z,y:c.cy+(-dx*sin+dy*cos)/c.z};
}
function zoomAt(x,y,scale){
 const t=world(x,y);
 cam.z=clamp(cam.z*scale,fit().z*.05,160);
 const u=world(x,y);cam.cx+=t.x-u.x;cam.cy+=t.y-u.y;
}
function goal(f){
 const box=fit(),s=state;
 if(!s.mode)return box;
 if(s.mode===4)return cam;
 const r=s.r,q=f.f,ship=f.ship;
 // Estimate visible motion in real playback seconds, using the same clock
 // that skips/caps transfer effects. Sample the bend, not just its endpoint.
 const look=frame(r,advance(r,s.t,1.65,s.rate*(s.thrustFactor??1),s.cfg.policy)).f;
 const span=clamp(look-q,.048,.36);
 const forward=r.at(q+span*.65),back=r.at(q-.013),lineA=Math.atan2(forward.y-back.y,forward.x-back.x);
 const points=[.22,.5,.8,1].map(k=>r.at(q+span*k));
 const turn=Math.max(...points.map(p=>Math.abs(wrap(p.heading-ship.heading))));
 const bend=blend(.14,1.15,turn),speed=blend(.06,.31,span);
 const approach=clamp((1-q)*r.line.length/Math.max(1,dist(ship,r.at(1))),1,2);
 const zoomIn=blend(.62,1,q)/approach,depart=1-blend(.01,.21,q);
 let scale=2.45+depart*1.5+zoomIn*(s.scene===2?11:s.scene===1?2:4.1);
 scale*=(1-.49*speed)*(1-.23*bend*(1-zoomIn));
 if(f.fx&&s.cfg.show==='map')scale=1.45;
 if(s.offRoute)return {...box,cx:ship.x,cy:ship.y,x:W*.5,y:H*.45,z:box.z*1.6};
 // Frame both mouths before a rapid passage, avoiding a whip pan across the chart.
 const worm=r.parts.find(p=>p.rapid);
 const passage=worm?blend(worm.t-1.2,worm.t,s.t)*(1-blend(worm.until,worm.until+1,s.t)):0;
 const a=followYaw(s.mode,ship.heading,lineA);
 const tilt=s.mode===1?(s.cfg.tiltLock?s.cfg.angle:mix(s.cfg.angle,Math.min(15,s.cfg.angle),Math.max(zoomIn,blend(.08,.8,turn))))*rad:0;
 const y0=s.immersive?0:64,y1=H-(s.immersive?0:$('flight').offsetHeight+35);
 const y=s.mode===3?(y0+y1)/2:mix(y0,y1,s.cfg.anchor/100);
 let base=box.z*scale;
 // Bound the projected look-ahead to the unobscured viewport. The actual
 // camera zoom still obeys manual lock, zoom bias and free browsing.
 for(const p of points){
  const x=p.x-ship.x,y2=p.y-ship.y;
  const u=x*Math.cos(a)-y2*Math.sin(a),v=x*Math.sin(a)+y2*Math.cos(a);
  const room=v>0?y1-y:y-y0;
  const bound=Math.min(W*.39/Math.max(1,Math.abs(u)),Math.max(32,room*.83)/Math.max(1,Math.abs(v)*Math.cos(tilt)));
  base=Math.min(base,Math.max(box.z*.74,bound));
 }
 if(s.scene===4&&q>.57){
  const target=scenes[4].bodies.find(b=>b.id===scenes[4].to);
  const reach=dist(ship,target)+target.r;
  const bound=Math.min(W*.39,(y1-y0)*.51)/Math.max(1,reach);
  base=mix(base,Math.min(base,bound),blend(.57,.85,q));
 }
 if(s.scene===2&&q>.63){
  // Keep the Earth and the next bend clear of the status capsule during approach.
  const target=scenes[2].bodies.find(b=>b.id==='earth');
  const far=dist(ship,target)+target.r;
  const zLimit=Math.max(1,y-89)/far;
  base=mix(base,Math.min(base,zLimit),blend(.63,.81,q));
 }
 const z=s.cfg.auto?clamp(base*s.bias,box.z*.05,140):s.lock;
 const target={cx:ship.x,cy:ship.y,x:W*.5,y,z,a,tilt};
 if(passage&&s.mode===1){
  for(const key of Object.keys(target))target[key]=mix(target[key],box[key],passage);
  target.passage=passage;
 }
 return target;
}
let measuredHz=60;
function quality(){
 const q=state.cfg.quality;
 return q==='auto' ? (measuredHz<25?.28:measuredHz<44?.63:1) : ({low:.22,medium:.6,high:1,ultra:1.55})[q]||1;
}
function moveCamera(f,dt,snap){
 const g=goal(f);
 if(g===cam)return false;
 if(state.mode&&state.orbit&&!g.passage){g.a=state.orbit.a;g.tilt=state.orbit.tilt}
 if(state.peek){g.x+=state.peek.x;g.y+=state.peek.y}
 if(state.restoreTime>0)state.restoreTime=Math.max(0,state.restoreTime-dt);
 if(snap||reduce&&state.mode===0)Object.assign(cam,g);
 else{
  const m=1-Math.exp(-dt*(state.restoreTime>0?10:6.8)),delta=wrap(g.a-cam.a);
  const limit=dt*PI/3*(state.rate>5?.66:1);
  cam.a=state.mode===2||state.orbit?g.a:wrap(cam.a+clamp(delta*m,-limit,limit));
  cam.tilt=state.mode===2||state.orbit?g.tilt:mix(cam.tilt,g.tilt,m);
  if(!state.mode||!state.cfg.auto||Math.abs(Math.log(g.z/cam.z))>.085||state.t>=state.r.total||state.scene===2&&f.f>.7)state.zoomTarget=g.z;
  const target=state.zoomTarget||g.z;
  const response=state.mode&&state.cfg.auto?1-Math.exp(-dt*(target<cam.z?8.2:4.6)):m;
  cam.z=Math.exp(mix(Math.log(cam.z),Math.log(target),response));
  for(const k of ['x','y','cx','cy'])cam[k]=mix(cam[k],g[k],state.peek&&(k==='x'||k==='y')?1:m);
  // Cap ship lag even when a single frame spans multiple bends.
  if(state.mode&&!g.passage&&!(state.restoreTime>0)){
   const d=dist({x:cam.cx,y:cam.cy},f.ship)*cam.z,n=Math.min(1,Math.min(H,W)*.037/(d||1));
   cam.cx=mix(f.ship.x,cam.cx,n);cam.cy=mix(f.ship.y,cam.cy,n);
  }
  // Only sleep once residual movement is subpixel, including rotation.
  // Zoom hysteresis can deliberately hold a target different from g.z.
  if(state.paused){
   const extent=Math.max(W,H);
   return Math.max(dist(cam,g),Math.hypot(cam.cx-g.cx,cam.cy-g.cy)*cam.z,
    extent*Math.abs(Math.log(cam.z/target)),extent*Math.abs(wrap(cam.a-g.a)),
    extent*Math.abs(cam.tilt-g.tilt))>.03;
  }
 }
 if(snap)state.zoomTarget=cam.z;
 return false;
}
function circle(x,y,r,col,stroke=false){
 ctx.beginPath();ctx.arc(x,y,r,0,TAU);
 if(stroke){ctx.strokeStyle=col;ctx.lineWidth=1;ctx.stroke()}else{ctx.fillStyle=col;ctx.fill()}
}
function halo(x,y,r,col){
 const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');
 ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
}
function path(points,col,l=1,dash=[]){
 ctx.beginPath();for(const p of points)ctx.lineTo(p.x,p.y);
 ctx.lineCap=ctx.lineJoin='round';ctx.strokeStyle=col;ctx.lineWidth=l;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);
}
function ellipse(b,rx,ry,a,color,dashed=false){
 const ar=[];for(let i=0;i<=124;i++){const u=rx*Math.cos(i*TAU/124),v=ry*Math.sin(i*TAU/124);
 ar.push(project({x:b.x+u*Math.cos(a)-v*Math.sin(a),y:b.y+u*Math.sin(a)+v*Math.cos(a)}))}
 path(ar,color,.95,dashed?[4,7]:[]);
}
function decor(){
 const s=state.scene;
 if(s===0){
  const o={x:-228,y:1020};
  for(let k=0;k<4;k++)ellipse(o,630+k*178,630+k*178,0,'#9ac3ed21');
  const rng=random(85);
  for(let i=0;i<780*quality();i++){
   let a=rng()*1.3-1.51,rr=996+64*(rng()+rng()-1),p=project({x:o.x+Math.cos(a)*rr,y:o.y+Math.sin(a)*rr});
   const r=clamp((.18+rng()**4*1.75)*p.z,.3,4);
   if(p.x>0&&p.y>0&&p.x<W&&p.y<H)circle(p.x,p.y,r,'#cfbeaa57')
  }
 }
 for(const b of scenes[s].bodies){
  if(b.id==='jupiter'&&(s===0||state.cfg.orbits))for(let k=0;k<3;k++)ellipse(b,166+k*76,56+k*39,-.27,'#e2dbff36');
  if(b.id==='earth'&&s===0)ellipse(b,108,55,.35,'#acdbfc42');
  if(b.id==='earth'&&s===1)for(let k=1;k<5;k++)ellipse(b,k*140+58,k*140+58,0,'#b6ecfe30');
  if(b.id==='sun'&&s===2)for(const d of [90,136,195])ellipse(b,d,d*.68,.16,'#c2eff43a');
  if(state.cfg.orbits){
   const key=s?'earth':'jupiter',target=scenes[s].bodies.find(o=>o.id===scenes[s].to);
   const radius=(s<2&&b.id===key||s===4&&state.r.period&&b.id===state.r.host)?dist(b,target):b.r*1.4+12;
   ellipse(b,radius,radius,0,'#a5d8ef7e',true);
  }
  if(state.cfg.gravity)ellipse(b,2.25*b.r,2.25*b.r,0,'#ffc47e86',true);
 }
 if(state.cfg.rings)for(let i=1;i<=5;i++)ellipse(state.frame.ship,i*95,i*95,0,'#65ead369',true);
}
function portal(x,y,r,t){
 AstraVoyage.portal(ctx,images.portal,x,y,r,t);
}
function planet(b){
 const p=project(b),x=p.x,y=p.y;
 const stellar=b.kind==='sun'||b.kind==='red';
 const detail=stellar?blend(1.9,4.6,cam.z/fit().z):1;
 const light=stellar?AstraVoyage.star(b.id==='ab'?'alfcent':b.id):null;
 const r=stellar?mix(5.5*light[0],clamp(b.r*p.z,6,Math.max(W,H)*1.6),detail):Math.max(3,b.r*p.z);
 if(x+r<-16||x-r>W+16||y+r<-16||y-r>H+16)return;
 hitBodies.push({...b,x,y,r});
 if(b.kind==='portal'){portal(x,y,r,time);return}
 if(b.kind==='port'){
  ctx.save();ctx.translate(x,y);ctx.rotate(cam.a-.32);
  halo(0,0,r*2.7,'#40dfff83');
  ctx.strokeStyle='#a1d6ed';ctx.lineWidth=clamp(r*.09,1,6);
  circle(0,0,r,'#9ed4e9',true);circle(0,0,r*.72,'#679bbb',true);
  for(let i=0;i<6;i++){
   ctx.rotate(PI/3);ctx.fillStyle='#466a94';ctx.fillRect(r*.12,-r*.11,r*.9,r*.22);
   ctx.fillStyle='#e6f6ff';ctx.fillRect(.78*r,-.16*r,.26*r,.32*r)
  }
  circle(0,0,r*.31,'#6effee');ctx.restore();return
 }
 const star=stellar,earth=b.kind==='earth',j=b.id==='jupiter';
 if(stellar&&detail<1){
  ctx.save();ctx.globalAlpha=light[1]*(1-detail);
  const scene=scenes[state.scene];
  if(b.id===scene.from||b.id===scene.to){
   const tip=project(state.r.at(b.id===scene.from?0:1));
   path([{x,y},tip],light[2]+'ac',1.5,[2,5]);
  }
  halo(x,y,Math.max(23,r*3),light[2]+'a8');
  circle(x,y,r,light[2]);circle(x,y,r*.56,'#fff6e2');ctx.restore();
  if(!detail)return;
 }
 ctx.save();ctx.globalAlpha=detail;
 if(r<2*W)halo(x,y,r*(star?2.9:1.55),star?light[2]+'a6':earth?'#2297ffa4':j?'#ffa07457':'#bddef446');
 ctx.save();ctx.translate(x,y);ctx.rotate((j?.126:earth?-.24:b.kind==='europa'?-.65:.09)+cam.a);
 const ring=front=>{
  ctx.save();ctx.rotate(-.36);ctx.scale(1,.3);
  for(const [k,w,col] of [[1.36,.25,'#a0876d'],[1.61,.23,'#efdbb0'],[1.86,.13,'#bfa78d']]){
   ctx.beginPath();ctx.arc(0,0,r*k,front?0:PI,front?PI:TAU);ctx.lineWidth=r*w;ctx.strokeStyle=col;ctx.stroke();
  }
  ctx.restore()
 };
 if(b.kind==='saturn')ring(false);
 ctx.drawImage(sprites[b.kind]||sprites.moon,-r,-r,r*2,r*2);
 if(b.kind==='saturn')ring(true);
 if(r>9){
  const g=ctx.createLinearGradient(-r,-r,r,r);
  g.addColorStop(0,earth?'#85deff':'#fce5c9');g.addColorStop(.8,'#627daa10');
  circle(0,0,r,g,true);
 }
 ctx.restore();ctx.restore();
}
function textAt(x,y,str,color,size=13,align='center'){
 ctx.save();ctx.font='600 '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';ctx.textAlign=align;ctx.textBaseline='middle';
 ctx.shadowColor='#000';ctx.shadowBlur=5;ctx.lineWidth=3;ctx.strokeStyle='#061327be';ctx.strokeText(str,x,y);ctx.fillStyle=color;ctx.fillText(str,x,y);ctx.restore();
}
function badge(x,y,str,col){
 ctx.font='600 12px "Segoe UI","Microsoft YaHei UI",sans-serif';const w=ctx.measureText(str).width+21;
 ctx.beginPath();ctx.roundRect(x-w/2,y-13,w,26,9);ctx.fillStyle='#081527f5';ctx.fill();ctx.strokeStyle=col+'80';ctx.lineWidth=1;ctx.stroke();
 textAt(x,y,str,col,12);return w;
}
function labels(){
 for(const b of hitBodies){
  const to=b.id===scenes[state.scene].to,from=b.id===scenes[state.scene].from;
  if(!to&&!from&&(!state.cfg.labels||b.r<5||state.scene===4&&state.mode===0&&scenes[4].legs.length>1))continue;
  const top=['moon','mars','io','in','out'].includes(b.id)&&!to;
  let y=b.y+(top?-1:1)*(b.r+19);
  if(b.id==='jupiter')y=b.y-b.r-18;
  if(b.id==='jupiter'&&y<74)y=b.y;
  if(y<0||y>H)continue;
  if(narrowPlan()&&!to&&!from)continue;
  if(to||from){
   const sc=scenes[state.scene],via=state.scene===4&&(to?sc.index<sc.legs.length-1:sc.index>0);
   if(narrowPlan())y=b.y+(to?-1:1)*(b.r+18);
   badge(b.x,y,(via?'经  ':to?(moving&&state.frame.f<.99?'':'终  '):'起  ')+b.name,to?'#ffc697':'#82f5e1');
  }
  else textAt(b.x,y,b.name,'#d8e5f6',b.r>22?14:12);
 }
}
function chevron(p,angle,col,scale=1){
 ctx.save();ctx.translate(p.x,p.y);ctx.rotate(angle);ctx.scale(scale,scale);ctx.beginPath();ctx.moveTo(-5,-4.8);ctx.lineTo(5,0);ctx.lineTo(-5,4.8);ctx.lineTo(-2,0);ctx.closePath();ctx.fillStyle=col;ctx.fill();ctx.restore()
}
function drawLine(r,selected,f){
 const s=state,pr=[],behind=[],passed=[],strands=[];
 const oc=hitBodies.filter(b=>b.kind!=='portal'&&b.kind!=='port');
 let length=0,old;
 for(const b of r.line.samples){
  const p=project(b);
  if(old)length+=dist(old,p);
  p.d=length;p.f=b.length/r.line.length;
  p.hidden=oc.some(o=>dist(o,p)<o.r);
  if(old&&(p.hidden!==old.hidden)){strands.push([])}
  if(!strands.length)strands.push([]);
  const a=strands.at(-1);if(!a.length&&old)a.push({...old,hidden:p.hidden});
  a.push(p);pr.push(p);
  if(s.active&&p.f<f.f)passed.push(p);
  old=p;
 }
 if(!s.active)hitRoutes.push({points:pr,index:r.index});
 const col=flightTools.palette[0],level=flightTools.level();
 const transfer=r.parts.find(p=>p.type==='worm'||p.type==='fold');
 const ink=progress=>{
  if(transfer&&progress>=transfer.from&&progress<=transfer.end)return transfer.type==='worm'?4:5;
  if(!s.active)return 0;
  if(r.driveName==='折跃'&&progress>.28&&progress<.78)return 5;
  if(r.driveName==='星门'&&progress>.28&&progress<.78)return 4;
  if(level&&progress>=.46&&progress<.68)return 1+level;
  if(level===2&&progress>.37&&progress<.76)return 2;
  return 1
 };
 for(const a of strands){
  const hidden=a[0].hidden;
  if(!selected||hidden){path(a,col+(hidden?'bc':'c9'),selected?2.4:1.9,hidden?[4,5]:[8,6]);continue}
  let start=0,kind=ink(a[0].f);
  for(let i=1;i<a.length;i++){
   const next=ink(a[i].f);
   if(next===kind&&i!==a.length-1)continue;
   const line=a.slice(start,i+1),tint=flightTools.palette[kind];
   const width=kind===4?10:s.active?7:4.5;
   path(line,'#081126ee',width+4);
   path(line,tint+'36',width+8);
   path(line,tint,width);
   if(kind===4){
    path(line,'#191527',5);
    path(line,'#b087ff',3);
    ctx.lineDashOffset=reduce?0:-time*66;
    path(line,'#f3dcff',2,[12,20]);ctx.lineDashOffset=0
   }else path(line,'#ffffff47',width*.34);
   start=i;kind=next
  }
 }
 if(passed.length)path(passed,'#07152bd9',9);
 if(selected){
  if(s.active&&!f.fx&&!flightTools.away&&s.t<r.total){
   const t=advance(r,s.t,2,s.rate*flightTools.factor(),s.cfg.policy);
   const ahead=frame(r,Math.min(t,f.p.until)),u=Math.min(f.p.end,ahead.f);
   const line=Array.from({length:17},(_,i)=>project(r.at(mix(f.f,u,i/16))));
   const dest=line.at(-1);
   if(dist(line[0],dest)>32){
    path(line,'#e2fbffcf',2.5,[6,6]);
    circle(dest.x,dest.y,5,'#174365');circle(dest.x,dest.y,5,'#ecffff',true);
   }
  }
  const gap=clamp(66-10*Math.log2(Math.max(.1,cam.z)),32,88);
  let mark=reduce?gap/2:(gap/2+flowOffset)%gap;
  for(let i=1;i<pr.length;i++){
   const a=pr[i-1],p=pr[i];
   while(mark<p.d){
    if(!p.hidden&&(!s.active||p.f>f.f)){
     const t=(mark-a.d)/(p.d-a.d);
     chevron({x:mix(a.x,p.x,t),y:mix(a.y,p.y,t)},Math.atan2(p.y-a.y,p.x-a.x),'#ffffff',s.active?.94:.74)
    }
    mark+=gap
   }
  }
  if(s.cfg.traffic)for(let i=1;i<4;i++){
   let u=(i/4+time*.009)%1,m=project(r.at(u)),n=project(r.at(u+.001));
   chevron(m,Math.atan2(n.y-m.y,n.x-m.x),'#97aed7',1.42)
  }
  const end=pr.at(-1);circle(end.x,end.y,8,'#ff9f6270',true);circle(end.x,end.y,5,'#ffb77f');circle(end.x,end.y,2,'#16223b');
  if(moving&&state.cfg.orbits&&dist(project(moving),end)>95)textAt(end.x,end.y-20,'预计交会点','#ffd7ab',12);
 }
}
function drawShip(f){
 const p=project(f.ship);
 const a=screenBearing(f.ship,project)+PI/2,occ=hitBodies.some(b=>b.kind!=='portal'&&b.kind!=='port'&&dist(b,p)<b.r);
 const zoom=narrowPlan()?.64:state.active&&state.mode!==0?1.35:1;
 const fade=f.fx&&!f.p.rapid?1-blend(.1,.23,f.q)+blend(.77,.9,f.q):
   f.fx&&f.p.rapid&&!f.worm&&!reduce?1-blend(.76,.95,f.time)+blend(1.31,1.66,f.time):1;
 if(fade===0)return;
 ctx.save();ctx.translate(p.x,p.y);ctx.rotate(a);const size=flightTools.beaconScale*zoom*fade;ctx.scale(size,size);
 if(!state.active||state.mode===0){circle(0,0,21,'#0f4667ce');circle(0,0,21,'#6df2f6b0',true)}
 if(occ){circle(0,0,21,'#051a30a0');circle(0,0,23,'#aafaff',true);ctx.globalAlpha=.82}
 if(state.active&&state.t<state.r.total&&state.cfg.effects){
  const throttle=state.paused?.05:reduce?.5:f.fx&&f.p.rapid?f.drive*1.65:blend(0,.12,f.f)*(1-blend(.78,1,f.f));
  const plume=17+throttle*(49+3*Math.cos(time*19));
  const trail=ctx.createLinearGradient(0,14,0,plume),color=flightTools.plumeColor;trail.addColorStop(0,'#f0ffff');trail.addColorStop(.3,color+'d9');trail.addColorStop(1,color+'00');
  ctx.fillStyle=trail;ctx.beginPath();ctx.moveTo(-4,13);ctx.lineTo(0,plume);ctx.lineTo(4,13);ctx.fill();
  if(!reduce&&f.f>.78){
   const brake=Math.sin(PI*blend(.78,1,f.f));
   for(const side of [-1,1]){
    const x=side*8;halo(x,1,7*brake+.1,'#72f5ff');
    path([{x,y:1},{x:x+side*5*brake,y:-15*brake}],'#9effff99',1.5);
   }
  }
 }
 ctx.shadowColor=flightTools.plumeColor;ctx.shadowBlur=6*quality();flightTools.drawMarker(ctx,images.ship);ctx.restore();
}
// The capture gate closes around the actual orbit-entry point, rather
// than the moving planet sprite. A paused frame has no independent timer.
function docking(f){
 if(!state.active||!state.cfg.effects||f.fx||f.f<.79||state.mode===4)return;
 const u=blend(.79,.995,f.f),p=project(state.r.at(1));
 const r=reduce?27:mix(52,27,u);
 ctx.save();ctx.translate(p.x,p.y);ctx.globalAlpha=blend(.79,.9,f.f)*.9;
 if(!reduce)ctx.rotate((1-u)*.85);
 for(let i=0;i<4;i++){
  ctx.rotate(PI/2);
  ctx.beginPath();ctx.arc(0,0,r,-.43,.43);
  ctx.strokeStyle=u>.98?'#8bffda':'#cafaff';ctx.lineWidth=1.6;ctx.stroke();
  path([{x:r+3,y:0},{x:r+9,y:0}],'#78efee',1.5);
 }
 ctx.restore();
}
function special(f){
 if(!state.active||!f.fx||(!state.cfg.effects&&!f.p.audition)||f.p.rapid||state.mode===4)return;
 const r=state.r,p=project(r.at(f.p.from)),q=project(r.at(f.p.end)),d=dist(p,q)||1;
 const v=f.q,opacity=blend(.04,.26,v)*(1-blend(.73,.97,v)),x=W/2,y=H*.43;
 ctx.save();ctx.globalAlpha=opacity;
 // Step 10's four parallel streaks are perpendicular to the entry / exit chord.
 const col=f.worm?'#b28cff':'#85ecff';
 path([p,q],col,3);
 for(const offset of [-12,-6,6,12]){
  const at=t=>({x:mix(p.x,q.x,t)-(q.y-p.y)/d*offset,y:mix(p.y,q.y,t)+(q.x-p.x)/d*offset});
  path([at(.16),at(.84)],col,1.5);
 }
 if((state.cfg.show!=='map'||f.p.audition)&&!reduce){
  const k=state.cfg.show==='theater'?1:opacity;
  AstraVoyage.passage(ctx,images.portal,W,H,x,y,Math.min(W,H)*.215*k,v,f.worm,quality(),opacity);
 }
 ctx.globalAlpha=.32*Math.max(0,1-Math.min(Math.abs(v-.23),Math.abs(v-.77))/.064);
 if(!reduce)halo(x,y,W*.65,f.worm?'#d6bdff':'#ccfcff');
 ctx.restore();
}
function motionField(f){
 if(!state.active||!state.cfg.effects||reduce||f.fx||state.mode!==1)return;
 const rng=random(739),amount=blend(0,.16,f.f)*(1-blend(.78,.985,f.f));
 const angle=screenBearing(f.ship,project);
 for(let i=0;i<96*quality();i++){
  const seed=rng(),t=time*(18+seed*48),x=((rng()*W-t*Math.cos(angle))%W+W)%W,y=((rng()*H-t*Math.sin(angle))%H+H)%H;
  const l=amount*(1+seed**3*12);
  path([{x,y},{x:x+l*Math.cos(angle),y:y+l*Math.sin(angle)}],'#c1e6ff52',.85);
 }
}
function itinerary(){
 const {legs,index}=scenes[4];
 // Show the common onward route, leaving selection and guidance to the current leg.
 for(const [i,leg] of legs.entries()){
  if(i===index)continue;
  const a=project(leg.from),b=project(leg.to);
  if((a.x<-180&&b.x<-180)||(a.y<-180&&b.y<-180)||(a.x>W+180&&b.x>W+180)||(a.y>H+180&&b.y>H+180))continue;
  const line=leg.line.samples.filter((_,n)=>n%5===0).map(p=>project(p));
  path(line,i<index?'#8097aea1':'#7cdeecdc',2.6,[7,5]);
  const stop=i<index?leg.from:leg.to;
  planet(stop);
  if(state.mode===0){
   const p=project(stop);
   const end=i===legs.length-1&&i>index,origin=i===0&&i<index;
   if(end||origin||!narrowPlan()&&legs.length<6)
    textAt(p.x,p.y+((narrowPlan()&&end)?-1:1)*(stop.r*p.z+15),(end?'终  ':origin?'起  ':'')+stop.name,'#cfe7fb',12)
  }
 }
}
let flowOffset=0;
function draw(f,dt,snap=false){
 if(state.active&&!state.paused&&!flightTools.away)flowOffset+=dt*(f.fx?112:26*flightTools.factor()*Math.min(2,Math.sqrt(state.rate)));
 if(state.active&&!state.paused&&dt>0)measuredHz=mix(measuredHz,1/dt,.05);
 const easing=moveCamera(f,dt,snap);ax=axes();
 ctx.drawImage(stars,(-70-48*Math.sin(cam.cx/260))/dpr,(-70-45*Math.sin(cam.cy/240))/dpr,stars.width/dpr,stars.height/dpr);
 hitBodies=[];hitRoutes=[];motionField(f);decor();
 moving=state.active&&(state.scene!==4||state.cfg.orbits)?satellite(state.r,f):null;
 if(state.scene===4)itinerary();
 for(const b of scenes[state.scene].bodies)planet(moving?.id===b.id?moving:b);
 if(!state.active)for(const r of state.routes)if(r!==state.r)drawLine(r,false,f);
 drawLine(state.r,true,f);
 if(!state.active&&!narrowPlan()&&(state.scene===0||state.scene===4)){
  for(const r of state.routes){
   const pos=project(r.at([.5,.6,.415][r.index]));
   const diff=state.scene===4?r.difference:Math.round(remaining(r,0,1,state.cfg.policy)-remaining(state.r,0,1,state.cfg.policy));
   const str=diff===0?r.lane.split(' ')[0]:(diff>0?'+':'')+diff+' 秒';
   if(state.scene===4&&scenes[4].legs.length>2&&r!==state.r&&state.mode===0)continue;
   const y=pos.y+(r.index===1?28:-23),w=badge(pos.x,y,str,r.color);
   hitRoutes.push({x:pos.x,y,w,index:r.index})
  }
 }
 labels();traffic.paint(f);flightTools.paint();
 if(!flightTools.away)docking(f);
 if(state.active&&!flightTools.away&&state.cfg.effects&&!reduce){
  if(f.p.rapid){
   const at=u=>project(state.r.at(mix(f.p.from,f.p.end,u)));
   const o={a:at(0),b:at(1),key:state.r.lane,at,seed:state.entrySeed||0,quality:quality()};
   const sections=f.worm?[[.84,4.09,'entry'],[4.09,5.01,'switch'],[5.01,5.63,'exit']]:
     [[.23,.95,'charge'],[.95,1.31,'vanish'],[1.31,1.78,'appear']];
   for(const [start,end,phase] of sections)if(f.time>=start&&f.time<end){
    (f.worm?AstraTransit.bridge:AstraTransit.jump)(ctx,{...o,phase,t:(f.time-start)/(end-start)});
   }
  }else if(!f.fx&&state.mode!==0&&state.mode!==4){
   const force=Math.min(1,.28+.12*state.rate*flightTools.factor())*blend(0,.1,f.f)*(1-blend(.84,1,f.f));
   AstraTransit.dust(ctx,W,H,screenBearing(f.ship,project),f.f*2200,force,quality());
  }
 }
 drawShip(f);special(f);
 $('needle').style.transform='rotate('+cam.a+'rad)';
 setText('scaleNum',(cam.z/fit().z).toFixed(2)+'×' + (state.mode===4?' · '+Math.round(wrap(cam.a)/rad)+'° / '+Math.round(cam.tilt/rad)+'°':''));
 return easing;
}
