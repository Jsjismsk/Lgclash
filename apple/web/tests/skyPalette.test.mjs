import assert from "node:assert/strict"
import {test} from "node:test"
import {scenePalette} from "../../../src/experience/skyPalette.ts"

test("monochrome orb palettes use shades of the given channel and keep multicolor order",()=>{
 for(const dark of [true,false]){
   for(const hex of scenePalette(["#ef3939"],dark)){
     assert.match(hex,/^#[0-9a-f]{6}$/)
     assert.equal(hex.slice(3,5),hex.slice(5))
     assert.ok(parseInt(hex.slice(1,3),16)>parseInt(hex.slice(3,5),16))
   }
 }
 const input=["#111111","#222222","#878787"]
 assert.deepEqual(scenePalette(input,false),input)
})
