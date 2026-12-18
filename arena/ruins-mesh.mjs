export const stride=7
export const finish={
  room:0,concrete:1,glass:2,steel:3,rust:4,plaster:5,carbon:6,
  plate:7,ceiling:8,dust:9,container:10,warning:11,light:12,ash:13,cabin:14,panel:15
}

export function paint(cell,layer=0) {
  // One in six cargo shells is oxide red. The stacked tier is offset by three.
  return finish.container+((cell.building-1+layer*3)%6===2 ? .25:0)
}

export function randomFor(seed) {
  let value=Math.imul(seed|0,1664525)+1013904223
  return ()=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0
    return value/4294967296
  }
}

// The same local frame serves room bays, jagged slab ends and curtain walls.
// u measures distance along a cut, n points out of the remaining structure.
export function frame({x,z,ux,uz,nx,nz}) {
  return (u,y,n=0)=>[x+ux*u+nx*n,y,z+uz*u+nz*n]
}

export class Masonry {
  data=new Float32Array(4096)
  used=0
  vertex(p,kind,tone,u=0,v=0) {
    let i=this.used
    const a=this.data
    a[i++]=p[0];a[i++]=p[1];a[i++]=p[2]
    a[i++]=kind;a[i++]=tone;a[i++]=u;a[i++]=v
    this.used=i
  }
  reserve() {
    if (this.used+4*stride<=this.data.length) return
    const larger=new Float32Array(this.data.length*2)
    larger.set(this.data)
    this.data=larger
  }
  face(kind,tone,a,b,c,d=c) {
    this.reserve()
    this.vertex(a,kind,tone)
    this.vertex(b,kind,tone)
    this.vertex(c,kind,tone)
    this.vertex(d,kind,tone)
  }
  stain(core,a,b) {
    this.reserve()
    this.vertex(core,finish.ash,1,0)
    this.vertex(a,finish.ash,1,1)
    this.vertex(b,finish.ash,1,1)
    this.vertex(b,finish.ash,1,1)
  }
  room(w,p,tone) {
    this.reserve()
    const l=(w.low-w.base)/w.pitch, h=(w.high-w.base)/w.pitch
    const span=Math.max(.78,1.81*w.pitch)
    const a=(w.x*w.ux+w.z*w.uz)/span,b=a+w.width/span
    const kind=finish.room+w.roomKind*.1
    this.vertex(p(0,w.low),kind,tone,a,l)
    this.vertex(p(w.width,w.low),kind,tone,b,l)
    this.vertex(p(w.width,w.high),kind,tone,b,h)
    this.vertex(p(0,w.high),kind,tone,a,h)
  }
  // Tag only the internal slabs and fittings with the adjacent office
  // grid so that surviving lamps illuminate their broken edges.
  lightFrom(start,wall) {
    const pitch=wall.ux?wall.pitch:-wall.pitch
    for (let i=start+5;i<this.used;i+=stride) {
      this.data[i]=pitch
      this.data[i+1]=wall.base
    }
  }
  // A box section bent in three dimensions, with a closed sheared end.
  beam(a,b,r,kind=finish.steel,tone=1,ratio=1) {
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
    const len=Math.hypot(x,y,z)
    if (len<1e-6) return
    const run=Math.hypot(x,z)
    const u=run<1e-6?r:r*z/run, v=run<1e-6?0:-r*x/run
    const s=v*y/len*ratio,t=(u*z-v*x)/len*ratio,k=-u*y/len*ratio
    const corner=(p,l,h)=>[p[0]+l*u+h*s,p[1]+h*t,p[2]+l*v+h*k]
    const a1=corner(a,-1,-1),a2=corner(a,1,-1),a3=corner(a,1,1),a4=corner(a,-1,1)
    const b1=corner(b,-1,-1),b2=corner(b,1,-1),b3=corner(b,1,1),b4=corner(b,-1,1)
    this.face(kind,.66*tone,a1,b1,b2,a2)
    this.face(kind,.9*tone,a2,b2,b3,a3)
    this.face(kind,tone,a3,b3,b4,a4)
    this.face(kind,.8*tone,a4,b4,b1,a1)
    this.face(kind,tone*1.18,b1,b2,b3,b4)
  }
  // Thin crossed strips preserve the silhouette of individual wires.
  wire(a,b,r,kind=finish.rust,tone=1) {
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
    const len=Math.hypot(x,y,z)
    if (len<1e-6) return
    const run=Math.hypot(x,z)
    const u=run<1e-6?r:r*z/run, v=run<1e-6?0:-r*x/run
    const strip=(i,j,k)=>{
      this.face(kind,tone,[a[0]+i,a[1]+j,a[2]+k],[a[0]-i,a[1]-j,a[2]-k],
        [b[0]-i,b[1]-j,b[2]-k],[b[0]+i,b[1]+j,b[2]+k])
    }
    strip(u,0,v)
    strip(v*y/len,(u*z-v*x)/len,-u*y/len)
  }
  take() {
    const points=this.data.slice(0,this.used)
    this.used=0
    return points
  }
}
