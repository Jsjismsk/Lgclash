import { test } from "node:test"
import assert from "node:assert/strict"
import { mergeWindow, rates, summarize, nearestPoint, displayVolume } from "../../../src/timeline.ts"
const counters=(t,d,u)=>({time:t,down:d,up:u})
test("window merger ignores repeated samples, drops resets and replaces old sessions",()=>{
 const old={session:"one",samples:[counters(1000,8,5)]}
 const next=mergeWindow(old,{session:"one",samples:[counters(1000,8,5),counters(2100,44,18),counters(2300,NaN,20)]})
 assert.equal(next.samples.length,2)
 assert.equal(old.samples.length,1)
 assert.equal(mergeWindow(next,{session:"one",samples:[counters(3450,40,7)]}).samples.length,1)
 assert.deepEqual(mergeWindow(next,{session:"two",samples:[]}).samples,[])
 assert.equal(mergeWindow(old,{session:"three",samples:Array.from({length:870},(_,i)=>counters(i,i,i))}).samples.length,602)
})
test("inspection uses elapsed time, chooses real samples and shows totals across a gap without inventing a peak",()=>{
 const values=[counters(0,4,1),counters(1500,304,31),counters(2000,454,51),counters(15000,10504,351)]
 const plot=rates(values,30)
 assert.equal(plot[1].download,200)
 assert.equal(plot[2].upload,40)
 assert.equal(plot[3].gap,true)
 assert.equal(summarize(plot,"download").peak.download,300)
 assert.equal(summarize(plot,"download").total,10500)
 assert.equal(summarize(plot,"download").average,700)
 assert.equal(nearestPoint(plot,2600),2)
 assert.equal(rates(values,10).length,1)
 assert.equal(summarize([],"upload").average,0)
})
test("throughput units are independent of the data volume and include bits per byte",()=>{
 assert.equal(displayVolume(1000000,true,true),"8.00 Mb/s")
 assert.equal(displayVolume(1048576,false,true),"1.00 MiB")
 assert.equal(displayVolume(1024,true,false),"1.00 KiB/s")
 assert.equal(displayVolume(Infinity,true,true),"0 b/s")
})
