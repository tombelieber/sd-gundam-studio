import {ease} from './spectrum-score'
const {sin,cos,PI}=Math
const scatter=n=>{const v=sin(n*95.127)*40673.254;return v-Math.floor(v)}
const pearl=[.962,1,.984],ice=[.243,.746,1],red=[1,.018,.076],pink=[1,.351,.708]
const crest=(u,p=.37)=>u<p?u/p:(1-u)/(1-p)

// The large silhouettes and the thin fragments have different lifetimes.
// Only absolute clip time enters these paths. A paused frame can be revisited
// even with the camera behind the light, without particle history.
export function gestures(pen,state,reach){
 const {curve}=pen
 const {edge,tint,seed,t,amber,rose,ruby,veil,charge,rush,ball,heat,tail,hold,out}=state
 const random=i=>scatter(i+seed*.5872)
 const gentle=state.kind==='jade'
 const ember=ruby?pink:edge
 const count=amber?34:ruby?13:rose?15:gentle?37:42
 // Threads coalesce into the point, contracting rather than expanding.
 if(charge>.005){
   for(let i=0;i<(ruby?34:12);i++){
     const age=(t/state.lead+2.05+random(i))%1
     const a=t*4.35+age*3.2+i*2.4
     const length=(.13+.52*random(i+7))*(ruby?1.33:rose?1.45:1)
     curve(3,i%3?ember:pearl,charge*sin(PI*age)*.92,u=>{
        const z=1-age+.094*u
        return [length*z,(.034+.51*random(i+19))*z,a-.5*u,(rose?.046:ruby?.017:.011)*crest(u)]
     })
   }
 }
 // Broken arcs tilt in depth. The rings open in different directions,
 // accelerating as the tips tear off. Red and pink light have no green arcs.
 if(!rose&&!amber&&!ruby){
   for(let i=0;i<(gentle?4:3);i++){
     const age=t-.026*(i%2)
     const r=(.09+(gentle?.514:.568)*(1-Math.exp(-Math.max(0,age)*11)))*(1-.195*(i%2))
     const base=.231+PI*i+.33*(i%2)+seed*.083+age*4.079+i*.06
     const power=ease(age,.012,.093)*(1-ease(age,.239,.52))*(i<2?1:.596)
     curve(25,i===1?tint:edge,power,u=>{
        const a=base+(i<2?2.63:1.47)*u
        const s=sin(a+.194)
        return [-.031+age*.194+r*(.405*s+.017*cos(a*2.)-.094*i),r*(1+.055*cos(2*a+seed)),a,(.009+.027*(i===0?1:.84))*sin(PI*u)**.7]
     })
   }
 }
 // Backlit shards and petals. The fuchsia flares peel back towards the
 // enamel while the emerald key travels ahead of it.
 const petal=amber?0:ruby?rush*.814:Math.max(ball*.806,rush,(rose?.46:.23)*heat)
 if(petal>.015){
   for(let i=0;i<(veil?22:ruby?12:16);i++){
     const f=random(i+.15),a=i*2.39996+seed+t*.875
     const l=(.326+.798*f)*(.36+petal*.74)*(rose?1.164:1)
     const h=(.226+.35*random(i+58))*(.236+.684*petal)*(ruby?.73:rose?1.33:1)
     const sharp=i%3===1
     const direction=rose&&i%3!==0?-.736:i%5===1?.18:1
     const bend=(rose?-.78:.19)*(i%2?1:-1)
     const color=ruby?(sharp?ice:red):rose?(sharp?pink:edge):i%5===1?tint:sharp?edge:tint
     curve(6,color,petal*(.677+.31*random(i-.3)),(u,j)=>{
        const s=j===3&&sharp?.78:1
        return [.068+direction*l*u*(j===4&&i%3===0?.81:1),h*(u+.11*sin(PI*u))*s,
          a+bend*u,(rose?.206:sharp?.157:.077)*(.52+.69*f)*crest(u,.38)*(j===3&&sharp?.47:1)]
     })
   }
 }
 // Split streamers, with gaps of dark sky left between them.
 const split=amber||rose?0:Math.max(rush,heat*(ruby?.78:veil?.93:.246))
 if(split>.016&&reach>.12){
   for(let i=0;i<(veil?23:ruby?13:11);i++){
      const f=random(i+7.4),a=seed+i*2.39996+t*(i%2?1.15:-2.42)
      const length=Math.min(reach,(veil?4.59:ruby?3.88:2.71)*(.535+f*.65))
      const stripe=ruby&&i%3!==0
      const h=(stripe?.164:ruby?.268:veil?.312:.28)*(.63+.62*random(i+17))
      const tether=i%3===2
      const body=stripe?red:ruby?ice:i%2?edge:tint
      const sweep=t*(i%3+2)*1.17+random(i+.9)
      const first=tether?0:sweep%1
      const z=tether?1:.85*Math.sin(PI*first)
      curve(8,body,split*z*(stripe?.821:.653),(u,j)=>{
        const x=length*(tether?u:first*.65+.35*u)
        const motion=sin(4.49*x-18.44*t+seed+i)
        const cut=1+(random(j+i*13)-.5)*(tether?.33:.125)
        const amp=h*(stripe?.165+.362*x:ruby?.398+.258*x:veil?.21+.361*x:.332+.617*split)
        const path=amp*(1+.184*motion+.071*cos(7*x-32*t))*cut
        return [x,path*ease(x,0,.47),a+x*.317,(tether?.034:.067)*(veil?1.47:1)*crest(u,.53)*(.317+.757*random(i+35))]
      })
   }
 }
 // Long calligraphic cuts break up the smooth column into unequal facets.
 if(split>.04&&reach>.63){
    const n=ruby?4:veil?8:6
    for(let i=0;i<n;i++){
       const j=i>>1
       const move=(Math.max(0,t)*2.9+j*.297+seed*.04)%1
       const f=random(i+6.5)
       const on=j===0?rush:split*Math.sin(move*PI)**.53
       const far=Math.min(reach,(veil?4.22:ruby?3.65:2.98)*(.67+f*.38))
       const lift=(i%2?PI:0)+.23*Math.cos(seed+i+6*t)
       const h=(veil?.667:ruby?.437:.348)*(.64+.5*random(i+.1))
       const x=j===0?0:move*.49
       const cells=ruby?9:6
       curve(cells,ruby?ice:i<2?tint:edge,on*(.63+.32*f),(u,k)=>{
          const axial=far*(x+(1.-x)*u)
          const cut=ruby?.71+.46*random(k+j*12):k===3?.43:k===4?.73:1
          const rise=ruby?.23+.68*u:Math.sin(u*2.27)
          const width=ruby?.021:(.079+.051*f)*(k===2?1.21:1)
          return [axial,cut*h*rise,lift+.027*k,width*crest(u,.361)]
       })
    }
 }
 if(rose&&tail>.05){
   for(let i=0;i<6;i++){
     const a=i*2.399+t*3.45+seed
     curve(9,i%2?pink:tint,tail*.875,u=>{
       const x=u*reach*(.69+random(i+.41)*.3)
       const h=(.15+.043*sin(u*8.+t*21.+i))*(.87+.21*random(i+.3))
       return [x,h*(1-u)*ease(u,0,.129),a+1.22*u,.076*crest(u,.271)]
     })
   }
 }
 if(t>0){
   // Flecks leave the bright centre and coast in a shallow spiral.
   for(let i=0;i<count;i++){
     const f=random(i+.123),a=seed+2.4*i+.42*t
     const age=(t-(amber?.08:.114)*random(i+7))/(.227+.412*f)
     if(age<=0||age>=1)continue
     const x=(1-(1-age)**2)*((amber?.41:1.27)*random(i+.41)-(i%3?.05:amber?.86:1.77))
     const h=(.352+random(i+6)*.992)*age**.661
     const color=amber?i%3?edge:tint:i%3===1?pearl:ember
     const length=(.052+.157*f)*(1-.76*age)
     const strength=sin(PI*age)**.72
     curve(3,color,strength*(.623+.35*f),u=>[x+u*length*(x<0?-1:1),h+length*u*.576,a+.034*u,(.009+.023*random(i+23))*crest(u)])
   }
 }
 if(!amber&&!rose&&out>-.006&&out<.392){
   // The last colour is pulled away from the part before it disappears.
   const depart=ease(t,hold-.006,hold+.135)
   if(ruby){
      for(let i=0;i<14;i++){
         const z=out*6.29+.58*random(i+.11)
         const life=depart*(1-ease(out,.15,.317))
         curve(3,i%3?pink:red,life*(.351+.41*random(i)),u=>[z+.071*u,.29*random(i+.8)+.03*u,i*2.4,.016*crest(u)])
      }
   }
   for(let i=0;i<9;i++){
     const slide=(.084+Math.max(0,out)*(5.17+6.69*random(i+.311)))
     const opacity=depart*(1-ease(out,.088,.317+.072*random(i)))
     curve(11,ruby?red:i%3?tint:edge,opacity*(ruby?.172+.224*random(i):.1+.152*random(i)),u=>{
       const h=(.028+.107*random(i+2))*(1+.679*sin(u*8.+i))
       return [slide+u*(1.3+random(i)*1.76),h,i*2.4+2.04*u+t*3,(ruby?.069:.027)*crest(u,.42)]
     })
   }
 }
}
