import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, InstancedMesh, Mesh, MeshStandardMaterial, Scene, ShaderLib } from 'three'
import { cutChannel } from './impact-channel.mjs'
import { chunkById, MAX_DAMAGE_CHUNKS } from './destruction.mjs'
import { createBreachField } from './breach-field.mjs'
import { breachIndex, breachLookup } from './breach-index.mjs'

// Read the actual packed GPU stream. Distinct world cells can hash to the
// same bucket. Each link must point back in the stream, never to itself.
function sample({breachMask,breachData},x,y,z,attachments=false) {
  if (breachMask.value<0) return 0
  const data = breachData.value.image.data
  const hash = Math.imul(Math.floor(x/12),73856093) ^ Math.imul(Math.floor(y/24),19349663) ^
    Math.imul(Math.floor(z/12),83492791)
  let strength = 0
  for (let i=4*data[hash & breachMask.value];i>0;i=4*data[i+3]) {
    assert.ok(i+7<data.length && 4*data[i+3]<i)
    const flags = attachments && data[i+7]>=1 ? data[i+7]-1 : 0
    if (x>=data[i]-(flags&2 ? .55 : 0) && y>=data[i+1] && z>=data[i+2]-(flags&32 ? .55 : 0) &&
        x<=data[i+4]+(flags&1 ? .55 : 0) && y<=data[i+5]+(flags&4 ? 2.8 : 0) &&
        z<=data[i+6]+(flags&16 ? .55 : 0)) strength = Math.max(strength,data[i+7])
  }
  return Math.min(strength,1)
}

test('negative coordinates, seam tolerance, surviving cover and dynamic texture growth', () => {
  const index = breachIndex(chunkById)
  const {x,y,z,w,h,d,hp} = chunkById(1)
  const rows = [[1,hp]]
  index.update(rows)
  const initial = index.uniforms.breachData.value
  const version = initial.version
  index.update(rows)
  assert.equal(initial.version,version)
  for (const dx of [-1,1]) for (const dy of [-1,1]) for (const dz of [-1,1]) {
    assert.equal(sample(index.uniforms,x+dx*w/2,y+dy*h/2,z+dz*d/2),1)
  }
  assert.equal(sample(index.uniforms,x+w/2+.075,y,z),1)
  assert.equal(sample(index.uniforms,x+w/2+.085,y,z),0)
  assert.equal(sample(index.uniforms,x+w/2+.085,y,z,true),0)
  assert.equal(sample(index.uniforms,x-w/2-.45,y,z,true),1)
  assert.equal(sample(index.uniforms,x,y+h/2+2.7,z),0)
  assert.equal(sample(index.uniforms,x,y+h/2+2.7,z,true),1)
  index.update([[1,hp/2]])
  assert.equal(sample(index.uniforms,x,y,z),.5)
  let releases=0
  initial.addEventListener('dispose',()=>releases++)
  const full=[]
  for (let id=1;id<=4*MAX_DAMAGE_CHUNKS && full.length<MAX_DAMAGE_CHUNKS;id++) {
    const box=chunkById(id)
    if (box) full.push([id,box.hp])
  }
  assert.equal(full.length,MAX_DAMAGE_CHUNKS)
  index.update(full)
  assert.equal(releases,1)
  assert.ok(index.uniforms.breachData.value.image.data.byteLength<=1.25*1024*1024)
  for (const [id] of full) {
    const b = chunkById(id)
    assert.equal(sample(index.uniforms,b.x,b.y,b.z),1)
  }
  index.update([])
  assert.equal(sample(index.uniforms,x,y,z),0)
  index.dispose()
  assert.equal(index.uniforms.breachData.value,null)
})

