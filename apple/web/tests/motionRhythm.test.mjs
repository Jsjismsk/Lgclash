import test from "node:test"
import assert from "node:assert/strict"
import { frameOptions, readMotionSettings, motionDefaults } from "../../../src/experience/rhythm.ts"

test("motion settings recover old preferences and obey reduce motion",()=>{
  for(const saved of [null,"{","null",'{"pace":"invalid","touch":"bad"}'])assert.deepEqual(readMotionSettings(saved),motionDefaults)
  assert.equal(frameOptions("float",true,true).duration,0)
  assert.equal(frameOptions("glide",false,false).gap,0)
  assert.equal(frameOptions("quick",false,true).exit,35)
})

test("the lightest automatic mode uses one short fade and respects all explicit motion settings",()=>{
  for (const pace of ["quick","glide","float"]) {
    const lite=frameOptions(pace,false,true,true)
    assert.equal(lite.duration,180)
    assert.equal(lite.rise,0)
    assert.equal(lite.gap,0)
    assert.equal(frameOptions(pace,true,true,true).duration,0)
    assert.ok(frameOptions(pace,false,true).rise>0)
  }
  assert.equal(frameOptions("still",false,true,true).duration,0)
})
