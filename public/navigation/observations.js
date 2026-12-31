'use strict';
// Distances here are orbital parameters, independent of the compressed map.
// Longitudes at the reference epoch are arbitrary. Never pass them to navigation.
const observations=(()=>{
 const day=86400000,epoch=Date.UTC(2000,0,1,12);
 const stations={
  'home':'木星轨道 · 公共星舰母港',
  'station-tianshu':'地球与木星之间的中转节点',
  'supply-yuanxing':'小行星带外缘的补给节点',
  'mothership-ark':'木星轨道外的民用母舰',
  'supply-barnard':'巴纳德星系外侧补给节点',
  'station-sirius':'天狼星方向的星际中转节点',
  'supply-procyon':'南河三方向的补给节点',
  'station-taucet':'天仓五方向的星际中转节点',
  'supply-altair':'牛郎星方向的补给节点'
 };
 const objects=[
  ...[['haumea','妊神星',43,285,1740,578,.82],['makemake','鸟神星',45.8,305,1430,605,-1.65],
   ['eris','阋神星',68,557,2400,650,2.18]].map(([id,nameZh,orbitAu,years,diameter,ring,longitude])=>({
    id,nameZh,nameEn:id[0].toUpperCase()+id.slice(1),orbitAu,period:years*365.25,diameter,
    category:'矮行星',ring,longitude,radiusKm:diameter/2,source:'https://science.nasa.gov/dwarf-planets/'+id+'/'})),
  {id:'iss',nameZh:'国际空间站',nameEn:'International Space Station',category:'近地轨道 · 观测目标',
    source:'https://www.nasa.gov/international-space-station/space-station-facts-and-figures/',
    altitude:400,ring:8,longitude:.62},
  {id:'webb',nameZh:'韦布空间望远镜',nameEn:'James Webb Space Telescope',category:'日地 L2 附近 · 观测目标',
    source:'https://science.nasa.gov/mission/webb/orbit/',offset:1500000,ring:0,longitude:0}
 ];
 function fields(b,rows){
  const d=b.facts;
  if(b.diameter)rows.unshift([b.id==='makemake'?'直径约':'赤道直径约',b.diameter.toLocaleString('en-US')+' km']);
  if(b.period)rows.push(['公转周期约',b.period>3652?Math.round(b.period/365.25)+' 年':b.period+' 天']);
  if(b.id==='iss')rows.push(['平均高度约','400 km'],['绕地周期约','90 分钟']);
  if(b.id==='webb')rows.push(['绕 L2 周期约','6 个月']);
  if(b.fictional)rows.push(['用途',stations[b.id]||'模拟航行目标']);
  if(d?.rotation){
   rows.push(['公转周期约',b.periodDays.toLocaleString('en-US',{maximumFractionDigits:3})+' 天'],
     ['恒星自转周期',Math.abs(d.rotation)+' 天'+(d.rotation<0?' · 逆行':'')]);
  }
  if(d?.archive){
   rows.push([d.minimum?'最小质量约':'质量约',Number(d.massEarth.toPrecision(4))+' 地球质量'],
    ['估算半径',d.radiusEstimate+' 地球半径']);
   if(d.eccentricity>0)rows.push(['轨道偏心率',String(d.eccentricity)]);
  }
  const source=$('object-source');
  source.open=false;
  const urls=[b.source];
  if(b.planet)urls.push('https://en.wikipedia.org/wiki/List_of_natural_satellites');
  if(d?.rotation)urls.push('https://ssd.jpl.nasa.gov/planets/phys_par.html');
  if(b.altitude)urls.push('https://www.nasa.gov/missions/station/iss-research/why-do-research-on-the-international-space-station/');
  const references=urls.filter(Boolean);
  source.hidden=!references.length||b.fictional;
  source.querySelector('p').textContent=(d?.archive?'NASA Exoplanet Archive · '+d.archive+'\n质量与半径取自综合参数表。半径可能由模型推算。\n':'')+references.join('\n');
 }
 function nearby(data,bodies){
  const panel=$('date-panel'),button=$('epoch-picker'),input=$('custom-date');
  $('toolbar').hidden=true;
  $('ghosts').parentElement.hidden=true;
  panel.querySelector('strong').textContent='轨道推演';
  $('orbit-note').textContent='使用目录周期做共面圆轨道演示。初始相位和站点位置为示意，距离仅供比较。';
  $('spread').checked=true;
  const sourceList=$('sources');
  for(const url of new Set(bodies.filter(b=>!b.fictional).map(b=>b.source))){
   const p=document.createElement('p');p.textContent=url;sourceList.append(p);
  }
  if(!sourceList.children.length)sourceList.textContent='本星系目前只收录虚构设施。';
  let active='now',utc=Date.now();
  const stamp=ms=>new Date(ms).toISOString().slice(0,10);
  input.value=stamp(utc);
  const distance=$('orbit-distance');
  for(const box of distance.querySelectorAll('select')){
   for(const b of [sun,...bodies])box.add(new Option(b.nameZh,b.id));
   box.onchange=measure;
  }
  $('orbit-b').value=bodies[0].id;
  distance.hidden=false;
  function measure(){
   const a=solarBodies.get($('orbit-a').value),b=solarBodies.get($('orbit-b').value);
   const au=Math.hypot(a.physical[0]-b.physical[0],a.physical[1]-b.physical[1]);
   distance.querySelector('output').textContent=au.toFixed(5)+' AU · '+Math.round(au*AU).toLocaleString('en-US')+' km';
  }
  function refresh(){
   const custom=Date.parse(input.value+'T00:00:00Z');
   if(active==='custom'&&(!Number.isFinite(custom)||!input.validity.valid))return;
   utc=active==='sim'?data.simTimeMs:active==='custom'?custom:Date.now();
   input.disabled=active!=='custom';
   const spread=$('spread').checked;
   button.querySelector('span').textContent='轨道推演 · '+stamp(utc);
   for(const b of panel.querySelectorAll('[data-date]'))b.setAttribute('aria-pressed',String(b.dataset.date===active));
   $('epoch-status').textContent=stamp(utc)+' UTC · '+(spread?'均匀展开，仅更新测距':'按周期推演位置');
   sun.physical=[0,0];
   for(const b of bodies){
    const angle=b.phase-TAU*((utc-epoch)/day/(b.periodDays||365.25*b.orbitAu**1.5)%1);
    b.physical=[b.orbitAu*Math.cos(angle),b.orbitAu*Math.sin(angle)];
    b.x=b.r*Math.cos(spread?b.phase:angle);b.y=b.r*Math.sin(spread?b.phase:angle);
   }
   if(chosen!==sun){flight=null;chart.x=chosen.x;chart.y=chosen.y}
   measure();requestPaint();
  }
  for(const b of panel.querySelectorAll('[data-date]'))b.onclick=()=>{active=b.dataset.date;refresh()};
  input.onchange=refresh;$('spread').onchange=refresh;
  button.onclick=()=>{panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden))};
  refresh();
 }
 return {fields,nearby,objects};
})();