test('a moving cut follows its instance across batch reordering without reheating on a late join',()=>{
  const field=createBreachField(new Scene())
  const objects=new InstancedMesh(new BoxGeometry(),new MeshStandardMaterial(),12)
  field.instances(objects)
  const {cutSlot}=objects.geometry.attributes
  const {bindCut}=objects.userData
  const shader={...ShaderLib.standard,uniforms:{}}
  objects.material.onBeforeCompile(shader)
  const {breachData,breachTime,breachMask}=shader.uniforms
  const id=100000, c=chunkById(id)
  const line={localFrom:{x:0,y:.3,z:-10},localHit:{x:0,y:.3,z:-c.d/2}}
  const list=cutChannel(c,undefined,null,line,2,25,false)
  const rows=[[id,25,list]]
  field.update({time:4,damageChunks:rows},[{type:'fracture',target:id,amount:25}])
  bindCut(10,id)
  const slot=cutSlot.getX(10)
  assert.ok(slot>0)
  assert.equal(breachMask.value,-1)
  const heat=()=>breachData.value.image.data[4*slot+2]
  assert.equal(heat(),4)
  for(let i=10;i>=2;i--) {
    bindCut(i,id+1)
    bindCut(i-1,id)
  }
  assert.equal(cutSlot.getX(1),slot)
  assert.equal(cutSlot.getX(10),0)
  assert.deepEqual(cutSlot.updateRanges,[{start:1,count:10}])
  field.update({time:7,damageChunks:rows.slice()})
  assert.equal(heat(),4)
  assert.equal(breachTime.value,7)
  field.update({time:10,damageChunks:[[id,25,list.slice()]]})
  assert.ok(heat()<0)
  field.update({time:11,damageChunks:[]})
  bindCut(1,id)
  assert.equal(cutSlot.getX(1),0)
  field.dispose()
  objects.geometry.dispose()
  objects.material.dispose()
  objects.dispose()
})

test('only the newly struck channel glows on a multi-hit skin, including a repeat hit and late join',()=>{
  const id=100000,c=chunkById(id)
  const fire=(list,x)=>cutChannel(c,list,null,{
    localFrom:{x,y:.25,z:-10},localHit:{x,y:.25,z:-c.d/2}
  },2,25,false)
  const index=breachIndex(chunkById)
  const hit=[{type:'fracture',target:id,amount:25}]
  const first=fire(undefined,-c.w*.4)
  const second=fire(first,c.w*.4)
  assert.equal(second.length,2)
  const times=()=>{
    const data=index.uniforms.breachData.value.image.data
    const link=index.instances.get(id)*4
    return [data[link+2],data[link-3]]
  }
  index.update([[id,25,first]],1,hit)
  index.update([[id,50,second]],8,hit)
  assert.deepEqual(times(),[1,8])
  const third=fire(second,-c.w*.4)
  index.update([[id,75,third]],10,hit)
  assert.deepEqual(times(),[10,8])
  index.update([[id,75,third.slice()]],11,[])
  assert.deepEqual(times(),[-100,-100])
  index.dispose()
})

test('a downhill plinth is removed only where the collision layout supplies it', () => {
  const index = breachIndex(id => ({
    x:0, y:9, z:0, w:8, h:8, d:8, hp:1, faces:63,
    plinth:id===1 ? -3 : undefined,
  }))
  index.update([[1,1]])
  assert.equal(sample(index.uniforms,0,-2.9,0),1)
  assert.equal(sample(index.uniforms,0,-3.1,0),0)
  assert.equal(sample(index.uniforms,0,15.7,0,true),1)
  index.update([[2,1]])
  assert.equal(sample(index.uniforms,0,4.9,0),0)
  index.dispose()
})

