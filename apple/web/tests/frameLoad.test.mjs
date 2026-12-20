import {test} from "node:test"
import assert from "node:assert/strict"
import {loadBand} from "../../../src/experience/frameLoad.ts"

test("frame pressure excludes suspension and isolated slow frames",()=>{
 assert.equal(loadBand([12,200,...Array(12).fill(16.7)]),"normal")
 assert.equal(loadBand(Array(12).fill(33.3)),"light")
 assert.equal(loadBand([...Array(11).fill(49),20]),"still")
 assert.equal(loadBand([600,3000,12]),"normal")
})

test("a sustained slow light renderer can enter static mode without penalizing recovered frames",()=>{
 const steady=Array(12).fill(33.3)
 for(let n=0;n<4;n++)assert.equal(loadBand(steady,n),"light")
 assert.equal(loadBand(steady,4),"still")
 assert.equal(loadBand(Array(12).fill(25),4),"light")
 assert.equal(loadBand([...Array(8).fill(32),...Array(4).fill(16.7)],8),"normal")
 assert.equal(loadBand(Array(12).fill(8.33),4),"normal")
 assert.equal(loadBand([...Array(11).fill(16.7),200],10),"normal")
 assert.equal(loadBand([...Array(6).fill(1200),...Array(6).fill(33)],6),"normal")
})
