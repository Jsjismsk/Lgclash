import {test} from "node:test"
import assert from "node:assert/strict"
import {diagnosticKeys,supportText} from "../../../src/experience/diagnosticData.ts"

const base={version:"0.6.3",platform:"Android",profile:true,running:true,tun:true,system:false,mode:"rule",graphics:"full",webgl:"available",reduced:false,problem:false}
test("only known values and status flags are exported, no arbitrary strings",()=>{
 const marker="user.private.invalid"
 const untrusted={...base,mode:marker,network:marker,error:marker,version:marker,webgl:marker,graphics:marker,service:marker,access:marker,profileName:marker}
 for(const platform of ["macOS","Android",marker])assert.ok(!supportText({...untrusted,platform},true).includes(marker))
 assert.doesNotMatch(supportText(base,false),/Renderer|App access|WebGL|DNS/)
 assert.match(supportText(base,true),/Renderer = full/)
})
test("diagnosis separates transport, system routing, disabled resolver and missing access",()=>{
 assert.deepEqual(diagnosticKeys(base),[])
 assert.deepEqual(diagnosticKeys({...base,dns:false,dnsHijack:true,access:"only",emptyList:true}),["dns","empty"])
 assert.deepEqual(diagnosticKeys({...base,system:true,tun:false,dns:false,dnsHijack:true}),["system"])
 assert.deepEqual(diagnosticKeys({...base,running:false,service:"repair",conflict:true}),["conflict","service"])
 assert.deepEqual(diagnosticKeys({...base,tun:false,mode:"direct"}),["direct","local"])
})