test('one scene shares a mask across colour and depth without affecting another scene', () => {
  const scene = new Scene(), scene2 = new Scene()
  const field = createBreachField(scene), second = createBreachField(scene2)
  assert.equal(field,createBreachField(scene))
  const mesh = new Mesh()
  field.mesh(mesh,undefined,true)
  const custom = new MeshStandardMaterial()
  custom.customProgramCacheKey = ()=>'existing'
  custom.onBeforeCompile = shader=>{ shader.uniforms.existing = {value:17} }
  field.patch(custom,'vLmWorld')
  field.patch(custom,'vLmWorld')
  function compile(material,kind) {
    const shader = {...ShaderLib[kind],uniforms:{}}
    material.onBeforeCompile(shader)
    assert.match(shader.fragmentShader,/surfaceDamage = breachAt/)
    return shader
  }
  const depth = compile(mesh.customDepthMaterial,'depth')
  const color = compile(mesh.material,'basic')
  const landmark = compile(custom,'standard')
  const otherMaterial=second.patch(new MeshStandardMaterial())
  const other = compile(otherMaterial,'standard')
  assert.match(depth.vertexShader,/vBreachPoint = \(modelMatrix/)
  assert.match(depth.fragmentShader,/breachAt\(vBreachPoint,true\)/)
  assert.doesNotMatch(depth.fragmentShader,/breachFinish/)
  assert.match(color.fragmentShader,/breachFinish/)
  assert.match(landmark.fragmentShader,/surfaceDamage = breachAt\(vLmWorld,false\)/)
  assert.equal(landmark.uniforms.existing.value,17)
  assert.match(custom.customProgramCacheKey(),/^existing\|breach-/)
  field.update({damageChunks:[[1,chunkById(1).hp]]})
  assert.equal(depth.uniforms.breachData,color.uniforms.breachData)
  assert.equal(depth.uniforms.breachData,landmark.uniforms.breachData)
  assert.ok(color.uniforms.breachMask.value>0)
  assert.equal(other.uniforms.breachMask.value,-1)
  second.dispose()
  assert.equal(scene2.userData.breachField,undefined)
  assert.equal(scene.userData.breachField,field)
  field.dispose()
  assert.equal(scene.userData.breachField,undefined)
  mesh.customDepthMaterial.dispose()
  mesh.material.dispose()
  mesh.geometry.dispose()
  custom.dispose()
  otherMaterial.dispose()
})

test('raised infill panels cut the measured face without tearing holes in neighbouring offices',()=>{
  const index=breachIndex(chunkById)
  for(let id=30340;id<=30343;id++) {
    const {x,y,z,w,h,hp}=chunkById(id)
    index.update([[id,hp]])
    assert.equal(sample(index.uniforms,x,y+h/2,z,true),1)
    assert.equal(sample(index.uniforms,x,y+h/2+.2,z,true),0)
    assert.equal(sample(index.uniforms,x+w/2+.2,y,z,true),0)
  }
  index.dispose()
})

test('ground asphalt craters encode negative hi.w in [-1, 0) and never discard in GLSL', () => {
  const craterChunk = {
    id: 300_123, building: 0, hp: 60, glass: false, faces: 63,
    crater: true, kind: 'road', x: 12, y: -0.95, z: -24, w: 4.6, h: 1.6, d: 4.6,
  }
  const index = breachIndex(id => (id === craterChunk.id ? craterChunk : null))

  function rawStrength({ breachMask, breachData }, x, y, z) {
    if (breachMask.value < 0) return 0
    const data = breachData.value.image.data
    const hash = Math.imul(Math.floor(x / 12), 73856093) ^ Math.imul(Math.floor(y / 24), 19349663) ^
      Math.imul(Math.floor(z / 12), 83492791)
    for (let i = 4 * data[hash & breachMask.value]; i > 0; i = 4 * data[i + 3]) {
      if (x >= data[i] && y >= data[i + 1] && z >= data[i + 2] &&
          x <= data[i + 4] && y <= data[i + 5] && z <= data[i + 6]) {
        return data[i + 7]
      }
    }
    return 0
  }

  // Partial crater damage -> -0.5
  index.update([[craterChunk.id, 30]])
  assert.equal(rawStrength(index.uniforms, 12, -0.95, -24), -0.5)

  // Full / clamped crater damage -> -1.0 (strictly negative, never triggers discard)
  index.update([[craterChunk.id, 60]])
  assert.equal(rawStrength(index.uniforms, 12, -0.95, -24), -1)
  index.update([[craterChunk.id, 120]])
  assert.equal(rawStrength(index.uniforms, 12, -0.95, -24), -1)

  // Verify GLSL crater branch exists and sits outside the hi.w >= 1 discard block
  assert.match(breachLookup, /if\s*\(hi\.w>=1\.\)\s*\{\s*if\s*\(edge<=0\.\)\s*discard;/)
  assert.match(breachLookup, /else if\s*\(hi\.w<0\.\)/)
  const craterBranch = breachLookup.slice(breachLookup.indexOf('else if (hi.w<0.)'))
  const nextElse = craterBranch.indexOf('else if (edge<')
  assert.ok(nextElse > 0 && !craterBranch.slice(0, nextElse).includes('discard'), 'crater branch must never discard')

  // Verify breachFinish includes pitCore darkening
  const scene = new Scene()
  const field = createBreachField(scene)
  const mat = field.patch(new MeshStandardMaterial())
  const shader = { ...ShaderLib.standard, uniforms: {} }
  mat.onBeforeCompile(shader)
  assert.match(shader.fragmentShader, /pitCore/)

  mat.dispose()
  field.dispose()
  index.dispose()
})

test('collapsed sectionLost bay under erased upper storey AABB-erases while standing breach stays circular; DoubleSide interior shading holds', async () => {
  const { readFileSync } = await import('node:fs')
  const { chunkNeighbor } = await import('./chunk-layout.mjs')
  const { sectionLost } = await import('./impact-support.mjs')
  const id = 55, c = chunkById(id), above = chunkNeighbor(id, 4)
  const list = cutChannel(c, undefined, { x: c.x, y: c.y, z: c.z - 20 }, { x: c.x, y: c.y, z: c.z - c.d / 2 }, 8, c.hp, true)
  assert.equal(sectionLost(c, list), true)
  const index = breachIndex(chunkById)
  // Standing pierced cell (upper storey intact): stays in channel mode (corner NOT AABB-erased).
  index.update([[id, c.hp, list]])
  const cx = c.x + c.w * 0.45, cz = c.z + c.d * 0.45
  assert.equal(sample(index.uniforms, cx, c.y, cz), 0)
  // Same cell once storey directly above is AABB-erased (!row[2]): switches to full AABB erasure while row[2] stays preserved.
  const rows = [[id, c.hp, list], [above, chunkById(above).hp]].sort((a, b) => a[0] - b[0])
  index.update(rows)
  assert.equal(sample(index.uniforms, cx, c.y, cz), 1)
  assert.equal(rows.find(r => r[0] === id)[2], list)
  index.dispose()

  const skylineSrc = readFileSync(new URL('./skyline.mjs', import.meta.url), 'utf8')
  const skylineGlassSrc = readFileSync(new URL('./skyline-glass.mjs', import.meta.url), 'utf8')
  const coverSrc = readFileSync(new URL('./cover.mjs', import.meta.url), 'utf8')
  const surveyLightSrc = readFileSync(new URL('./survey-light.mjs', import.meta.url), 'utf8')
  const breachChannelSrc = readFileSync(new URL('./breach-channel.mjs', import.meta.url), 'utf8')
  assert.match(skylineSrc, /side:\s*DoubleSide/)
  assert.match(coverSrc, /side:\s*T\.DoubleSide/)
  assert.match(skylineGlassSrc, /if\s*\(!gl_FrontFacing\)/)
  assert.equal((skylineGlassSrc.match(/#include <tonemapping_fragment>/g) || []).length, 1)
  assert.match(surveyLightSrc, /if\s*\(!gl_FrontFacing\)/)
  assert.equal((surveyLightSrc.match(/\/\* before facade lighting \*\//g) || []).length, 1)
  assert.match(breachChannelSrc, /else if \(gl_FrontFacing\)/)
  assert.match(breachChannelSrc, /float endH=/)
  assert.match(breachChannelSrc, /slabBand/)
  assert.match(breachChannelSrc, /1\.02\*mouth\.w\*mouth\.w/)
})
