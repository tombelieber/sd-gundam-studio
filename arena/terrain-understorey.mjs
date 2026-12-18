import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Branches and smaller leaf groups only resolve while flying close to the
// treetops. They share their parent tree's roots, palette and shadow.
export function understorey() {
  const origin=new T.Vector3(0,-1.22,0), fork=new T.Vector3(.016,.04,-.042)
  const up=new T.Vector3(0,1,0), pieces=[]
  const max=540
  function stem(a,b,r0,r1) {
    const delta=b.clone().sub(a)
    const mid=a.clone().lerp(b,.5)
    const twig=new T.CylinderGeometry(r1,r0,delta.length(),4,1,true)
    twig.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,delta.normalize()))
    twig.translate(mid.x,mid.y,mid.z)
    pieces.push(twig)
  }
  stem(origin,fork,.083,.045)
  for(let i=0;i<4;i++) {
    const angle=2.4*i
    stem(fork,new T.Vector3(Math.cos(angle)*.67,.43+i*.048,Math.sin(angle)*.67),.041,.013)
  }
  const mesh=new T.InstancedMesh(mergeGeometries(pieces),new T.MeshLambertMaterial({color:0x46382b}),max)
  mesh.count=0
  mesh.frustumCulled=false
  mesh.userData.noReflection=true
  mesh.name='Hardwood trunks and forks'
  const matrix=new T.Matrix4(), scale=new T.Vector3(), eye=new T.Vector3(9999,9999,9999)
  const candidates=[]
  function update(layout,patches,camera,quality,n) {
    eye.copy(camera.position)
    candidates.length=0
    mesh.count=0
    mesh.visible=quality>0
    if (!mesh.visible) return n
    const sites=layout[0].src,colors=layout[1].src,shadows=layout[2].src
    for(const tile of patches.values()) {
      if(!tile.visible || tile.sphere.distanceToPoint(eye)>94) continue
      for(let i=tile.from;i<tile.from+tile.visible;i++) {
        const dist=(sites[4*i]-eye.x)**2+(sites[4*i+1]-eye.y)**2+(sites[4*i+2]-eye.z)**2
        if(dist<94**2) candidates.push({i,dist})
      }
    }
    candidates.sort((a,b)=>a.dist-b.dist)
    const sitesOut=layout[0].attr.array, colorsOut=layout[1].attr.array, shadowsOut=layout[2].attr.array
    for(const {i,dist} of candidates) {
      if(mesh.count>=max || (quality===1&&mesh.count>=210)) break
      const x=sites[i*4],y=sites[i*4+1],z=sites[i*4+2],r=sites[i*4+3]
      const angle=x*1.81-z*.328
      const fade=1-T.MathUtils.smoothstep(dist,53**2,94**2)
      matrix.makeRotationY(-angle).scale(scale.set(r*fade,r,r*fade)).setPosition(x,y,z)
      mesh.setMatrixAt(mesh.count++,matrix)
      for(let j=0;j<6&&n*4<sitesOut.length;j++,n++) {
        const a=angle+2.4*j
        const reach=r*(.60+.16*Math.sin(angle*5+j))
        sitesOut[n*4]=x+Math.cos(a)*reach
        sitesOut[n*4+1]=y+r*(.29+.24*Math.cos(angle-j))
        sitesOut[n*4+2]=z+Math.sin(a)*reach
        sitesOut[n*4+3]=r*(.33+.14*Math.sin(angle+j))*fade
        for(let c=0;c<3;c++) colorsOut[n*3+c]=colors[i*3+c]*(.81+.35*Math.cos(x+j))
        shadowsOut[n*2]=shadows[i*2]
        shadowsOut[n*2+1]=shadows[i*2+1]
      }
    }
    mesh.instanceMatrix.needsUpdate=true
    return n
  }
  return {mesh,eye,update}
}
