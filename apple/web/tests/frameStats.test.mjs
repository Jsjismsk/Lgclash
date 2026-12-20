import { test } from "node:test"
import assert from "node:assert/strict"
import {frameStats,budgetHit} from "../../../src/experience/frameStats.ts"
test("report uses elapsed time, preserves long frames and distinguishes 60, 90, 120 Hz",()=>{
 const samples=[NaN,0,Infinity,-1,8.33,11.11,16.7,22,33,49,510]
 const stats=frameStats(samples)
 assert.deepEqual(stats.distribution,[1,1,1,1,1,1,1])
 assert.equal(stats.slow,1)
 assert.equal(stats.median,22)
 assert.equal(stats.p95,510)
 assert.ok(stats.fps<11)
 assert.equal(budgetHit(samples,120),14)
 assert.equal(budgetHit(samples,90),29)
 assert.equal(budgetHit(samples,60),43)
 assert.equal(frameStats([0,-1,Infinity,5]),undefined)
 assert.equal(budgetHit([],60),0)
 assert.ok(frameStats(new Array(720).fill(1000/144)).fps>143.99)
})
