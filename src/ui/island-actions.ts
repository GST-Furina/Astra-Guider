// Reading the island never dismisses the workspace behind it. Only a command
// that needs another workspace goes through this boundary.
export function navigateFromIsland(run: () => void) {
  if (!document.querySelector("dialog[open]")) {
    if (document.body.matches(".locked,.route-sky")) document.dispatchEvent(new Event("astra:unlock"));
    run();
    return;
  }
  document.dispatchEvent(new CustomEvent("astra:island-leave", { detail: run }));
}

export type FlightStrip = {
  notice?:{title:string;action?:()=>void};
  key:string; title:string; speed:string; eta:string; progress:number; paused:boolean;
  locate:()=>void; toggle?:(paused:boolean)=>void;
};
export const sources=new Map<string,()=>FlightStrip|undefined>();
export function flightSource(name:string, read:()=>FlightStrip|undefined) {
  sources.set(name,read);
}
