import test from "node:test"
import assert from "node:assert/strict"
import { clippedSpan,moveEndpoint,inspectSpan } from "../../../src/experience/spanStats.ts"
import { rates } from "../../../src/timeline.ts"
test("two endpoints cannot collapse or invert the chosen interval",()=>{
 assert.deepEqual(clippedSpan([-1,9],5),[0,4])
 assert.deepEqual(clippedSpan([3,3],5),[2,3])
 assert.deepEqual(clippedSpan([4,1],5),[1,4])
 assert.deepEqual(moveEndpoint([3,6],1),[1,6])
 assert.deepEqual(moveEndpoint([3,6],5),[3,5])
})
test("totals use endpoints, peaks exclude left boundary, comparison uses actual time",()=>{
 const rows=rates([0,100,110,130,190].map((down,i)=>({time:[0,1000,3000,4000,6000][i],down,up:i})),20)
 const span=inspectSpan(rows,[2,4])
 assert.equal(span.duration,3)
 assert.equal(span.series("download").rate,80/3)
 assert.equal(span.series("download").prior,110/3)
 assert.equal(span.series("download").peak.time,6000)
 assert.equal(inspectSpan(rows,[0,3]).series("upload").prior,undefined)
})
test("unobserved intervals suppress peaks and avoid dividing by zero",()=>{
 const rows=rates([{time:0,up:0,down:0},{time:1000,up:0,down:0},{time:8000,up:30,down:50}],20)
 const result=inspectSpan(rows,[1,2])
 assert.equal(result.gaps,1)
 assert.equal(result.series("upload").peak,undefined)
 assert.equal(result.series("download").change,undefined)
 assert.equal(result.series("download").bytes,50)
})
