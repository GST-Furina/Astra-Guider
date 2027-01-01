// Only surfaces in the local texture library are illustrated. Missing surfaces
// and distant objects keep their catalogue colour.
const surfaces=new Map(["sun","earth_daymap","moon","jupiter","europa","saturn","neptune",
  "uranus","mars","mercury","venus_atmosphere"].map(name=>[name.split("_")[0],name]));
const ns="http://www.w3.org/2000/svg";
export function systemDetail(defs:SVGDefsElement){
  const shadow=document.createElementNS(ns,"radialGradient");
  shadow.id="sys-limb";shadow.setAttribute("cx","32%");shadow.setAttribute("cy","27%");shadow.setAttribute("r","74%");
  for(const [offset,color] of [["0","#e2f7ff3d"],[".44","#09274900"],[".82","#040b245c"],["1","#010717d6"]]){
    const s=document.createElementNS(ns,"stop");s.setAttribute("offset",offset);s.setAttribute("stop-color",color);shadow.append(s);
  }
  defs.append(shadow);
  return (id:string,disc:SVGCircleElement,r:number)=>{
    const texture=surfaces.get(id);
    if(!texture||r<4)return [];
    const name="sys-face-"+id;
    if(!defs.querySelector("#"+name)){
      const pattern=document.createElementNS(ns,"pattern");
      pattern.id=name;pattern.setAttribute("viewBox","0 0 100 100");
      pattern.setAttribute("width","1");pattern.setAttribute("height","1");
      const art=document.createElementNS(ns,"image");
      art.setAttribute("href","/navigation/textures/"+texture+".jpg");art.setAttribute("width","100");art.setAttribute("height","100");
      art.setAttribute("preserveAspectRatio","xMidYMid slice");
      pattern.append(art);defs.append(pattern);
    }
    const face=document.createElementNS(ns,"circle");
    face.setAttribute("class","sys-texture");
    for(const attr of ["cx","cy","r"])face.setAttribute(attr,disc.getAttribute(attr)!);
    face.setAttribute("fill","url(#"+name+")");
    face.setAttribute("opacity",String(Math.min(id==="sun"?.73:1,(r-4)/6)));
    if(id==="sun")return [face];
    const shade=face.cloneNode() as SVGCircleElement;
    shade.setAttribute("fill","url(#sys-limb)");
    return [face,shade];
  };
}

export interface Handoff {x:number;y:number;angle:number}
export function arrivalBridge(from:Handoff,to:Handoff,groups:SVGElement[],ship:SVGGElement,origin:{x:number;y:number},duration:number){
  const delta=(to.angle-from.angle)*Math.PI/180;
  const start=to.angle-Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI;
  const options={duration,easing:"cubic-bezier(.25,.68,.23,1)"};
  const x=from.x-origin.x,y=from.y-origin.y;
  const effects=groups.map((g,i)=>{
    g.style.transformOrigin=origin.x+"px "+origin.y+"px";
    return g.animate([{translate:x+"px "+y+"px",scale:.19,opacity:0},
      {opacity:i===0?.9:.04,offset:.27},{translate:"0px 0px",scale:1,opacity:1}],options);
  });
  effects.push(ship.animate([
    {transform:"translate("+from.x+"px,"+from.y+"px) rotate("+start+"deg)"},
    {transform:"translate("+to.x+"px,"+to.y+"px) rotate("+to.angle+"deg)"}],options));
  return ()=>effects.forEach(anim=>anim.cancel());
}
