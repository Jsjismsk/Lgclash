import test from "node:test"
import assert from "node:assert/strict"
import { readRoles,paletteRoles,roleKeys,defaultColors } from "../../../src/theme/palette.ts"
import { parseLook,readLooks } from "../../../src/experience/lookbook.ts"
import { encodeLook,decodeLook } from "../../../src/experience/lookCode.ts"

test("migration samples old gradients once, role edits are single colors independent of primary order",()=>{
 const roles=readRoles(null,defaultColors)
 assert.deepEqual(paletteRoles(defaultColors,roles),defaultColors)
 const old=["#abcdef","#234567"]
 const migrated=readRoles(undefined,old)
 assert.deepEqual(paletteRoles(old,migrated),[old[0],old[0],old[0],old[1],old[1],old[1],old[1]])
 const edited=readRoles({...migrated,upload:"#010203"},old)
 assert.deepEqual(readRoles(edited,old.slice().reverse()),edited)
 assert.deepEqual(paletteRoles(["#101115"],edited),["#101115",old[0],"#010203",old[1],old[1],old[1],old[1]])
 assert.equal(readRoles({upload:["#fff"],bad:"#101112"},defaultColors).upload,roles.upload)
 assert.equal(roleKeys.length,6)
})
test("custom roles round trip through named looks and codes, rejecting invalid or duplicated fields",()=>{
 const roles=readRoles(null,defaultColors)
 const look=parseLook({background:"Galaxy",colors:["#112233"],roles:{...roles,download:"#aaccbb"}})
 const code=encodeLook(look)
 assert.deepEqual(decodeLook(code),look)
 assert.deepEqual(readLooks(JSON.stringify([{...look,name:"Demo"}])),[{...look,name:"Demo"}])
 assert.equal(decodeLook(code+"~roles=123456"),null)
 assert.equal(decodeLook(code+"~"+code.split("~").at(-1)),null)
 assert.equal(decodeLook(code.replace("aaccbb","broken")),null)
 assert.equal(parseLook({...look,roles:{...roles,light:"invalid"}}),null)
})
