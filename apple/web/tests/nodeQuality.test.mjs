import test from "node:test"
import assert from "node:assert/strict"
import { latencyStats, latencyRank, collectSamples, comparisonCandidates } from "../../../src/nodeQuality.ts"
import { createLatencyQueue } from "../src/views/proxyLatency.ts"

test("missing samples count as failures without biasing median or range",()=>{
  assert.deepEqual(latencyStats([-1,NaN,14,8,0,35,19]),{count:7,replies:4,min:8,max:35,median:17,spread:27,pct:57})
  assert.equal(latencyStats([0,-1]).median,undefined)
  assert.equal(latencyStats([100]).spread,undefined)
})
test("steady ordering prefers successful replies then worst-case delay and preserves ties",()=>{
  const data=new Map([["unstable",[5,6,0]],["cold",[0,0,0]],["varies",[41,45,500]],["consistent",[52,53,54]],["also",[52,53,54]]])
  assert.deepEqual(latencyRank(data,"steady").map(x=>x.name),["consistent","also","varies","unstable","cold"])
  assert.deepEqual(latencyRank(data,"median").map(x=>x.name),["unstable","varies","consistent","also","cold"])
})
test("shortlist respects endpoints, membership, current selection and stars",()=>{
  const observed=new Map([["DIRECT",1],["C",6],["A",32],["Z",0]])
  assert.deepEqual(comparisonCandidates(["A","B","C","D","Z"],"D",new Set(["B","removed"]),observed),["D","B","C","A"])
})
test("rounds isolate stale samples, cap breadth and cancel without publishing a late wave",async()=>{
  const controller=new AbortController()
  const waves=[]
  let n=0
  await collectSamples(["A","A","B"],5,async names=>{
    assert.deepEqual(names,["A","B"])
    if(++n===3)controller.abort()
    return new Map([["A",35+n]])
  },controller.signal,data=>waves.push(data))
  assert.equal(n,3)
  assert.deepEqual(waves[0].get("A"),[36])
  assert.deepEqual(waves[1].get("B"),[0,0])
  await assert.rejects(collectSamples(["A","B","C","D","E","F","G"],3,()=>{},new AbortController().signal,()=>{}))
})
test("Apple comparisons share the native queue, isolate results and release pending waiters",async()=>{
  const requests=[]
  const q=createLatencyQueue(async name=>{requests.push(name); if(name==="failed")throw Error(); return {delay:requests.length*10}})
  const leave=q.subscribe(()=>{})
  const controller=new AbortController()
  q.test(["A"])
  const first=await q.compare(["A","failed"],controller.signal)
  assert.deepEqual(requests,["A","failed"])
  assert.equal(first.get("A"),10)
  assert.equal(first.get("failed"),0)
  const second=await q.compare(["A"],controller.signal)
  assert.equal(second.get("A"),30)
  const wait=q.compare(["C"],controller.signal)
  controller.abort()
  await assert.rejects(wait)
  leave()
})
