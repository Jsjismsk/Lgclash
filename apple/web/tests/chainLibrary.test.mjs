import test from "node:test"
import assert from "node:assert/strict"
import { pathsFrom,inspectPath,removeStalePaths,pathKey } from "../../../src/routing/chainLibrary.ts"

test("a saved path has only distinct hops, a unique label and bounded size",()=>{
 const good={name:"Travel",hops:["A","B"],password:"not stored"}
 const source=JSON.stringify([{},null,{...good,hops:["A","A"]},good,{...good,hops:["B","C"]}])
 assert.deepEqual(pathsFrom(source),[{name:"Travel",hops:["A","B"]}])
 assert.deepEqual(pathsFrom("bad"),[])
 assert.equal(pathsFrom(JSON.stringify(Array.from({length:21},(_,i)=>({...good,name:"item "+i})))).length,8)
 assert.equal(inspectPath(["A","B"],["A","B"]).ready,true)
 assert.equal(inspectPath(["A","A"],["A"]).ready,false)
 assert.deepEqual(inspectPath(["A","lost"],["A","C"]).missing,["lost"])
})
test("deleting one profile removes only that path collection",()=>{
 globalThis.localStorage={other:"keep",[pathKey("a")]:"keep",[pathKey("b")]:"drop",removeItem(k){delete this[k]}}
 try{
   removeStalePaths(["a"])
   assert.equal(localStorage[pathKey("a")],"keep")
   assert.equal(localStorage[pathKey("b")],undefined)
   assert.equal(localStorage.other,"keep")
 }finally{delete globalThis.localStorage}
})
