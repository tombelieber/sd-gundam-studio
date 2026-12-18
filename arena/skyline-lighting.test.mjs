import assert from 'node:assert/strict'
import test from 'node:test'
import { Texture, Vector4 } from 'three'
import { bindOverlay, heightAtlas } from './skyline-lighting.mjs'
import { landmarks } from './landmarks.mjs'
import { isLand } from './shore.mjs'
import { sites } from './skyline-sites.mjs'

test('the compact reflection field aligns with surveys and leaves the harbour open', () => {
  const texture = heightAtlas()
  const { data, width, height } = texture.image
  assert.ok(data.byteLength <= 6 * 1024 * 1024)
  const elevation = (x,z) => {
    const col = Math.floor((x + 640) / 1280 * width)
    const row = Math.floor((z + 480) / 960 * height)
    return data[2*(row*width+col)]*.5 - 3
  }
  assert.equal(elevation(0,0),-3)
  assert.equal(elevation(-130,44),-3)
  // Only the unused material byte in empty cells carries the coastline.
  // Cross-check against the same shore polygons used for movement.
  let sea=0, land=0
  for (let row=7; row<height; row+=29) {
    for (let col=9; col<width; col+=19) {
      const at = 2*(row*width+col)
      if (data[at]!==0) continue
      const x = (col+.5-width/2)*1280/width
      const z = (row+.5-height/2)*960/height
      const water = !isLand(x,z)
      assert.equal(data[at+1],water ? 255 : 0)
      if (water) sea++
      else land++
    }
  }
  assert.ok(sea>1000 && land>1000)
  for (const { x,z,h,key } of landmarks) {
    assert.ok(Math.abs(elevation(x,z)-h) <= .25,key)
  }
  // Slivers narrower than a texel can miss their own interior sample.
  // Overlapping podiums must keep the taller surveyed block.
  let sitesChecked=0, covered=0
  for (const { x,z,h,lot } of sites) {
    if (lot[4] < 0 || Math.abs(x)>=640 || Math.abs(z)>=480) continue
    sitesChecked++
    if (elevation(x,z)+.25 >= h) covered++
  }
  assert.ok(sitesChecked > 9500)
  assert.ok(covered/sitesChecked > .99)
  texture.dispose()
})

test('neon and survey overlays can appear, be replaced and detach without leaking coordinates', () => {
  const first=new Texture(), last=new Texture()
  let disposed=false
  first.addEventListener('dispose',()=>{ disposed=true })
  const sampler = { value:null }, area = { value:new Vector4() }
  const rect = [-640,-440,1088,890]
  bindOverlay(sampler,area,{ texture:first,rect })
  assert.equal(sampler.value,first)
  assert.deepEqual(area.value.toArray(),rect)
  for (const missing of [null,{texture:last,rect:[0,0,-1,1]},{texture:last,rect:[1,2,0,0]},{}]) {
    bindOverlay(sampler,area,{ texture:last,rect:[-400,-400,800,800] })
    assert.equal(sampler.value,last)
    bindOverlay(sampler,area,missing)
    assert.equal(sampler.value,null)
    assert.deepEqual(area.value.toArray(),[0,0,0,0])
  }
  assert.equal(disposed,false)
  first.dispose()
  last.dispose()
})
