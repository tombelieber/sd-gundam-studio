import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {terrain} from './terrain.mjs'
import {terrainHeight,relief} from './terrain-height.mjs'
import {orthoShader,orthoKey} from './terrain-ortho.mjs'
import {rimHeight} from './terrain-horizon.mjs'

function texture(flipY=true) {
  return {texture:Object.assign(new T.Texture(),{flipY}),west:-640,east:448,north:-440,south:450}
}

test('Survey registration keeps the north-up alignment across texture orientation and footprint changes',()=>{
  const shader={uniforms:{},fragmentShader:''}
  const local=texture()
  local.outer={...texture(false),west:-1024,east:1194,north:-804,south:964}
  orthoShader(shader,local)
  const {hkBounds,hkBoundsFar,hkGround,hkGroundFar}=shader.uniforms
  assert.equal(hkGround.value,local.texture)
  assert.equal(hkGroundFar.value,local.outer.texture)
  const uv=({value:b},x,z)=>[(x-b.x)*b.z,(z-b.y)*b.w]
  assert.deepEqual(uv(hkBounds,-640,-440),[0,1])
  assert.deepEqual(uv(hkBounds,448,450),[1,-0])
  assert.deepEqual(uv(hkBoundsFar,-1024,-804),[0,0])
  assert.deepEqual(uv(hkBoundsFar,85,80),[.5,.5])
  assert.equal(orthoKey(local),'dual')
  assert.equal(orthoKey({outer:local.outer}),'single')
  assert.equal(orthoKey(),'none')
  assert.throws(()=>orthoShader(shader,{...local,east:local.west}),/Invalid orthophoto/)
})

test('Distant islands and the visual rim meet without altering the flight or foothill survey',()=>{
  const {width,depth}=relief[1]
  const s=new T.Scene(),system=terrain(s)
  const far=s.getObjectByName('Outlying islands and New Territories').geometry.attributes.position
  let joints=0
  for(let i=0;i<far.count;i++) {
    const x=far.getX(i),z=far.getZ(i)
    if(Math.abs(x)>width || Math.abs(z)>depth) continue
    assert.ok(Math.abs(x)===width || Math.abs(z)===depth)
    assert.ok(Math.abs(rimHeight(x,z)-far.getY(i))<.0001)
    joints++
  }
  assert.ok(joints>45)
  for(let x=-1900;x<1900;x+=16) for(let z=-1600;z<=1600;z+=16) {
    assert.equal(rimHeight(x,z),terrainHeight(x,z))
  }
  system.dispose()
})

// Rounded positions and half-unit widths can make neighbouring footprints
// intersect even when the source polygons were separate. Check the actual
// rendered rotations along each of the four separating axes.
function checkNeighbours(mesh) {
  const m=new T.Matrix4()
  const bodies=[]
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m)
    const e=m.elements
    bodies.push({x:e[12],z:e[14],axes:[[e[0],e[2]],[e[8],e[10]]]})
  }
  bodies.sort((a,b)=>a.x-b.x)
  const extent=(body,u,v)=>body.axes.reduce((r,[x,z])=>r+.5*Math.abs(x*u+z*v),0)
  for(let i=0;i<bodies.length;i++) {
    const a=bodies[i]
    for(let j=i+1;j<bodies.length && bodies[j].x<a.x+32;j++) {
      const b=bodies[j],dx=a.x-b.x,dz=a.z-b.z
      if(!dx&&!dz) continue // two wings of a single surveyed structure
      if(Math.abs(dz)>32) continue
      const clear=([u,v])=>Math.abs(u*dx+v*dz)>=extent(a,u,v)+extent(b,u,v)
      assert.ok(a.axes.some(clear)||b.axes.some(clear))
    }
  }
}

