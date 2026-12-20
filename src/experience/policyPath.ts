export type RouteEntry={kind:string;active?:string;via?:string;group?:boolean;count?:number}
export type RouteStep={name:string;kind:string;count?:number}
export function pathFor(index:ReadonlyMap<string,RouteEntry>,start:string) {
  const seen=new Set<string>(),policies:RouteStep[]=[],outbound:RouteStep[]=[]
  let issue:"dynamic"|"missing"|"cycle"|"limit"|undefined
  let name=start
  while(name){
    if(seen.has(name)){issue="cycle";break}
    if(seen.size>=64){issue="limit";break}
    seen.add(name)
    const item=index.get(name)
    if(!item){issue="missing";outbound.unshift({name,kind:"?"});break}
    const step={name,kind:item.kind,count:item.count}
    if(item.group){
      policies.push(step)
      if(item.kind.replace(/-/g,"").toLowerCase()==="loadbalance"||!item.active){issue="dynamic";break}
      name=item.active
    }else{
      outbound.unshift(step)
      name=item.via??""
    }
  }
  const exit=issue?undefined:outbound[outbound.length-1]
  return {policies,outbound,issue,exit}
}
export function androidPathIndex(groups:ReadonlyArray<{
  name:string;type:string;options:string[];selected:string;types?:Record<string,string>;dialers?:Record<string,string>|null
}>){
 const result=new Map<string,RouteEntry>()
 for(const g of groups)for(const name of g.options){
   const kind=g.types&&Object.prototype.hasOwnProperty.call(g.types,name)?g.types[name]:"?"
   const via=g.dialers&&Object.prototype.hasOwnProperty.call(g.dialers,name)?g.dialers[name]:undefined
   result.set(name,{kind,via})
 }
 for(const g of groups)for(const [name,via] of Object.entries(g.dialers??{})){
   const kind=(n:string)=>g.types&&Object.prototype.hasOwnProperty.call(g.types,n)?g.types[n]:undefined
   if(!result.get(name)?.via)result.set(name,{kind:result.get(name)?.kind??kind(name)??"?",via})
   const type=kind(via)
   if(type&&!result.has(via))result.set(via,{kind:type})
 }
 for(const g of groups)result.set(g.name,{kind:g.type,active:g.selected,count:g.options.length,group:true})
 return result
}
