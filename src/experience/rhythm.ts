export const paces = {
  quick: { duration: 210, gap: 18, rise: 10, exit: 35 },
  glide: { duration: 390, gap: 38, rise: 32, exit: 60 },
  float: { duration: 660, gap: 56, rise: 60, exit: 75 },
  still: { duration: 0, gap: 0, rise: 0, exit: 0 },
}
export type Pace = keyof typeof paces
export type Touch = "ring"|"prism"|"stars"|"arc"|"none"
export const raysFor=(style:Touch)=>style==="prism"?7:style==="arc"?3:style==="stars"?10:0
export const motionDefaults = {pace:"glide" as Pace, touch:"ring" as Touch, cascade:true,
  radius:"normal" as "small"|"normal"|"large", origin:"tap" as "tap"|"control",
  hue:"palette" as "palette"|"single"|"split", keyboard:false}
export function readMotionSettings(raw:string|null) {
  try {
    const value = JSON.parse(raw||"{}")
    const pace:Pace = ["quick","glide","float","still"].includes(value.pace) ? value.pace : "glide"
    const touch:Touch = ["ring","prism","arc","stars","none"].includes(value.touch) ? value.touch : "ring"
    const radius:typeof motionDefaults.radius=["small","large"].includes(value.radius)?value.radius:"normal"
    const origin:typeof motionDefaults.origin=value.origin==="control"?"control":"tap"
    const hue:typeof motionDefaults.hue=["single","split"].includes(value.hue)?value.hue:"palette"
    return {pace,touch,cascade:value.cascade!==false,radius,origin,hue,keyboard:value.keyboard===true}
  } catch { return motionDefaults }
}
export function frameOptions(pace:Pace, reduced:boolean, cascade:boolean, constrained=false) {
  const values=paces[reduced?"still":pace]
  if(constrained&&values.duration>0){
    return {...values,duration:180,gap:0,rise:0}
  }
  return {...values,gap:cascade?values.gap:0}
}
