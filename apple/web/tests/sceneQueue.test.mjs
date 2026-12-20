import test from "node:test"
import assert from "node:assert/strict"
import { makeSceneQueue } from "../../../src/experience/sceneQueue.ts"

test("the visible thumbnail queue staggers starts and bounds in-flight work",async()=>{
 const frames=[],started=[],ends=[]
 const enqueue=makeSceneQueue(run=>frames.push(run))
 const put=n=>enqueue(()=>new Promise(done=>{started.push(n);ends.push(done)}))
 put(1);put(2)
 const skip=put(3)
 put(4)
 skip()
 assert.equal(frames.length,1)
 frames.shift()()
 assert.deepEqual(started,[1])
 frames.shift()()
 assert.deepEqual(started,[1,2])
 assert.equal(frames.length,0)
 ends.shift()()
 await Promise.resolve()
 assert.equal(frames.length,1)
 frames.shift()()
 assert.deepEqual(started,[1,2,4])
 ends.forEach(done=>done())
})
test("a failed job frees its slot for the next visible tile",async()=>{
 const frames=[],started=[]
 const enqueue=makeSceneQueue(run=>frames.push(run))
 const busy=enqueue(async()=>{started.push(1); throw Error("unavailable")})
 enqueue(async()=>{started.push(2)})
 enqueue(async()=>{started.push(3)})
 frames.shift()()
 busy()
 frames.shift()()
 await Promise.resolve()
 frames.shift()()
 assert.deepEqual(started,[1,2,3])
})
