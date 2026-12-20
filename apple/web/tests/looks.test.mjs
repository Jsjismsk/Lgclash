import test from "node:test"
import assert from "node:assert/strict"
import {scheduledMode,readHours,readLooks,parseLook} from "../../../src/experience/lookbook.ts"

test("appearance times handle midnight and exact boundaries",()=>{
 const clock=readHours('{"day":"22:00","night":"06:00","enabled":true}')
 for(const [hour,value] of [[21,"dark"],[22,"light"],[5,"light"],[6,"dark"]])assert.equal(scheduledMode(clock,new Date(2026,1,1,hour)),value)
 assert.equal(readHours('{"day":"25:07","enabled":true}').enabled,false)
})
test("snapshots reject personal images and unknown fields",()=>{
 const sample={background:"Aurora",colors:["#007ebb"],url:"sensitive",name:"Home"}
 assert.ok(!("url" in parseLook(sample)))
 assert.equal(readLooks(JSON.stringify([sample,sample])).length,1)
 assert.equal(parseLook({...sample,background:"photo"}),null)
})
