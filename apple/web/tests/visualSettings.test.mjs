import {test} from "node:test"
import assert from "node:assert/strict"
import {decodeVisual,readVisual,initialVisual} from "../../../src/experience/preferences.ts"
test("visual options allow only declared values, discard extra keys and accept partial backups",()=>{
 assert.deepEqual(readVisual("bad"),initialVisual)
 assert.deepEqual(decodeVisual({leading:"loose",weight:900,wrap:false,url:"bad"}),{...initialVisual,leading:"loose"})
 assert.equal(readVisual('{"readingScale":"135"}').readingScale,"135")
})
