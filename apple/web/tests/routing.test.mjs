import test from "node:test"
import assert from "node:assert/strict"
import {routeCatalog, invalidRoutes, move, newSource} from "../../../src/routing/model.ts"
const t=(_,en)=>en
const catalog=routeCatalog({proxies:[
  {name:"A",type:"ss"},{name:"B",type:"http"},{name:"legacy",type:"http","dialer-proxy":"A"},
  {name:"block",type:"reject"}
],"proxy-groups":[{name:"Select"}],"rule-providers":{local:{url:"sensitive"}}})
test("routing editor displays names only and orders chain without mutating the previous draft",()=>{
  assert.deepEqual(catalog,{nodes:["A","B"],targets:["DIRECT","REJECT","Select"],sources:["local"]})
  assert.deepEqual(move(catalog.nodes,0,1),["B","A"])
  assert.equal(move(catalog.nodes,1,2),catalog.nodes)
  for(const chain of [["A"],["A","A"],["A","legacy"]])assert.ok(invalidRoutes({chain,ruleSources:[]},catalog,t))
  assert.equal(invalidRoutes({chain:["B","A"],ruleSources:[]},catalog,t),"")
})
test("rule provider mirrors need a known name, and new sets need a target",()=>{
  const issue=(...ruleSources)=>invalidRoutes({ruleSources,chain:[]},catalog,t)
  const base={...newSource("local"),url:"https://example.org/ads"}
  assert.equal(issue(base),"")
  assert.ok(issue({...base,name:"other"}))
  assert.ok(issue(base,base))
  assert.ok(issue({...base,format:"mrs"}))
  assert.ok(issue({...base,url:"https://user:pass@example.org"}))
  assert.equal(issue({...newSource(), name:"extra",payload:"DOMAIN,host.test"}),"")
})
