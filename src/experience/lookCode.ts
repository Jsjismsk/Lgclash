import { parseLook,type Look } from "./lookbook.ts"
import { initialVisual,schema,type VisualSettings } from "./preferences.ts"

export const limit=1400
export function encodeLook(look:Look){
 const valid=parseLook(look)
 if(!valid)return ""
 const choices=Object.entries(valid.visual).filter(([k,v])=>initialVisual[k as keyof VisualSettings]!==v)
 const visual=choices.map(([k,v])=>k+"="+v)
 return ["Lg1",valid.background,valid.colors.map(c=>c.slice(1)).join("-"),...visual].join("~")
}

export function decodeLook(raw:string){
 if(raw.length>limit)return null
 const [version,background,palette,...pairs]=raw.trim().split("~")
 if(version!=="Lg1"||!background||!palette)return null
 const visual:Record<string,string>={}
 for(const pair of pairs){
  const [k,v,extra]=pair.split("=")
  if(!v||extra!==undefined||Object.prototype.hasOwnProperty.call(visual,k)||!Object.prototype.hasOwnProperty.call(schema,k))return null
  const options:readonly string[]=schema[k as keyof VisualSettings]
  if(!options.includes(v))return null
  visual[k]=v
 }
 return parseLook({background,colors:palette.split("-").map(c=>"#"+c),visual})
}
