const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const dict=require('./en.json')
test('all studio UI phrases have English text',()=>{
 for(const dir of ['pilot','kit','wing','stage','ui','.']){
  for(const file of fs.readdirSync(dir).filter(f=>/\.(js|html)$/.test(f))){
   const text=fs.readFileSync(dir+'/'+file,'utf8')
   for(const term of text.match(/\p{Script=Han}+/gu)||[])assert.ok(dict[term],file+': '+term)
  }
 }
})
