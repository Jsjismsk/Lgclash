// Only registered, enumerated preferences cross the backup boundary.
// A restore cannot introduce arbitrary storage keys, markup or CSS.
export const schema={
  numerals:["mono","system","serif","match"],
  weight:["normal","strong","heavy"],
  leading:["normal","loose","dense"],
  readingScale:["100","110","120","135"],
  wrap:["yes","no"],
  glyph:["duo","wire","lens"],
  stroke:["regular","fine","bold"],
  navMotion:["lift","tilt","off"],
  emphasis:["plain","line","light"],
  density:["normal","compact","roomy"],
  depth:["normal","close","far"],
  turn:["right","left"],
  lightAxis:["forward","vertical","diagonal","reverse"],
  lightContrast:["standard","soft","high"],
  sceneSpeed:["normal","slow","fast"],
  sceneDetail:["normal","light","rich"],
  sceneTouch:["yes","no"],
  sceneAim:["tap","follow"],
  zeros:["normal","slash"],
} as const
export type VisualSettings={ [K in keyof typeof schema]:typeof schema[K][number] }
export const appearanceKey="lg.visual.preferences"
export function decodeVisual(value:unknown):VisualSettings{
  const record=value && typeof value==="object"?value as Record<string,unknown>:{}
  return Object.fromEntries(Object.entries(schema).map(([name,options])=>{
    const raw=record[name]
    return [name,options.some(v=>v===raw)?raw:options[0]]
  })) as VisualSettings
}
export function readVisual(raw:string|null){
  try{return decodeVisual(JSON.parse(raw||"{}"))}catch{return decodeVisual(null)}
}
export const initialVisual=decodeVisual(null)
