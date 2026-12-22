import {Matrix4,Vector3} from 'three'

// Only run on explicit framing commands. A selected piece can share a GPU
// buffer with an entire arm. Fit exactly the selected index range, including
// its new position in an exploded assembly.
function vertices(mesh,transform,include){
 const g=mesh.geometry,index=g.index?.array
 const positions=g.attributes.position.array
 const {start,count}=g.drawRange
 const end=Math.min(index?.length??positions.length/3,start+count)
 const [xx,xy,xz,,yx,yy,yz,,zx,zy,zz,,dx,dy,dz]=transform.elements
 for(let i=start;i<end;i++){
  const j=3*(index?index[i]:i),x=positions[j],y=positions[j+1],z=positions[j+2]
  include(x*xx+y*yx+z*zx+dx,x*xy+y*yy+z*zy+dy,x*xz+y*yz+z*zz+dz)
 }
}

function wingSpan(wing,basis,include){
 const frame=new Matrix4(),p=new Vector3(),attr=wing.geometry.attributes
 for(let i=0;i<wing.count;i++){
  wing.getMatrixAt(i,frame)
  frame.premultiply(basis)
  for(let j=0;j<=12;j++){
   const u=j/12,center=-.107+.296*u
   const w=.046*(1-u)+1.569*(1-Math.exp(-9.51*u))*(1-u)**1.17+.17*Math.sin(u*Math.PI)
   for(const x of [center-.12*w,center+1.07*w]){
    p.set(attr.aFlank.getX(i)*x,attr.aSpan.getX(i)*u,0).applyMatrix4(frame)
    include(p.x,p.y,p.z,.092)
   }
  }
 }
}

// Physical lights attached to their anchors count as part of the silhouette.
// Ranged shots may leave the frame. Rays with a rose profile are saber blades.
export function extendOptics(scene,basis,include){
 const p=new Vector3(),frame=new Matrix4()
 scene.traverseVisible(mesh=>{
  if(mesh.name==='Air light'&&mesh.isInstancedMesh)wingSpan(mesh,basis,include)
  if(mesh.name==='Grapple tether')vertices(mesh,frame.multiplyMatrices(basis,mesh.matrixWorld),include)
  if(mesh.name==='Studio beam'){
   const {attributes:a,instanceCount}=mesh.geometry
   const length=a.sourceLength,dir=a.directionRadius
   for(let i=0;i<instanceCount;i++){
    if(a.profile.getW(i)<.5||a.emission.getW(i)<.08)continue
    for(const v of [0,length.getW(i)]){
     p.fromBufferAttribute(length,i)
     p.x+=dir.getX(i)*v;p.y+=dir.getY(i)*v;p.z+=dir.getZ(i)*v
     p.applyMatrix4(basis)
     include(p.x,p.y,p.z,dir.getW(i)/3.1)
    }
   }
  }
  // The two movable iris carriers use their actual deployed scale.
  if(mesh.parent?.name==='Studio optics'&&mesh.isGroup&&!mesh.matrixAutoUpdate&&mesh.scale.x>.003){
   frame.multiplyMatrices(basis,mesh.matrixWorld)
   for(const sign of [-1,1])for(const [x,y] of [[.34,1.29],[1.12,0],[.43,-2.29]]){
    p.set(x*sign,y,0).applyMatrix4(frame)
    include(p.x,p.y,p.z,.026)
   }
  }
 })
}

export function fitAssembly(scene,model,yaw,pitch,fov,portrait=false,box=null){
 const right=new Vector3(Math.cos(yaw),0,-Math.sin(yaw))
 const front=new Vector3().setFromSphericalCoords(1,Math.PI/2-pitch,yaw)
 const up=new Vector3().crossVectors(front,right).normalize()
 const basis=new Matrix4().makeBasis(right,up,front).transpose()
 const m=new Matrix4()
 const slope=Math.tan(fov*Math.PI/360)*(box?.95:portrait?.93:.86)
 // Solve the half spaces of a perspective frustum, deriving the width
 // independently. Changing aspect ratio can then scale one optical image
 // without moving the camera through the wings.
 let left=Infinity,rightEdge=-Infinity,bottom=Infinity,top=-Infinity,near=-Infinity,far=Infinity
 const point=new Vector3()
 function sample(visit){
  if(box){
   for(let k=0;k<8;k++){
    point.set((k&1?box.min:box.max).x,(k&2?box.min:box.max).y,(k&4?box.min:box.max).z).applyMatrix4(basis)
    visit(point.x,point.y,point.z)
   }
   return
  }
  model.traverseVisible(mesh=>{
   if(!mesh.isMesh||!mesh.userData.plate||portrait&&mesh.userData.plate!=='A')return
   vertices(mesh,m.multiplyMatrices(basis,mesh.matrixWorld),visit)
  })
  if(!portrait)extendOptics(scene,basis,visit)
 }
 sample((x,y,z,r=0)=>{
  left=Math.min(left,x-r);rightEdge=Math.max(rightEdge,x+r)
  bottom=Math.min(bottom,y-slope*z-r);top=Math.max(top,y+slope*z+r)
  near=Math.max(near,z+r);far=Math.min(far,z-r)
 })
 if(!Number.isFinite(near))return null
 const cx=(left+rightEdge)*.5,cy=(bottom+top)*.5,cz=(near+far)*.5
 const depth=Math.max((top-bottom)/(2*slope),near+.018,cz+(rightEdge-left)*1.28,cz+(near-far)*1.25)
 let width=0,height=0
 sample((x,y,z,r=0)=>{
  const d=1/((depth-z)*slope)
  width=Math.max(width,(Math.abs(x-cx)+r)*d)
  height=Math.max(height,(Math.abs(y-cy)+r)*d)
 })
 const focus=right.multiplyScalar(cx).addScaledVector(up,cy).addScaledVector(front,cz)
 return {focus,radius:depth-cz,width:Math.max(.001,width),height:Math.max(.001,height)}
}
