import {
  InstancedBufferGeometry, InterleavedBuffer, InterleavedBufferAttribute
} from 'three'

// A frontage uses local x = fraction of lease width, y = shop height,
// z = depth on the pavement. A projecting blade uses the same right-handed
// frame with y normalized to its drop and z to its cantilever span.
export class Pattern {
  data=[]
  indices=[]

  panel(a,b,c,d,kind,occlusion=1,flip=false) {
    const i=this.data.length/7
    this.data.push(...a,+flip,0,kind,occlusion,...b,+!flip,0,kind,occlusion,
      ...c,+!flip,1,kind,occlusion,...d,+flip,1,kind,occlusion)
    this.indices.push(i,i+1,i+2,i+2,i+3,i)
  }

  face(x0,x1,y0,y1,z,kind,ao=1) {
    this.panel([x0,y1,z],[x1,y1,z],[x1,y0,z],[x0,y0,z],kind,ao)
  }

  lid(x0,x1,y,z0,z1,kind,ao=1) {
    this.panel([x0,y,z0],[x1,y,z0],[x1,y,z1],[x0,y,z1],kind,ao)
  }

  end(x,y0,y1,z0,z1,kind,ao=1,flip=false) {
    this.panel([x,y1,z0],[x,y1,z1],[x,y0,z1],[x,y0,z0],kind,ao,flip)
  }

  box(x0,x1,y0,y1,z0,z1,kind,ao=1) {
    this.face(x0,x1,y0,y1,z1,kind,ao)
    this.face(x0,x1,y0,y1,z0,kind,.72*ao)
    this.lid(x0,x1,y1,z0,z1,kind,1.21*ao)
    this.lid(x0,x1,y0,z0,z1,kind,.59*ao)
    for(const x of [x0,x1])this.end(x,y0,y1,z0,z1,kind,.83*ao)
  }

  // Turn a cross-section in the shop's local frame. Give each ring one
  // seam so printed labels and grain follow the whole circumference.
  turn(x,z,steps,silhouette,pleat=0) {
    let previous
    for(const [y,w,d,kind,ao=1] of silhouette){
      const ring=[]
      for(let j=0;j<=steps;j++){
        const a=j*2*Math.PI/steps
        const b=a+y*pleat*38
        const r=j%2 ? 1.-pleat : 1.
        const v=[x+r*w*Math.cos(b),y,z+r*d*Math.sin(b)]
        if(previous && j>0){
          const i=this.data.length
          this.panel(previous[j-1],previous[j],v,ring[j-1],kind,ao)
          this.data[i+3]=this.data[i+24]=(j-1)/steps
          this.data[i+10]=this.data[i+17]=j/steps
        }
        ring.push(v)
      }
      previous=ring
    }
  }

  // A bent tube has four facets. A raised white centre and tinted shoulders
  // carry the glare out to the darker lamp ends even at grazing angles.
  tube(points,kind,radius=.008,sides=[-.036,.036]) {
    for(const x of sides){
      const side=Math.sign(x)
      let prev
      for(let i=0;i<points.length;i++){
        const [a,b]=points[Math.max(0,i-1)],[c,d]=points[Math.min(points.length-1,i+1)]
        const [z,y]=points[i]
        const r=radius/Math.max(.0001,Math.hypot((d-b)*2,c-a))
        const dy=(c-a)*r*.5,dz=(b-d)*r*2
        const edge=[[x,y+dy,z+dz],[x+radius*side,y,z],[x,y-dy,z-dz],[x-radius*side,y,z]]
        if(prev)for(let j=0;j<4;j++){
          this.panel(prev[j],edge[j],edge[(j+1)%4],prev[(j+1)%4],kind,j<2?1:.55)
        }
        prev=edge
      }
    }
  }

  brace(y0,z0,y1,z1,width=.009,kind=21) {
    const a=[-.019,y0-width,z0],b=[.019,y0-width,z0]
    const c=[.019,y1-width,z1],d=[-.019,y1-width,z1]
    const up=([x,y,z])=>[x,y+2*width,z]
    this.panel(a,b,c,d,kind,.47)
    this.panel(up(a),up(b),up(c),up(d),kind,1.12)
    this.panel(a,d,up(d),up(a),kind,.71)
    this.panel(b,c,up(c),up(b),kind,.87)
  }

  geometry() {
    const geom=new InstancedBufferGeometry()
    const packed=new InterleavedBuffer(Float32Array.from(this.data),7)
    geom.setAttribute('position',new InterleavedBufferAttribute(packed,3,0))
    geom.setAttribute('stock',new InterleavedBufferAttribute(packed,4,3))
    geom.setIndex(this.indices)
    return geom
  }
}
