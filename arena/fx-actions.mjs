import { V,ice,coral,rose,jade,mint,cream,fog,east,north,
  seed,clamp,ease } from './fx-shapes.mjs'

export const lifespan={
  prime:.32,guard:.28,shot:.44,slash:.31,missile:.66,burst:.47,hit:.92,kill:1.94,
  heal:1.04,shield:.43,spawn:.59,dash:.38,land:.48,capture:.88
}

export function actions({line,sprite,ring}) {
  const a=V(),b=V(),side=V(),dir=V(),center=V()
  function slash(e,t) {
    const {body,right,forward,combo}=e
    const sign=combo===2?-1:1
    const reach=combo===3?4.25:3.61
    const color=e.enemy?coral:rose
    const gain=clamp((.31-t)*7.3)
    const progress=ease((t+.024)/.225)
    const trailing=clamp((t-.07)/.245)
    if(gain<=0)return
    dir.crossVectors(right,forward).normalize()
    side.copy(right).multiplyScalar(sign).addScaledVector(dir,combo===3?.09:.46*sign).normalize()
    center.copy(body).addScaledVector(forward,.13)
    const start=(trailing-.5)*2.96,end=(progress-.5)*2.96
    for(let row=0;row<4;row++){
      const radius=reach-row*.23
      for(let i=0;i<=23;i++){
        const u=i/23
        const angle=start+(end-start)*u
        b.copy(center).addScaledVector(side,Math.sin(angle)*radius)
          .addScaledVector(forward,Math.cos(angle)*radius)
        const w=row===0?.17:.41
        if(i>0)line(a,b,w,w,color,gain*u*(row===0?1.29:.24))
        a.copy(b)
      }
    }
    line(center,b,.082,.147,cream,gain*.89)
    sprite(b,1,1,color,gain,1)
  }
  function heal(e,t) {
    const gain=clamp(1.32-t*1.36)
    const r=16*ease(t/.92)
    const color=e.enemy?coral:jade
    ring(e.to,r,.15,color,gain)
    ring(e.to,r*.94,.061,e.enemy?rose:mint,gain*.6)
    for(let i=0;i<20;i++){
      const age=t-.28*seed(e.seed+i)
      if(age<0)continue
      const radius=(i%3===0?.15:.47)*r*(.48+.52*seed(i+e.seed+4))
      a.copy(e.to)
      a.x+=radius*Math.sin(i*2.4)
      a.z+=radius*Math.cos(i*2.4)
      a.y+=age*3-1
      sprite(a,.34,.34,color,.83*Math.sin(Math.PI*clamp(age/.74)),3)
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
      ring(a,r,.129,dash?color:fog,gain*.78,dash?right:east,dash?dir:north)
      if(to.y-e.ground>.34||e.ground< -2.5){
        // A pressure front leaves brief condensation around its edge.
        // Only a solid surface underneath can kick up a carpet of dust.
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
        const r=(1-gain)*(2.4+3.87*seed(k))
        b.copy(to).addScaledVector(right,Math.cos(i*2.4)*r)
          .addScaledVector(forward,Math.sin(i*2.4)*r)
        b.y+=.17+t*1.66*seed(k+1)
        sprite(b,1.4,.75,fog,gain*.27,2,i*.23+t,k%17)
      }
    }else if(type==='shield'){
      ring(to,8*ease(1-gain),.18,color,gain)
    }else if(type==='capture'){
      ring(to,11+6*ease(1-gain),.36,color,gain)
    }else{
      a.copy(to)
      a.y+=.1+(1-gain)*3.62
      ring(a,1.59,.17,color,gain)
      b.copy(a)
      b.y+=5*gain
      line(a,b,.57,.8,color,.57*gain,0)
    }
  }
  return {slash,heal,shield:pulse,spawn:pulse,land:pulse,dash:pulse,capture:pulse}
}
