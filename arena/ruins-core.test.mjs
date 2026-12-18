import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera, Scene, Texture} from 'three'
import {chunkById,chunkNeighbor} from './chunk-layout.mjs'
import {applyDamage} from './destruction.mjs'
import {bearingMask,core} from './ruins-core.mjs'
import {cutSurfaces,envelope,neighbors} from './ruins-cut.mjs'
import {Masonry,stride} from './ruins-mesh.mjs'
import {ruins} from './ruins.mjs'

const opening=68
const side=chunkNeighbor(opening,2)
const support=chunkNeighbor(side,8)
function cut(id,broken) {
  const c=chunkById(id)
  return cutSurfaces(c,neighbors(id,broken),envelope(c))
}
function build(section,bearing) {
  const m=new Masonry()
  core(m,section,bearing)
  return m.take()
}

test('an IFC cantilever loses its pier independently of the directly exposed faces',()=>{
  const full=new Set([opening]),undercut=new Set([opening,support])
  const single=cut(opening,full),second=cut(opening,undercut)
  assert.deepEqual(second.walls,single.walls)
  const before=bearingMask(opening,single.mask,full)
  const after=bearingMask(opening,single.mask,undercut)
  assert.equal(before^after,2)
  assert.equal(after,16)
  const wall=single.walls.find(w=>w.bit===2)
  const section={...single,walls:[wall]}
  const lowest=bearing=>{
    const data=build(section,bearing)
    assert.ok(data.length)
    let height=Infinity
    for(let i=1;i<data.length;i+=stride) height=Math.min(height,data[i])
    return height
  }
  assert.ok(Math.abs(lowest(before)-wall.low)<.0001)
  assert.ok(lowest(after)>wall.low+.25)
  const open=new Set([opening,side,chunkNeighbor(opening,16)])
  assert.equal(build(cut(opening,open),0).length,0)
})

test('every support and flight stays clipped to the actual wall and its vertical band',()=>{
  let count=0
  for(const id of [55,63,64,67,68,72,83,91,108,150,199,327,415,606,911,1492,2210]) {
    if (!chunkById(id)) continue
    const surface=cut(id,new Set([id]))
    for (const w of surface.walls) for(const bearing of [0,w.bit]) {
      const points=build({...surface,walls:[w]},bearing)
      for(let i=0;i<points.length;i+=stride) {
        const dx=points[i]-w.x,dz=points[i+2]-w.z,h=points[i+1]
        const u=dx*w.ux+dz*w.uz,d=dx*w.nx+dz*w.nz
        assert.ok(u>=-.0001 && u<=w.width+.0001)
        assert.ok(h>=w.low-.0001 && h<=w.high+.0001)
        assert.ok(d>=-.0001 && d<=.213)
        count++
      }
    }
  }
  assert.ok(count>5000)
})

test('decorative supports stay out of ferries, the wheel and combat cover',()=>{
  const surface=cut(opening,new Set([opening]))
  assert.ok(build(surface,18).length)
  for (const special of [{kind:'cargo'},{kind:'bunker'},{kind:'barrier'},
      {lot:[0,0,0,0,-1]},{landmark:{key:'wheel'}}]) {
    assert.equal(build({...surface,site:{...surface.site,...special}},18).length,0)
  }
})

test('the rendered pier updates after a diagonal breach and replay seek, never on a chip',t=>{
  const scene=new Scene(),model=ruins(scene,{patina:{value:new Texture()}})
  const camera=new PerspectiveCamera()
  camera.position.set(-144,23,122)
  t.after(()=>model.dispose())
  const state={damageChunks:[]}
  applyDamage(state,opening,chunkById(opening).hp)
  const first=state.damageChunks
  const surface=cut(opening,new Set([opening]))
  const wall=surface.walls.find(w=>w.bit===2)
  const data=build({...surface,walls:[wall]},2)
  const foot=data.slice(0,stride)
  assert.ok(Math.abs(foot[1]-wall.low)<.0001)
  function present() {
    for(let i=0;i<8;i++) model.update(1,.016,camera,{},state)
    const shell=scene.children.find(m=>m.name==='Exposed structure').geometry
    const points=shell.attributes.position.data.array
    for(let i=0;i<shell.drawRange.count/6*4*stride;i+=stride) {
      if (foot.every((v,j)=>points[i+j]===v))return true
    }
    return false
  }
  assert.ok(present())
  applyDamage(state,support,chunkById(support).hp-1)
  assert.ok(present())
  applyDamage(state,support,1)
  const undercut=state.damageChunks
  assert.ok(!present())
  state.damageChunks=first
  assert.ok(present())
  state.damageChunks=undercut
  assert.ok(!present())
  state.damageChunks=first
  camera.position.z=39
  assert.ok(!present())
  camera.position.z=122
  assert.ok(present())
  assert.equal(scene.children.length,2)
})
