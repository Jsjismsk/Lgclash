import {test} from 'node:test'
import assert from 'node:assert/strict'
import {colorShelves,library,rotateColors,parseSwatches} from '../../../src/experience/colorBook.ts'
test("palettes are valid independent sets of seven colors",()=>{
 assert.equal(library.length,12)
 for(const p of library){assert.equal(p.colors.length,7);assert.deepEqual(parseSwatches(p.colors.join(" ")),p.colors)}
 assert.deepEqual(rotateColors(["a","b","c"]),["b","c","a"])
})
test("palette input and saved selections reject invalid values",()=>{
 for(const t of ["","#abc","12345678","not a color","red","eeeeee ".repeat(8)])assert.equal(parseSwatches(t),null)
 assert.deepEqual(parseSwatches('ABCDEF， #C3A012'),['#abcdef','#c3a012'])
 assert.deepEqual(colorShelves('[["#ababab"],[1],{},null,[]]'),[["#ababab"]])
})
