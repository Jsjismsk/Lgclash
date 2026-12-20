export type HaloKind = "track"|"rays"|"twin"|"none"
export type HaloSettings={kind:HaloKind; responsive:boolean; speed:"calm"|"normal"|"fast"; orbit:boolean}
export const defaults:HaloSettings={kind:"track",responsive:true,speed:"normal",orbit:true}
export function haloSettings(raw:string|null):HaloSettings {
  try{
    const obj=JSON.parse(raw||"{}")
    return {
      kind:["track","rays","twin","none"].includes(obj.kind)?obj.kind:"track",
      speed:["calm","normal","fast"].includes(obj.speed)?obj.speed:"normal",
      responsive:obj.responsive!==false,orbit:obj.orbit!==false,
    }
  }catch{return defaults}
}
export function strength(rate:number){
  return !Number.isFinite(rate)||rate<=0?0:Math.min(1,Math.log1p(rate/1024)/10)
}
export function orbitPeriod(prefs:HaloSettings,busy:boolean,live:boolean) {
  return (busy?2.5:live?10:26)*({calm:1.8,normal:1,fast:.56})[prefs.speed]
}
