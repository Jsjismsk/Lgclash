import { test } from "node:test"
import assert from "node:assert/strict"
import {crossedTrack,slideMode,useLightTrack} from "../../../src/theme/slideMode.ts"
test("the Android slide uses standard glass unless the renderer falls back or user opts in",()=>{
 assert.equal(slideMode("bad"),"auto")
 assert.equal(useLightTrack("auto","static"),true)
 assert.equal(useLightTrack("auto","balanced"),false)
 assert.equal(useLightTrack("glass","static"),false)
 assert.equal(useLightTrack("light","full"),true)
})
test("a light slide requires actual forward travel to prevent tapping to activate",()=>{
 assert.equal(crossedTrack(180,180,184),false)
 assert.equal(crossedTrack(10,99,100),false)
 assert.equal(crossedTrack(24,114,100),true)
 assert.equal(crossedTrack(70,10,50),false)
 assert.equal(crossedTrack(0,0,0),false)
})
