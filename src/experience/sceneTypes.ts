export const originals={
  FluxField:"磁极流线",
  PrismRose:"棱镜花窗",
  MeteorRain:"碎星雨",
  CrystalShell:"晶格星体",
  ArcKnot:"三叶光结",
  GlassRidge:"晶面山脉",
  PrismTide:"棱镜潮汐",
  SolarLens:"日轮",
  VeilArc:"极帘",
  OrbitDrift:"星流轨道",
  WarpBloom:"星际跃迁",
  StarWeave:"星座织网",
}
export type Original = keyof typeof originals
export const originalNames=Object.keys(originals) as Original[]
export function isOriginal(key:string):key is Original {return Object.prototype.hasOwnProperty.call(originals,key)}
export function randomStream(seed:number){
 let value=seed>>>0
 return ()=>{value=(Math.imul(value,1664525)+1013904223)>>>0;return value/4294967296}
}
export const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n))
export function pixelRatio(w:number,h:number,dpr:number,thumbnail:boolean,balanced:boolean) {
 if(thumbnail)return 1
 const cap=balanced?1150000:3400000
 return Math.min(Math.max(1,dpr),Math.max(.5,Math.sqrt(cap/Math.max(1,w*h))))
}
export type SceneTick = {
 ctx:CanvasRenderingContext2D; width:number;height:number;ratio:number
 colors:string[];dark:boolean;time:number;touchX:number;touchY:number;pulse:number
 detail:number;thumbnail:boolean;direction:number;contrast:number;depth:string;turn:string
}
export type Paint=(frame:SceneTick)=>void
