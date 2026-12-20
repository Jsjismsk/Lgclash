import assert from 'node:assert/strict'
import test from 'node:test'
import {randomStream,pixelRatio,originalNames,isOriginal} from '../../../src/experience/sceneTypes.ts'
test('scene rendering is deterministic and scales with viewport budgets',()=>{
 const a=randomStream(42),b=randomStream(42)
 for(let i=0;i<100;i++)assert.equal(a(),b())
 for(const id of originalNames)assert.ok(isOriginal(id))
 assert.equal(isOriginal("toString"),false)
 assert.equal(pixelRatio(600,900,3,true,false),1)
 assert.ok(pixelRatio(2400,1400,2,false,true)<pixelRatio(2400,1400,2,false,false))
})
