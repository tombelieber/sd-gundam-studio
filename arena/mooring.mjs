import { Color, DynamicDrawUsage, Group, InstancedMesh, MathUtils, Mesh, Object3D, Sphere, Vector3 } from 'three'
import { seaLevel, waveHeight } from './water-height.mjs'
import { marineGeometry } from './mooring-geometry.mjs'
import { berths, vesselSizes } from './mooring-sites.mjs'
import { breakwater, masonry } from './mooring-breakwater.mjs'
import { silhouette } from './mooring-distance.mjs'
import { build as yacht } from './mooring-yacht.mjs'
import { build as speedboat } from './mooring-speedboat.mjs'
import { build as workboat } from './mooring-workboat.mjs'
import { build as sloop } from './mooring-sloop.mjs'
import { build as launch } from './mooring-launch.mjs'
import { build as trawler } from './mooring-trawler.mjs'
import { build as sampan } from './mooring-sampan.mjs'
import { build as houseboat } from './mooring-houseboat.mjs'
import { build as dinghy } from './mooring-dinghy.mjs'

const models={yacht,sloop,launch,speedboat,sampan,workboat,trawler,houseboat,dinghy}
const bowHeights={yacht:2,sloop:1.4,workboat:1.48,houseboat:1.58,sampan:1.07,launch:1.33,trawler:2.67}
function detailed(b,type) {
  models[type](b)
  const y=bowHeights[type]
  if(!y)return
  const z=vesselSizes[type][0]*.5-.19
  const x=type==='sampan'?-.44:.49
  b.beam([0,y,z-.84],[x*.7,.36,z-.28],.031,0xba9c76)
  b.beam([x*.7,.36,z-.28],[x,.26,z],.03,0x735c42)
  b.cylinder(x,.075,z,.171,.126,.21,0xf16625,7)
  b.cylinder(x,.194,z,.068,.168,.091,0xf6e7bd,7)
  b.cylinder(x,.258,z,.045,.054,.065,0x523e28,5)
}
const centre=new Sphere(new Vector3(397,-1,123),78)
const byPriority=(a,b)=>a.priority-b.priority

// Reference each hull to the same wave spectrum and near-field taper as the
// water. The mooring line permits a small amount of yaw and limits the roll.
function floatAt(object,p,distance,t,weather,breeze) {
  const {x,z,s,c,scale,phase,yaw}=p
  const fade=1-MathUtils.smoothstep(distance,7,34)
  const wind=Math.sin(phase+t*.43)*(.006+breeze*.013)
  const lee=MathUtils.clamp((weather.windX*c-weather.windZ*s)/15,-1,1)
  let y=seaLevel, pitch=0, roll=0
  if(fade>0){
    const L=p.length*.65,W=p.width*.76
    const fore=waveHeight(x+L*s,z+L*c,t,weather)
    const aft=waveHeight(x-L*s,z-L*c,t,weather)
    const left=waveHeight(x-W*c,z+W*s,t,weather)
    const right=waveHeight(x+W*c,z-W*s,t,weather)
    y+=(.25*(fore+aft+left+right)-seaLevel)*fade
    pitch=MathUtils.clamp((aft-fore)*.37/L,-.115,.115)*fade
    roll=MathUtils.clamp((right-left)*.24/W,-.075,.075)*fade
  }
  object.position.set(x,y,z)
  object.rotation.set(pitch,yaw+wind,roll-.009*lee+.004*Math.sin(t*1.2+phase),'YXZ')
  object.scale.setScalar(scale)
  object.updateMatrix()
}

export function moorings(scene,paint) {
  const group=new Group(), transform=new Object3D(), volume=new Sphere()
  const candidates=[]
  group.name='Causeway Bay Typhoon Shelter'
  group.visible=false
  scene.add(group)
  let quality=2, cohorts, wall, stones
  function surface(name,draw) {
    const m=new Mesh(marineGeometry(draw,draw===masonry?-4:0),paint)
    m.name=name
    group.add(m)
    return m
  }
  function batch({type,sites},detail) {
    const full=detail||type==='dinghy'
    const g=marineGeometry(b=>(full?detailed:silhouette)(b,type),0,!full)
    const m=new InstancedMesh(g,paint,sites.length)
    m.name='Moored • '+type+(full?'':' • distant')
    m.frustumCulled=false
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.setColorAt(0,new Color())
    m.instanceColor.setUsage(DynamicDrawUsage)
    m.count=0
    group.add(m)
    return m
  }
  function initialize(){
    wall=surface('Breakwater • entrance lights',breakwater)
    const fleet=berths()
    for(const p of fleet){
      const f=Math.sin(7*p.phase),g=Math.cos(3*p.phase)
      p.tint=new Color(.91+.13*f,.93+.08*g,.91-.17*f)
      p.radius=p.type==='sloop'?5.2:Math.hypot(p.length,p.width)+.47
      p.detail=MathUtils.clamp(.81+p.length*.126,.68,1.2)
    }
    cohorts=Object.keys(models).map(type=>({type,sites:fleet.filter(p=>p.type===type)}))
  }
  function finish(m){
    if(!m)return
    m.visible=m.count>0
    if(m.visible){
      m.instanceMatrix.needsUpdate=true
      m.instanceColor.needsUpdate=true
    }
  }
  function update(t,camera,weather,screen,breeze) {
    const eye=camera.position, range=eye.distanceTo(centre.center)
    group.visible=range<250+quality*46&&screen.intersectsSphere(centre)
    if(!group.visible)return
    if(!cohorts)initialize()
    wall.visible=true
    if(range<136&&!stones)stones=surface('Breakwater • armour stone',masonry)
    if(stones)stones.visible=range<136
    const detailRadius=10+quality*5, horizon=165+quality*48
    // Cap work even in dense rafts. Stable ordering and a narrow hysteresis
    // band prevent neighbouring hulls swapping detail level every frame.
    candidates.length=0
    for(const cohort of cohorts){
      if(cohort.near)cohort.near.count=0
      if(cohort.far)cohort.far.count=0
      for(const p of cohort.sites){
        p.visible=false
        volume.center.set(p.x,seaLevel,p.z)
        volume.radius=p.radius
        if(!screen.intersectsSphere(volume))continue
        const distance=eye.distanceTo(volume.center)
        if(distance>horizon||(cohort.type==='dinghy'&&distance>89))continue
        p.visible=true
        p.priority=distance/p.detail-(p.close ? .68 : 0)
        if(p.type!=='dinghy'&&p.priority<detailRadius)candidates.push(p)
        p.close=false
      }
    }
    candidates.sort(byPriority)
    for(let i=0;i<Math.min(candidates.length,4+quality*7);i++)candidates[i].close=true
    for(const cohort of cohorts){
      for(const p of cohort.sites){
        if(!p.visible)continue
        const close=p.close||cohort.type==='dinghy'
        const m=close?(cohort.near??=batch(cohort,true)):(cohort.far??=batch(cohort,false))
        floatAt(transform,p,Math.hypot(eye.x-p.x,eye.z-p.z),t,weather,breeze)
        m.setColorAt(m.count,p.tint)
        m.setMatrixAt(m.count++,transform.matrix)
      }
      finish(cohort.near)
      finish(cohort.far)
    }
  }
  function dispose(){
    group.removeFromParent()
    for(const m of group.children){
      m.geometry.dispose()
      if(m.isInstancedMesh)m.dispose()
    }
    group.clear()
  }
  return {update, dispose, setQuality:q=>{quality=q}}
}
