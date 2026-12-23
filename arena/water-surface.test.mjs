import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone, BoxGeometry, DirectionalLight, Group, Mesh, PerspectiveCamera, Scene, Vector3, Vector4} from 'three'
import {pilotPressure, seaLevel, waveHeight} from './water-height.mjs'
import {planarMirror} from './water-mirror.mjs'
import {water} from './water.mjs'
import {capillaries,edgeDistance,shoreRadius} from './water-textures.mjs'

const calm = {sun:new Vector3(100,53,-130).normalize(),cloud:.1,night:0,lightning:0,rain:0,windX:2,windZ:1}
const storm = {...calm,windX:13,windZ:6,rain:1,cloud:1}

test('travelling wave spectrum responds to weather without crossing the flight floor', () => {
  let calmPower=0, stormPower=0
  for (let i=0; i<1500; i++) {
    const x=527*Math.sin(i), z=410*Math.cos(i*.82)
    const low=waveHeight(x,z,i/10,calm)-seaLevel, high=waveHeight(x,z,i/10,storm)-seaLevel
    calmPower+=low*low
    stormPower+=high*high
    assert.ok(Math.abs(high)<.4)
  }
  assert.ok(calmPower>0 && stormPower>calmPower*3)
  assert.notEqual(waveHeight(0,0,0,calm),waveHeight(0,0,1,calm))
})

test('near-water thrust pressure follows the local pilot and clears on death or ascent', () => {
  const p={x:118,z:30,y:-2.6,hp:100,vx:0,vz:-70}
  const uniform=new Vector4()
  assert.deepEqual(pilotPressure(uniform,p).toArray(),[118,30,1,1])
  for(const absent of [null,{...p,y:9},{...p,hp:0}]) {
    assert.equal(pilotPressure(uniform,absent).z,0)
  }
})

test('observer camera or malformed pose cannot send a non-finite displacement to the harbour',()=>{
  const pilot={x:-27,z:-200,y:1.1,hp:100,vx:30,vz:40}
  function inactive(me){
    const out=new Vector4(9,8,7,6)
    assert.equal(pilotPressure(out,me),out)
    assert.deepEqual(out.toArray(),[0,0,0,0])
  }
  inactive(new Vector3(pilot.x,pilot.y,pilot.z))
  for(const field of Object.keys(pilot)) {
    for(const bad of [undefined,NaN,Infinity,-Infinity,null,'1']){
      inactive({...pilot,[field]:bad})
    }
  }
  const amount=pilotPressure(new Vector4(),pilot)
  assert.equal(amount.w,50/67)
  assert.ok(amount.z>0 && amount.z<1)
})

function fixture() {
  const previous={}, shadowMap={enabled:true,autoUpdate:true,needsUpdate:false}
  const renderer={
    extensions:{has:()=>true}, shadowMap, xr:{enabled:false}, autoClear:true,
    state:{buffers:{depth:{setMask(){}}}}, target:previous,
    getRenderTarget(){ return this.target },
    setRenderTarget(t){ this.target=t },
    getActiveCubeFace:()=>0, getActiveMipmapLevel:()=>0,
    getDrawingBufferSize:v=>v.set(1280,720),
    passes:0, render(){ this.passes++ },
  }
  const scene=new Scene(), camera=new PerspectiveCamera(57,16/9,.14,3500)
  camera.position.set(160,4,2)
  camera.lookAt(160,0,-100)
  const glass=new Group(), invisible=new Group()
  invisible.visible=false
  glass.userData.noReflection=invisible.userData.noReflection=true
  scene.add(glass,invisible)
  return {scene,camera,renderer,previous,glass,invisible}
}

test('mirror waits for first shadow map, skips hidden consumers and restores renderer even on failure', () => {
  const {scene,camera,renderer,previous,glass,invisible}=fixture()
  const sun=new DirectionalLight()
  sun.castShadow=true
  scene.add(sun)
  const mirror=planarMirror(scene,renderer,0)
  mirror.update(0,camera,2)
  assert.equal(mirror.active,false)
  assert.equal(renderer.passes,0)
  assert.equal(glass.visible,true)
  sun.shadow.map={}
  renderer.render=(_, reflected)=>{
    assert.equal(reflected.position.y,-4)
    assert.equal(glass.visible,false)
    assert.equal(renderer.shadowMap.autoUpdate,false)
    throw Error('frame failed')
  }
  assert.throws(()=>mirror.update(.1,camera,2),/frame failed/)
  assert.equal(glass.visible,true)
  assert.equal(invisible.visible,false)
  assert.equal(renderer.shadowMap.autoUpdate,true)
  assert.equal(renderer.target,previous)
  mirror.dispose()
})

