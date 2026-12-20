export type CounterPoint={time:number;up:number;down:number}
export type WindowData={session:string;samples:CounterPoint[];mark?:CounterPoint}
export type RatePoint=CounterPoint & {upload:number;download:number;gap:boolean}
export type MetricKey="download"|"upload"
export type WindowAction=(query:{operation:"read"|"mark"|"clear";session:string;after:number})=>Promise<WindowData>

export function mergeWindow(previous: WindowData, current: WindowData):WindowData {
  const points=previous.session===current.session ? previous.samples.slice() : []
  for(const next of current.samples){
    const last=points[points.length-1]
    if(![next.time,next.down,next.up].every(n=>Number.isFinite(n) && n>=0) || last && next.time<=last.time)continue
    if(last && (next.down<last.down || next.up<last.up))points.length=0
    points.push(next)
  }
  return {...current,samples:points.slice(-602)}
}

export function rates(points:CounterPoint[],period:number):RatePoint[] {
  if (!points.length)return []
  const begin=points[points.length-1].time-period*1000
  const result:RatePoint[]=[]
  for(let i=0;i<points.length;i++){
    const cur=points[i]
    if(cur.time<begin)continue
    const prev=points[i-1]
    const elapsed=prev?(cur.time-prev.time)/1000:0
    const gap=elapsed<=0 || elapsed>5
    result.push({...cur,gap,upload:gap?0:Math.max(0,(cur.up-prev.up)/elapsed),download:gap?0:Math.max(0,(cur.down-prev.down)/elapsed)})
  }
  return result
}

export function summarize(points: RatePoint[], direction:MetricKey) {
  const key=direction==="download"?"down":"up"
  const totals=points.length>1?points[points.length-1][key]-points[0][key]:0
  const duration=points.length>1?(points[points.length-1].time-points[0].time)/1000:0
  let peak:RatePoint|undefined
  for(const point of points) if(!point.gap && (!peak || peak[direction]<point[direction]))peak=point
  return {total:Math.max(0,totals),average:duration>0?Math.max(0,totals)/duration:0,peak}
}

export function nearestPoint(points:RatePoint[],t:number){
  let best=0
  for(let i=1;i<points.length;i++)if(Math.abs(points[i].time-t)<Math.abs(points[best].time-t))best=i
  return best
}

export function displayVolume(n:number,speed:boolean,bits=false){
  const units=bits && speed?["b/s","kb/s","Mb/s","Gb/s","Tb/s"]:["B","KiB","MiB","GiB","TiB"]
  const base=bits&&speed?1000:1024
  let value=Number.isFinite(n)?Math.max(0,n):0
  if(bits&&speed)value*=8
  let i=0
  while(value>=base && i<units.length-1){i++;value/=base}
  return value.toFixed(i===0||value>=100?0:value>=10?1:2)+" "+units[i]+(!bits&&speed?"/s":"")
}
