import {test} from 'node:test'
import assert from 'node:assert/strict'
import {documentMap,lineMatches,differences} from '../../../src/experience/documentMap.ts'
test("nested keys are not headings and overview omits untrusted keys and values",()=>{
 const doc=documentMap("\ufeffproxies:\r\n  - {password: secret}\r\nprivateToken: secret\r\nrules:\r\n  - MATCH,Proxy\r\n")
 assert.deepEqual(doc.sections,[{key:"proxies",start:1,end:2},{key:"rules",start:4,end:5}])
 assert.ok(!JSON.stringify(doc.sections).includes("secret"))
 assert.deepEqual(lineMatches(doc.lines,'#3'),[3])
 assert.deepEqual(lineMatches(doc.lines,'#6'),[])
 assert.deepEqual(lineMatches(doc.lines,'PROXY'),[5])
 assert.deepEqual(lineMatches(doc.lines,'PROXY',true),[])
 const delta=differences(doc,documentMap("rules:\n  - MATCH,DIRECT\ndns: {}"))
 assert.deepEqual(delta.map(d=>d.kind),['removed','changed','added'])
})
