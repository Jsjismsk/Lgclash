import assert from "node:assert/strict"
import {test} from "node:test"
import {androidPathIndex,pathFor} from "../../../src/experience/policyPath.ts"

test("recursive policy choices and dialers expand in different orders",()=>{
 const graph=androidPathIndex([{name:"Main",type:"Selector",selected:"Proxy",options:["Proxy","in"]},{name:"Proxy",type:"Selector",selected:"out",options:["out","via"],dialers:{out:"via",via:"in"}}])
 const route=pathFor(graph,"Main")
 assert.deepEqual(route.outbound.map(n=>n.name),["in","via","out"])
 assert.deepEqual(route.policies.map(n=>n.name),["Main","Proxy"])
 assert.equal(route.exit.name,"out")
 graph.get("in").via="out"
 assert.equal(pathFor(graph,"Main").issue,"cycle")
})
test("load balancing and unloaded entries cannot imply a confirmed endpoint",()=>{
 const graph=new Map([["lb",{kind:"Load-Balance",group:true,active:"a"}]])
 assert.equal(pathFor(graph,"lb").issue,"dynamic")
 assert.equal(pathFor(graph,"gone").exit,undefined)
})

test("intermediate dialers outside the visible choices are followed without inventing a missing exit",()=>{
 const group={name:"Route",type:"Selector",options:["out"],selected:"out",types:{via:"Http",entry:"Socks5"},dialers:{out:"via",via:"entry"}}
 const route=pathFor(androidPathIndex([group]),"Route")
 assert.deepEqual(route.outbound.map(n=>n.name),["entry","via","out"])
 assert.equal(route.outbound[0].kind,"Socks5")
 group.dialers.via="absent"
 assert.equal(pathFor(androidPathIndex([group]),"Route").issue,"missing")
})
