const test = require('node:test')
const assert = require('node:assert/strict')
const {publicParts} = require('./parts.cjs')

test('dynamic part names have English labels and no plate source paths',()=>{
  const plate = {id:'B',label:'胸部',source:'parts/torso.py'}
  const items = [{id:'B10',label:'金色坑紋內襯'},{id:'H09L',label:'後跟雙孔面板'}]
  const result = publicParts({plates:[plate],items})
  assert.deepEqual(result, {plates:[{id:'B',label:'胸部'}],items})
  assert.equal(plate.source,'parts/torso.py')
  assert.throws(()=>publicParts({plates:[plate],items:[{id:'Z01',label:'未翻譯'}]}), /Missing English label for Z01/)
})
