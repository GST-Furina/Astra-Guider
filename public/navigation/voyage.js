'use strict';
// Used by both charts. The caller supplies normalized transit progress. No wall clock.
const AstraVoyage=(()=>{
 const tau=2*Math.PI;
 const stars={
  sun:[1.1,1.0,'#ffe291'],alfcent:[.98,.94,'#ffe3b6'],sirius:[1.24,1,'#a7d5ff'],
  procyon:[1.03,.96,'#ffeacf'],altair:[1.07,.95,'#b5e2ff'],
  epseri:[.9,.87,'#ffc284'],taucet:[.85,.88,'#ffe5af'],epsind:[.78,.86,'#ffbc79'],
  '61cyg':[.85,.89,'#ffc98e'],omi02eri:[.86,.91,'#ffcf9f'],
  proxima:[.76,.85,'#ff916d'],luytens:[.7,.79,'#ff987b'],barnard:[.71,.78,'#ff8667']
 };
 // Display weights, not measurements. Other nearby red dwarfs vary slightly in intensity.
 function star(id){
  if(Object.hasOwn(stars,id))return stars[id];
  let h=0;
  for(const ch of id)h=(Math.imul(h,31)+ch.charCodeAt(0))>>>0;
  return [.58+(h%17)*.01,.72+(h%21)*.01,['#ffac88','#ff997e','#ffbd9c'][h%3]];
 }
 function glow(ctx,x,y,r,color){
  const grad=ctx.createRadialGradient(x,y,0,x,y,r);
  grad.addColorStop(0,color);grad.addColorStop(1,color.slice(0,7)+'00');
  ctx.fillStyle=grad;ctx.fillRect(x-r,y-r,2*r,2*r);
 }
 function portal(ctx,image,x,y,r,t){
  if(r<.01)return;
  const opacity=ctx.globalAlpha;
  ctx.save();ctx.translate(x,y);ctx.rotate(-.25);
  glow(ctx,0,0,r*2.35,'#916bffae');
  const g=ctx.createLinearGradient(-r,0,r,0);
  g.addColorStop(0,'#81baff');g.addColorStop(.5,'#fff3ff');g.addColorStop(1,'#fe9865');
  ctx.strokeStyle=g;
  for(let k=0;k<17;k++){
   ctx.globalAlpha=opacity*(.14+.035*k);ctx.lineWidth=Math.max(.6,r*(.007+.004*(k%3)));
   ctx.beginPath();ctx.ellipse(0,0,r*(1.85-k*.045),r*(.20+k*.011),0,0,tau);ctx.stroke();
  }
  ctx.globalAlpha=opacity;ctx.fillStyle='#02030a';
  ctx.beginPath();ctx.arc(0,0,r*.78,0,tau);ctx.fill();
  ctx.shadowColor='#ffc593';ctx.shadowBlur=r*.18;
  ctx.lineWidth=r*.045;ctx.beginPath();ctx.arc(0,0,r*.79,0,tau);ctx.stroke();
  ctx.shadowBlur=0;
  for(let i=0;i<7;i++){
   ctx.globalAlpha=opacity*(.18+i*.09);ctx.beginPath();ctx.lineWidth=r*.018;
   ctx.ellipse(0,0,r*(1.74-i*.12),r*(.08+i*.017),0,0,Math.PI);ctx.stroke();
  }
  if(image?.naturalWidth){
   ctx.globalAlpha=opacity*.7;ctx.rotate(t*.3);
   ctx.drawImage(image,-r*.67,-r*.67,r*1.34,r*1.34);
  }
  ctx.restore();
 }
 // Stable per-particle attributes keep the field still when playback pauses.
 function passage(ctx,image,w,h,x,y,r,v,worm,quality,opacity){
  if(opacity<=0||r<.1)return;
  ctx.save();ctx.globalAlpha=opacity;
  ctx.fillStyle=worm?'#070412ee':'#041321df';ctx.fillRect(0,0,w,h);
  glow(ctx,x,y,r*3.8,worm?'#6942b8ac':'#147eaec7');
  let seed=216;
  const rnd=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  ctx.translate(x,y);
  const span=Math.max(w,h)*.78;
  for(let j=0;j<320*quality;j++){
   const a=tau*rnd(),l=(rnd()+v*(1.3+rnd()))%1,d=r*(worm?.56:.04)+l*l*span;
   const b=a+(worm?.032:0),f=d*(worm?1.19:1.55);
   ctx.beginPath();ctx.moveTo(Math.cos(a)*d,Math.sin(a)*d);
   ctx.lineTo(Math.cos(b)*f,Math.sin(b)*f);
   ctx.strokeStyle=worm?(j%8?'#bfc3ff99':'#ffdfb88c'):(j%4?'#8ff4ffad':'#f6ffffdc');
   ctx.lineWidth=.32+1.5*l;ctx.stroke();
  }
  if(worm){
   const size=r*(.84+.48*Math.sin(v*Math.PI));
   for(let j=0;j<36*quality;j++){
    const a=j*2.39996+v*(tau+.8),base=size*(.87+rnd()*.34);
    ctx.beginPath();ctx.arc(0,0,base,a,a+.12+rnd()*.85);
    ctx.strokeStyle=j%3?'#d5baff9e':'#9874ffbe';ctx.lineWidth=.6+rnd()*1.5;ctx.stroke();
   }
   portal(ctx,image,0,0,size,v*11);
  }else{
   ctx.rotate(v*.7);
   for(let i=0;i<12;i++){
    const d=(v*2.2+i/12)%1, radius=r*(.08+d*d*2.4);
    ctx.globalAlpha=opacity*Math.sin(Math.PI*d);
    ctx.strokeStyle=i%2?'#4499df':'#89f4ff';ctx.lineWidth=1.25;
    ctx.beginPath();ctx.arc(0,0,radius,0,tau);ctx.stroke();
    ctx.beginPath();
    for(let j=0;j<8;j++){
     const a=j*tau/8,bx=Math.cos(a)*radius,by=Math.sin(a)*radius;
     ctx.moveTo(bx,by);ctx.lineTo(bx*1.25,by*1.25);
    }
    ctx.strokeStyle='#ccdeff8c';ctx.stroke();
   }
   ctx.globalAlpha=opacity;glow(ctx,0,0,r*.46,'#c6ffffef');
  }
  ctx.restore();
 }
 return {passage,portal,star};
})();
if(typeof module!=='undefined')module.exports=AstraVoyage;
