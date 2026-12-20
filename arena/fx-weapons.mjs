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

  function discharge(e,t,_source,camera){
    const w=e.weapon,full=w===4,linked=w===5,scoped=!!e.scoped&&linked
    const hold=full?.225:w===8?.18:scoped?.28:linked?.105:w===7?.082:.084
    const coreLife=hold+(full||linked||w===8?.28:.135)
    const life=scoped?2.8:coreLife
    if(t>=life)return
    const power=t<coreLife?drop(t,hold,coreLife):0
    const trail=scoped?clamp(1-(t-.2)/2.55):0
    for(let i=e.first+e.rank;i<e.limit;i+=e.division){
      const rail=i===2||i===3,chest=i===4
      const color=rail?e.enemy?fire:amber:chest?ruby:e.enemy?coral:linked?mint:jade
      const width=(rail?.237:chest?.66:scoped?.95:linked?.49:.294)*(1+.21*Math.sin(17*t))
      start.copy(e.ports[i])
      if(scoped&&!e.self&&_source&&start.distanceToSquared(e.body)>225){
        local(start,_source,1.14,1.42,1.58)
      }
      if(e.preview&&!scoped)end.copy(start).add(e.forward)
      else end.copy(e.to)
      // First-person scoped shot: ALWAYS anchor muzzle cleanly at the lower-right sniper
      // rifle barrel in camera space (even during quick-scope release) so the beam fires
      // straight from your right-hand sniper hold into the dead-center crosshair across 2x-16x.
      const firstPersonScoped=scoped&&e.self&&camera?.matrixWorld&&(cockpit.value||camera.position.distanceToSquared(e.body)<12)
      let fpScale=1
      if(firstPersonScoped){
        const m=camera.matrixWorld.elements
        const camRx=m[0],camRy=m[1],camRz=m[2]
        const camUx=m[4],camUy=m[5],camUz=m[6]
        const camFx=-m[8],camFy=-m[9],camFz=-m[10]
        const dFwd=3.0
        const halfH=dFwd*Math.tan(((camera.fov||26)*Math.PI)/360)
        const aspect=Math.max(1,camera.aspect||1.6)
        const offR=halfH*aspect*.78
        const offD=halfH*.92
        // Keep beam visually thick, heavy and dense across every FOV (2x -> 16x).
        fpScale=Math.max(.08,Math.min(1,halfH/.52))
        start.copy(camera.position)
        start.x+=camFx*dFwd+camRx*offR-camUx*offD
        start.y+=camFy*dFwd+camRy*offR-camUy*offD
        start.z+=camFz*dFwd+camRz*offR-camUz*offD
      }
      axis.subVectors(end,start).normalize()
      right.crossVectors(axis,Math.abs(axis.y)>.94?north:up).normalize()
      across.crossVectors(right,axis).normalize()
      if(e.preview&&!scoped){
        muzzle(e,t,power,color,.91,false)
        continue
      }
      const beamDist=start.distanceTo(end)
      const segs=scoped&&beamDist>35?Math.min(18,Math.max(6,Math.ceil(beamDist/42))):1
      // SDGO / G Gen Eternal-inspired high-density sniper beam:
      // 1) Dense lingering straight ionized plasma wake (2.55s) pointing directly back to perch.
      if(scoped&&trail>.01){
        const outerW=(firstPersonScoped?.24*fpScale:.72)+(firstPersonScoped?.18*fpScale:.56)*(1-trail)
        const midW=(firstPersonScoped?.12*fpScale:.38)*(.65+.35*trail)
        const innerW=(firstPersonScoped?.055*fpScale:.18)*(.5+.5*trail)
        const outerCol=e.enemy?coral:ice
        const midCol=e.enemy?rose:mint
        const coreCol=e.enemy?rose:jadeWhite
        straightBeam(start,end,outerW,outerW*.78,outerCol,trail*.72,trail*.56,segs)
        straightBeam(start,end,midW,midW*.74,midCol,trail*.95,trail*.75,segs)
        straightBeam(start,end,innerW,innerW*.68,coreCol,trail*1.25,trail*.98,segs)
        // Remote sniper perch beacon flare so harbour players immediately spot the sniper!
        if(!e.self&&t<.75){
          const flare=clamp(1-t/.75)
          sprite(start,4.2*flare+1.5,4.2*flare+1.5,e.enemy?coral:mint,flare*1.6,1,.22)
          sprite(start,8.8*flare+2.2,1.1*flare+.4,e.enemy?rose:jadeWhite,flare*1.3,1,0)
        }
      }
      if(power<=.005)continue
      if(scoped){
        // 2) Explosive solid white-hot sniper cannon core + saturated plasma jacket (thick near barrel -> lance into target).
        const sNear=firstPersonScoped?.58*fpScale:width*1.35
        const sFar=firstPersonScoped?Math.max(.32,.52*fpScale):width*.95
        const surge=1+.38*drop(t,0,.14)
        straightBeam(start,end,sNear*1.95*surge,sFar*1.65*surge,e.enemy?coral:jade,power*1.12,power*.88,segs)
        straightBeam(start,end,sNear*1.15*surge,sFar*.98*surge,color,power*1.85,power*1.65,segs)
        straightBeam(start,end,sNear*.52*surge,sFar*.42*surge,e.enemy?rose:jadeWhite,power*2.0,power*1.85,segs)

        // 3) Concentric plasma shockwave rings blasting forward along the barrel bore (SDGO signature feel!)
        if(t<.34){
          const ringFade=drop(t,.04,.34)
          const ringCount=firstPersonScoped?3:4
          for(let rIdx=0;rIdx<ringCount;rIdx++){
            const travel=(firstPersonScoped?(2.2+rIdx*4.5)*fpScale+t*36*fpScale:(2.4+rIdx*7.5)+t*55)
            if(travel>=beamDist*.85)continue
            c.copy(start).addScaledVector(axis,travel)
            const rad=(firstPersonScoped?.34*fpScale:.95)*(1+rIdx*.32+t*4.8)
            const rw=firstPersonScoped?.055*fpScale:.16
            ring(c,rad,rw,rIdx%2?color:jadeWhite,ringFade*(1-rIdx*.18)*1.15,right,across,t*14+rIdx,5.4)
          }
        }

        // 4) High-impact supernova flash + cross-flare + dual shockwave rings at the target impact point!
        if(e.target>=0||e.surface){
          const impScale=Math.max(1.8,Math.min(7.5,beamDist*.018))
          const impPower=drop(t,.02,.42)
          if(impPower>.02){
            sprite(end,impScale*2.8*surge,impScale*2.6*surge,color,impPower*1.85,1,.25)
            sprite(end,impScale*5.6*surge,impScale*.72,jadeWhite,impPower*1.65,1,.12)
            sprite(end,impScale*4.2*surge,impScale*.62,e.enemy?coral:gold,impPower*1.35,1,-1.15)
            const ringR=impScale*(.65+2.6*ease(t/.36))
            ring(end,ringR,impScale*.14,color,impPower*1.25,right,across,e.seed+t*8,5.6)
            ring(end,ringR*.72,impScale*.11,jadeWhite,impPower*1.15,right,up,e.seed-t*11,5.2)
          }
        }
      }else{
        a.lerpVectors(start,end,ease((t-hold)/(.96*(coreLife-hold))))
        if(chest||linked){
          line(a,end,width*1.74,width*1.32,chest?cobalt:jade,power*.78,power*.46)
          line(a,end,width*.96,width*.76,color,power*1.57)
          line(a,end,width*.31,width*.17,chest?rose:jadeWhite,power*1.48)
        }else{
          line(a,end,width*1.68,width*1.21,color,power*.42,power*.34)
          line(a,end,width,width*.74,color,power*1.42,power*1.23)
        }
      }
      if((!(full&&e.self&&cockpit.value))&&!(scoped&&e.self)&&(chest||linked||rail)){
        pressure(e,t,power,width,chest?ice:jadeWhite,rail)
      }
      // Five overlapping muzzle cones would sit right on the visor.
      if(!e.confirmation&&!(full&&e.self&&cockpit.value)&&!(scoped&&e.self)){
        muzzle(e,t,power,color,full?1.15:chest?1.33:scoped?1.85:linked?1.16:rail?.8:.91,chest||linked||rail)
      }
      if(!scoped&&(e.target>=0||e.surface))sprite(end,width*3.3,width*2.5,color,power*1.14,1,.24)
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
