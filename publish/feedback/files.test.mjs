import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {prepare} from './files.mjs'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
const sha256=createHash('sha256').update(png).digest('hex')
const view={title:'one',plate:'E',board:'sheet',cell:1,layer:'art',box:[0,0,.5,1]}
function collection(fields={},prefix=[],suffix=[]) {
  const index=Buffer.from(JSON.stringify({version:1,images:[{sha256,size:png.length,views:[view],...fields}]}))
  const header=Buffer.alloc(4);header.writeUInt32BE(index.length)
  return new File([...prefix,header,index,png,...suffix],'local.studio')
}
const decode=async blob=>assert.equal(blob.type,'image/png')

test('store a single private image once by content regardless of filename',async()=>{
  const {images,views}=await prepare([new File([png],'example.png'),new File([png],'copy.png')],decode)
  assert.equal(images.size,1)
  assert.equal(views.size,1)
  assert.deepEqual(Buffer.from(images.get(sha256).bytes),png)
  assert.equal([...views.values()][0].title,'example.png')
})
test('a collection keeps independent crop identities on a single original',async()=>{
  const second={...view,cell:2,box:[.5,0,.5,1]}
  const data=await prepare([collection({views:[view,second]})],decode)
  assert.equal(data.images.size,1)
  assert.equal(data.views.size,2)
  assert.deepEqual([...data.views.values()].map(v=>v.box),[view.box,second.box])
})
test('invalid input cannot change the library or silently move a mark',async()=>{
  for(const invalid of [collection({sha256:'b'.repeat(64)}),collection({size:png.length-1}),
    collection({views:[view,{...view,box:[.5,0,.5,1]}]}),collection({views:[{...view,box:[.5,0,1,1]}]}),
    collection({views:[{...view,board:'../hidden'}]}),collection({},[],[png]),
    new File(['<svg><script>alert(1)</script></svg>'],'bad.png'),new File(['bad'],'bad.studio')]) {
    await assert.rejects(prepare([invalid],decode))
  }
  await assert.rejects(prepare([collection()],async()=>{ throw new Error('decode failed') }),/decode failed/)
})
