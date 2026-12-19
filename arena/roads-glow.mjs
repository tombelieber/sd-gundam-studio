import * as T from 'three'
import { vertexShader, fragmentShader } from './roads-headlights.mjs'
import { LAMP_ID_BASE, TRANSIT_ID_BASE, fixtureDamage } from './static-props.mjs'

export function streetGlow(group,lighting,lamps,signals,stops=0) {
  const capacity=1032
  const geo=new T.InstancedBufferGeometry()
  const data=[],index=[]
  // Contact, two beams, two pairs of lamps and reflections. Extra
  // tyre ribbons are submitted only on the top quality tier during rain.
  for (let k=0;k<11;k++) {
    const i=4*k
    data.push(-1,-1,k,1,-1,k,1,1,k,-1,1,k)
    index.push(i,i+1,i+2,i,i+2,i+3)
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(data,3))
  geo.setIndex(index)
  function attribute(name) {
    const attr=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
    attr.setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,attr)
    return attr
  }
  const centres=attribute('lightCentre'),axes=attribute('lightAxis')
  const mat=new T.ShaderMaterial({
    vertexShader,fragmentShader,uniforms:lighting.uniforms,
    blending:T.CustomBlending,blendEquation:T.AddEquation,
    blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
    depthWrite:false,transparent:true,side:T.DoubleSide
  })
  mat.forceSinglePass=true
  const mesh=new T.Mesh(geo,mat)
  mesh.frustumCulled=false
  mesh.name='Street light · contact, beams, rain reflections'
  mesh.visible=false
  group.add(mesh)
  let n=0
  function add(x,y,z,type,dx,dy,dz,command) {
    if (n>=capacity) return
    centres.setXYZW(n,x,y,z,type)
    axes.setXYZW(n,dx,dy,dz,command)
    n++
  }
  const lampCount=lamps.length-stops
  return (camera,quality,fleet,frustum,sphere,rows)=>{
    n=0
    const {x,y,z}=camera
    const limit=quality===2 ? 99:quality===1 ? 57:27
    for (let i=0;i<fleet.length;i++) {
      const batch=fleet[i], data=batch.instanceMatrix.array
      const length=i%3===2 ? .878 : i%3===1 ? 1.152 : .46
      const drive=batch.geometry.attributes.drive
      for (let j=0;j<batch.count*16;j+=16) {
        const a=data[j+12],b=data[j+13],c=data[j+14]
        if ((a-x)**2+(b-y)**2+(c-z)**2>limit*limit) continue
        const brake=drive?.array[j/4+1]??0
        const speed=drive?.array[j/4+2]??0
        add(a,b,c,length,data[j+8],data[j+9],data[j+10],brake ? -1:speed)
      }
    }
    if (quality>0) {
      const gone=fixtureDamage(rows)?.gone
      const {uRoadNight,uRoadTime}=lighting.uniforms
      for (let i=0;i<signals.length;i++) {
        const p=signals[i]
        const a=p.x+p.dz*p.offset, c=p.z-p.dx*p.offset
        if ((a-x)**2+(p.y-y)**2+(c-z)**2>limit*limit) continue
        if (gone?.has(TRANSIT_ID_BASE+stops+i)) continue
        sphere.center.set(a,p.y,c)
        if (!frustum.intersectsSphere(sphere)) continue
        const cycle=(uRoadTime.value+p.phase)%18
        const state=cycle<8.4?3:cycle<10?2:1
        const height=.887-state*.081
        add(a-p.dx*p.direction*.016,p.y+height,c-p.dz*p.direction*.016,-state,p.dx,0,p.dz,height)
      }
      if (uRoadNight.value>.01) for (let i=0;i<lamps.length;++i) {
        const lamp=lamps[i]
        const a=lamp[0], b=lamp[1], c=lamp[2]
        if ((a-x)**2+(b-y)**2+(c-z)**2>limit*limit) continue
        if (gone?.has(i<lampCount ? LAMP_ID_BASE+i : TRANSIT_ID_BASE+i-lampCount)) continue
        sphere.center.set(a,b,c)
        if (frustum.intersectsSphere(sphere)) add(a,b,c,0,0,0,0,0)
      }
    }
    const spray=quality===2 && lighting.uniforms.uRoadRain.value>.09
    const low=lighting.uniforms.uRoadNight.value>.05?18:6
    geo.setDrawRange(0,quality===0?low:spray?66:54)
    geo.instanceCount=n
    mesh.visible=n>0
    if (mesh.visible) {
      const count=n*4
      centres.clearUpdateRanges()
      centres.addUpdateRange(0,count)
      centres.needsUpdate=true
      axes.clearUpdateRanges()
      axes.addUpdateRange(0,count)
      axes.needsUpdate=true
    }
  }
}
