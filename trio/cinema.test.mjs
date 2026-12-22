import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {Group,PerspectiveCamera,Vector3} from 'three'
import {cinema} from './cinema.js'
import shots from './cinema.json' with {type:'json'}

// Resolve the same radiator dependencies used by the three action scores.
const hook=registerHooks({
  resolve(key,context,next){
    if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
    return next(key==='./stage/effects'?'./stage/effects.js':key,context)
  }
})
const {library}=await import('./library.js').finally(()=>hook.deregister())

function fixture(unit){
  const camera=new PerspectiveCamera(26,16/9,.3,80)
  const controls={target:new Vector3(),enabled:true,autoRotate:false,enableDamping:true}
  const n={HandR:new Group(),CannonFold:new Group()}
  const track=cinema(unit,camera,controls,{n})
  const clip=id=>library[unit].actions.find(a=>a.id===id)
  function sample(id,t,rect){
    assert.ok(track(clip(id),t,rect))
    camera.updateMatrixWorld(true)
    return [...camera.matrixWorld.elements,...camera.projectionMatrix.elements,...controls.target]
  }
  return {camera,controls,n,track,sample}
}

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)

for(const [unit,{actions}] of Object.entries(library)){
  test(unit+' has an ordered, reversible shot list for each playable action',()=>{
    const {camera,sample}=fixture(unit)
    assert.deepEqual(Object.keys(shots[unit]).sort(),actions.map(c=>c.id).sort())
    for(const clip of actions){
      const rows=shots[unit][clip.id]
      assert.equal(rows[0][0],0)
      let previous=-1
      for(const row of rows){
        const start=row[0]
        assert.ok(start>previous&&start<clip.duration)
        previous=start
        assert.ok(row[10]>0&&row[10]<=16/9)
        const first=sample(clip.id,start)
        assert.ok(first.every(Number.isFinite))
        close(camera.getEffectiveFOV(),row[11]?.fov??26)
        sample(clip.id,clip.duration,{r:.31,t:.12,b:.2})
        assert.deepEqual(sample(clip.id,start),first)
      }
      assert.deepEqual(sample(clip.id,-.01),sample(clip.id,0))
      assert.deepEqual(sample(clip.id,clip.duration+1),sample(clip.id,clip.duration))
    }
  })
}

test('shot positions and effective lenses match the widescreen edit',()=>{
  for(const [unit,id,t,eye,angle] of [
    ['destiny','idle',1.5,[3.55732128,2.08191447,17.9075276],26],
    ['destiny','blast',92/60,[-4.36012991,3.19187927,25.90960717],26],
    ['destiny','cannon',2.5,[2.43798302,-1.27842159,7.30384453],61.42967],
    ['infinite-justice','arrival',2.5,[6.53179175,3.34518878,20.93648662],26],
    ['legend','crossFire',2,[3.48943128,4.72774113,6.22269247],26]
  ]){
    const {camera,sample}=fixture(unit)
    sample(id,t)
    close(camera.position.distanceTo(new Vector3(...eye)),0)
    close(camera.getEffectiveFOV(),angle)
    assert.equal(camera.fov,26)
  }
})

test('follow shots use current world transforms, including rotated joint parents',()=>{
  const {n,controls,sample}=fixture('destiny')
  const root=new Group()
  root.add(n.HandR,n.CannonFold)
  root.position.set(-.6,.1,1.2)
  root.rotation.y=Math.PI/2
  for(const [id,key,t,weight] of [['arondight','HandR',2,.5],['cannon','CannonFold',1,.62]]){
    root.updateMatrixWorld()
    sample(id,t)
    const previous=controls.target.clone()
    n[key].position.z+=2
    root.updateMatrixWorld()
    sample(id,t)
    close(controls.target.x-previous.x,weight*2)
    close(controls.target.y,previous.y)
    close(controls.target.z,previous.z)
  }
})

test('mobile and panel insets leave a stable shot centre without changing perspective',()=>{
  const {camera,controls,sample}=fixture('destiny')
  const full=sample('blast',1)
  const position=camera.position.clone()
  for(const [w,h,l,r,t,b] of [[320,650,14,14,92,112],[768,768,10,385,74,91],[2520,1080,0,0,0,0]]){
    camera.aspect=w/h
    const rect={l:l/w,r:r/w,t:t/h,b:b/h}
    sample('blast',1,rect)
    const projected=controls.target.clone().project(camera)
    close(projected.x,(l-r)/w)
    close(projected.y,(b-t)/h)
    close(camera.position.distanceTo(position),0)
    // At the peak spread this shot needs a 1.45-wide image per unit height.
    close(camera.zoom,Math.min((w-l-r)/h/1.45,(h-t-b)/h))
    const zoom=camera.zoom
    sample('blast',.2,rect)
    close(camera.zoom,zoom)
  }
  camera.aspect=16/9
  assert.deepEqual(sample('blast',1),full)
})

test('ride leaves room for the jet plume behind the bottom controls',()=>{
  const {camera,sample}=fixture('infinite-justice')
  const full=sample('ride',.4)
  const rect={t:.12,b:.2}
  sample('ride',.4,rect)
  const safeHeight=1-rect.t-rect.b
  // The plume extends 11.5% beyond the widescreen crop on this pass.
  assert.ok(camera.zoom*1.116<safeHeight)
  assert.deepEqual(sample('ride',.4),full)
})

test('manual orbit stays untouched on invalid clips, times or missing tracking joints',()=>{
  const {camera,controls,n,track}=fixture('destiny')
  camera.position.set(-4,6,18)
  controls.target.set(1,2,3)
  const before=camera.toJSON()
  delete n.HandR
  assert.equal(track({id:'arondight',duration:7.8},2),false)
  assert.equal(track({id:'idle',duration:4},NaN),false)
  assert.equal(track({id:'idle',duration:0},0),false)
  assert.equal(track({id:'constructor',duration:1},0),false)
  assert.equal(track(undefined,0),false)
  assert.deepEqual(camera.toJSON(),before)
  assert.deepEqual(controls,{target:new Vector3(1,2,3),enabled:true,autoRotate:false,enableDamping:true})
})
