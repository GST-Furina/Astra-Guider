'use strict';
// Screen-space light pass shared by the vector chart and standalone navigator.
// Effects are evaluated at the flight time, also when seeking or pausing.
const AstraTransit=(()=>{
 const tau=Math.PI*2,cap=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=cap(x);return x*x*(3-2*x)};
 const spectrum=['#ff85a6','#ffbe72','#ffe691','#76fbd3','#82daff','#b2a1ff','#f49bff'];
 const accents=['#bd87ff','#8bafff','#f29bdf','#dc99ff','#a6aaff'];
 function hash(value){
  let h=2166136261;
  for(const ch of value)h=Math.imul(h^ch.charCodeAt(0),16777619);
  return h>>>0;
 }
 function noise(n){const x=Math.sin(n*19.74+12.9898)*43758.5453;return x-Math.floor(x)}
 const particles=Array.from({length:300},(_,i)=>[noise(i),noise(i+326),noise(i+730),noise(i+1214)]);
 function charge(t,seed){
  const s=3.25*t,first=1.02+.10*noise(seed),second=first+.41+.17*noise(seed+1),third=second+.41+.17*noise(seed+2);
  const near=Math.min(Math.abs(s-first),Math.abs(s-second),Math.abs(s-third));
  return {pulse:smooth(1-near/.18),drive:smooth((s-2.48)/.77),index:s<first-.18?0:s<second-.18?1:s<third-.18?2:3};
 }
 function halo(c,x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
  c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
 }
 function ray(c,x,y,r,col){
  c.fillStyle=col;c.beginPath();c.moveTo(x-r*1.5,y);c.lineTo(x-.16*r,y-r*.14);c.lineTo(x,y-r);
  c.lineTo(x+.16*r,y-r*.14);c.lineTo(x+r*1.5,y);c.lineTo(x+.16*r,y+r*.14);c.lineTo(x,y+r);
  c.lineTo(x-.16*r,y+r*.14);c.fill();
 }
 function ring(c,x,y,rx,ry,angle,col,w,start=0,end=tau){
  c.beginPath();c.ellipse(x,y,rx,ry,angle,start,end);c.strokeStyle=col;c.lineWidth=w;c.stroke();
 }
 function gate(c,p,r,time,id,strength,out,q){
  if(r<.2)return;
  const col=accents[id%5],spin=id%2?-1:1,tilt=spin*(.24+.21*id+.7*strength+.08*Math.sin(time*2));
  c.save();c.translate(p.x,p.y);c.rotate(tilt);
  halo(c,0,0,3.6*r,col+'a6');
  const g=c.createLinearGradient(-r*1.85,0,r*1.85,0);
  g.addColorStop(0,col+'00');g.addColorStop(.19,col);g.addColorStop(.42,'#f3ecff');g.addColorStop(.75,out?'#8ce4ff':'#ffd1bc');g.addColorStop(1,col+'00');
  for(let k=0;k<15;k++){
   const f=k/15;
   ring(c,0,0,r*(2-f*.88),r*(.2+.22*f),0,g,r*(k===7?.085:.022));
  }
  c.fillStyle='#060413';c.beginPath();c.arc(0,0,r,0,tau);c.fill();
  ring(c,0,0,r*.99,r*.99,0,col,r*.09);
  ring(c,0,0,r*.92,r*.92,0,'#fff7ef',1.2);
  for(let k=0;k<56*q;k++){
   const [a,b,d]=particles[k],angle=tau*a+spin*time*(.65+1.8*b),rad=r*(1.07+.92*d);
   ring(c,0,0,rad,rad*(k%4===0?.96:.33),0,k%3?col+'92':'#fffbeece',.5+b,angle,angle+.38*d);
  }
  for(let k=0;k<5;k++)ring(c,0,0,r*(1.8-.12*k),r*(.09+.023*k),0,g,r*.026,0,Math.PI);
  for(let j=0;j<3;j++){
   const a=time*spin*(j+1)*.86+j*2.1;
   ray(c,Math.cos(a)*r*1.43,Math.sin(a)*r*.3,r*.21,'#fffdff')
  }
  c.restore()
 }
 function bridge(c,o){
  const {a,b,phase,t,at,key,seed}=o;
  const q=cap(o.quality||1),h=hash(key),id=h%5;
  const dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy);
  if(L<1||!Number.isFinite(L))return;
  const nx=-dy/L,ny=dx/L;
  const entry=phase==='entry',run=phase==='switch',exit=phase==='exit';
  const time=entry?t*3.25:run?3.25+.92*t:4.17+.62*t;
  const {pulse,drive}=entry?charge(t,seed):{pulse:0,drive:run?1:0};
  const alpha=entry?smooth(time/.42):exit?smooth((1-t)/.8):1;
  const ignition=entry?Math.sin(Math.PI*cap(time/.91)):0;
  const size=Math.max(9,Math.min(35,L*.083));
  const u=entry?0:run?smooth(t):1;
  const focus=at(u);
  c.save();c.globalAlpha=alpha;
  // Achromatic chord between the mouths. The actual navigation track stays curved.
  c.save();c.translate(a.x,a.y);c.rotate(Math.atan2(dy,dx));
  const tide=c.createLinearGradient(0,0,L,0);
  for(let n=0;n<=8;n++){
   const grey=Math.round(122+109*Math.sin(n*1.4-time*5));
   tide.addColorStop(n/8,'rgba('+grey+','+grey+','+grey+',.7)');
  }
  c.fillStyle='#04040794';c.fillRect(0,-3,L,6);c.fillStyle=tide;c.fillRect(0,-1.9,L,3.8);
  for(let k=0;k<26*q;k++){
   const [a1,a2,a3]=particles[k],x=(a1+time*(.38+a2*.29))%1*L;
   c.fillStyle=k%3?'#ffffffa6':'#181818cd';c.fillRect(x,(a3-.5)*6,Math.min(L-x,4+24*a3),.75+a2);
  }
  c.restore();
  const glass=c.createLinearGradient(a.x,a.y,b.x,b.y);
  for(let i=0;i<7;i++)glass.addColorStop(i/6,spectrum[i]);
  function strand(width,color,offset,wiggle,start=0,end=1){
   c.beginPath();
   for(let j=0;j<=36;j++){
    const k=start+(end-start)*j/36,p=at(k);
    const v=offset+wiggle*Math.sin(k*tau*2.4-time*4)*Math.sin(k*Math.PI);
    c.lineTo(p.x+nx*v,p.y+ny*v)
   }
   c.lineWidth=width;c.strokeStyle=color;c.stroke();
  }
  c.lineCap='round';
  strand(17,'#140e29a6',0,0);strand(11,'#6947caad',0,0);
  strand(6,'#b991ff',0,0);strand(1.25,'#ffedff',-3,0);
  c.globalAlpha=alpha*(run?.86:.16+.84*pulse+.22*drive);
  strand(4+3*pulse,glass,0,2);
  strand(.95,'#fffaff',0,7);strand(.75,glass,0,-9);
  if(pulse){c.globalAlpha=alpha*pulse*.36;strand(24,glass,0,3);strand(13,'#fffaff',0,1)}
  const density=run?274:184;
  for(let i=0;i<density*q;i++){
   const [v,z,w,m]=particles[i],k=(v+time*(.13+z*.22)+u*.24)%1;
   const p=at(k),width=(run?58:19+32*pulse)*(w-.5)*Math.sin(Math.PI*k);
   const x=p.x+nx*width,y=p.y+ny*width;
   const col=i%3?spectrum[i%7]:'#ffffff';
   c.globalAlpha=alpha*(run?.92:.25+.67*pulse+.08*drive)*(.5+.5*m);
   if(i%5===0)ray(c,x,y,2.2+3.2*z+2*pulse,col);
   else{c.fillStyle=col;c.fillRect(x,y,m*1.6+1,m*1.6+1)}
  }
  c.globalAlpha=alpha;
  if(run){
   for(let i=1;i<=6;i++){
    c.globalAlpha=alpha*(.32-i*.04);
    strand(4+i*2.8,i%2?'#e4cbff':'#b296ff',0,0,Math.max(0,u-i*.047),u);
   }
   c.globalAlpha=alpha;halo(c,focus.x,focus.y,53,'#ffefffb5');
  }
  gate(c,a,size*(.85+ignition*.5+.15*drive),time,id,ignition,false,q);
  gate(c,b,size*(.74+.24*u),time,(id+2)%5,exit?1-t:0,true,q);
  if(drive&&entry){
   const dir=at(.01);c.translate(a.x,a.y);c.rotate(Math.atan2(dir.y-a.y,dir.x-a.x));
   const length=35+drive*104;
   const g=c.createLinearGradient(-length,0,0,0);
   g.addColorStop(0,'#781cff00');g.addColorStop(.74,'#bd81ffcc');g.addColorStop(1,'#fffaff');
   c.fillStyle=g;c.beginPath();c.moveTo(-length,0);c.lineTo(-9,-8*drive);c.lineTo(-9,8*drive);c.fill();
   halo(c,-17,0,24*drive+.01,'#e8e1ff');
  }
  if(exit)for(let i=0;i<3;i++){
   const k=cap(t*1.4-.18*i);
   c.globalAlpha=alpha*(1-k);ring(c,b.x,b.y,size*(1+2.6*k),size*(1+1.8*k),.35,'#d8ceff',2-k)
  }
  c.restore();
 }
 function jump(c,o){
  const {a,b,phase,t}=o,charge=phase==='charge',run=phase==='vanish',p=charge?a:b;
  const d=Math.atan2(b.y-a.y,b.x-a.x),length=Math.hypot(b.x-a.x,b.y-a.y),k=charge?t:run?1:1-t;
  c.save();c.globalAlpha=smooth(k*2);
  if(run){
   c.save();c.translate(a.x,a.y);c.rotate(d);
   const g=c.createLinearGradient(0,0,length,0);
   g.addColorStop(0,'#4498ff26');g.addColorStop(.48,'#a4ffff');g.addColorStop(.6,'white');g.addColorStop(1,'#76cdff44');
   for(let j=0;j<17;j++){
    const offset=(j-8)*Math.sin(t*Math.PI)*1.7;
    c.fillStyle=j===8?'#ffffff':g;c.fillRect(0,offset,length*smooth(t*1.45),j===8?4:.72)
   }
   halo(c,smooth(t)*length,0,70,'#b8ffff');ray(c,smooth(t)*length,0,26,'white');c.restore();
  }
  c.translate(p.x,p.y);c.rotate(d);halo(c,0,0,84*k+.01,'#31c5ffcc');
  for(let i=0;i<4;i++){
   const f=charge?(1-t)*1.5+i*.26:run?1-t+i*.2:t*2+i*.25;
   ring(c,(charge?-1:1)*f*18,0,3+f*9,12+f*27,0,i%2?'#84dfff':'#dfffff',1.5-i*.28);
  }
  for(let i=0;i<110*cap(o.quality||1);i++){
   const [v,z,m]=particles[i],x=(charge?1-t:t)*180*m;
   const y=(v-.5)*(12+124*(1-k));
   c.fillStyle=i%2?'#ffffff':'#8ceaff';c.fillRect(x*(z-.5)*2,y,1+k*12*m,1.3)
  }
  ray(c,0,0,31*k,'#f5ffff');c.restore();
 }
 function dust(c,w,h,angle,t,force,q){
  if(force<.06)return;
  const dx=Math.cos(angle),dy=Math.sin(angle),span=Math.max(w,h)*2;
  c.save();c.globalAlpha=Math.min(.76,force*.68);c.strokeStyle='#badfff';c.lineWidth=.88;c.beginPath();
  for(let i=0;i<155*cap(q);i++){
   const [x,y,v,z]=particles[i],distance=(.16+v*v)*t;
   const left=((x*w-dx*distance)%w+w)%w,top=((y*h-dy*distance)%h+h)%h;
   const l=Math.min(span*.021,force*(.5+v*v*17))*(.35+z);
   c.moveTo(left,top);c.lineTo(left-dx*l,top-dy*l);
  }
  c.stroke();c.restore()
 }
 return {bridge,jump,charge,dust};
})();
