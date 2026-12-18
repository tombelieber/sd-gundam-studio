import * as T from 'three'
import fan from '../fans.json' with {type:'json'}
import { palette } from '../stage/effects.js'
import { lightRig } from './armament-optics-material.mjs'

const ice=[.107,.649,1],rose=[1,.067,.439],shield=[.444,.771,1]
const SIGNS=[-1,1]
const ease=T.MathUtils.smoothstep
const gate=(t,a,b,c,d)=>ease(t,a,b)*(1-ease(t,c,d))
const world=(out,node,x,y,z)=>out.set(x,y,z).applyMatrix4(node.matrixWorld)

// Reuse the display's brush at the emitter body as well as the light at
// the tip. Cold outlines stay on the carrier as its green beam travels.
export function edgeOptics(scene){
  const layer=lightRig(scene),eye=new T.PerspectiveCamera()
  const brush=palette(layer.group,eye),a=new T.Vector3(),b=new T.Vector3(0,0,1)
  eye.position.x=1
  for(let i=0;i<8;i++){
    brush.glow(a,1,ice,1,0)
    brush.stroke(a,b,.1,ice,1,0)
  }
  layer.connect()
  brush.clear()
  function draw(camera,pilot,me,time,scale,quiet){
    const nodes=pilot.byName,cue=pilot.mesh.userData.cue
    const clock=cue?.time??time
    layer.gain.value=quiet?.65:1.15
    eye.position.copy(camera.position)
    eye.quaternion.copy(camera.quaternion)
    for(let si=0;si<2;++si){
      const sign=SIGNS[si]
      const side=sign<0?'.R':'.L'
      if(me.guard){
        const panel=nodes['Halo'+side]
        if(!panel||panel.scale.x<.01)continue
        for(let xi=0;xi<2;++xi){
          const x=SIGNS[xi]
          world(a,panel,x*.99,.021,.02)
          brush.glow(a,1.46*scale,shield,.274,clock,x*.32)
        }
      }else if(cue?.clip==='Rose'){
        const node=nodes['Bloom'+side]
        if(!node||node.getWorldScale(a).y<.001)continue
        const w=gate(clock,sign<0?.318:.498,sign<0?.584:.874,3.53,3.85)
        world(a,node,0,0,0)
        brush.glow(a,1.41*scale,rose,w*.79,clock,sign*.6)
        world(a,node,0,-.1,0)
        world(b,node,0,3.12,0)
        brush.stroke(a,b,.527*scale,rose,w*1.09,clock,sign,.32)
      }else if(cue?.clip==='Aurora'){
        const k=gate(clock,1.12,1.41,4.487,4.869)
        if(k<=.001)continue
        for(let i=0;i<4;i++){
          const node=nodes['Plume'+i+side]
          if(!node)continue
          const width=sign*fan.flank[i]*fan.width[i]
          const lip=width*((fan.profile.tip+fan.profile.outside)*.5-fan.offset)
          world(a,node,width*(fan.profile.heelCentre-fan.offset),fan.profile.heel,0)
          world(b,node,lip,fan.length[i]-fan.socket,0)
          brush.glow(a,1.72*scale,ice,k*(.985+Math.sin(15*clock+i)*.184),clock,i*.17)
          if(!quiet)brush.stroke(a,b,.419*scale,ice,k*.791,time,i,.246)
        }
      }
    }
  }
  return {draw,clear:brush.clear,dispose:layer.dispose}
}
