import * as T from 'three'
import fan from '../fans.json' with {type:'json'}
import { batchedPalette } from '../stage/effects.js'
import { lightRig } from './armament-optics-material.mjs'

const ice=[.107,.649,1],white=[.78,.97,1.04],rose=[1,.067,.439],shield=[.444,.771,1]
const SIGNS=[-1,1]
const ease=T.MathUtils.smoothstep
const gate=(t,a,b,c,d)=>ease(t,a,b)*(1-ease(t,c,d))
const world=(out,node,x,y,z)=>out.set(x,y,z).applyMatrix4(node.matrixWorld)

// Reuse the display's brush at the emitter body as well as the light at
// the tip. Cold outlines stay on the carrier as its green beam travels.
// Pre-allocate batched glow/stroke buffers (2 draw calls total) before
// layer.connect() so R mode shifts, DRAGOON rail launches, and Wings of Light
// flares cause 0 stalls and 0 runtime mesh allocations.
export function edgeOptics(scene){
  const layer=lightRig(scene),eye=new T.PerspectiveCamera()
  const brush=batchedPalette(layer.group,eye,36,44),a=new T.Vector3(),b=new T.Vector3(0,0,1)
  eye.position.x=1
  layer.connect()
  brush.clear()
  function draw(camera,pilot,me,time,scale,quiet){
    const nodes=pilot.byName,cue=pilot.mesh.userData.cue,wol=pilot.mesh.userData.gear?.wol
    const clock=cue?.time??time
    layer.gain.value=quiet?.65:1.15
    eye.position.copy(camera.position)
    eye.quaternion.copy(camera.quaternion)
    if(me.guard){
      for(let si=0;si<2;++si){
        const sign=SIGNS[si]
        const side=sign<0?'.R':'.L'
        const panel=nodes['Halo'+side]
        if(!panel||panel.scale.x<.01)continue
        for(let xi=0;xi<2;++xi){
          const x=SIGNS[xi]
          world(a,panel,x*.99,.021,.02)
          brush.glow(a,1.46*scale,shield,.274,clock,x*.32)
        }
      }
      brush.flush()
      return
    }
    const auroraK=cue?.clip==='Aurora'?gate(clock,1.12,1.41,4.487,4.869):0
    const hasWol=Boolean(wol&&(wol.jetPower>.02||wol.veilRoot>.02))
    for(let si=0;si<2;++si){
      const sign=SIGNS[si]
      const side=sign<0?'.R':'.L'
      if(cue?.clip==='Rose'){
        const node=nodes['Bloom'+side]
        if(node&&node.getWorldScale(a).y>.001){
          const w=gate(clock,sign<0?.318:.498,sign<0?.584:.874,3.53,3.85)
          world(a,node,0,0,0)
          brush.glow(a,1.41*scale,rose,w*.79,clock,sign*.6)
          world(a,node,0,-.1,0)
          world(b,node,0,3.12,0)
          brush.stroke(a,b,.527*scale,rose,w*1.09,clock,sign,.32)
        }
      }
      if(!hasWol&&auroraK<=.001)continue
      for(let i=0;i<4;i++){
        const podIdx=i+(sign>0?0:4)
        const node=nodes['Plume'+i+side]
        const aX=-sign*fan.flank[i]
        const width=sign*fan.flank[i]*fan.width[i]
        const k=hasWol?Math.max(wol.podJets[podIdx],auroraK):auroraK
        if(node&&node.scale.x>.01&&k>.02){
          const centreX=aX*(fan.offset-fan.profile.heelCentre)*fan.width[i]
          const heelY=fan.profile.heel-.003
          const flick=quiet?1:(.94+.06*Math.sin(time*31+podIdx*1.7)+.04*Math.sin(time*19-podIdx))
          const reach=(.55+k*2.85)*flick
          // Studio wing/flow.js tailPort exhaust nozzle + inner white-hot core.
          world(a,node,centreX,heelY,0)
          world(b,node,centreX,heelY-reach,0)
          brush.glow(a,(.68+1.15*k)*scale,ice,Math.min(1.45,1.25*Math.sqrt(k)),time,i*.17)
          brush.glow(a,(.42+.35*k)*scale,white,.95*k,time,-i*.13)
          brush.stroke(a,b,(.14+.24*k)*scale,ice,1.15*k,time,podIdx+.44,.045)
          world(b,node,centreX,heelY-reach*.64,0)
          brush.stroke(a,b,(.08+.09*k)*scale,white,1.22*k,time,podIdx+3.1,.018)
          // Side slot & cheek attitude vernier jets during rail ejection / braking transit.
          if(!quiet&&hasWol&&wol.auxPower>.05){
            const aux=wol.auxPower*Math.min(1,k*1.2)
            const sx0=aX*(fan.offset-fan.profile.sideCentre)*fan.width[i]
            world(a,node,sx0,.892,0)
            world(b,node,sx0+aX*.36*aux,.892-.82*aux,0)
            brush.glow(a,.42*scale,ice,aux*.78,time)
            brush.stroke(a,b,.075*scale,ice,aux*.88,time,podIdx+7,.035)
            const cx=aX*(fan.offset-fan.profile.cheekCentre)*fan.width[i]
            for(let fi=0;fi<2;fi++){
              const face=SIGNS[fi]
              world(a,node,cx,.229,face*.183)
              world(b,node,cx,.229-.62*aux,face*(.183+.22*aux))
              brush.stroke(a,b,.055*scale,ice,aux*.62,time,podIdx+11+face,.05)
            }
          }
          if(auroraK>.001&&!quiet){
            const lip=width*((fan.profile.tip+fan.profile.outside)*.5-fan.offset)
            world(a,node,width*(fan.profile.heelCentre-fan.offset),fan.profile.heel,0)
            world(b,node,lip,fan.length[i]-fan.socket,0)
            brush.stroke(a,b,.419*scale,ice,auroraK*.791,time,i,.246)
          }
        }
        // Studio wing/rig.js Wings of Light gold-hinge emitter root flare.
        const vProg=hasWol?wol.podVeils[podIdx]:0
        const veilNode=nodes['Veil'+i+side]
        if(vProg>.02&&wol.veilRoot>.02&&veilNode){
          world(a,veilNode,0,.04,0)
          brush.glow(a,(1.05+.65*wol.shock)*scale,ice,.34*vProg+.65*wol.shock*vProg,time,i*.23)
        }
      }
    }
    brush.flush()
  }
  return {draw,clear:brush.clear,dispose:layer.dispose}
}
