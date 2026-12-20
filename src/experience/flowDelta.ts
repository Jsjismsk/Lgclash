export interface Flow {
 id:string
 host:string
 upload:number
 download:number
 protocol:string
}
export type FlowDelta=Flow & {state:"new"|"kept"|"gone"|"reset"; up:number;down:number}
export function diffFlows(start:readonly Flow[],now:readonly Flow[]){
 const initial=new Map(start.map(row=>[row.id,row]))
 const rows:FlowDelta[]=now.map(row=>{
   const old=initial.get(row.id)
   initial.delete(row.id)
   if(!old)return {...row,state:"new",up:row.upload,down:row.download}
   if(row.upload<old.upload||row.download<old.download)return {...row,state:"reset",up:0,down:0}
   return {...row,state:"kept",up:row.upload-old.upload,down:row.download-old.download}
 })
 for(const prior of initial.values())rows.push({...prior,state:"gone",up:0,down:0})
 return rows
}
export function windowFlows(rows:readonly FlowDelta[],order:"both"|"up"|"down",kind:"all"|"new"|"gone"|"kept",focus:string) {
 const value=(row:FlowDelta)=>order==="both"?row.up+row.down:row[order]
 const visible=rows.filter(row=>kind==="all"||row.state===kind)
 const sorted=visible.sort((a,b)=>Number(b.id===focus)-Number(a.id===focus)||value(b)-value(a))
 const sum=sorted.reduce((s,r)=>({up:s.up+r.up,down:s.down+r.down,peak:Math.max(s.peak,value(r))}),{up:0,down:0,peak:0})
 return {sorted,...sum}
}
