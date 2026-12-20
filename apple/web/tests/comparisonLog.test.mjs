import test from "node:test"
import assert from "node:assert/strict"
import { trend,rememberTrial,forgetTrials,trials } from "../../../src/experience/comparisonLog.ts"

test("a completed run is copied and isolated by group with bounded retention",()=>{
 const source=new Map([["A",[10,20,30]]])
 rememberTrial("first",source,0)
 source.get("A")[0]=777
 assert.equal(trials("first")[0].values.get("A")[0],10)
 for(let i=0;i<20;i++)rememberTrial("second",source,i)
 assert.equal(trials("second").length,12)
 assert.equal(trials("second")[0].time,8)
 forgetTrials("first")
 assert.equal(trials("first").length,0)
 assert.equal(trials("second").length,12)
})
test("P95 uses valid timings, missing peers are skipped, a timeout breaks deltas",()=>{
 const values=[...Array(20)].map((_,i)=>i+1)
 const hist=[{time:1,values:new Map([["A",values]])},{time:2,values:new Map([["B",[1]]])},{time:3,values:new Map([["A",[0]]])}]
 const item=trend(hist,"A")
 assert.equal(item.p95,19)
 assert.equal(item.pct,95)
 assert.equal(item.points.length,2)
 assert.equal(item.delta,undefined)
 assert.equal(trend(hist,"C").p95,undefined)
 hist[2].values.set("A",[2,3,5])
 assert.equal(trend(hist,"A").delta,-8)
})
