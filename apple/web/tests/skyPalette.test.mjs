import assert from "node:assert/strict"
import {test} from "node:test"
import {scenePalette} from "../../../src/experience/skyPalette.ts"
import {originalNames} from "../../../src/experience/sceneTypes.ts"
import {backgroundLabels} from "../../../src/theme/backgroundCatalog.ts"

test("monochrome scenes use shades of the given channel and keep multicolor order",()=>{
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
test("the twelve local scenes are available in the shared wallpaper catalog",()=>{
 assert.ok(originalNames.length>=12)
 for(const key of ["FluxField","MeteorRain","PrismRose"])assert.ok(backgroundLabels[key])
})

import {skyScene} from "../../../src/experience/skyScene.ts"

test("portrait, landscape and miniature scenes stay finite when touched and reversed",()=>{
 for(const name of ["FluxField","MeteorRain","PrismRose"]){
  let marks=0
  const sequence=[]
  const point=(...args)=>{
    for(const n of args)assert.ok(Number.isFinite(n),name)
    sequence.push(args.map(n=>Math.round(n*10)).join(":"))
  }
  const gradient=(...args)=>{
    point(...args)
    return {addColorStop(n,color){
      assert.ok(n>=0&&n<=1)
      assert.match(color,/^#[0-9a-f]{6}([0-9a-f]{2})?$/)
    }}
  }
  const ctx={beginPath(){},save(){},restore(){},closePath(){},rotate:point,translate:point,
    lineTo:point,moveTo:point,bezierCurveTo:point,fillRect:point,arc(x,y,r,...args){
      assert.ok(r>0);point(x,y,r,...args)
    },createRadialGradient:gradient,createLinearGradient:gradient,fill(){marks++},stroke(){marks++}}
  for(const [width,height] of [[88,65],[360,776],[1440,780]]){
   const paint=skyScene(name)
   const small=width<100
   const colors=scenePalette(small?["#df4a54"]:["#9db5ff","#188acc","#f49c22","#f1999c","#8bfea2","#dd9953","#aa66ff"],true)
   const frame={ctx,width,height,colors,dark:true,time:1.8,detail:small?.65:1.45,thumbnail:small,touchX:.8,touchY:.22,pulse:0,direction:.56,contrast:1.21,turn:"left",depth:"close"}
   paint(frame)
   const still=sequence.splice(0).join("|")
   paint({...frame,time:2.7,pulse:1,turn:"right",depth:"far",dark:false})
   assert.notEqual(still,sequence.splice(0).join("|"))
   assert.ok(marks>=10)
   marks=0
  }
 }
})
