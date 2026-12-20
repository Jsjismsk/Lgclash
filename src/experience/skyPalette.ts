// A monochrome theme should never pick up a stock blue or orange accent.
// Preserve the input hue and use nearby tints and shades for depth.
export function scenePalette(stops:string[],dark:boolean){
  if(stops.length!==1)return stops
  const base=stops[0]
  const mix=(tone:number,factor:number)=>"#"+[1,3,5].map(i=>{
    const c=parseInt(base.slice(i,i+2),16)
    return Math.round(c+(tone-c)*factor).toString(16).padStart(2,"0")
  }).join("")
  return [base,mix(dark?255:0,.32),mix(dark?255:0,.55),mix(dark?0:255,.21)]
}
