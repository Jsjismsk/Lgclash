import {test} from "node:test"
import assert from "node:assert/strict"
import {lightForms} from "../../../src/experience/lightForms.ts"
test("light scenes support single-color thumbnails and large viewports with finite geometry",()=>{
 for (const name of ["SolarLens","PrismTide","VeilArc"])for(const thumbnail of [true,false]){
  let ops=0
  const ctx=new Proxy({}, {get:()=> (...parts)=>{for(const n of parts)if(typeof n==="number")assert.ok(Number.isFinite(n));ops++;return {addColorStop(){}}}})
  lightForms(name)({ctx,width:thumbnail?115:420,height:thumbnail?110:866,time:12,detail:1,thumbnail,colors:["#775533"],pulse:.55,dark:true,direction:.1,contrast:.8,touchX:.3,touchY:.6})
  assert.ok(ops>30)
 }
})
