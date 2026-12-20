export type SlideMode="auto"|"glass"|"light"
export const modeKey="lg.slide.mode"
export function slideMode(source:unknown):SlideMode{
  return source==="glass"||source==="light"?source:"auto"
}
export function useLightTrack(mode:SlideMode,renderer:string){
  return mode==="light"||(mode==="auto"&&renderer==="static")
}
export function crossedTrack(start:number,end:number,travel:number){
  return Number.isFinite(travel)&&travel>0&&end-start>=travel*.9
}
