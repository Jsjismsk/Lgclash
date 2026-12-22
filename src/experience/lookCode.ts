import { roleKeys, type RoleColors } from "../theme/palette.ts"
import { parseLook,type Look } from "./lookbook.ts"
import { initialVisual,schema,type VisualSettings } from "./preferences.ts"

// Old values are validated but never applied or written into new codes.
const retiredOptions:Record<string,readonly string[]>={
  numerals:["mono","system","serif","match"],
  weight:["normal","strong","heavy"],
  readingScale:["100","110","120","135"],
  depth:["normal","close","far"],
  turn:["right","left"],
  lightAxis:["forward","vertical","diagonal","reverse"],
  lightContrast:["standard","soft","high"],
  sceneSpeed:["normal","slow","fast"],
  sceneDetail:["normal","light","rich"],
  sceneTouch:["yes","no"],
  sceneAim:["tap","follow"],
  zeros:["normal","slash"],
}
export const limit=1400
export function encodeLook(look:Look){
 const valid=parseLook(look)
 if(!valid)return ""
 const choices=Object.entries(valid.visual).filter(([k,v])=>initialVisual[k as keyof VisualSettings]!==v)
 const visual=choices.map(([k,v])=>k+"="+v)
 const roles=valid.roles
 if(roles)visual.push("roles="+roleKeys.map(key=>roles[key].slice(1)).join("-"))
 return ["Lg1",valid.background,valid.colors.map(c=>c.slice(1)).join("-"),...visual].join("~")
}

export function decodeLook(raw:string){
 if(raw.length>limit)return null
 const [version,background,palette,...pairs]=raw.trim().split("~")
 if(version!=="Lg1"||!background||!palette)return null
 const visual:Record<string,string>={}
 let roles:RoleColors|undefined
 for(const pair of pairs){
  const [k,v,extra]=pair.split("=")
  if(!v||extra!==undefined||Object.prototype.hasOwnProperty.call(visual,k))return null
  if(k==="roles"){
    const values=v.split("-")
    if(roles||values.length!==roleKeys.length||values.some(hex=>!/^[a-f0-9]{6}$/i.test(hex)))return null
    roles=Object.fromEntries(roleKeys.map((name,i)=>[name,"#"+values[i]])) as RoleColors
    continue
  }
  const options:readonly string[]=Object.prototype.hasOwnProperty.call(schema,k)?schema[k as keyof VisualSettings]:
   Object.prototype.hasOwnProperty.call(retiredOptions,k)?retiredOptions[k]:[]
  if(!options.includes(v))return null
  visual[k]=v
 }
 return parseLook({background,roles,colors:palette.split("-").map(c=>"#"+c),visual})
}