test('rapid camera cuts update the sea despite pass throttling, low quality suspends it', () => {
  const {scene,camera,renderer}=fixture()
  const initial=scene.children.length
  const w=water(scene,renderer)
  const frame=t=>w.update(t,1/60,camera,calm)
  frame(0)
  assert.ok(w.reflection.active)
  assert.ok(w.reflection.matrix.elements.every(Number.isFinite))
  frame(.01)
  assert.equal(renderer.passes,1)
  camera.position.set(110,54,-35)
  frame(.02)
  assert.equal(renderer.passes,2)
  w.setQuality(0)
  frame(.05)
  assert.equal(w.reflection.active,false)
  assert.equal(renderer.passes,2)
  w.dispose()
  assert.equal(scene.children.length,initial)
})

test('a translated camera reprojects a stationary skyline point using the oblique depth row', () => {
  const {scene,camera,renderer}=fixture()
  const mirror=planarMirror(scene,renderer,seaLevel,true)
  mirror.update(0,camera,2)
  // The flat water intercept is one third of the way to this building from
  // the reflected eye at (160,-10,2). Move the camera one unit to the right.
  const wall=new Vector4(160,11,-88,1).applyMatrix4(mirror.matrix)
  const uv=wall.clone().multiplyScalar(1/wall.w)
  assert.ok(uv.z>0&&uv.z<1)
  camera.position.x+=1
  mirror.update(.01,camera,2)
  assert.equal(renderer.passes,1)
  const p=new Vector4(160+2/3,seaLevel,-28,1).applyMatrix4(mirror.matrix)
  const ratio=p.w*mirror.depthRow.dot(uv)
  assert.ok(Math.abs(ratio-1/3)<1e-6)
  p.addScaledVector(mirror.delta,1-ratio)
  assert.ok(Math.abs(p.x/p.w-uv.x)<1e-6)
  assert.ok(Math.abs(p.y/p.w-uv.y)<1e-6)
  mirror.update(.05,camera,2)
  assert.equal(mirror.delta.lengthSq(),0)
  assert.equal(renderer.passes,2)
  mirror.dispose()
})

test('mirror uses a cheaper pose mesh only for the auxiliary pass and restores on failure', () => {
  const {scene,camera,renderer}=fixture()
  const high=new BoxGeometry(1,1,1,3,3,3), low=new BoxGeometry()
  const pilot=new Mesh(high)
  pilot.userData.reflectionGeometry=low
  scene.add(pilot)
  const mirror=planarMirror(scene,renderer,seaLevel,true)
  renderer.render=()=>assert.equal(pilot.geometry,low)
  mirror.update(0,camera,2)
  assert.equal(pilot.geometry,high)
  renderer.render=()=>{throw Error('lost')}
  assert.throws(()=>mirror.update(1,camera,2),/lost/)
  assert.equal(mirror.active,false)
  assert.equal(pilot.geometry,high)
  pilot.geometry=low
  pilot.userData.reflectionGeometry=high
  renderer.render=()=>assert.equal(pilot.geometry,low)
  mirror.update(2,camera,2)
  assert.equal(pilot.geometry,low)
  mirror.dispose()
  high.dispose()
  low.dispose()
  pilot.material.dispose()
})

test('the distance texture follows the mooring wall between survey points', () => {
  const edge=edgeDistance()
  const {data,width,height}=edge.image
  const distance=(x,z)=>shoreRadius*(1-data[(z+height/2)*width+x+width/2]/255)
  for (const x of [48,50,53,55]) {
    assert.ok(Math.abs(distance(x,14)-(x-48+.5))<.02)
  }
  assert.equal(distance(58,14),shoreRadius)
  assert.equal(distance(-width/2,0),shoreRadius)
  edge.dispose()
})

test('shore spray reuses a bounded allocation during flight and disables at altitude', () => {
  const {scene,camera,renderer}=fixture()
  const sea=water(scene,renderer)
  const points=scene.children.find(o=>o.isPoints)
  const {geometry}=points
  const buffer=geometry.attributes.position.data
  const attrs=buffer.array
  const frame=t=>sea.update(t,1/60,camera,storm)
  let max=0
  for(let i=-18;i<=18;i++) for(let j=-14;j<=14;j++) {
    camera.position.set(i*32,3,j*32)
    frame((i+18)+(j+14)/30)
    assert.ok(geometry.drawRange.count<=buffer.count)
    assert.equal(buffer.array,attrs)
    if (points.visible) max=Math.max(max,geometry.drawRange.count)
  }
  assert.ok(max>0)
  assert.ok(attrs.every(Number.isFinite))
  camera.position.set(-150,55,39)
  frame(40)
  assert.equal(points.visible,false)
  camera.position.y=2
  frame(41)
  assert.equal(points.visible,true)
  sea.setQuality(0)
  frame(42)
  assert.equal(points.visible,false)
  sea.dispose()
  assert.equal(points.parent,null)
})

