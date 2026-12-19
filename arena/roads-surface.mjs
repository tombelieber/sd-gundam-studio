import { shadeAtGrade } from './roads-shadow.mjs'
import { ferrySpan, eastEdge, endPlate, capFaces } from './roads-east-edge.mjs'
import { eastCap } from './roads-east.mjs'
import { seaFront, portalPier, spanFace } from './roads-span.mjs'
import * as T from 'three'
import { asphalt } from './roads-markings.mjs'
import { roadJunctions } from './roads-junctions.mjs'
import { pierFoot, pierPlan } from './road-piers.mjs'
import { lightingPlan } from './roads-furniture.mjs'

function bridgeWorks(network) {
  const select=pierPlan(network)
  const stone = [], shade = [], anchors=[]
  const footing = new T.BoxGeometry().toNonIndexed().getAttribute('position')
  function face(a,b,c,d,k) {
    stone.push(...a,...b,...c,...c,...d,...a)
    for (let n=0;n<6;n++) shade.push(.24*k,.26*k,.27*k)
  }
  function pillar(p) {
    const top=p.y-.17
    if(p.slab)capFaces(eastCap(p),face)
    const foot=pierFoot(p)
    const h=top-foot
    for (let j=0;j<footing.count;j++) {
      stone.push(p.x+.31*footing.getX(j),foot+h*(footing.getY(j)+.5),p.z+.31*footing.getZ(j))
      shade.push(.16,.18,.2)
    }
  }
  function add(path) {
    let prev
    const posts=select(path)
    for (const p of path) {
      if (posts.has(p)) {
        const first=stone.length/3
        if (seaFront(p) && p.y-p.ground>.68) portalPier({...p,ground:pierFoot(p)},face)
        else pillar(p)
        anchors.push(first,stone.length/3,p.x,p.z)
      }
      const top=[],bottom=[],inner=[]
      for (const sign of [1,-1]) {
        const x=p.x+sign*p.dx, z=p.z+sign*p.dz
        const h=Math.min(.12,(p.y-p.ground-.048)*.2)
        top.push([x,p.y+h,z])
        bottom.push([x,p.y-(p.slab??.2),z])
        inner.push([x-.05*sign*p.dx,p.y+h,z-.05*sign*p.dz])
      }
      const nextEdge={top,bottom,inner,elevated:p.y-p.ground>.08,p}
      if(ferrySpan(p))endPlate(nextEdge,face)
      if (prev && (nextEdge.elevated || prev.elevated)) {
        const ferry=ferrySpan(p)&&ferrySpan(prev.p)
        const local=seaFront(p) && seaFront(prev.p)
        for (let j=0;j<2;++j) {
          if(ferry) { eastEdge(prev,nextEdge,j,face); continue }
          if(local) { spanFace(prev,nextEdge,j,face); continue }
          face(prev.top[j],top[j],bottom[j],prev.bottom[j],.88)
          face(prev.inner[j],inner[j],top[j],prev.top[j],1.55)
        }
        face(prev.bottom[0],bottom[0],bottom[1],prev.bottom[1],.46)
      }
      prev=nextEdge
    }
  }
  function mesh() {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(stone,3))
    g.setAttribute('color',new T.Float32BufferAttribute(shade,3))
    // Keep shafts and caps in the original draw. The per-vertex anchor
    // distinguishes the cap from the intact deck it touches.
    const anchor=new Float32Array(stone.length/3*2).fill(2048)
    for(let i=0;i<anchors.length;i+=4) for(let j=anchors[i];j<anchors[i+1];j++) {
      anchor[2*j]=anchors[i+2]
      anchor[2*j+1]=anchors[i+3]
    }
    g.setAttribute('pierAnchor',new T.BufferAttribute(anchor,2))
    g.computeVertexNormals()
    const m=new T.Mesh(g,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}))
    m.name='Viaducts · fascia and pier caps'
    return m
  }
  return {add,mesh}
}

