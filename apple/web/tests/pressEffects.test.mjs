import {test} from "node:test"
import assert from "node:assert/strict"
import {motionDefaults,readMotionSettings,raysFor} from "../../../src/experience/rhythm.ts"
test("old motion preferences keep their press style with safe defaults",()=>{
 assert.deepEqual(readMotionSettings('{"touch":"prism"}'),{...motionDefaults,touch:"prism"})
 assert.deepEqual(readMotionSettings('{"keyboard":1,"origin":"bad","radius":"other","hue":"black"}'),motionDefaults)
 const v={...motionDefaults,keyboard:true,touch:"stars",origin:"control",radius:"small",hue:"single"}
 assert.deepEqual(readMotionSettings(JSON.stringify(v)),v)
 assert.equal(raysFor("stars"),10)
 assert.equal(raysFor("arc"),3)
 assert.equal(raysFor("prism"),7)
 assert.equal(raysFor("ring"),0)
})
