import { finish as f } from './skyline-structure-style.mjs'

const HOOP_OFFSETS=[.077,.226,.387]

// Folded steel water tank on a mounting cradle with hoops, removable lid
// and a short valve riser. The assembly fits the existing mechanical cap.
function vessel(s,u,v,r,y,height,style,lid) {
  let a=u+r,b=v
  const h=y+height
  for (let i=1; i<=16; ++i) {
    const angle=i*Math.PI/8
    const x=u+r*Math.cos(angle), z=v+r*Math.sin(angle)
    s.quad(a,y,b, a,h,b, x,h,z, x,y,z, style)
    if (lid && i%2===0) {
      const prev=angle-Math.PI/4
      s.quad(u+r*Math.cos(prev),h,v+r*Math.sin(prev), u,h,v, x,h,z, a,h,b, lid)
    }
    a=x
    b=z
  }
}

export function waterTank(s,r,cap) {
  const u=-.358*r, v=.202*r
  const w=Math.min(.144*r,.348)
  const height=.41
  const y=cap+.185
  vessel(s,u,v,w+.014,y,.04,f.steel,f.alloy)
  vessel(s,u,v,w,y+.04,height,f.reservoir,f.alloy)
  for (let i=0; i<3; ++i) {
    vessel(s,u,v,w+.011,y+HOOP_OFFSETS[i],.017,f.coping,0)
  }
  vessel(s,u,v,.067,y+height+.04,.052,f.steel,f.coping)
  s.box(u+w*.6,u+w*.6+.041,v-w-.02,v,y+height+.04,y+height+.082,f.brass,f.brass,true)
  s.box(u+w*.6,u+w*.6+.041,v-w-.02,v-w+.021,cap+.185,y+height+.04,f.brass,f.brass,true)
}

export function accessLadder(s,r,h,cap) {
  const d=-.36*r-.078
  const a=-.164*r
  for (let k=0; k<2; ++k) {
    const u=k?a+.128:a
    s.box(u-.011,u+.011,d-.01,d+.01,h+.042,cap+.135,f.alloy,f.coping,true)
    s.box(u-.012,u+.012,d,-.359*r,cap-.13,cap-.109,f.steel,f.alloy,true)
  }
  for (let y=h+.093; y<cap+.048; y+=.074) {
    s.box(a,a+.128,d-.024,d-.01,y,y+.015,f.steel,f.alloy,true,f.steel)
  }
}
