import { clamp,seed,tau,V,east,up } from './fx-shapes.mjs'
import { chunkById,chunkBuilding,SINGLE_LAYER_MIN_H } from './destruction.mjs'
import { gridForId } from './chunk-layout.mjs'
import { damageRow } from './impact-body.mjs'
import { SNIPER_INTEREST_RANGE } from './sniper-scope.mjs'
import { isDynamicId } from './dynamic-destructibles.mjs'
import { isRoadCraterId } from './road-craters.mjs'
import { seaLevel } from './water-height.mjs'
import { rubbleMesh } from './demolition-effects-mesh.mjs'
import { fragments,limits } from './demolition-effects-body.mjs'
import { dustClouds } from './demolition-effects-dust.mjs'
import { debrisContacts } from './demolition-effects-contact.mjs'
import { cellStanding, topple } from './demolition-effects-tower.mjs'
import { collapseDust, impactVelocity } from './demolition-effects-crush.mjs'
import { shear, splitFixture, splitPost, splitSpan, woundAt } from './demolition-effects-break.mjs'
import { fixtureDamage, isStaticPropId } from './static-props.mjs'

// The server owns solids. These are transient visual pieces shed from a
// contacted face, never an additional wall for the camera or the pilots.
export function demolitionEffects(scene,released){
  const mesh=rubbleMesh(scene,limits)
  const bodies=Object.keys(limits).map((kind,i)=>fragments(kind,mesh.groups[i]))
  const [walls,stones,glass,towers]=bodies
  const failures=new Map()
  const directIds=new Set()
  const failedIds=new Set()
  const collapseHorizon=SNIPER_INTEREST_RANGE
  const horizDist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
  const wasErased=(g,id,list)=>{const r=damageRow(list,id);return Boolean(r&&r[1]>=g.hp&&!r[2])}
  const hasStandingAbove=(g,id,list)=>{const above=id+g.stride;return above<g.end&&cellStanding(g,above,list)}
  const plumes=[]
  const impulsePool=Array.from({length:24},()=>({kind:'impact',x:0,y:0,z:0,mass:0,speed:0}))
  const impulses=[]
  const collapseFlashes=Array.from({length:4},()=>({x:0,y:0,z:0,radius:0,r:1,g:0.58,b:0.22,intensity:0,life:0,maxLife:1}))
  if(scene?.userData)scene.userData.collapseFlashes=collapseFlashes
  const dust=dustClouds(scene,mesh.uniforms)
  const contacts=debrisContacts(dust,stones,glass)
  const normal=V(),side=V(),vertical=V(),center=V(),first=V(),offset=V()
  const momentum=V()
  let quality=2,reduced=false,prevRows=null,prevTime=null

  function plane(c,e,source,secondary){
    // For progressive failure there is no contact ray. Use an exposed
    // vertical face, preferring the side that faced the original attacker.
    const dx=source.x-c.x,dz=source.z-c.z
    const x=(e.x-c.x)/c.w,y=(e.y-c.y)/c.h,z=(e.z-c.z)/c.d
    if(secondary){
      const score=(bit,v)=>c.faces&bit?v:-Infinity
      const best=Math.max(score(1,dx),score(2,-dx),score(16,dz),score(32,-dz))
      if(best===-Infinity)normal.set(0,1,0)
      else if(best===score(1,dx))normal.set(1,0,0)
      else if(best===score(2,-dx))normal.set(-1,0,0)
      else normal.set(0,0,best===score(16,dz)?1:-1)
    }else if(Math.abs(y)>Math.max(Math.abs(x),Math.abs(z))){
      normal.set(0,Math.sign(y),0)
    }else if(Math.abs(x)>Math.abs(z)){
      normal.set(Math.sign(x),0,0)
    }else normal.set(0,0,Math.sign(z||dz||1))
    if(normal.y)side.copy(east)
    else side.crossVectors(up,normal)
    vertical.crossVectors(normal,side)
    center.set(c.x+.5*c.w*normal.x,c.y+.5*c.h*normal.y,c.z+.5*c.d*normal.z)
    if(secondary)first.copy(center)
    else{
      first.set(e.x,e.y,e.z)
      // A curved or stepped facade can be inset from the cell boundary.
      center.addScaledVector(normal,offset.subVectors(first,center).dot(normal))
    }
    first.addScaledVector(normal,.08)
  }

  function panels(c,key,width,height,delay,secondary,energy,scale,skin){
    const cargo=skin>1
    const columns=secondary||width<1.68||scale<.35?1:width>4?3:2
    const rows=secondary||height<2.65||scale<.35?1:height>5?3:2
    for(let i=0;i<columns*rows;i++){
      const k=key+i*91
      const lag=delay+seed(k+1)*.084
      const b=walls.take(k,-lag,5.68,skin)
      b.defer=secondary
      const x=((i%columns+.5)/columns-.5)*width
      const y=((Math.floor(i/columns)+.5)/rows-.5)*height
      const thickness=cargo?.11:.21+.21*seed(k+2)
      const fragment=secondary?.23+.24*seed(k+5):1
      b.size.set(width/columns*(.63+.36*seed(k+3))*fragment,
        height/rows*(.49+.45*seed(k+4))*fragment,thickness)
      b.p.copy(center).addScaledVector(side,x).addScaledVector(vertical,y)
        .addScaledVector(normal,-.38*thickness)
      b.face.copy(normal)
      const push=(.96+seed(k+5))*(secondary?.72:1+energy)
      b.v.copy(normal).multiplyScalar(push).addScaledVector(side,(i%2?1:-1)*(.42+seed(k+6)))
      b.v.y+=secondary?-.4:seed(k+7)*1.52
      b.rotation.setFromAxisAngle(normal.y?east:up,normal.y?-normal.y*Math.PI/2:Math.atan2(normal.x,normal.z))
      b.axis.copy(side).addScaledVector(normal,seed(k+8)-.5)
        .addScaledVector(vertical,seed(k+9)-.5).normalize()
      b.spin=(1.17+seed(k+10)*4.2)*(secondary?.67:1)
      if(!normal.y){
        b.hinge=(secondary?.28:.134)+seed(k+11)*.109
        b.tip=(.16+seed(k+12)*.48)*Math.min(1,3.6/b.size.y)
      }
    }
  }

  function spray(group,count,key,area,energy,delay,secondary,steel=0,carry,chipScale=1,wet=false){
    const pane=group===glass
    for(let i=0;i<count;i++){
      const k=key+i*43
      const life=wet?.27+.18*seed(k+2):1.63+seed(k+2)*1.74
      const b=group.take(k,-delay-seed(k+1)*.068,life,steel)
      const scale=(.044+seed(k+3)**3*(pane?.31:.57)*energy)*chipScale
      b.size.set(scale,scale*(.53+seed(k+4)*.86),scale*(pane?.021:steel?.11:.39+.43*seed(k+5)))
      const a=seed(k+6)*tau,r=seed(k+7)**.6
      offset.copy(side).multiplyScalar(Math.cos(a)*r).addScaledVector(vertical,Math.sin(a)*r)
      b.p.copy(first).addScaledVector(offset,area)
      const speed=(pane?1.4:1)*energy*(1.1+seed(k+8)*6.4)/(scale+.76)
      b.v.copy(normal).multiplyScalar(speed).addScaledVector(offset,speed*1.35)
      b.v.y+=secondary?-1.8:1.14+2.58*seed(k+9)
      if(wet) b.v.y=Math.min(b.v.y,1.55)
      if(carry)b.v.add(carry)
      b.axis.set(seed(k+10)-.5,seed(k+11)-.5,seed(k+12)-.5).normalize()
      b.rotation.setFromAxisAngle(b.axis,tau*seed(k+13))
      b.spin=(6+seed(k+14)*23)*(reduced?.22:1)
      if(!secondary&&!reduced&&i%5===0)b.heat=1.85*energy
    }
  }

  function fracture(c,e,who,weight,originY,load,rows){
    const secondary=e.amount===0,opened=!e.blocked
    const key=131*c.id+e.weapon*19+Math.round(e.amount)*719
    const cut=woundAt(c,e,rows)
    if(cut){
      normal.set(-cut.dx,-cut.dy,-cut.dz)
      side.crossVectors(Math.abs(normal.y)>.96?east:up,normal).normalize()
      vertical.crossVectors(normal,side)
      first.set(cut.x,cut.y,cut.z).addScaledVector(normal,.045)
    } else plane(c,e,who,secondary)
    const width=Math.abs(normal.x)>.71?c.d:c.w,height=Math.abs(normal.y)>.71?c.d:c.h
    const area=Math.min(width,height)
    if(secondary){
      first.addScaledVector(side,(seed(key+52)-.5)*width*.87)
        .addScaledVector(vertical,(seed(key+47)-.5)*height*.81)
    }
    const delay=secondary?.076+Math.min(.51,Math.max(0,c.y-originY)*.0068):0
    const energy=secondary?.65:(.44+.57*Math.sqrt(clamp(e.amount/127))+(opened?.3:0))
    const count=weight*(secondary?Math.min(1,11/load):1)
    const building=chunkBuilding(c.building)
    const wheel=building?.landmark?.key==='wheel'
    // Keep the struck container's paint, including the offset upper row.
    const rust=(c.building-1+(e.y>=4?3:0))%6===2
    const steel=wheel?3:building?.kind==='cargo'?(rust?3:2):0
    const pane=c.glass && Math.abs(normal.y)<.71
    if(opened&&!reduced) {
      if(cut) shear(walls,cut,key,first,normal,side,vertical,energy,weight,steel||Number(pane))
      else panels(c,key,width,height,delay,secondary,energy,weight,steel||Number(pane))
    }
    const amount=Math.round((opened?secondary?14:36:14)*energy*count)
    const radius=cut?Math.min(1.84,cut.radius*.77):Math.max(.11,Math.min(area*.29,opened?1.85:.61))
    spray(stones,amount,key+336,radius,energy,delay,secondary,steel,undefined,cut?.48:.66)
    if(pane)spray(glass,Math.round(amount*1.47),key+701,radius,energy,delay,secondary)

    const size=cut?.26+Math.min(1.32,cut.radius*.51):opened?secondary?(3.7+.89*area)*(.67+.71*seed(key+29)):1.05+.28*area:1.15
    const lobes=1+Math.round(count*(opened?secondary?2:7:2))
    for(let i=0;i<lobes;i++){
      const k=key+40*i
      const a=tau*(i+.44*seed(k+1))/lobes
      const dist=i?size*(.36+.74*seed(k+2)):0
      offset.copy(side).multiplyScalar(Math.cos(a)*dist).addScaledVector(vertical,Math.sin(a)*dist)
        .addScaledVector(normal,(.41+.68*seed(k+3))*energy)
      const r=size*energy*(i?.4+.44*seed(k+4):1)
      const life=opened?(secondary?2.01:1.34)+seed(k+5)*.78:.86+seed(k+6)*.6
      const heat=i||secondary||reduced?0:energy
      dust.puff(k,first.x,first.y,first.z,offset.x,offset.y+.22,offset.z,r,life,
        cut && cut.weapon!==7?.34:opened?secondary?.69:.66:.57,delay+(i?.025+.08*seed(k+7):0),heat)
    }
  }

  function plume(b){
    // Dust peels away from the moving sections and is left in their wake.
    const key=b.key+Math.floor(b.age*21)
    const x=b.p.x-b.face.x*b.size.x*.37
    const z=b.p.z-b.face.z*b.size.z*.37
    const r=Math.min(8,.51*b.size.x)*(.61+.56*seed(key))
    const a=seed(key+1)*tau
    dust.puff(key,x,b.p.y-b.size.y*.34,z,r*.53*Math.cos(a),-.63,
      r*.53*Math.sin(a),r,1.39+seed(key+2),.88,0,0)
  }

  function emitImpulse(kind,x,y,z,mass,speed){
    if(impulses.length>=impulsePool.length)return
    if(!Number.isFinite(x+y+z+mass+speed)||mass<=0)return
    const slot=impulsePool[impulses.length]
    slot.kind=kind;slot.x=x;slot.y=y;slot.z=z;slot.mass=mass;slot.speed=speed
    impulses.push(slot)
    if(kind==='impact'&&mass>=300){
      let target=collapseFlashes[0]
      for(let i=1;i<collapseFlashes.length;i++){
        if(collapseFlashes[i].intensity<target.intensity)target=collapseFlashes[i]
      }
      const scale=Math.min(1.6,Math.max(0.55,Math.sqrt(mass/600)*0.7))
      target.x=x;target.y=y+2.5;target.z=z
      target.radius=Math.min(72,26+scale*28)
      target.r=1.0;target.g=0.56;target.b=0.22
      target.intensity=Math.min(2.2,scale*1.35)
      target.life=target.maxLife=Math.min(1.15,0.45+scale*0.4)
      scene?.userData?.bounceLights?.push?.(target.x,target.y,target.z,target.radius,target.r,target.g,target.b,target.intensity)
    }
  }

  function land(b,speed,impact){
    if(b.tower){
      first.set(impact.x,b.floor+.21,impact.z)
      normal.copy(up)
      side.copy(east)
      vertical.set(0,0,1)
      const amount=reduced?3:quality===2?19:9
      impactVelocity(b,impact,momentum)
      spray(stones,amount,b.key+91,Math.min(8,b.size.x*.4),1.46,0,false,0,momentum)
      if(b.skin>=5)spray(glass,amount,b.key+371,Math.min(6,b.size.z*.4),1.15,0,false,0,momentum)
      collapseDust(dust,b,impact,speed)
      if(!reduced)emitImpulse('impact',impact.x,b.floor,impact.z,b.size.x*b.size.y*b.size.z,speed)
      return
    }
    const r=Math.min(4,.22*Math.max(b.size.x,b.size.y)+.061*speed)
    const n=quality===2?2:1
    for(let i=0;i<n;i++){
      const k=b.key+71*i,a=i*tau/n+seed(k+1)*.94
      dust.puff(k,b.p.x,b.floor+.34,b.p.z,r*.91*Math.cos(a),r*.21,
        r*.91*Math.sin(a),r*(1+.38*seed(k+2)),.92+seed(k+3),.61,i*.024,0,.62)
    }
  }

  function pushPlume(entry){
    if(plumes.length>=16){
      // Softly fade the oldest smoke plume over 0.6s instead of popping it instantly.
      let oldest=plumes[0]
      for(let i=1;i<plumes.length;i++)if(plumes[i].age>oldest.age)oldest=plumes[i]
      if(oldest)oldest.life=Math.min(oldest.life,oldest.age+.6)
      if(plumes.length>=22)plumes.shift()
    }
    plumes.push(entry)
  }

  function treeFracture(c,e,weight){
    const key=131*c.id+e.weapon*19+Math.round(e.amount)*719
    first.set(e.x,e.y,e.z)
    normal.copy(up)
    side.copy(east)
    vertical.set(0,0,1)
    const chips=Math.max(4,Math.round(12*weight))
    spray(stones,chips,key+336,.55,.68,0,false,0,undefined,.28)
    const lobes=quality===0?2:4
    for(let i=0;i<lobes;i++){
      const k=key+41*i,a=tau*(i+.35*seed(k+1))/lobes
      dust.puff(k,first.x,first.y+.6,first.z,Math.cos(a)*1.1,.8+seed(k+2)*1.2,Math.sin(a)*1.1,
        .95+.55*seed(k+3),1.15+seed(k+4)*.5,.62,i*.03,0,.22)
    }
    emitImpulse('strain',first.x,first.y,first.z,120,6)
  }

  function dynamicFracture(c,e,weight,shooter){
    const opened=!e.blocked, boat=c.kind==='boat'
    const key=131*c.id+e.weapon*19+Math.round(e.amount)*719
    first.set(e.x,e.y,e.z)
    normal.copy(up)
    if(shooter) {
      offset.set(shooter.x-e.x,shooter.y+1.6-e.y,shooter.z-e.z)
      if(offset.lengthSq()>.01) normal.copy(offset).normalize()
    }
    side.crossVectors(Math.abs(normal.y)>.96?east:up,normal).normalize()
    vertical.crossVectors(normal,side)
    const energy=.57+(opened?.58:0)
    const steel=boat?2:3
    const debrisCount=Math.round((opened?(boat?28:22):10)*weight)
    const radius=Math.min(boat?1.35:.55,c.w*(opened?.62:.22))
    const scale=Math.min(.54,c.w*.27)
    // Water damps a low hull strike. Small chips skim the surface and
    // sink much sooner than glass shed from the wheelhouse.
    const wet=boat && !opened && first.y<seaLevel+.57
    spray(stones,debrisCount,key+336,radius,energy,0,false,steel,undefined,scale,wet)
    if(c.glass)spray(glass,Math.round(debrisCount*1.1),key+701,radius,energy,0,false,0,undefined,scale,wet)
    // Bright explosion core + rising black smoke column.
    const blastSize=opened?(boat?2.4:1.35):.18+radius*.76
    const lobes=opened?(boat?8:6):3
    for(let i=0;i<lobes;i++){
      const k=key+43*i
      const a=tau*(i+.4*seed(k+1))/lobes
      const dist=i?blastSize*(.28+.62*seed(k+2)):0
      const vx=Math.cos(a)*dist, vz=Math.sin(a)*dist
      const vy=opened?(.9+seed(k+3)*2.1):(.4+seed(k+3)*.8)
      const r=blastSize*(i?.52+.52*seed(k+4):1.05)
      const life=(opened?(boat?2.6:2.2):1.1)+seed(k+5)*.8
      const heat=i>1||reduced?0:energy*1.6
      const tone=i===0?1:.14
      dust.puff(k,first.x,first.y+.15,first.z,vx,vy,vz,r,life,opened?.88:.62,i*.028,heat,tone)
    }
    if(boat&&opened){
      const splashR=Math.min(7.5,c.d*.52)
      dust.splash(key+991,first.x,seaLevel,first.z,splashR,.94,quality)
      if(contacts.splashes.length<5)contacts.splashes.push({type:'land',x:first.x,y:seaLevel,z:first.z})
    }
    if(opened&&!reduced){
      pushPlume({
        id:c.id,x:first.x,y:first.y+.25,z:first.z,
        age:0,life:boat?5.2:9.5,next:0,boat,
        size:boat?Math.min(2.2,c.w*.7):Math.min(1.15,c.d*.48),
        key:key+1201
      })
    }
    if(opened){
      emitImpulse('impact',first.x,first.y,first.z,boat?1200:380,boat?18:14)
    }
  }

  function stepPlumes(dt){
    for(let i=plumes.length-1;i>=0;i--){
      const p=plumes[i]
      p.age+=dt
      if(p.age>=p.life){
        plumes.splice(i,1)
        continue
      }
      if(p.age<p.next)continue
      p.next=p.age+(p.boat?.38:.45)
      const fade=1-p.age/p.life
      const k=p.key+Math.floor(p.age*17)
      const a=seed(k)*tau
      const sway=p.size*.32
      const y=p.boat?Math.max(seaLevel+.15,p.y-p.age*.35):p.y
      dust.puff(k,p.x+Math.cos(a)*sway*.5,y,p.z+Math.sin(a)*sway*.5,
        Math.cos(a)*sway,1.35+seed(k+1)*1.1,Math.sin(a)*sway,
        p.size*(.75+.45*seed(k+2)),1.8+seed(k+3)*.8,.72*fade,0,p.age<1.1?.65:0,.12)
    }
  }

  function staticPropFracture(c,e,weight){
    const opened=!e.blocked, bridge=c.kind==='bridge'
    const key=131*c.id+e.weapon*19+Math.round(e.amount)*719
    first.set(e.x,e.y,e.z)
    center.set(c.x,c.y,c.z)
    normal.copy(up)
    side.copy(east)
    vertical.set(0,0,1)
    const energy=.75+(opened?.55:0)
    if(bridge){
      if(opened&&!reduced)splitSpan(stones,c,e,key,weight)
      const count=Math.round((opened?34:14)*energy*weight)
      spray(stones,count,key+336,Math.min(opened?2.4:.43,Math.max(c.w,c.d)*.35),energy*.71,0,false,0,undefined,.33)
      const lobes=opened?7:3
      const size=opened?1.82:.49
      for(let i=0;i<lobes;i++){
        const k=key+41*i, a=tau*(i+.4*seed(k+1))/lobes
        const dist=i?size*(.3+.65*seed(k+2)):0
        dust.puff(k,first.x,first.y+.1,first.z,Math.cos(a)*dist,.6+seed(k+3)*1.4,Math.sin(a)*dist,
          size*(i?.5+.5*seed(k+4):1.1),opened?2.2+seed(k+5)*.8:1.1,opened?.82:.56,i*.025,i===0&&!reduced?energy:0,.55)
      }
    }else{
      if(opened && c.joints && !reduced) splitPost(stones,c,e,key)
      if(opened && c.kind==='furniture' && !reduced) splitFixture(stones,c,key)
      const count=Math.round((opened?18:8)*energy*weight)
      spray(stones,count,key+336,.33,energy,0,false,3,undefined,.32)
      if(c.glass)spray(glass,Math.round(count*1.2),key+701,.55,energy,0,false)
      const lobes=opened?4:2
      for(let i=0;i<lobes;i++){
        const k=key+41*i, a=tau*(i+.4*seed(k+1))/lobes
        dust.puff(k,first.x,first.y+.1,first.z,Math.cos(a)*.7,.7+seed(k+2)*.9,Math.sin(a)*.7,
          opened?.95:.55,1.2+seed(k+3)*.5,opened?.74:.5,i*.02,i===0&&!reduced?energy*1.2:0,.28)
      }
    }
    if(opened){
      emitImpulse('impact',first.x,first.y,first.z,bridge?2200:180,bridge?20:11)
    }
  }

  function craterFracture(c,e,weight){
    const opened=!e.blocked
    const key=131*c.id+e.weapon*19+Math.round(e.amount)*719
    first.set(e.x,e.y+.06,e.z)
    normal.copy(up)
    side.copy(east)
    vertical.set(0,0,1)
    const energy=.72+(opened?.52:0)
    const count=Math.round((opened?26:12)*energy*weight)
    spray(stones,count,key+336,opened?1.45:.7,energy,0,false,0,undefined,.39)
    const blastSize=opened?1.65:.85
    const lobes=opened?6:3
    for(let i=0;i<lobes;i++){
      const k=key+43*i
      const a=tau*(i+.4*seed(k+1))/lobes
      const dist=i?blastSize*(.28+.62*seed(k+2)):0
      const vx=Math.cos(a)*dist, vz=Math.sin(a)*dist
      const vy=opened?(.85+seed(k+3)*1.9):(.35+seed(k+3)*.75)
      const r=blastSize*(i?.48+.52*seed(k+4):1.05)
      const life=(opened?2.1:1.05)+seed(k+5)*.7
      const heat=i>0||reduced?0:energy*1.5
      const tone=i===0?.95:.14
      dust.puff(k,first.x,first.y+.1,first.z,vx,vy,vz,r,life,opened?.84:.58,i*.026,heat,tone)
    }
    if(opened&&!reduced){
      pushPlume({
        id:c.id,x:first.x,y:first.y+.18,z:first.z,
        age:0,life:8.0,next:0,boat:false,
        size:1.15,
        key:key+1201
      })
    }
    if(opened){
      emitImpulse('impact',first.x,first.y,first.z,650,16)
    }
  }

  function baseRupture(release,key){
    // Phase 1 shear-plane blowout: vent an expanding collar of concrete dust
    // from the failed foundation hinge as the upper structure begins to lean.
    const span=Math.min(18,Math.max(release.width,release.depth))
    const lobes=quality===0?2:4
    for(let i=0;i<lobes;i++){
      const k=key+i*67
      const a=release.angle+(i/lobes)*tau+(seed(k)-.5)*.38
      const r=span*(.24+.14*seed(k+1))
      const px=release.x+Math.cos(a)*release.width*.38
      const pz=release.z+Math.sin(a)*release.depth*.38
      dust.puff(k,px,release.y+.35,pz,Math.cos(a)*(1.4+r*.55),.55+.45*seed(k+2),
        Math.sin(a)*(1.4+r*.55),Math.min(7.5,2.2+span*.22),2.1+seed(k+3)*.8,.78,i*.04,0,.65)
    }
  }

  function strainWarning(c,g,rows,weight){
    // Phase 0 structural warning: when half the foundation piers have failed
    // but the building still stands, shed dust and chips from the storey above.
    const aboveId=c.id+g.stride
    if(aboveId>=g.end)return
    const above=chunkById(aboveId)
    if(!above||!cellStanding(g,aboveId,rows))return
    const key=above.id*157+73
    const baseY=above.y-above.h*.46
    const n=quality===0?1:3
    for(let i=0;i<n;i++){
      const k=key+i*53
      const ox=(seed(k+1)-.5)*above.w*.75,oz=(seed(k+2)-.5)*above.d*.75
      dust.puff(k,above.x+ox,baseY,above.z+oz,ox*.35,-.45-.3*seed(k+3),oz*.35,
        1.1+.65*seed(k+4),1.25+.55*seed(k+5),.52,.04+i*.06,0,.35)
    }
    first.set(above.x,baseY,above.z)
    normal.set(0,-1,0)
    side.copy(east)
    vertical.set(0,0,1)
    const chips=Math.max(2,Math.round(8*weight))
    spray(stones,chips,key+211,Math.min(1.6,above.w*.35),.42,.04,true,0,undefined,.55)
    if(above.glass)spray(glass,Math.round(chips*1.3),key+419,Math.min(1.8,above.w*.38),.48,.05,true)
    const layer=Math.floor((c.id-g.base)/g.stride)
    const mass=g.cw*g.nx*g.cd*g.nz*g.ch*Math.max(1,g.ny-layer-1)
    emitImpulse('strain',above.x,baseY,above.z,mass,0)
  }

  function update(state,events,me,dt,clock,camera,inside=false,weather,motion=false){
    impulses.length=0
    if(!state)return clear()
    if(motion&&!reduced)clear()
    reduced=motion
    const rows=state.damageChunks
    const now=Number.isFinite(state.time)?state.time:null
    const continuous=prevTime===null||now===null||(now>=prevTime-1e-4&&now-prevTime<=3)
    const rowsChanged=prevRows!==null&&continuous&&rows!==prevRows
    let originY=Infinity,load=0
    for(const e of events){
      if(e.type!=='fracture'||!Number.isFinite(e.y))continue
      originY=Math.min(originY,e.y)
      load++
    }
    if(load||rowsChanged){
      failures.clear()
      directIds.clear()
      failedIds.clear()
      let left=32
      if(load){
        for(const e of events){
          if(e.type!=='fracture'||!Number.isFinite(e.x+e.y+e.z+e.amount+e.weapon))continue
          const c=chunkById(e.target)
          const distance=camera.position.distanceTo(e)
          if(e.kind==='tree'){
            if(!left||distance>190)continue
            const weight=(reduced?.2:quality===0?.42:quality===1?.7:1)*(distance>110?.25:distance>55?.6:1)
            treeFracture(c??{id:e.target||0},e,weight)
            left--
            continue
          }
          if(!c)continue
          if(e.amount>0)directIds.add(c.id)
          const hDist=horizDist(camera.position,e)
          // Never drop secondary collapse bounds or AABB-erased upper/tall single-layer
          // collapses due to particle budget, sniper scope range, or reduced motion.
          if(!e.blocked&&!c.dynamic&&!c.staticProp&&!c.crater&&hDist<=collapseHorizon){
            if(e.amount===0){
              const window=failures.get(c.building)
              if(!window)failures.set(c.building,{first:c,last:c.id,cells:null,eventCount:1})
              else{
                if(c.id<window.first.id)window.first=c
                if(c.id>window.last)window.last=c.id
                window.eventCount++
              }
            }else if(!failedIds.has(c.id)){
              const g=gridForId(c.id)
              const isUpper=g&&c.id-g.base>=g.stride
              const isExposedGround=g&&c.id-g.base<g.stride&&g.ch>=SINGLE_LAYER_MIN_H&&!hasStandingAbove(g,c.id,rows)
              if(g&&!g.site.kind&&g.landmark?.key!=='wheel'&&
                 (isUpper||isExposedGround)&&
                 wasErased(g,c.id,rows)&&(!prevRows||!wasErased(g,c.id,prevRows))){
                failedIds.add(c.id)
                let window=failures.get(g.id)
                if(!window){
                  window={first:c,last:c.id,cells:[c.id],eventCount:1}
                  failures.set(g.id,window)
                }else{
                  if(c.id<window.first.id)window.first=c
                  if(c.id>window.last)window.last=c.id
                  ;(window.cells??=[]).push(c.id)
                  window.eventCount++
                }
              }
            }
          }
          if(!left||distance>190)continue
          if(c.dynamic){
            const weight=(reduced?.24:quality===0?.45:quality===1?.72:1)
              *(distance>110?.25:distance>55?.6:1)
            dynamicFracture(c,e,weight,state.players?.[e.id])
            left--
            continue
          }
          if(c.staticProp){
            const weight=(reduced?.24:quality===0?.45:quality===1?.72:1)
              *(distance>110?.25:distance>55?.6:1)
            staticPropFracture(c,e,weight)
            if(c.segments && !reduced) {
              const fittings=fixtureDamage(rows)?.byDeck.get(c.id)
              if(fittings) for(const part of fittings) splitFixture(stones,part,part.id*131)
            }
            left--
            continue
          }
          if(c.crater){
            const weight=(reduced?.24:quality===0?.45:quality===1?.72:1)
              *(distance>110?.25:distance>55?.6:1)
            craterFracture(c,e,weight)
            left--
            continue
          }
          const weight=(reduced?.19:quality===0?.4:quality===1?.69:1)
            *(distance>110?.21:distance>55?.55:1)
          fracture(c,e,state.players?.[e.id]??me??camera.position,weight,originY,load,rows)
          left--
        }
      }
      // Authoritative transition fallback: if network event caps, frame
      // coalescing, pressure splash or sniper-range culling dropped collapse
      // cues, reconcile newly AABB-erased storeys directly from damageChunks.
      if(rowsChanged&&rows?.length){
        let j=0
        for(let i=0;i<rows.length;i++){
          const row=rows[i],id=row[0]
          while(j<prevRows.length&&prevRows[j][0]<id)j++
          const prev=prevRows[j]?.[0]===id?prevRows[j]:null
          if(row[2]||isDynamicId(id)||isStaticPropId(id)||isRoadCraterId(id))continue
          const g=gridForId(id)
          if(!g||g.site.kind||g.landmark?.key==='wheel'||row[1]<g.hp)continue
          const isUpper=id-g.base>=g.stride
          const isExposedGround=id-g.base<g.stride&&g.ch>=SINGLE_LAYER_MIN_H&&!hasStandingAbove(g,id,rows)
          if(!isUpper&&!isExposedGround)continue
          if(prev&&prev[1]>=g.hp&&!prev[2])continue
          if(failedIds.has(id))continue
          const c=chunkById(id)
          if(!c||horizDist(camera.position,c)>collapseHorizon)continue
          failedIds.add(id)
          let window=failures.get(g.id)
          if(!window){
            window={first:c,last:id,cells:[id],eventCount:0}
            failures.set(g.id,window)
          }else{
            if(id<window.first.id)window.first=c
            if(id>window.last)window.last=id
            ;(window.cells??= []).push(id)
          }
        }
      }
      for(const {first,last,cells,eventCount} of failures.values()){
        const release=topple(towers,first,last,rows,quality,cells,reduced)
        if(release&&!reduced){
          if(horizDist(camera.position,first)<=450){
            baseRupture(release,first.building*503+first.id)
          }
          if(camera.position.distanceTo(first)<=240){
            const height=release.layers*first.h
            emitImpulse('yield',release.x,release.y,release.z,release.width*release.depth*height,Math.min(18,1.5+.18*height))
          }
        }
        if(!eventCount&&!reduced&&left>0){
          const distance=camera.position.distanceTo(first)
          if(distance<=220){
            const weight=(quality===0?.4:quality===1?.69:1)*(distance>110?.21:distance>55?.55:1)
            fracture(first,{type:'fracture',id:0,target:first.id,weapon:4,x:first.x,y:first.y,z:first.z,amount:0,blocked:0},
              me??camera.position,weight,first.y,Math.max(1,cells?.length??1),rows)
            left--
          }
        }
      }
      // Emit pre-collapse structural strain debris when a direct hit brings a
      // surviving storey to <=55% bearing piers without collapsing it yet.
      if(!reduced&&directIds.size&&rows?.length){
        for(const id of directIds){
          if(isDynamicId(id)||isStaticPropId(id)||isRoadCraterId(id))continue
          const g=gridForId(id)
          if(!g||g.site.kind||g.ny<2||failures.has(g.id))continue
          if(cellStanding(g,id,rows))continue
          const layer=Math.floor((id-g.base)/g.stride)
          if(layer+1>=g.ny)continue
          const base=g.base+layer*g.stride
          let total=0,standing=0
          for(let i=0;i<g.stride;i++){
            if(g.columns?.[i]===0)continue
            total++
            if(cellStanding(g,base+i,rows))standing++
          }
          if(standing>0&&standing*100<=total*55){
            const c=chunkById(id)
            if(!c)continue
            const distance=camera.position.distanceTo(c)
            if(distance<=160){
              const weight=(quality===0?.4:quality===1?.69:1)*(distance>110?.25:distance>55?.6:1)
              strainWarning(c,g,rows,weight)
            }
          }
        }
      }
    }
    prevRows=rows??null
    prevTime=now
    mesh.update(weather)
    const step=Math.max(0,Math.min(dt,.1))
    contacts.begin(step,clock,weather,camera.position,quality,reduced,rows)
    for(const pool of bodies){
      pool.update(step,rows,load>0||rowsChanged,camera,inside,land,dust.shadow,plume,contacts)
    }
    released?.update(mesh.groups[3])
    if(plumes.length)stepPlumes(step)
    for(let i=0;i<collapseFlashes.length;i++){
      const fl=collapseFlashes[i]
      if(fl.life<=0)continue
      fl.life=Math.max(0,fl.life-step)
      fl.intensity=(fl.life/fl.maxLife)*Math.min(2.2,fl.radius*0.032)
    }
    contacts.flush()
    dust.update(step,camera,inside,weather,reduced,quality,clock)
  }
  function clear(){
    released?.clear()
    for(const pool of bodies)pool.clear()
    failures.clear()
    directIds.clear()
    failedIds.clear()
    prevRows=null
    prevTime=null
    plumes.length=0
    impulses.length=0
    for(let i=0;i<collapseFlashes.length;i++){collapseFlashes[i].life=0;collapseFlashes[i].intensity=0}
    contacts.clear()
    dust.clear()
  }
  function dispose(){
    mesh.dispose()
    dust.dispose()
  }
  function setQuality(q){quality=q}
  return {setQuality,update,clear,dispose,splashes:contacts.splashes,impulses}
}
