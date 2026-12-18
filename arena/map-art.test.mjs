import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Raycaster, Vector3 } from 'three'
import { coverGeometry } from './cover.mjs'
import { boxes } from './map.mjs'

test('both terminal detail levels match solid cover and provide a roof for every landing', () => {
  const all = coverGeometry()
  const down = new Vector3(0,-1,0)
  for (const [level,geometry] of Object.entries(all)) {
    const { position, normal, uv } = geometry.attributes
    assert.equal(position.count,normal.count)
    assert.equal(position.count,uv.count)
    const v = new Vector3()
    for(let i=0;i<position.count;i++) {
      assert.ok(Math.abs(v.fromBufferAttribute(normal,i).lengthSq()-1)<1e-5)
      assert.ok(uv.getX(i)>0 && uv.getX(i)<1 && uv.getY(i)>0 && uv.getY(i)<1)
      const {x,y,z} = v.fromBufferAttribute(position,i)
      // Allow for the raised lip on the ventilation grilles.
      assert.ok(boxes.some(b => Math.abs(x-b.x)<=b.w/2+.04 &&
        Math.abs(z-b.z)<=b.d/2+.04 && y>=0 && y<=b.h+.04), `${level} geometry outside cover at ${x},${y},${z}`)
    }
    if (level !== 'lights') {
      const mesh = new Mesh(geometry)
      for(const {x,z,h} of boxes) {
        const [roof]=new Raycaster(new Vector3(x,11,z),down).intersectObject(mesh)
        assert.ok(roof && Math.abs(roof.point.y-h)<.04)
      }
      mesh.material.dispose()
    }
    geometry.dispose()
  }
  assert.ok(all.far.index.count<all.close.index.count/20)
})
