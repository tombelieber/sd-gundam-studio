import { V,ice,coral,rose,jade,mint,cream,fog,east,north,up,
  seed,clamp,ease } from './fx-shapes.mjs'

export const lifespan={
  prime:.32,guard:.28,shot:.76,slash:.31,missile:.66,burst:.78,hit:.92,kill:1.99,
  shieldBreak:.55,guardBreak:.55,justGuard:.38,backCrit:.32,podBreak:.46,
  clash:.42,mapWarn:.72,mapFire:.68,
  heal:1.04,shield:.43,spawn:.59,dash:.38,land:.48,capture:.88
}

export function actions({line,sprite},getAnchor) {
  const a=V(),b=V(),side=V(),dir=V(),center=V(),edge=V(),anchorV=V()
  function slash(e,t) {
    const {body,right,forward,combo}=e
    const sign=combo===2?-1:1
    const reach=combo===3?5.05:4.2
    const color=e.enemy?coral:rose
    const gain=clamp((.31-t)*7.3)
    const progress=ease((t+.024)/.225)
    const trailing=clamp((t-.07)/.245)
    if(gain<=0)return
    dir.crossVectors(right,forward).normalize()
    side.copy(right).multiplyScalar(sign).addScaledVector(dir,combo===3?.09:.46*sign).normalize()
    const blade=getAnchor?.(e.id,combo===2?'bladeL':'bladeR',anchorV)
    if(blade)center.copy(blade)
    else center.copy(body).addScaledVector(right,sign*.92).addScaledVector(up,.14).addScaledVector(forward,.52)
    const start=(trailing-.5)*2.96,end=(progress-.5)*2.96
    const alphas=[1.45,.55,.38,.24,.14]
    for(let row=0;row<5;row++){
      const radius=reach-row*.26
      const w=row===0?.24:.46
      const tint=row===0?cream:color
      const weight=alphas[row]
      for(let i=0;i<=23;i++){
        const u=i/23
        const angle=start+(end-start)*u
        b.copy(center).addScaledVector(side,Math.sin(angle)*radius)
          .addScaledVector(forward,Math.cos(angle)*radius)
        if(i>0)line(a,b,w,w,tint,gain*u*weight)
        a.copy(b)
      }
      if(row===0)edge.copy(b)
    }
    line(center,edge,.11,.19,cream,gain*1.05)
    sprite(edge,1.45,1.45,color,gain*1.35,1)
    for(let k=0;k<8;k++){
      const u=.2+.1*k,angle=start+(end-start)*u,r=reach*(.88+.26*seed(e.seed+k))
      a.copy(center).addScaledVector(side,Math.sin(angle)*r).addScaledVector(forward,Math.cos(angle)*r)
      b.copy(a).addScaledVector(side,Math.cos(angle)*.85).addScaledVector(forward,-Math.sin(angle)*.85)
        .addScaledVector(up,(seed(e.seed+k+9)-.5)*.9)
      line(a,b,.07,.012,cream,gain*(1-u*.45))
    }
    if(combo===3){
      const flare=gain*ease(1-t/.28)
      sprite(center,3.2*ease(t/.2),1.05*ease(t/.2),color,flare*1.2,1,0)
      sprite(center,1.9,1.9,cream,flare*.9,4,e.seed*.01,t*2.1)
      for(let k=0;k<12;k++){
        const ang=k*(Math.PI*2/12)+e.seed*.17
        const r0=reach*.42*ease(t/.18),r1=reach*(1.05+.32*seed(e.seed+k+31))*ease((t+.03)/.26)
        a.copy(center).addScaledVector(side,Math.sin(ang)*r0).addScaledVector(forward,Math.cos(ang)*r0)
        b.copy(center).addScaledVector(side,Math.sin(ang)*r1).addScaledVector(forward,Math.cos(ang)*r1)
          .addScaledVector(dir,(seed(e.seed+k+43)-.5)*1.1)
        line(a,b,.12,.01,k%2?color:cream,gain*1.1,.08)
      }
    }
  }
  function heal(e,t) {
    const gain=clamp(1.32-t*1.36)
    const r=12*ease(t/.92)
    const color=e.enemy?coral:jade
    const accent=e.enemy?rose:mint
    // Volumetric vertical healing beacon + rising plasma motes (no flat 2D rings).
    sprite(e.to,2.2+r*.18,2.2+r*.18,color,gain*.75,1)
    for(let c=0;c<4;c++){
      const ang=c*Math.PI*.5+t*2.1+e.seed
      a.copy(e.to).addScaledVector(east,Math.cos(ang)*(.9+r*.28)).addScaledVector(north,Math.sin(ang)*(.9+r*.28))
      a.y+=.2
      b.copy(a)
      b.y+=4.8*gain+1.4
      line(a,b,.14,.025,c%2?accent:color,gain*.68,.04)
    }
    for(let i=0;i<22;i++){
      const age=t-.28*seed(e.seed+i)
      if(age<0)continue
      const radius=(i%3===0?.15:.47)*r*(.48+.52*seed(i+e.seed+4))
      a.copy(e.to)
      a.x+=radius*Math.sin(i*2.4+age*.8)
      a.z+=radius*Math.cos(i*2.4+age*.8)
      a.y+=age*3.6-.8
      sprite(a,.42,.42,i%3===0?accent:color,.88*Math.sin(Math.PI*clamp(age/.74)),3)
    }
  }
  function pulse(e,t) {
    const {to,type,forward,right}=e
    const color=e.enemy?coral:ice
    const gain=clamp(1-t/lifespan[type])
    if(type==='land'||type==='dash'){
      const dash=type==='dash'
      a.copy(to)
      a.y+=dash?1.61:.086
      dir.crossVectors(right,forward).normalize()
      const r=(dash?2.4:3.7)*ease(1-gain)
      // Directional aero slipstream streaks instead of flat concentric circles.
      for(let k=0;k<(dash?8:10);k++){
        const angle=k*(Math.PI*2/(dash?8:10))+e.seed
        const ca=Math.cos(angle),sa=Math.sin(angle)
        const baseR=r*(dash?.55:.42),tipR=r*(dash?1.15:1.35)
        if(dash){
          b.copy(a).addScaledVector(right,ca*baseR).addScaledVector(dir,sa*baseR)
          edge.copy(b).addScaledVector(forward,-(1.8+1.6*(1-gain)))
          line(b,edge,.09,.008,color,gain*.75,.04)
        }else{
          b.copy(a).addScaledVector(east,ca*baseR).addScaledVector(north,sa*baseR)
          edge.copy(a).addScaledVector(east,ca*tipR).addScaledVector(north,sa*tipR).addScaledVector(up,.25*(1-gain))
          line(b,edge,.08,.012,fog,gain*.62,.04)
        }
      }
      if(to.y-e.ground>.34||e.ground< -2.5){
        if(dash)for(let i=0;i<7;i++){
          const angle=i*2.4+e.seed
          b.copy(a).addScaledVector(right,r*Math.cos(angle))
            .addScaledVector(dir,r*Math.sin(angle))
            .addScaledVector(forward,-.7*(1-gain)*seed(e.seed+i))
          sprite(b,.72,.26,fog,gain*.135,2,angle+.5*Math.PI,i+t*2)
        }
        return
      }
      for(let i=0;i<10;i++){
        const k=e.seed+i*6
        const rad=(1-gain)*(2.4+3.87*seed(k))
        b.copy(to).addScaledVector(right,Math.cos(i*2.4)*rad)
          .addScaledVector(forward,Math.sin(i*2.4)*rad)
        b.y+=.17+t*1.66*seed(k+1)
        sprite(b,1.4,.75,fog,gain*.29,2,i*.23+t,k%17)
      }
    }else if(type==='shield'){
      // Radial deflection spark burst + translucent barrier bloom.
      const rad=3.6*ease(1-gain)
      sprite(to,2.4+rad*.35,2.4+rad*.35,color,gain*.95,1)
      for(let k=0;k<10;k++){
        const ang=k*(Math.PI*2/10)+t*2.6+e.seed
        const elev=(seed(e.seed+k+5)-.5)*1.4
        a.copy(to).addScaledVector(east,Math.cos(ang)*rad*.45).addScaledVector(north,Math.sin(ang)*rad*.45)
        a.y+=1.4+elev*.6
        b.copy(a).addScaledVector(east,Math.cos(ang)*rad*.75).addScaledVector(north,Math.sin(ang)*rad*.75)
        b.y+=elev*.8
        line(a,b,.11,.012,k%2?color:cream,gain*.86,.04)
      }
    }else if(type==='capture'){
      // Rising vertical capture beacon streaks + bright core flare.
      sprite(to,3.2,3.2,color,gain*.9,1)
      for(let k=0;k<8;k++){
        const ang=k*(Math.PI*2/8)+t*1.3
        const rad=4.2+2.4*ease(1-gain)
        a.copy(to).addScaledVector(east,Math.cos(ang)*rad).addScaledVector(north,Math.sin(ang)*rad)
        b.copy(a)
        b.y+=7.5*gain+1.5
        line(a,b,.26,.04,k%2?color:cream,gain*.75,.04)
      }
    }else{
      a.copy(to)
      a.y+=.1+(1-gain)*3.62
      sprite(a,2.6,2.6,color,gain*1.05,1)
      b.copy(a)
      b.y+=5*gain
      line(a,b,.57,.8,color,.57*gain,0)
      for(let k=0;k<6;k++){
        const ang=k*(Math.PI*2/6)+t*3.2
        edge.copy(a).addScaledVector(east,Math.cos(ang)*1.8*ease(1-gain)).addScaledVector(north,Math.sin(ang)*1.8*ease(1-gain))
        line(a,edge,.1,.015,cream,gain*.8,.04)
      }
    }
  }
  function clash(e,t) {
    const gain=clamp((.42-t)*3.2)
    if(gain<=0)return
    const rad=1.8+6.4*ease(t/.28)
    sprite(e.to,2.8+rad*.35,2.8+rad*.35,cream,gain*1.35,1)
    sprite(e.to,3.6+rad*.45,3.6+rad*.45,coral,gain*.75,4,e.seed*.01,t*4.2)
    for(let k=0;k<2;k++){
      const s=k?1:-1
      a.copy(e.to).addScaledVector(east,-s*rad*.72).addScaledVector(up,-rad*.42).addScaledVector(north,s*rad*.24)
      b.copy(e.to).addScaledVector(east,s*rad*.72).addScaledVector(up,rad*.42).addScaledVector(north,-s*rad*.24)
      line(a,b,.24,.04,k?ice:coral,gain*1.15,.08)
      line(a,b,.09,.02,cream,gain*1.4,.04)
    }
    for(let k=0;k<12;k++){
      const ang=k*(Math.PI*2/12)+e.seed*.21
      const elev=(seed(e.seed+k+13)-.5)*1.5
      a.copy(e.to).addScaledVector(east,Math.cos(ang)*rad*.2).addScaledVector(north,Math.sin(ang)*rad*.2).addScaledVector(up,elev*.2)
      b.copy(e.to).addScaledVector(east,Math.cos(ang)*rad).addScaledVector(north,Math.sin(ang)*rad).addScaledVector(up,elev*rad*.48)
      line(a,b,.11,.012,k%3===0?cream:(k%2?ice:coral),gain*1.05,.06)
    }
  }
  function mapWarn(e,t) {
    const dur=Math.max(.1,e.life||lifespan.mapWarn)
    const u=clamp(t/dur)
    const pulse=.55+.45*Math.sin(t*36)
    const gain=clamp((1-u*.35)*pulse)
    if(gain<=0)return
    const range=e.range||140
    const radius=e.radius||4.5
    dir.copy(e.forward)
    if(dir.lengthSq()<1e-6)dir.set(0,0,-1)
    else dir.normalize()
    side.crossVectors(dir,up)
    if(side.lengthSq()<1e-5)side.set(1,0,0)
    else side.normalize()
    edge.crossVectors(side,dir).normalize()
    center.copy(e.body).addScaledVector(dir,range)
    line(e.body,center,.22,.16,coral,gain*.95,.05)
    line(e.body,center,.08,.06,cream,gain*.85,.02)
    for(let k=0;k<4;k++){
      const ang=k*Math.PI*.5+Math.PI*.25
      const ca=Math.cos(ang)*radius,sa=Math.sin(ang)*radius
      a.copy(e.body).addScaledVector(side,ca).addScaledVector(edge,sa)
      b.copy(center).addScaledVector(side,ca).addScaledVector(edge,sa)
      line(a,b,.12,.08,k%2?rose:coral,gain*.72,.04)
    }
    sprite(e.body,1.8+u*1.8,1.8+u*1.8,coral,gain*1.15,1)
  }
  function mapFire(e,t) {
    const dur=Math.max(.1,e.life||lifespan.mapFire)
    const gain=clamp((1-t/dur)*1.45)
    if(gain<=0)return
    const primary=e.enemy?coral:mint
    const accent=e.enemy?rose:jade
    const width=3.4*(.45+.55*gain)
    dir.subVectors(e.to,e.body)
    const len=dir.length()
    if(len<1e-3)return
    dir.divideScalar(len)
    side.crossVectors(dir,up)
    if(side.lengthSq()<1e-5)side.set(1,0,0)
    else side.normalize()
    edge.crossVectors(side,dir).normalize()
    line(e.body,e.to,width,width*.85,accent,gain*.78,.14)
    line(e.body,e.to,width*.58,width*.52,primary,gain*1.15,.08)
    line(e.body,e.to,width*.26,width*.22,cream,gain*1.5,.04)
    sprite(e.body,4.6*gain+1.4,4.6*gain+1.4,cream,gain*1.4,1)
    sprite(e.to,6.4*gain+1.8,6.4*gain+1.8,primary,gain*1.3,1)
    const segs=12
    for(let h=0;h<2;h++){
      for(let i=0;i<=segs;i++){
        const f=i/segs
        const ang=f*14+t*18+h*Math.PI
        const rad=width*.65*(.65+.35*Math.sin(f*Math.PI))
        b.copy(e.body).addScaledVector(dir,len*f)
          .addScaledVector(side,Math.cos(ang)*rad)
          .addScaledVector(edge,Math.sin(ang)*rad)
        if(i>0)line(a,b,.22,.18,h?cream:primary,gain*.82,.04)
        a.copy(b)
      }
    }
  }
  return {slash,heal,shield:pulse,spawn:pulse,land:pulse,dash:pulse,capture:pulse,clash,mapWarn,mapFire}
}
