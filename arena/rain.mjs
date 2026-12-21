import * as T from 'three'
import {drops,currents,splashSide,splashes,mist} from './rain-streaks.mjs'
import {scud} from './rain-scud.mjs'
import {lightning} from './rain-strike.mjs'

function quad(){
  const geo=new T.InstancedBufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([
    -1,-1,0,1,-1,0,1,1,0,-1,1,0,
  ],3))
  geo.setIndex([0,1,2,0,2,3])
  return geo
}

// A tileable turbulent density field. Sampling linear mip levels keeps
// distant spray smooth on low-resolution screens without extra shader octaves.
function vapourMap(random){
  const size=128
  const data=new Uint8Array(size*size)
  for(let cells=4;cells<=64;cells*=2){
    const noise=Float32Array.from({length:cells*cells},random)
    const at=(x,y)=>noise[(y%cells)*cells+(x%cells)]
    const smooth=x=>x*x*(3-2*x)
    for(let i=0;i<data.length;i++){
      const u=(i%size)*cells/size,v=Math.floor(i/size)*cells/size
      const x=Math.floor(u),y=Math.floor(v)
      const k=smooth(u-x),w=smooth(v-y)
      const top=at(x,y)*(1-k)+at(x+1,y)*k
      const bottom=at(x,y+1)*(1-k)+at(x+1,y+1)*k
      data[i]+=(top*(1-w)+bottom*w)*512/cells
    }
  }
  const texture=new T.DataTexture(data,size,size,T.RedFormat)
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.needsUpdate=true
  return texture
}

export function rain(scene){
  let seed=863
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const wind=new T.Vector2(),drift=new T.Vector2(),velocity=new T.Vector3()
  const prev=new T.Vector3(),delta=new T.Vector3()
  const vapour=vapourMap(random)
  const u={
    clock:{value:0},rainAmount:{value:0},flash:{value:0},night:{value:0},rush:{value:0},
    wind:{value:wind},drift:{value:drift},velocity:{value:velocity},vapour:{value:vapour},
  }
  function layer(name,count,[vertexShader,fragmentShader],order){
    const geo=quad()
    geo.setAttribute('seed',new T.InstancedBufferAttribute(Float32Array.from({length:count*4},random),4))
    // Keep velocities independent of initial XYZ or the field collapses to
    // a sheet whenever the cell span equals elapsed time times fall speed.
    geo.setAttribute('grain',new T.InstancedBufferAttribute(Float32Array.from({length:count*3},random),3))
    geo.instanceCount=count
    const mesh=new T.Mesh(geo,new T.ShaderMaterial({
      vertexShader,fragmentShader,uniforms:u,transparent:true,depthWrite:false,
      side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
    }))
    mesh.name=name
    mesh.renderOrder=order
    mesh.visible=false
    mesh.frustumCulled=false
    mesh.userData.noReflection=true
    scene.add(mesh)
    return mesh
  }
  const shower=layer('Rain curtains',6400,drops,35)
  const ripples=layer('Deck splashes',splashSide**2,splashes,32)
  const windLines=layer('Airstreams',175,currents,36)
  const steam=layer('Salt mist',56,mist,33)
  const banks=scud(T,scene)
  const bolt=lightning(scene,u,random,quad)
  const counts=[1400,2200,6400]
  let ready=false,quality=2
  function update(t,dt,camera,weather,state,me){
    u.clock.value=t
    u.rainAmount.value=Math.sqrt(weather.rain)
    u.flash.value=weather.lightning
    u.night.value=weather.night
    wind.set(weather.windX,weather.windZ)
    drift.addScaledVector(wind,dt)
    if(ready&&dt>0&&dt<.25){
      delta.subVectors(camera.position,prev).divideScalar(dt)
      if(delta.lengthSq()<140**2)velocity.lerp(delta,1-Math.exp(-dt*17))
      else velocity.set(0,0,0)
    }else velocity.set(0,0,0)
    prev.copy(camera.position)
    ready=true
    const speed=me&&me.hp>0?Math.hypot(me.vx,me.vy,me.vz):0
    u.rush.value=T.MathUtils.smoothstep(speed,35,66)
    windLines.visible=u.rush.value>.005
    shower.visible=weather.rain>.01
    if(shower.visible){
      shower.geometry.instanceCount=Math.round(counts[quality]*(.35+.65*weather.rain))
    }
    steam.visible=quality>0&&weather.rain>.09&&camera.position.y<65
    ripples.visible=quality>0&&weather.rain>.06&&camera.position.y<25&&
      Math.abs(camera.position.x)<69&&Math.abs(camera.position.z)<85
    bolt.update(t,camera)
    weather.strike?.copy(bolt.strike)
    banks.update(t,weather,camera,quality,drift)
  }
  function setQuality(q){quality=T.MathUtils.clamp(Math.round(q),0,2)}
  function dispose(){
    for(const mesh of [shower,ripples,windLines,steam,bolt.mesh]){
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    banks.dispose()
    vapour.dispose()
  }
  return {update,dispose,setQuality,strike:bolt.strike}
}
