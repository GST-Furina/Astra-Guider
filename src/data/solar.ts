import records from "./solar-moons.json" with { type: "json" };

// Mean radii in km, JPL Planetary Physical Parameters. The chart compresses sizes separately.
export const planetRadii: Readonly<Record<string, number>> = {
  sun: 695700, mercury: 2439.4, venus: 6051.8, earth: 6371, mars: 3389.5,
  jupiter: 69911, saturn: 58232, uranus: 25362, neptune: 24622,
};
const prefixes: Record<string,string> = {mars:"火卫",jupiter:"木卫",saturn:"土卫",uranus:"天卫",neptune:"海卫"};
function numeral(n:number) {
  const digits = "零一二三四五六七八九";
  return n<10 ? digits[n] : (n>=20 ? digits[Math.floor(n/10)] : "")+"十"+(n%10 ? digits[n%10] : "");
}
// Ordinal numbers are IAU designations, not position in the sorted distance list.
// Negative days denote retrograde orbits. Nereid's radius is a midpoint estimate.
export const satellites = records.map(row=>({
  ...row, id: row.name.toLowerCase(), nameZh: row.planet==="earth" ? "月球" : prefixes[row.planet]+numeral(row.no),
}));
export const moonById=new Map(satellites.map(b=>[b.id,b]));
export const moonsOf=(planet:string)=>satellites.filter(b=>b.planet===planet).sort((a,b)=>a.axisKm-b.axisKm);
export const radiusKm=(id:string)=>planetRadii[id]??moonById.get(id)?.radiusKm;
export const moonSource="https://en.wikipedia.org/wiki/List_of_natural_satellites";
export const planetSource="https://ssd.jpl.nasa.gov/planets/phys_par.html";
