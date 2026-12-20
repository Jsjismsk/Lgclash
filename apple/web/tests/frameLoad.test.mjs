import {test} from "node:test"
import assert from "node:assert/strict"
import {loadBand} from "../../../src/experience/frameLoad.ts"

test("frame pressure excludes suspension and isolated slow frames",()=>{
 assert.equal(loadBand([12,200,...Array(12).fill(16.7)]),"normal")
 assert.equal(loadBand(Array(12).fill(33.3)),"light")
 assert.equal(loadBand([...Array(11).fill(49),20]),"still")
 assert.equal(loadBand([600,3000,12]),"normal")
})
