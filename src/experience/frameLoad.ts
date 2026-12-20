export type LoadBand = "normal"|"light"|"still"
// Two bad windows are required before a fallback. A single layout spike
// or format-selection animation must not turn off a user's wallpaper.
export function loadBand(intervals: readonly number[]):LoadBand {
  const valid=intervals.filter(ms=>Number.isFinite(ms)&&ms>0&&ms<500)
  if(valid.length<10)return "normal"
  if(valid.filter(ms=>ms>=40).length>=valid.length*.75)return "still"
  if(valid.filter(ms=>ms>=24).length>=valid.length*.75)return "light"
  return "normal"
}
