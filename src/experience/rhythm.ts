export const paces = {
  quick: { duration: 210, gap: 18, rise: 10, exit: 35 },
  glide: { duration: 390, gap: 38, rise: 32, exit: 60 },
  float: { duration: 660, gap: 56, rise: 60, exit: 75 },
  still: { duration: 0, gap: 0, rise: 0, exit: 0 },
}
export type Pace = keyof typeof paces
export type Touch = "ring"|"prism"|"none"
export const motionDefaults = {pace:"glide" as Pace, touch:"ring" as Touch, cascade:true}
export function readMotionSettings(raw:string|null) {
  try {
    const value = JSON.parse(raw||"{}")
    const pace:Pace = ["quick","glide","float","still"].includes(value.pace) ? value.pace : "glide"
    const touch:Touch = ["ring","prism","none"].includes(value.touch) ? value.touch : "ring"
    return {pace, touch, cascade:value.cascade!==false}
  } catch { return motionDefaults }
}
export function frameOptions(pace:Pace, reduced:boolean, cascade:boolean) {
  const values=paces[reduced?"still":pace]
  return {...values,gap:cascade?values.gap:0}
}