export function roadSurface(group,network,paths,lighting,facades,crossings,scene) {
  const works=bridgeWorks(network)
  const xyz=[],lanes=[],idx=[],walks=[],directions=[],lights=[]
  const joins=roadJunctions(network)
  joins.shoulders((ax,az,bx,bz,cx,cz,y)=>{
    const i=xyz.length/3
    xyz.push(ax,y,az,bx,y,bz,cx,y,cz)
    for (let n=0;n<3;++n) {
      lanes.push(.5,0,-6,1)
      walks.push(0,0,0,0)
      directions.push(0)
      lights.push(0,-1,0,0)
    }
    const up=(bz-az)*(cx-ax)-(bx-ax)*(cz-az)>0
    idx.push(i,up?i+1:i+2,up?i+2:i+1)
  })
  for (const road of paths.concat(network)) {
    const {width,path,length,elevated,lanes:count}=road
    const plan=lightingPlan(road)
    if (elevated) works.add(path)
    const crossing=+(count>0 && !elevated && length>8 && joins.crossing(path[path.length-1]))
    // Positive distances mark signal-controlled crossings, negative ones a
    // white zebra. Avoid doubling where a way also ends at this junction.
    const markers=(crossings.get(road)??[]).slice().sort((a,b)=>Math.abs(a)-Math.abs(b))
    if (crossing && (!markers.length || Math.abs(markers[0])>4)) markers.unshift(1.02)
    const split=!road.oneWay && count>1 ? Math.ceil(count*.5)/count:0
    while (markers.length<4) markers.push(0)
    function edge({x,y,z,s,dx,dz},marks) {
      const i=xyz.length/3
      const top = count>=0 ? y : count===-5 ? y+.014 : y-.013
      xyz.push(x+dx,top,z+dz,x-dx,top,z-dz)
      lanes.push(0,length-s,count,width,1,length-s,count,width)
      walks.push(...marks,...marks)
      directions.push(split,split)
      const cycle=plan ? (s-plan.start)/plan.interval : 0
      const bound=plan?.last ?? -1
      const denom=plan ? Math.max(.01,Math.hypot(dx,dz))*plan.interval : 1
      lights.push(cycle,bound,-dz/denom,dx/denom,cycle,bound,-dz/denom,dx/denom)
      return i
    }
    const overflow=markers.length>4
    if (!overflow) edge(path[0],markers)
    for (let k=1;k<path.length;++k) {
      let active=markers
      if (overflow) {
        // A long street can contain more crossings than one vec4 stores.
        // Split only those ribbons, so adjacent quads have constant IDs.
        const midpoint=length-(path[k-1].s+path[k].s)*.5
        const distance=m=>Math.abs(Math.abs(m)-midpoint)
        active=markers.slice().sort((a,b)=>distance(a)-distance(b)).slice(0,4)
        edge(path[k-1],active)
      }
      const i=edge(path[k],active)
      idx.push(i-2,i-1,i,i-1,i+1,i)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('lane',new T.Float32BufferAttribute(lanes,4))
  g.setAttribute('crossing',new T.Float32BufferAttribute(walks,4))
  g.setAttribute('centre',new T.Float32BufferAttribute(directions,1))
  g.setAttribute('lightPool',new T.Float32BufferAttribute(lights,4))
  g.setIndex(idx)
  g.computeVertexNormals()
  const surf=new T.Mesh(g,asphalt(lighting,facades))
  surf.name='City roads · lane markings'
  shadeAtGrade(scene,surf.material,'vRoad',network)
  surf.receiveShadow = true
  const bridges=works.mesh()
  const breachField=scene?.userData?.breachField
  if (breachField) {
    group.userData.breachField=breachField
    breachField.patch(surf.material,'vRoad',false,true)
    breachField.mesh(bridges,undefined,false,'viaduct')
  }
  group.add(surf,bridges)
  return { raised: bridges, asphalt: surf }
}
