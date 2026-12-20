import { test } from "node:test"
import assert from "node:assert/strict"
import { ruleBatch, reviewRules, validValue } from "../../../src/routing/ruleBatch.ts"

test("strict inputs cannot insert extra actions or malformed subnets",()=>{
 for(const v of ["10.1.1.256/32","0/1","127.0.0.1/44","001.2.3.4/5","1.2.3.4/"])assert.equal(validValue("IP-CIDR",v),false)
 assert.equal(validValue("IP-CIDR","192.0.2.0/24"),true)
 assert.equal(validValue("IP-CIDR6","2001:db8::/64"),true)
 for(const v of ["2001::f::1/64","::/129","2001:db8/16"])assert.equal(validValue("IP-CIDR6",v),false)
 for(const v of ["0","65536","1e3","80,Proxy","44/50"])assert.equal(validValue("DST-PORT",v),false)
 assert.equal(validValue("DOMAIN-SUFFIX","例子.测试"),true)
 assert.equal(validValue("DOMAIN","https://example.org"),false)
})
test("batch keeps file order, reports source lines, ignores blank rows and existing matches",()=>{
 const r=ruleBatch("DOMAIN","x.org\r\ny.org\n\nA,B\nx.org\nb.org","Proxy",true,"DOMAIN,b.org,Proxy")
 assert.deepEqual(r,{rules:["DOMAIN,x.org,Proxy","DOMAIN,y.org,Proxy"],repeats:2,bad:[4]})
 assert.deepEqual(ruleBatch("IP-CIDR","10.0.0.0/8","DIRECT",true,"").rules,["IP-CIDR,10.0.0.0/8,DIRECT,no-resolve"])
})
test("MATCH shadows later lines, duplicates remove only later exact copies",()=>{
 const r=reviewRules("DOMAIN,x,a\nMATCH,DIRECT\n\nDOMAIN,x,a\nDOMAIN,x,b")
 assert.deepEqual(r.duplicates,[3])
 assert.equal(r.terminal,1)
 assert.equal(r.shadowed,2)
})
