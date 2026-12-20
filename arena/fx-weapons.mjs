import { arsenal } from './arsenal.mjs'
import { V,up,north,local,seed,ease,clamp,ice,coral,rose,jade,mint,fire,gold,fog } from './fx-shapes.mjs'

// Slot order pairs the two hands, then the rails, the core and eight plumes.
// A salvo originating at several hardpoints still emits exactly once per slot.
export const hardpoints=['gunR','gunL','railR','railL','chest',
  'plume0R','plume0L','plume1R','plume1L','plume2R','plume2L','plume3R','plume3L']
const jadeWhite=[.54,1,.78],ruby=[1,.019,.19],cobalt=[.026,.27,1],amber=[1,.46,.025]
const drop=(t,start,end)=>1-ease((t-start)/(end-start))
function mount(out,p,index,getAnchor){
  const at=getAnchor?.(p.id,hardpoints[index])
  if(at)return out.copy(at)
  if(index===4)return local(out,p,0,1.74,.93)
  if(index<2)return local(out,p,index?-1.14:1.14,1.42,1.58)
  if(index<4)return local(out,p,index===3?-.91:.91,1.08,1.78)
  const slot=index-5,level=slot>>1
  return local(out,p,(slot%2?-1:1)*(1.86+level*.31),3.14-level*.74,-.92)
}

function channels(e){
  const w=e.weapon
  if(w===6||w===3){e.first=5;e.limit=w===6?13:11}
  else if(w===4){e.first=0;e.limit=5}
  else if(w===7){e.first=2;e.limit=4}
  else if(w===8){e.first=4;e.limit=5}
  else {e.first=w===10||e.hand===2?1:0;e.limit=e.first+1}
}

export function launch(e,p,getAnchor){
  channels(e)
  for(let i=e.first+e.rank;i<e.limit;i+=e.division)mount(e.ports[i],p,i,getAnchor)
}

