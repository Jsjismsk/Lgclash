import test from "node:test"
import assert from "node:assert/strict"
import {decodeGallery,favorite,visit,findPapers} from "../../../src/experience/galleryState.ts"
import {effects} from "../../../src/theme/backgroundCatalog.ts"

test("saved and recent backgrounds are bounded and exclude personal file data",()=>{
 let state=decodeGallery('{"saved":["photo","photo","__proto__","Silk","gone"]}')
 assert.deepEqual(state.saved,["Silk"])
 for(const name of effects)state=visit(state,name)
 assert.equal(state.recent.length,12)
 state=visit(state,"Silk");state=visit(state,"DotGrid")
 assert.equal(state.recent[0],"DotGrid")
 assert.deepEqual(findPapers(effects,favorite(state,"DotGrid"),"saved","dot grid"),["DotGrid"])
 assert.ok(findPapers(effects,state,"all","跃迁").includes("WarpBloom"))
 assert.deepEqual(findPapers(effects,state,"recent","").slice(0,2),["DotGrid","Silk"])
})
