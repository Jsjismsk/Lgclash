import {test} from "node:test"
import assert from "node:assert/strict"
import {searchActions,readHistory,keyFor,actions} from "../../../src/experience/commands.ts"
test("commands are unique, platform-aware and preserve only known keys",()=>{
 assert.equal(new Set(actions.map(keyFor)).size,actions.length)
 assert.equal(searchActions("代理节点","android",false,[],[]).length,0)
 assert.equal(searchActions("备份","mac",true,[],[]).length,0)
 assert.equal(searchActions("palette 主色","android",true,[],[])[0].panel,"library")
 assert.deepEqual(readHistory('["private","theme/halo","theme/halo"]'),["theme/halo"])
 assert.equal(searchActions("","mac",true,["rules/"],["home/"])[0].place,"rules")
})
