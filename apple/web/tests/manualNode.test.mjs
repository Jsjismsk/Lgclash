import test from 'node:test'
import assert from 'node:assert/strict'
import {blankNode,serverName,prepareNode} from '../../../src/experience/manualConfig.ts'

test("manual local builder handles hosts, ports, TLS, credentials and rule data safely",()=>{
 for(const bad of ["127.1","127.000.0.1","0x7f000001","127.0.0.1:80","", "https://host.test", "invalid:8900","user@example.org","fe80::1%net","a b","proxy.test/abc"])assert.equal(serverName(bad),"")
 assert.equal(serverName("[2001:db8::1]"),"2001:db8::1")
 const input={...blankNode,host:"node.test",label:"Proxy",protocol:"https"}
 for(const port of ["0","65536","abc","-1"])assert.equal(prepareNode({...input,port}),undefined)
 const doc=JSON.parse(prepareNode({...input,username:"demo",password:'s3c,ret: [a]"'}).content)
 assert.equal(doc.proxies[0].tls,true)
 assert.ok(!("skip-cert-verify" in doc.proxies[0]))
 assert.equal(doc["proxy-groups"][0].proxies[0],doc.proxies[0].name)
 assert.notEqual(doc.proxies[0].name,"Proxy")
 assert.equal(doc.rules.at(-1),"MATCH,Proxy")
 assert.deepEqual(JSON.parse(prepareNode({...input,bypass:false}).content).rules,["MATCH,Proxy"])
})
