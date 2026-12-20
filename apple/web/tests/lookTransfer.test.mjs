import assert from "node:assert/strict"
import test from "node:test"
import { encodeLook,decodeLook } from "../../../src/experience/lookCode.ts"
import { initialVisual } from "../../../src/experience/preferences.ts"

test("appearance shares an allowlisted subset, never source, title, photos or credentials",()=>{
 const look={background:"WarpBloom",colors:["#fAfafa","#000000"],visual:{...initialVisual,density:"roomy",weight:"heavy"}}
 const text=encodeLook({...look,name:"Private",url:"https://example.invalid",content:"secret",visual:{...look.visual,account:"Secret"}})
 assert.equal(text,"Lg1~WarpBloom~fAfafa-000000~weight=heavy~density=roomy")
 assert.deepEqual(decodeLook(text),look)
 assert.equal(encodeLook({...look,background:"photo"}),"")
})
test("unknown versions, unlisted properties, duplicates, excessive input and CSS fail closed",()=>{
 for(const value of ["Lg2~solid~444444","Lg1~external~999999","Lg1~solid~ffeeee~__proto__=x",
   "Lg1~solid~ffffff~foo=a","Lg1~solid~ffffff~density=compact~density=roomy","Lg1~solid~ffffff~weight=hi",
   "Lg1~solid~rgb(1,2,3)","a".repeat(1600),"Lg1~photo~000000","Lg1~solid~000000~weight=normal=x"]){
   assert.equal(decodeLook(value),null)
 }
})
