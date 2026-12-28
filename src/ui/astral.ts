const symbols = new Set(["rank","saved","locate","route","ships","fleet","orders","settings","wallet","plans","market","hangar","map","port","ops","explore","me"]);
export function actionArt(id:string,fallback:string){
  if (id === "lang") return "/atlas/Translate.svg";
  return symbols.has(id)?"/atlas/astral-"+id+".svg":"/atlas/ui-"+fallback+".svg";
}
