import test from "node:test"
import assert from "node:assert/strict"
import { frameOptions, readMotionSettings, motionDefaults } from "../../../src/experience/rhythm.ts"

test("motion settings recover old preferences and obey reduce motion",()=>{
  for(const saved of [null,"{","null",'{"pace":"invalid","touch":"bad"}'])assert.deepEqual(readMotionSettings(saved),motionDefaults)
  assert.equal(frameOptions("float",true,true).duration,0)
  assert.equal(frameOptions("glide",false,false).gap,0)
  assert.equal(frameOptions("quick",false,true).exit,35)
})
