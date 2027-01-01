export const modules=["bar","dock","island","flight","edge","panels","buttons","search"] as const;
export const lightDefaults={
  reflection:true,lightColor:"#78d1ff",lightRadius:100,lightStrength:60,lightSoftness:65,
};
export const lightRanges={lightRadius:[36,160],lightStrength:[0,100],lightSoftness:[0,100]} as const;
export const glassDefaults={
  level:2,bar:true,dock:true,island:true,flight:true,edge:true,panels:true,buttons:true,search:true,
  refraction:true,environment:true,spring:true,opacity:61,glow:76,radius:42,bounce:90,...lightDefaults,
};
export type Glass=typeof glassDefaults;
export function glassOptions(raw:unknown):Glass{
  const result={...glassDefaults};
  if(!raw||typeof raw!=="object")return result;
  const data=raw as Record<string,unknown>;
  for(const k of [...modules,"refraction","reflection","environment","spring"] as const)
    if(typeof data[k]==="boolean")result[k]=data[k];
  if(typeof data.lightColor==="string"&&/^#[0-9a-f]{6}$/i.test(data.lightColor))result.lightColor=data.lightColor.toLowerCase();
  for(const k of Object.keys(lightRanges) as (keyof typeof lightRanges)[]){
    const v=data[k],[min,max]=lightRanges[k];
    if(typeof v==="number"&&Number.isFinite(v))result[k]=Math.round(Math.min(max,Math.max(min,v)));
  }
  for(const [k,min,max] of [["level",0,2],["opacity",35,95],["glow",0,100],["radius",12,80],["bounce",0,130]] as const){
    const n=data[k];
    if(typeof n==="number"&&Number.isFinite(n))result[k]=Math.round(Math.min(max,Math.max(min,n)));
  }
  return result;
}

// Convert viewport coordinates to the unscaled border box. A scrolled panel's
// background stays in its viewport, so scrollTop must not be added here.
export function lightPosition(x:number,y:number,box:{left:number;top:number;width:number;height:number},w:number,h:number){
  return [Math.round((x-box.left)*(w||box.width)/Math.max(1,box.width)),
          Math.round((y-box.top)*(h||box.height)/Math.max(1,box.height))];
}

// Encodes the inward normal in R/G. Only the rounded rim bends the backdrop.
export function lensPixels(w:number,h:number,radius:number){
  const pixels=new Uint8ClampedArray(w*h*4);
  const r=Math.min(w/2,h/2,Math.max(1,radius)),edge=Math.min(12,r*.6);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=x+.5-w/2,b=y+.5-h/2,i=(y*w+x)*4;
    const dx=Math.max(0,Math.abs(a)-w/2+r),dy=Math.max(0,Math.abs(b)-h/2+r);
    const length=Math.hypot(dx,dy);
    const t=Math.max(0,Math.min(1,1-(r-length)/edge));
    const factor=127*(1-Math.sqrt(1-t*t))/(length||1);
    pixels[i]=128-Math.sign(a)*dx*factor;
    pixels[i+1]=128-Math.sign(b)*dy*factor;
    pixels[i+3]=255;
  }
  return pixels;
}
