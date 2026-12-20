export type Series = Map<string, number[]>
export type Round = (names: string[], signal: AbortSignal) => Promise<ReadonlyMap<string, number>>

export function latencyStats(values: readonly number[]) {
  const samples = values.filter(value=>Number.isFinite(value) && value>0).sort((a,b)=>a-b)
  const n=samples.length
  const middle=Math.floor(n/2)
  const median=n ? Math.round((samples[middle]+samples[n-middle-1])/2) : undefined
  return {
    count:values.length, replies:n, median, min:samples[0] as number|undefined,
    max:samples[n-1] as number|undefined,
    spread:n>=2 ? samples[n-1]-samples[0] : undefined,
    pct:values.length ? Math.round(n*100/values.length) : 0,
  }
}

export function latencyRank(series: Series, order: "steady"|"median") {
  return Array.from(series,([name,values])=>({name,values,...latencyStats(values)}))
    .sort((a,b)=>{
      if (a.median==null || b.median==null) return Number(a.median==null)-Number(b.median==null)
      if (order==="median") return a.median-b.median || b.pct-a.pct
      // Equal success rate: prefer the lower worst recorded latency.
      return b.pct-a.pct || a.max!-b.max! || a.median-b.median
    })
}

export function comparisonCandidates(eligible:readonly string[], selected:string, favorites:ReadonlySet<string>, results: ReadonlyMap<string,number>) {
  const current = new Set(eligible)
  const best = eligible.filter(n=>(results.get(n)??0)>0).sort((a,b)=>results.get(a)!-results.get(b)!)
  return [...new Set([selected,...eligible.filter(n=>favorites.has(n)),...best,...eligible])]
    .filter(n=>current.has(n)).slice(0,Math.min(4,current.size))
}

export async function collectSamples(names:string[], rounds:number, measure:Round, signal:AbortSignal, publish:(values:Series,completed:number)=>void) {
  const members=[...new Set(names)]
  if(!members.length || members.length>6 || ![3,5,8].includes(rounds)) throw Error("Invalid comparison")
  const results:Series=new Map(members.map(n=>[n,[]]))
  for(let i=0;i<rounds;i++){
    if(signal.aborted)return
    const wave=await measure(members,signal)
    if(signal.aborted)return
    for(const name of members) {
      const value=wave.get(name)??0
      results.set(name,[...results.get(name)!,Number.isFinite(value) && value>0? value:0])
    }
    publish(new Map(results),i+1)
  }
}
