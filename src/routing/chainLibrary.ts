export type SavedPath={name:string;hops:string[]}
export const maxPaths=8
const validNames=(items:unknown):items is string[]=>Array.isArray(items)&&items.length>=2&&items.length<=8&&
  items.every(n=>typeof n==="string"&&n.trim()&&n.length<=512)&&new Set(items).size===items.length

export function pathsFrom(value:string|null){
  const entries:SavedPath[]=[]
  if(!value||value.length>240000)return entries
  try{
    const list=JSON.parse(value)
    if(Array.isArray(list))for(const item of list){
      if(!validNames(item?.hops)||typeof item.name!=="string")continue
      const name=item.name.trim()
      if(!name||name.length>40||entries.some(p=>p.name===name))continue
      entries.push({name,hops:item.hops})
      if(entries.length>=maxPaths)break
    }
  }catch{/* A malformed library must never prevent editing the active profile. */}
  return entries
}

export function inspectPath(hops:readonly string[],nodes:readonly string[]){
  const available=new Set(nodes)
  const missing=hops.filter(name=>!available.has(name))
  return {missing,ready:!missing.length&&validNames(hops)}
}

const prefix="lg.local.paths."
export const pathKey=(id:string)=>prefix+id
export function removeStalePaths(ids:readonly string[]){
  const current=new Set(ids.map(pathKey))
  try{
    for(const key of Object.keys(localStorage))if(key.startsWith(prefix)&&!current.has(key))localStorage.removeItem(key)
  }catch{/* Storage may be restricted. */}
}