test('capillary drift is unchanged when a frozen instant is drawn again', () => {
  const {scene,camera,renderer}=fixture()
  const sea=water(scene,renderer)
  sea.update(3,.1,camera,storm)
  const wind=scene.children.find(m=>m.isMesh).material.uniforms.uDrift.value
  const before=wind.clone()
  sea.update(3,.1,camera,storm)
  assert.deepEqual(wind,before)
  sea.update(3.1,.1,camera,storm)
  assert.ok(wind.distanceTo(before)>.01)
  sea.update(3,.1,camera,storm)
  assert.deepEqual(wind,before)
  sea.dispose()
})

test('short waves stay detailed without repeating in a coarse texture mip', () => {
  const map = capillaries()
  const {width, height, data} = map.image
  assert.equal(width, height)
  assert.ok(map.generateMipmaps)
  // A single surviving frequency shows up as a foam grid when viewed from
  // above. Sample the second mip and check shifts across the tile interior.
  const size = width/4
  for (const channel of [0,1,3]) {
    const cells = new Float64Array(size*size)
    for (let z=0; z<width; z++) for (let x=0; x<width; x++) {
      cells[(z>>2)*size+(x>>2)] += (data[(z*width+x)*4+channel]/255-.5)/16
    }
    const power = cells.reduce((sum,value) => sum+value*value,0)
    assert.ok(power/cells.length > .005)
    for (let j=0; j<=4; j++) for (let i=-4; i<=4; i++) {
      if (i*i+j*j<4) continue
      let response = 0
      for (let z=0; z<size; z++) for (let x=0; x<size; x++) {
        const u = (size+x+i*size/8)%size, v = (z+j*size/8)%size
        response += cells[z*size+x]*cells[v*size+u]
      }
      assert.ok(Math.abs(response/power)<.30)
    }
  }
  map.dispose()
})

test('coarse mobile gates off planar sea mirror at q<=1 while keeping desktop intact', () => {
  const {scene,camera,renderer}=fixture()
  const mobile=water(scene,renderer,null,{coarseMobile:true})
  assert.equal(mobile.mirrorQuality(0),0)
  assert.equal(mobile.mirrorQuality(1),0)
  assert.equal(mobile.mirrorQuality(2),2)
  mobile.setQuality(1)
  mobile.update(0,1/60,camera,calm)
  assert.equal(mobile.reflection.active,false)
  assert.equal(renderer.passes,0)
  mobile.setQuality(2)
  mobile.update(.2,1/60,camera,calm)
  assert.equal(mobile.reflection.active,true)
  assert.equal(renderer.passes,1)
  mobile.dispose()

  const desktop=water(scene,renderer,null,{coarseMobile:false})
  assert.equal(desktop.mirrorQuality(1),1)
  desktop.setQuality(1)
  desktop.update(.4,1/60,camera,calm)
  assert.equal(desktop.reflection.active,true)
  desktop.dispose()
})

test('mirror hides bone-attached noReflectionChildren without walking bones and restores visibility after render or failure', () => {
  const {scene,camera,renderer}=fixture()
  const rigRoot=new Group()
  const bone=new Bone()
  const activeShield=new Mesh(new BoxGeometry())
  const stowedShield=new Mesh(new BoxGeometry())
  activeShield.visible=true
  stowedShield.visible=false
  activeShield.userData.noReflection=true
  stowedShield.userData.noReflection=true
  bone.add(activeShield,stowedShield)
  rigRoot.add(bone)
  rigRoot.userData.noReflectionChildren=[activeShield,stowedShield]
  scene.add(rigRoot)

  const mirror=planarMirror(scene,renderer,seaLevel,true)
  let seenDuringRender=null
  renderer.render=()=>{
    seenDuringRender={active:activeShield.visible,stowed:stowedShield.visible}
  }
  mirror.update(0,camera,2)
  assert.deepEqual(seenDuringRender,{active:false,stowed:false},'visible bone-attached shields must be hidden during mirror render')
  assert.equal(activeShield.visible,true,'visible bone-attached shield must be restored after mirror render')
  assert.equal(stowedShield.visible,false,'stowed bone-attached shield must remain hidden after mirror render')

  // Failure path must still restore visible bone-attached shield without revealing stowed one
  renderer.render=()=>{
    assert.equal(activeShield.visible,false)
    throw Error('mirror render fault')
  }
  assert.throws(()=>mirror.update(1,camera,2),/mirror render fault/)
  assert.equal(activeShield.visible,true)
  assert.equal(stowedShield.visible,false)
  mirror.dispose()
})
