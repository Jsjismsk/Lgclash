import test from "node:test"
import assert from "node:assert/strict"
import { diffFlows, windowFlows } from "../../../src/experience/flowDelta.ts"

const flow=(id,upload,download)=>({id,host:"example.invalid",upload,download,protocol:"tcp"})
test("compare matching sessions only, reset and out-of-window counters are unknown",()=>{
 const before=[flow("1",5,20),flow("2",20,20),flow("old",10,20)]
 const now=[flow("1",7,29),flow("2",1,40),flow("3",80,5)]
 const rows=diffFlows(before,now)
 assert.deepEqual(rows.map(r=>[r.id,r.state,r.up,r.down]),[["1","kept",2,9],["2","reset",0,0],["3","new",80,5],["old","gone",0,0]])
 const all=windowFlows(rows,"both","all","")
 assert.equal(all.up,82)
 assert.equal(all.down,14)
 assert.equal(all.peak,85)
 assert.equal(windowFlows(rows,"down","all","").sorted[0].id,"1")
 assert.equal(windowFlows(rows,"up","all","old").sorted[0].id,"old")
 assert.equal(windowFlows(rows,"both","new","").sorted.length,1)
 assert.equal(windowFlows(rows,"both","gone","").down,0)
 assert.equal(before[0].upload,5)
})
