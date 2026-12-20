import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readWatch,inspectProfiles} from '../../../src/experience/profileHealth.ts'
test("combine overlapping profile conditions without counting missing quotas or local file age",()=>{
 const now=Date.UTC(2026,11,23),old=now-8*86400000
 const rows=[{name:'a',updatedAt:old,remainingPercent:10,expiresAt:now+50},{name:'local',updatedAt:old,local:true,expiresAt:1970},{name:'b',updatedAt:now,remainingPercent:0,expiresAt:now}]
 const status=inspectProfiles(rows,now,readWatch(null),'alerts','quota')
 assert.deepEqual([status.alerts,status.expired,status.expiring,status.low,status.stale],[2,1,1,2,1])
 assert.equal(status.visible[0].item.name,'b')
 assert.equal(inspectProfiles(rows,now,{horizon:1,low:5},'low','age').visible.length,1)
 assert.deepEqual(readWatch('{"low":109,"horizon":-1}'),readWatch(null))
})
