import {test} from "node:test"
import assert from "node:assert/strict"
import { spatialPainter } from "../../../src/experience/spatial.mjs"
for(const name of ["CrystalShell","GlassRidge","ArcKnot"])test("projected 3D scene "+name+" draws finite bounded paths",()=>{
 const lines=[]
 const ctx=new Proxy({}, {get:(_,key)=>(...args)=>{
   if(key==="lineTo")lines.push(args)
   for(const n of args)if(typeof n==="number")assert.ok(Number.isFinite(n))
   return {addColorStop(){}}
 }})
 for(const [width,height] of [[144,90],[390,770],[1430,780]]){
   const draw=spatialPainter(name,width<200,1)
   for(const depth of ["close","normal","far"]){
     lines.length=0
     draw({width,height,ctx,colors:["#11aa33"],dark:false,time:3,touchX:.9,touchY:.4,pulse:.7,depth,turn:"right"})
     assert.ok(lines.length>10)
   }
 }
})