export function weapons({line,sprite,ring,cockpit},getAnchor){
  const axis=V(),right=V(),across=V(),a=V(),b=V(),c=V(),d=V(),start=V(),end=V()

  function prime(e,t,p){
    const duration=arsenal[e.weapon]?.windup
    if(!duration||t>duration||!p?.hp||p.guard||p.stow||p.weapon!==e.weapon)return
    const u=clamp(t/duration)
    const tint=e.enemy?coral:e.weapon===1?rose:e.weapon===8?ruby:e.weapon===7?gold:mint
    const count=e.weapon===6?4:9
    const radius=e.weapon===6?.49:e.weapon===8?1.35:.84
    channels(e)
    for(let i=e.first;i<e.limit;i++){
      if(e.weapon===1){
        const tip=getAnchor?.(e.id,e.combo===2?'tipL':'tipR')
        if(!tip)continue
        start.copy(tip)
      }else mount(start,p,i,getAnchor)
      sprite(start,radius*1.4,radius,tint,.4+u,1,u)
      for(let j=0;j<count;j++){
        const angle=2.4*j+u*1.2+e.seed
        const r=radius*(1-u*.89)*(.7+.73*seed(j+e.seed))
        a.copy(start).addScaledVector(e.right,r*Math.cos(angle)).addScaledVector(up,r*Math.sin(angle))
          .addScaledVector(e.forward,r*seed(j+i*47))
        b.lerpVectors(start,a,.53)
        line(a,b,.008,.048,tint,.03,u*.92)
      }
    }
  }

  function muzzle(e,t,power,color,r,heavy){
    const gain=power*drop(t,.029,heavy?.21:.136)
    if(gain<.01)return
    sprite(start,1.42*r,1.18*r,color,gain*1.54,1,-.28)
    sprite(start,2.45*r,.4*r,color,gain*.93,1,.08)
    if(e.self&&cockpit.value)return
    const radius=.69*r*ease((t+.016)/.14)
    const travel=3.62*t*r
    c.copy(start).addScaledVector(axis,travel)
    ring(c,radius,.057*r,color,gain,right,across,t*17,5.1)
    if(heavy){
      c.addScaledVector(axis,.72*r)
      ring(c,radius*.61,.084*r,color,.81*gain,right,across,-t*23,4.8)
    }
    for(let i=0;i<(heavy?10:6);i++){
      const angle=2.4*i+e.seed,rim=radius*(.65+.68*seed(i+e.seed))
      a.copy(start).addScaledVector(right,Math.sin(angle)*rim)
        .addScaledVector(across,Math.cos(angle)*rim).addScaledVector(axis,travel)
      b.copy(a).addScaledVector(axis,r*(.43+seed(e.seed+i+42)))
      line(start,a,.014,.058*r,color,gain*.34,gain)
      line(a,b,.065*r,.008,color,gain,.04)
    }
  }

  function pressure(e,t,gain,r,color,rail){
    const distance=start.distanceTo(end)
    if(distance<1||gain<.025)return
    const turns=Math.min(4.4,.188*distance)
    const length=Math.min(distance*.91,29)
    // Charged plasma leaves a twisting sheath. Rail projectiles instead
    // punch a sequence of short shock cones through the vapour.
    if(rail){
      for(let i=0;i<3;i++){
        const phase=(.16+i*.27)+.35*t
        c.copy(start).addScaledVector(axis,length*phase)
        ring(c,(.18+t*2.75)*r,.061,fog,gain*.65,right,across,i,4.8)
      }
      return
    }
    const radius=r*(.35+1.33*ease(t/.22))
    const segments=Math.max(16,Math.ceil(16*turns))
    for(let j=0;j<2;j++){
      for(let k=0;k<=segments;k++){
        const f=k/segments
        const phase=f*turns*6.283+e.seed+t*21+j*Math.PI
        const width=radius*(1-f*.77)*(.87+.13*Math.sin(phase*.33))
        b.copy(start).addScaledVector(axis,f*length)
          .addScaledVector(across,width*Math.sin(phase)).addScaledVector(right,width*Math.cos(phase))
        if(k)line(a,b,.059,.045,color,gain*.73*(1-f))
        a.copy(b)
      }
    }
  }

  function wings(e,t,anchor){
    const life=.423
    if(t>=life||e.rank||e.preview)return
    const inside=!!(e.self&&cockpit.value)
    const slim=inside?.66:1
    const power=drop(t,.225,life)
    const arcEnd=e.to
    for(let k=0;k<8;k++){
      const side=k%2?-1:1,row=k>>1
      const live=anchor?.(e.id,hardpoints[5+k])
      if(live)start.copy(live)
      else start.copy(e.body).addScaledVector(e.right,side*(2.5+row*1.05))
        .addScaledVector(up,3.1-row*.78).addScaledVector(e.forward,.45-row*.25)
      const beam=e.enemy?coral:row%2?jade:mint
      axis.subVectors(arcEnd,start).normalize()
      right.crossVectors(axis,Math.abs(axis.y)>.94?north:up).normalize()
      across.crossVectors(right,axis).normalize()
      a.lerpVectors(start,arcEnd,ease((t-.225)/(.96*(life-.225))))
      sprite(start,.54*slim,.48*slim,beam,power*1.3,1)
      ring(c.copy(start).addScaledVector(axis,.24*slim),.34*slim*ease(t/.16),.045*slim,beam,power*.78,right,across)
      line(a,arcEnd,.28*slim,.17*slim,beam,power*.65,power*.45)
      line(a,arcEnd,.11*slim,.075*slim,jadeWhite,power*1.45,power*1.22)
    }
    if(!inside){
      ring(e.body,2.7*ease(t/.34),.082,e.enemy?coral:amber,power*.55,e.right,up)
      ring(e.body,4.8*ease(t/.41),.072,e.enemy?rose:ice,power*.46,e.right,up)
    }
  }

  function straightBeam(from,to,wStart,wEnd,color,aStart,aEnd,segments=1){
    if(segments<=1)return line(from,to,wStart,wEnd,color,aStart,aEnd)
    for(let s=0;s<segments;s++){
      const u0=s/segments,u1=(s+1)/segments
      a.lerpVectors(from,to,u0)
      b.lerpVectors(from,to,u1)
      line(a,b,wStart+(wEnd-wStart)*u0,wStart+(wEnd-wStart)*u1,color,aStart+(aEnd-aStart)*u0,aStart+(aEnd-aStart)*u1)
    }
  }

  function discharge(e,t,_source,_camera,studioActive=false){
    const w=e.weapon,full=w===4,linked=w===5,scoped=!!e.scoped&&linked
    const hold=full?.225:w===8?.18:scoped?.24:linked?.105:w===7?.082:.084
    const coreLife=hold+(full||linked||w===8?.24:.135)
    const life=scoped?2.8:coreLife
    if(t>=life)return
    const power=t<coreLife?drop(t,hold,coreLife):0
    const trail=scoped?clamp(1-(t-.22)/2.5):0
    for(let i=e.first+e.rank;i<e.limit;i+=e.division){
      const rail=i===2||i===3,chest=i===4
      const color=rail?e.enemy?fire:amber:chest?ruby:e.enemy?coral:linked?mint:jade
      const width=(rail?.237:chest?.66:scoped?.82:linked?.49:.294)*(1+.21*Math.sin(17*t))
      // Always use the 3D world-locked muzzle socket (real 3D gunR in 3P/remote,
      // physical under-optic bore snapshotted at fire time in 1P scoped view).
      start.copy(e.ports[i])
      if(scoped&&!e.self&&_source&&start.distanceToSquared(e.body)>225){
        local(start,_source,1.14,1.42,1.58)
      }
      if(e.preview&&!scoped)end.copy(start).add(e.forward)
      else end.copy(e.to)
      axis.subVectors(end,start).normalize()
      right.crossVectors(axis,Math.abs(axis.y)>.94?north:up).normalize()
      across.crossVectors(right,axis).normalize()
      if(e.preview&&!scoped){
        muzzle(e,t,power,color,.91,false)
        continue
      }
      const beamDist=start.distanceTo(end)
      const segs=scoped&&beamDist>35?Math.min(18,Math.max(6,Math.ceil(beamDist/42))):1
      if(scoped){
        // 1) World-locked 3D dissipating ionized vapour wake (no 2D flat rings!).
        // When Studio 3D volumetric `veil` shader is active on self (0..0.74s), let
        // Studio own the single primary discharge cleanly without overlapping dual beams,
        // and cross-fade the cooling ionized wake in only after veil begins cooling (0.54s+).
        const wakeGate=studioActive?ease((t-.54)/.2):1
        if(trail>.01&&wakeGate>.01){
          const wake=trail*wakeGate
          const selfView=e.self&&cockpit.value
          const outerW=(selfView?.18:.58)+(selfView?.14:.42)*(1-trail)
          const innerW=(selfView?.048:.18)*(.45+.55*trail)
          const outerCol=e.enemy?coral:ice
          const coreCol=e.enemy?rose:jadeWhite
          straightBeam(start,end,outerW,outerW*.76,outerCol,wake*.54,wake*.42,segs)
          straightBeam(start,end,innerW,innerW*.68,coreCol,wake*.92,wake*.74,segs)
          // Subtle 3D volumetric heat-vapour puffs drifting off the ionized path
          if(t>.12&&t<2.1){
            const puffFade=clamp(1-(t-.12)/1.95)*wakeGate
            const puffs=Math.min(8,Math.max(3,Math.floor(beamDist/28)))
            for(let pIdx=1;pIdx<=puffs;pIdx++){
              const frac=(pIdx/(puffs+1))*.82+.08
              if(frac*beamDist<6)continue
              const n=e.seed+pIdx*31
              c.lerpVectors(start,end,frac)
              c.y+=t*.85*(.6+seed(n)*.7)
              const pr=(selfView?.35:.95)*(1+t*.65)*(.75+seed(n+1)*.5)
              sprite(c,pr,pr*.9,fog,puffFade*.26,2,seed(n+2)*6.28+t*.4,n%53+t*.3)
            }
          }
        }
        // 2) Remote / 3P observers (where Studio `veil` only runs on local pilot):
        // render full high-density volumetric core + perch anamorphic flare at real 3D gunR.
        if(!studioActive&&power>.005){
          const surge=1+.32*drop(t,0,.14)
          straightBeam(start,end,width*1.8*surge,width*1.35*surge,e.enemy?coral:jade,power*.98,power*.74,segs)
          straightBeam(start,end,width*1.05*surge,width*.82*surge,color,power*1.72,power*1.48,segs)
          straightBeam(start,end,width*.42*surge,width*.32*surge,e.enemy?rose:jadeWhite,power*1.85,power*1.62,segs)
          if(!e.self&&t<.65){
            const flare=clamp(1-t/.65)
            sprite(start,3.8*flare+1.2,3.8*flare+1.2,e.enemy?coral:mint,flare*1.45,1,.22)
            sprite(start,8.2*flare+1.8,.85*flare+.32,e.enemy?rose:jadeWhite,flare*1.2,1,0)
          }
          if(!e.confirmation&&!(e.self&&cockpit.value)){
            muzzle(e,t,power,color,1.55,true)
          }
        }
        // 3) True 3D volumetric target impact flash (anamorphic flare + turbulent plasma core;
        // primary 3D fireball/debris/smoke runs in fx-impacts.mjs without 2D hula-hoop rings).
        if((e.target>=0||e.surface)&&t<.46){
          const impScale=Math.max(1.4,Math.min(5.2,beamDist*.014))
          const impPower=drop(t,.02,.46)
          if(impPower>.02){
            sprite(end,impScale*2.4,impScale*2.2,color,impPower*1.65,1,.22)
            sprite(end,impScale*5.2,impScale*.58,jadeWhite,impPower*1.55,1,.08)
            // Turbulent volumetric plasma fireball core (config 4 shader)
            if(t<.36){
              const fb=drop(t,.04,.36)
              sprite(end,impScale*2.1*(.5+ease(t/.28)),impScale*1.9*(.5+ease(t/.28)),e.enemy?coral:gold,fb*1.25,4,e.seed*.01,t*2.4)
            }
          }
        }
        continue
      }
      if(power<=.005)continue
      // Hitscan resolves at discharge. A residual filament pulls off the
      // muzzle rather than arriving after the hit was already confirmed.
      a.lerpVectors(start,end,ease((t-hold)/(.96*(coreLife-hold))))
      if(chest||linked){
        line(a,end,width*1.74,width*1.32,chest?cobalt:jade,power*.78,power*.46)
        line(a,end,width*.96,width*.76,color,power*1.57)
        line(a,end,width*.31,width*.17,chest?rose:jadeWhite,power*1.48)
      }else{
        line(a,end,width*1.68,width*1.21,color,power*.42,power*.34)
        line(a,end,width,width*.74,color,power*1.42,power*1.23)
      }
      if((!(full&&e.self&&cockpit.value))&&(chest||linked||rail)){
        pressure(e,t,power,width,chest?ice:jadeWhite,rail)
      }
      // Five overlapping muzzle cones would sit right on the visor.
      if(!e.confirmation&&!(full&&e.self&&cockpit.value)){
        muzzle(e,t,power,color,full?1.15:chest?1.33:linked?1.16:rail?.8:.91,chest||linked||rail)
      }
      if(e.target>=0||e.surface)sprite(end,width*3.3,width*2.5,color,power*1.14,1,.24)
    }
    if(full&&!e.rank){
      if(!e.preview)wings(e,t)
      else ring(e.body,4.29*ease(t/.41),.094,e.enemy?coral:ice,power*.77,e.right,up)
    }
  }

  function missile(e,t){
    const remote=e.weapon===6,flight=arsenal[e.weapon].flight
    const radius=Math.min(remote?8:6,e.body.distanceTo(e.to)*.15)
    for(let i=e.first+e.rank;i<e.limit;i+=e.division){
      const slot=i-5,sign=slot%2?1:-1,row=slot>>1
      const color=e.enemy?coral:remote?(row%2?jade:mint):gold
      const delay=row*(remote?.019:.011)
      const phase=(t-delay)/(flight-delay)
      if(phase<0||phase>1.61)continue
      const head=clamp(phase),tail=clamp(phase-.61)
      start.copy(e.ports[i])
      if(e.preview){
        sprite(start,.81,.73,color,drop(phase,.04,.5),1)
        continue
      }
      const fade=clamp((1.61-phase)*1.84)
      if(remote){
        a.lerpVectors(start,e.to,tail)
        b.lerpVectors(start,e.to,head)
        line(a,b,.24,.15,color,.72*fade,.52*fade)
        line(a,b,.11,.075,e.enemy?coral:jadeWhite,1.38*fade,1.18*fade)
        if(phase<1){
          sprite(b,.84,.73,color,1.41,1)
          if(!e.confirmation)sprite(start,.81,.73,color,drop(phase,.04,.5),1)
        }else sprite(b,.91,.79,color,.39*fade)
        continue
      }
      const r=radius*sign*(.38+row*.29)
      for(let j=0;j<=17;j++){
        const f=j/17,u=tail+(head-tail)*f
        const arc=Math.sin(u*Math.PI)
        b.lerpVectors(start,e.to,u).addScaledVector(e.right,r*arc)
        b.y+=radius*(remote?1.25-row*.67:1.16-row*.33)*arc
        const width=.046+.146*f
        if(j)line(a,b,width,width,color,f*.97*fade)
        if(j&&j%4===0&&!remote)sprite(b,.27,.23,fog,fade*(1-f)*.45,2,j*.3,slot+u*.67)
        if(j===16)d.copy(b)
        a.copy(b)
      }
      if(phase<1){
        line(d,b,.027,.145,remote?ice:fire,fade*.69,fade*1.56)
        sprite(b,.84,.73,color,1.41,1)
        if(!e.confirmation)sprite(start,.81,.73,color,drop(phase,.04,.5),1)
      }else sprite(b,.91,.79,color,.39*fade)
    }
  }
  return {prime,shot:discharge,burst:discharge,missile,wings}
}
