import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync,readdirSync} from "node:fs"
import {iconSets} from "../../../src/icons/sets.ts"
import {decodeVisual,initialVisual} from "../../../src/experience/preferences.ts"
import {encodeLook,decodeLook} from "../../../src/experience/lookCode.ts"

const icons=new URL("../../../src/icons/",import.meta.url)
const data=name=>JSON.parse(readFileSync(new URL(name,icons),"utf8"))
const names=[...readFileSync(new URL("index.ts",icons),"utf8").matchAll(/themed\("([A-Za-z0-9]+)",/g)].map(m=>m[1])
const preview=data("previews.json")

test("every set has an offline asset, round-trips in a look and can only select a known set",()=>{
  assert.equal(iconSets.length,16)
  assert.deepEqual(readdirSync(new URL("packs/",icons)).filter(p=>p.endsWith(".json")).sort(),
    iconSets.slice(1).map(name=>name+".json").sort())
  for(const iconSet of iconSets){
    const look={visual:{...initialVisual,iconSet},background:"solid",colors:["#112233"]}
    assert.deepEqual(decodeLook(encodeLook(look)),look)
  }
  assert.equal(decodeVisual({iconSet:"../anything"}).iconSet,"lucide")
  assert.equal(decodeLook("Lg1~solid~112233~iconSet=arbitrary"),null)
})

const shapeTypes=["path","circle","g","line","rect","ellipse","polyline","polygon"]
function validate([type,attrs,...children]){
  assert.ok(shapeTypes.includes(type),type)
  for(const [key,value] of Object.entries(attrs)){
    assert.doesNotMatch(key,/^on|href|style|id$|src/i)
    assert.doesNotMatch(String(value),/url\s*\(|javascript|[<>]/i)
  }
  for(const child of children)validate(child)
}
test("each pack covers the full interface and preserves distinct navigation and action symbols",()=>{
  assert.ok(names.length>120)
  for(const id of iconSets.slice(1)){
    const pack=data("packs/"+id+".json")
    assert.deepEqual(Object.keys(pack).sort(),names.toSorted(),id)
    for(const [w,h,...geometry] of Object.values(pack)){
      assert.ok(w>0&&h>0&&geometry.length>0)
      geometry.forEach(validate)
    }
    for(const [key,item] of Object.entries(preview[id]))assert.deepEqual(item,pack[key])
    for(const group of ["House Waypoints FileSliders Settings2","LayoutGrid GitBranch FileText Activity ListChecks ScrollText Sparkles Settings2",
      "ArrowDown ArrowUp ChevronsUpDown","Eye EyeOff","Pin PinOff","Plus Minus","Play Pause"]){
      const keys=group.split(" ")
      assert.equal(new Set(keys.map(key=>JSON.stringify(pack[key]))).size,keys.length,id+" "+group)
    }
  }
})
