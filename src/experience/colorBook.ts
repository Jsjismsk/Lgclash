import {isHex} from "../theme/palette.ts"

export const library=[
 ["北海","North Sea","116866 24bfc0 67e5ed ddf4cd 4ca5a6 36555d 11263c"],
 ["朱砂","Vermilion","b83e33 d95544 f68764 ffe5bc 79cfc4 264b5b 173343"],
 ["琥珀","Amber","a96104 de8b19 ffd069 fff1c8 cd7857 65284c 360e29"],
 ["电光","Electric","114fe5 4089ff 00dce2 aaffc6 fdc056 ee5b34 181d3e"],
 ["林雾","Rainforest","187555 4cbf6b 9def8e dff7c9 f2d59e 448d84 0b3738"],
 ["晚樱","Cherry dusk","ac3363 ff74ac ffa091 ffdeda 8ab99b 465756 1b343c"],
 ["铂金","Platinum","49556d 7b879a b6c6d2 f5f6fa 95bcca 405365 233040"],
 ["日冕","Solar","b53812 ff8145 f3bc4e ffe8a3 94d3ff 318ed9 092844"],
 ["幻绿","Lime","42800a b3f233 f3feb6 e7ffcb 26cd8a 125454 082e24"],
 ["霓虹","Neon","d0197b ff4593 ff7858 fffbc7 42f9cc 09bda5 184b40"],
 ["松石","Jade","088370 22d1ad 97fdeb ffd59c f7876a bd3b36 501f33"],
 ["暗房","Darkroom","68234a b84d63 fa885e ffdaa1 93ae97 51565b 191b29"]
].map(([zh,en,stops])=>({zh,en,colors:stops.split(" ").map(hex=>"#"+hex)}))

export function parseSwatches(text:string) {
  if(text.length>128)return null
  const hex=text.trim().split(/[\s,，;；]+/).map(s=>s.replace(/^#?/,"#").toLowerCase())
  return hex.length<=7 && hex.every(isHex)?hex:null
}
export function rotateColors(colors:string[]){
  return [...colors.slice(1),...colors.slice(0,1)]
}
export function colorShelves(raw:string|null):string[][]{
  try{
    const request=JSON.parse(raw||"[]")
    if(!Array.isArray(request))return []
    return request.filter(a=>Array.isArray(a)&&a.length>0&&a.length<=7&&a.every(isHex)).slice(0,8)
  }catch{return []}
}
