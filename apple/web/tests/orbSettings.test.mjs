import test from "node:test"
import assert from "node:assert/strict"
import {haloSettings,defaults,orbitPeriod,strength} from "../../../src/experience/orbitModel.ts"
test("orbit settings survive older stores, clamp traffic and accelerate during connect",()=>{
  for(const value of ["bad",'{"kind":"invalid"}',"null"])assert.deepEqual(haloSettings(value),defaults)
  assert.equal(strength(-20),0);assert.equal(strength(Infinity),0)
  assert.ok(strength(10)<strength(28000)&&strength(2e12)<=1)
  assert.ok(orbitPeriod(defaults,true,false)<orbitPeriod(defaults,false,true))
})
