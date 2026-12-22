import test from "node:test"
import assert from "node:assert/strict"
import {decodeGallery,favorite,visit,findPapers} from "../../../src/experience/galleryState.ts"
import {effects,migrateBackground} from "../../../src/theme/backgroundCatalog.ts"

test("saved and recent backgrounds are bounded and exclude personal file data",()=>{
 let state=decodeGallery('{"saved":["photo","photo","__proto__","Silk","gone"]}')
 assert.deepEqual(state.saved,["Silk"])
 for(const name of effects)state=visit(state,name)
 assert.equal(state.recent.length,12)
 state=visit(state,"Silk");state=visit(state,"DotGrid")
 assert.equal(state.recent[0],"DotGrid")
 assert.deepEqual(findPapers(effects,favorite(state,"DotGrid"),"saved","dot grid"),["DotGrid"])
 assert.deepEqual(findPapers(effects,state,"all","点阵"),["DotGrid"])
 assert.deepEqual(findPapers(effects,state,"recent","").slice(0,2),["DotGrid","Silk"])
})

test("retired scenes are removed without changing the React Bits catalog or user photos",()=>{
 assert.equal(effects.length,67)
 for(const id of ["SolarLens","WarpBloom","FluxField","MeteorRain","PrismRose","CrystalShell","ArcKnot",
   "GlassRidge","PrismTide","VeilArc","OrbitDrift","StarWeave"]){
   assert.ok(!effects.includes(id))
   assert.equal(migrateBackground(id),"solid")
 }
 assert.equal(migrateBackground("photo"),"photo")
 assert.equal(migrateBackground("future"),"future")
 assert.deepEqual(decodeGallery('{"recent":["StarWeave","DotGrid","OrbitDrift"]}').recent,["DotGrid"])
})
