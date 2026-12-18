import * as T from 'three'
import { suit } from './model.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { locomotion } from './locomotion.mjs'
import { floorAt } from './map.mjs'

const {damp,clamp,smoothstep}=T.MathUtils
const turn=(a,b,f)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*f
function pilot(asset,enemy){
  const rig=suit(asset,enemy)
  const {root,mesh,mat}=rig
  let gestures=sortiePose(rig,asset)
  const motion=locomotion(rig,asset)
  const motionOpts={hero:false,reduced:false}
  let lastYaw=0,initialized=false,walk=0,air=0,tilt=0,run=0,spin=0,strafe=0
  const base=mesh.position.y
  function displayPose(p,state,dt,t,menu,sway){
    root.position.set(p.x,p.y,p.z)
    if(!initialized){lastYaw=p.yaw;initialized=true}
    const change=Math.sin(p.yaw-lastYaw)
    lastYaw=turn(lastYaw,p.yaw,menu?1:1-Math.exp(-dt*20))
    const speed=Math.hypot(p.vx,p.vz)
    const flying=menu||p.dashing||p.y>floorAt(p.x,p.z,0,state.damageChunks,p.y,3.2,state.airspace)+.25
    const drift=clamp((p.vx*Math.cos(p.yaw)+p.vz*Math.sin(p.yaw))/18,-1,1)
    air=damp(air,+flying,10,dt)
    tilt=damp(tilt,menu?0:clamp(speed/34,0,1)*air,8,dt)
    strafe=damp(strafe,drift,10,dt)
    spin=damp(spin,clamp(change*1.8,-.57,.57),10,dt)
    run=damp(run,Math.min(speed/9,1)*(1-air),10,dt)
    walk+=dt*Math.min(16,speed*1.5)
    const roll=Math.sin(walk)
    root.rotation.set(-p.pitch*(.15+.62*tilt)+.27*tilt+run*.12,
      Math.PI-lastYaw,strafe*.3+spin*.62-roll*.045*run,'YXZ')
    mesh.position.y=base+(menu?.05*sway:.045*sway*air)+Math.abs(roll)*run*.08+.06*Number(p.shield>0)
    if(menu){
      root.position.x+=.04*Math.sin(t*1.29)
      root.rotateZ(.032*Math.cos(t*.88))
      root.rotateX(.019*Math.sin(t*1.48))
    }
  }
  function step(p,state,events,dt,t,distance,quality,hero,menu,weather,reduced,visible,hidden){
    if(!p.hp){root.visible=false;initialized=false;return}
    for(const e of events)gestures.event(e,p,state.players,reduced)
    // Keep the view pilot's sockets alive behind the first-person camera.
    root.visible=visible
    mesh.visible=!hidden
    if(!visible){gestures.tick(p,dt);initialized=false;return}
    const sway=Math.sin(t*2.1+p.id)
    const moving=motion&&!menu
    if(moving){
      if(!initialized)motion.reset()
      initialized=true
    }else{
      motion?.reset()
      displayPose(p,state,dt,t,menu,sway)
    }
    if(mat.userData.paintHero)mat.userData.paintHero.value=hero
    const moon=smoothstep(weather.night,.69,1)
    const low=menu?1:Math.max(0,1-Math.abs(p.y)*.13)
    mat.userData.edgeLight.value.set(moon+.39*weather.cloud,
      smoothstep(weather.night,.46,.68),(.2+.17*moon)*low*(1+.12*sway))
    const index=menu?0:hero?(quality===0?1:0):distance<(quality===2?16:9)?1:distance<58?2:3
    mesh.geometry=asset.lod[index]
    mesh.castShadow=index<=2&&distance<65
    const {hit,pulse,glow}=moving
      ?gestures.animate(p,dt,t,false,0,0,0,0,0,reduced)
      :gestures.animate(p,dt,t,menu,run,tilt,walk,spin,air,reduced)
    if(moving){
      motionOpts.hero=hero
      motionOpts.reduced=reduced
      motion.update(p,state,dt,t,motionOpts)
    }
    mat.emissive.setRGB(hit*.87+glow*.03,hit*.38+pulse*.052,glow*.09+p.invuln*.03+pulse*.14)
    gestures.tick(p,dt)
    root.updateMatrixWorld(true)
  }
  function reset(){
    motion?.reset()
    root.visible=initialized=false
    lastYaw=walk=air=tilt=run=spin=strafe=0
    gestures=sortiePose(rig,asset)
    mesh.userData.cue=null
    mesh.userData.gear=null
  }
  return {...rig,step,reset,asset,enemy}
}

export function formation(scene,assets){
  const pilots=[]
  let quality=2
  const view=new T.Frustum(),matrix=new T.Matrix4(),ball=new T.Sphere(new T.Vector3(),5)
  function update(state,events,me,dt,t,camera,menu=false,hideSelf=false,weather={night:0,cloud:0},reduced=false){
    view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(let i=0;i<10;i++){
      const p=state.players[i]
      let m=pilots[i]
      if(!p||p.vacant){if(m?.root.visible)m.reset();continue}
      const asset=assets[p.role]||assets[0]
      const enemy=p.team!==me.team
      if(!m||m.asset!==asset||m.enemy!==enemy){
        m?.dispose()
        m=pilots[i]=pilot(asset,enemy)
        scene.add(m.root)
      }
      ball.center.set(p.x,p.y+1.6,p.z)
      const distance=ball.center.distanceTo(camera.position)
      const hero=me.id===p.id
      const visible=menu||hero||view.intersectsSphere(ball)
      m.step(p,state,events,dt,t,distance,quality,hero,menu,weather,reduced,visible,hero&&hideSelf)
    }
  }
  function prepare(){
    for(const i of [0,1,5]){
      const m=pilots[i]=pilot(assets[0],i===5)
      m.root.visible=false
      scene.add(m.root)
    }
    coatLights(pilots[0].mat,scene.userData.armamentLights)
    return pilots[0]
  }
  function reset(){
    // Never discard compiled material variants when a pilot takes a seat
    // or switches modes. Clear match-specific gestures and motion instead.
    for(const m of pilots)m?.reset()
  }
  function anchor(id,name,out){
    const m=pilots[id],a=m?.anchors[name]
    return a&&m.root.visible?a.getWorldPosition(out??new T.Vector3()):null
  }
  return {update,prepare,reset,anchor,pilot:id=>pilots[id],setQuality(q){quality=q},clear(){for(const p of pilots)p?.dispose();pilots.length=0}}
}
