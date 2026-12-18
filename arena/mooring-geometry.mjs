import { BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Vector3 } from 'three'

// One indexed, flat-shaded batch per prototype. The design coordinates are
// metres, with +Z forward and Y=0 at the waterline. Lamps share the harbour
// paint shader with the passing ferries.
export function marineGeometry(draw,defaultLight=0,distant=false) {
  const position=[], normal=[], color=[], lamp=[], index=[]
  const a=new Vector3(), b=new Vector3(), n=new Vector3(), p=new Vector3()
  const xAxis=new Vector3(), yAxis=new Vector3(), zAxis=new Vector3()
  const rgb=new Color(), rotation=new Matrix4(), euler=new Euler()
  const palette=new Map()
  function face(v,w,u,h,tint,emission=defaultLight) {
    n.crossVectors(a.fromArray(w).sub(p.fromArray(v)),b.fromArray(u).sub(p))
    if(n.lengthSq()<1e-17){
      if(h)face(v,u,h,null,tint,emission)
      return
    }
    n.normalize()
    if(!palette.has(tint))palette.set(tint,rgb.setHex(tint).toArray())
    const [r,g,blue]=palette.get(tint)
    const start=lamp.length
    for(let i=0;i<(h?4:3);i++){
      const point=i===0?v:i===1?w:i===2?u:h
      position.push(point[0],point[1],point[2])
      color.push(r,g,blue)
      normal.push(n.x,n.y,n.z)
      lamp.push(emission)
    }
    index.push(start,start+1,start+2)
    if(h)index.push(start,start+2,start+3)
  }
  function orient(x,y,z,ry,rx,rz) {
    rotation.makeRotationFromEuler(euler.set(rx,ry,rz,'YXZ')).setPosition(x,y,z)
  }
  function point(x,y,z) {
    return p.set(x,y,z).applyMatrix4(rotation).toArray()
  }
  function corners(dx,dy,dz,tint,emission) {
    const p0=point(-dx,-dy,-dz),p1=point(dx,-dy,-dz)
    const p2=point(dx,dy,-dz),p3=point(-dx,dy,-dz)
    const p4=point(-dx,-dy,dz),p5=point(dx,-dy,dz)
    const p6=point(dx,dy,dz),p7=point(-dx,dy,dz)
    face(p0,p3,p2,p1,tint,emission)
    face(p4,p5,p6,p7,tint,emission)
    face(p2,p6,p5,p1,tint,emission)
    face(p0,p4,p7,p3,tint,emission)
    face(p3,p7,p6,p2,tint,emission)
    if(!distant)face(p0,p1,p5,p4,tint,emission)
  }
  function box(x,y,z,w,h,d,tint,ry=0,rx=0,rz=0,emission=0) {
    orient(x,y,z,ry,rx,rz)
    corners(w/2,h/2,d/2,tint,emission)
  }
  function beam(v,w,width,tint) {
    const length=zAxis.fromArray(w).sub(a.fromArray(v)).length()
    if(length<1e-6)return
    zAxis.divideScalar(length)
    if(Math.abs(zAxis.y)>.99)yAxis.set(0,0,1)
    else yAxis.set(0,1,0)
    xAxis.crossVectors(yAxis,zAxis).normalize()
    yAxis.crossVectors(zAxis,xAxis)
    rotation.makeBasis(xAxis,yAxis,zAxis).setPosition(a.lerp(b.fromArray(w),.5))
    // Distant stays, wires and handrails read as two crossed ribbons.
    const r=width*.5, t=length*.5
    if(distant||width<.052){
      face(point(-r,0,-t),point(-r,0,t),point(r,0,t),point(r,0,-t),tint)
      face(point(0,-r,-t),point(0,r,-t),point(0,r,t),point(0,-r,t),tint)
    }else corners(r,r,t,tint,0)
  }
  function cylinder(x,y,z,top,bottom,height,tint,sides=12,ry=0,rx=0,rz=0) {
    orient(x,y,z,ry,rx,rz)
    const h=height*.5, count=Math.min(sides,Math.max(top,bottom)<.09?6:12)
    const start=point(top,h,0),end=point(bottom,-h,0)
    let prev=start,lower=end
    for(let i=1;i<=count;i++){
      const theta=i*Math.PI*2/count,c=Math.cos(theta),s=Math.sin(theta)
      const u=point(c*top,h,s*top),v=point(c*bottom,-h,s*bottom)
      face(prev,u,v,lower,tint)
      if(i>1&&i<count){
        face(start,u,prev,null,tint)
        face(end,lower,v,null,tint)
      }
      prev=u
      lower=v
    }
  }
  draw({box,beam,cylinder,quad:face,
    tri:(v,w,u,tint)=>face(v,w,u,null,tint),
    glow:(x,y,z,w,h,d,tint,ry,rx,rz)=>box(x,y,z,w,h,d,tint,ry,rx,rz,1.5)})
  const geometry=new BufferGeometry()
  for(const [key,array] of Object.entries({position,normal,color,lamp}))
    geometry.setAttribute(key,new Float32BufferAttribute(array,key==='lamp'?1:3))
  geometry.setIndex(index)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}
