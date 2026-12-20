import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const source=file=>readFileSync(new URL("../../../src/experience/"+file,import.meta.url),"utf8")
test("the orb uses a positive viewBox and rotates only its fixed HTML frames",()=>{
 const jsx=source("Halo.tsx"), css=source("halo.css")
 assert.equal((jsx.match(/viewBox="0 0 240 240"/g)??[]).length,2)
 assert.ok(jsx.includes('className="halo-origin" transform="translate(120 120)"'))
 assert.ok(jsx.includes('<span className={reverse?"halo-orbit'))
 assert.ok(css.includes("transform-origin:50% 50%;transform-box:border-box"))
 assert.ok(!css.includes("transform-box:view-box"))
 assert.ok(css.includes("contain:layout paint"))
})
