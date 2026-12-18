import { BufferGeometry, Color, Float32BufferAttribute } from 'three'

// Finish channels are resolved by roads-coat at draw time, allowing the
// taxi body, silver roof, tinted glass and lights to use one material.
export const BODY=1, GLASS=2, METAL=3, TYRE=4, RIM=5, ROOF=6, TAXI=7
export const HEAD=8, TAIL=9, CABIN=10, BOARD=11, LED=12, TRIM=13, FLANK=14

export function coachwork() {
  const xyz=[],colors=[],finish=[],uv=[],indices=[]
  const color=new Color()
  function vertex(p,paint,tint,u=0,v=0,atlas=-1) {
    const i=xyz.length/3
    xyz.push(...p)
    color.setHex(tint)
    colors.push(color.r,color.g,color.b)
    finish.push(paint,atlas)
    uv.push(u,v)
    return i
  }
  function quad(a,b,c,d,paint,tint,atlas=-1) {
    const i=vertex(a,paint,tint,0,0,atlas)
    vertex(b,paint,tint,1,0,atlas)
    vertex(c,paint,tint,1,1,atlas)
    vertex(d,paint,tint,0,1,atlas)
    indices.push(i,i+1,i+2,i+2,i+3,i)
  }
  // Each plan ring has a different width and nose/tail overhang. A bevel
  // along the shoulders rolls reflected light over the edge of the panels.
  function loft(rings,paint,tint,cap=true) {
    let prev
    for (const [y,w,f,b,r] of rings) {
      const inset=.293*r
      const plan=[
        [-w+r,f],[w-r,f],[w-inset,f-inset],[w,f-r],[w,b+r],[w-inset,b+inset],
        [w-r,b],[-w+r,b],[-w+inset,b+inset],[-w,b+r],[-w,f-r],[-w+inset,f-inset]
      ]
      const ring=plan.map(([x,z])=>vertex([x,y,z],paint,tint))
      if (prev) for (let k=0;k<12;k++) {
        const j=(k+1)%12
        indices.push(prev[k],prev[j],ring[j],ring[j],ring[k],prev[k])
      }
      prev=ring
    }
    if (cap) for(let j=1;j<11;j++) indices.push(prev[0],prev[j],prev[j+1])
  }
  function side(sign,x,y,z,w,h,paint,tint,atlas=-1) {
    const a=z+w*.5*sign,b=z-w*.5*sign
    quad([x*sign,y,a],[x*sign,y,b],[x*sign,y+h,b],[x*sign,y+h,a],paint,tint,atlas)
  }
  function end(z,x,y,w,h,paint,tint,atlas=-1) {
    const a=x-Math.sign(z)*w*.5,b=x+Math.sign(z)*w*.5
    quad([a,y,z],[b,y,z],[b,y+h,z],[a,y+h,z],paint,tint,atlas)
  }
  function top(x,y,z,w,d,paint,tint,atlas=-1) {
    quad([x-w*.5,y,z+d*.5],[x+w*.5,y,z+d*.5],
         [x+w*.5,y,z-d*.5],[x-w*.5,y,z-d*.5],paint,tint,atlas)
  }
  function box(x,y,z,w,h,d,paint,tint) {
    top(x,y+h*.5,z,w,d,paint,tint)
    for (const s of [-1,1]) {
      side(s,x*s+w*.5,y-h*.5,z,d,h,paint,tint)
      end(z+s*d*.5,x,y-h*.5,w,h,paint,tint)
    }
  }
  function wheel(s,x,z,r) {
    const outer=x+.006, inner=x-.044
    let prev
    const n=14
    const hub=vertex([s*(outer+.002),r,z],RIM,0xb7bdbe,.5,.5)
    for(let k=0;k<=n;k++) {
      const a=k/n*2*Math.PI, u=Math.cos(a), v=Math.sin(a)
      const rim=vertex([s*outer,r*(1+u*.55),z+v*r*.55],RIM,0x9aa4a6,.5+v*.5,.5+u*.5)
      const rubber=vertex([s*outer,r*(1+u*.55),z+v*r*.55],TYRE,0x16181b)
      const wall=vertex([s*outer,r*(1+u),z+v*r],TYRE,0x292d30)
      const back=vertex([s*inner,r*(1+u),z+v*r],TYRE,0x0c1114)
      if (prev) {
        const tri=[hub,prev.rim,rim,prev.rubber,prev.wall,wall,wall,rubber,prev.rubber,
          prev.wall,prev.back,back,back,wall,prev.wall]
        indices.push(...(s>0?tri:tri.reverse()))
      }
      prev={rim,rubber,wall,back}
    }
  }
  function geometry() {
    const g=new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(xyz,3))
    g.setAttribute('color',new Float32BufferAttribute(colors,3))
    g.setAttribute('finish',new Float32BufferAttribute(finish,2))
    g.setAttribute('uv',new Float32BufferAttribute(uv,2))
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  }
  return {quad,loft,box,side,end,top,wheel,geometry}
}