test('The distant district bodies and roads clear the entire playable area',()=>{
  const s=new T.Scene(),system=terrain(s)
  const estates=s.getObjectByName('Hillside housing estates')
  const m=new T.Matrix4(),v=new T.Vector3()
  assert.ok(estates.count>2500 && estates.count<9500)
  for(let i=0;i<estates.count;i++) {
    estates.getMatrixAt(i,m)
    assert.ok(m.determinant()>0)
    for(const x of [-.5,.5]) for(const z of [-.5,.5]) {
      v.set(x,0,z).applyMatrix4(m)
      assert.ok(Math.abs(v.x)>560 || Math.abs(v.z)>440)
    }
  }
  const approach=s.getObjectByName('Outlying arterial roads')
  const roads=approach.geometry.attributes.position
  for(let i=0;i<roads.count;i++) {
    assert.ok(Math.abs(roads.getX(i))>560 || Math.abs(roads.getZ(i))>440)
  }
  const full=estates.count
  system.setQuality(0)
  assert.ok(estates.count>=2500 && estates.count<full)
  checkNeighbours(estates)
  assert.equal(approach.visible,false)
  system.setQuality(2)
  assert.equal(estates.count,full)
  assert.equal(approach.visible,true)
  system.dispose()
})

test('Roads and stone shelves hug changes of grade across terrain diagonals',()=>{
  const s=new T.Scene(),system=terrain(s)
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  for(const [name,lo,hi] of [['Jointed volcanic outcrops',-.10,.215],['Outlying arterial roads',-.05,.28]]) {
    const g=s.getObjectByName(name).geometry, v=g.attributes.position
    assert.ok(g.index.count/3<60000)
    for(let i=0;i<g.index.count;i+=3) {
      a.fromBufferAttribute(v,g.index.getX(i))
      b.fromBufferAttribute(v,g.index.getX(i+1))
      c.fromBufferAttribute(v,g.index.getX(i+2))
      const x=(a.x+b.x+c.x)/3,z=(a.z+b.z+c.z)/3
      const separation=(a.y+b.y+c.y)/3-terrainHeight(x,z)
      assert.ok(separation>=lo && separation<=hi)
    }
  }
  system.dispose()
})

test('Tree volumes cast ground shade, react to weather and leave the draw list behind the camera',()=>{
  const s=new T.Scene(),layer=texture()
  let released=false
  layer.texture.addEventListener('dispose',()=>{released=true})
  const system=terrain(s,layer)
  const canopy=s.getObjectByName('Peak canopy')
  const branches=s.getObjectByName('Hardwood trunks and forks')
  const slopes=s.getObjectByName('Victoria Harbour foothills')
  const crown={uniforms:{},vertexShader:'',fragmentShader:''}
  const ground={uniforms:{},vertexShader:'',fragmentShader:''}
  canopy.material.onBeforeCompile(crown)
  slopes.material.onBeforeCompile(ground)
  assert.equal(ground.uniforms.hkGround.value,layer.texture)
  assert.ok(ground.uniforms.treeShadows.value.image.data.some(x=>x>80))
  assert.equal(canopy.geometry.attributes.position.count,12)
  const cam=new T.PerspectiveCamera(54,1.6,.14,3500)
  cam.position.set(-371,78,263)
  cam.lookAt(-392,77,287)
  cam.updateMatrixWorld()
  const weather={sun:new T.Vector3(.9,.4,-.23),windX:4,windZ:1,wet:0}
  system.update(0,.02,cam,weather)
  const high=canopy.geometry.instanceCount
  assert.ok(high>500 && high<canopy.geometry.attributes.crown.count)
  assert.ok(branches.count>0 && branches.count<=540)
  const breeze=crown.uniforms.sway.value.clone()
  system.setQuality(0)
  weather.sun.x=-.85
  weather.wet=1
  system.update(.4,.02,cam,weather)
  assert.ok(canopy.geometry.instanceCount>0 && canopy.geometry.instanceCount<high)
  assert.equal(branches.count,0)
  assert.ok(!breeze.equals(crown.uniforms.sway.value))
  assert.equal(crown.uniforms.lightDir.value.x,-.85)
  assert.equal(ground.uniforms.reliefWet.value,1)
  cam.position.set(-201,152,-405)
  cam.lookAt(-32,8,-1055)
  cam.updateMatrixWorld()
  system.update(.7,.02,cam,weather)
  assert.equal(canopy.geometry.instanceCount,0)
  system.dispose()
  assert.equal(released,false)
  layer.texture.dispose()
})
