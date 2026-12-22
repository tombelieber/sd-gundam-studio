import * as T from 'three'

// The Grapple's steel return cable has a moving centreline but fixed topology.
// Transport a frame along the curve to avoid a specular seam when the free end
// crosses the normal of the shield emitter.
export function grapple(parent){
 const sides=8,rings=33
 const geometry=new T.BufferGeometry()
 const attr=()=>new T.BufferAttribute(new Float32Array(rings*sides*3),3).setUsage(T.DynamicDrawUsage)
 const pos=attr(),norm=attr()
 geometry.setAttribute('position',pos)
 geometry.setAttribute('normal',norm)
 const triangles=[]
 for(let j=0;j<rings-1;j++){
   for(let i=0;i<sides;i++){
     const a=j*sides+i,b=j*sides+(i+1)%sides
     triangles.push(a,b,b+sides,b+sides,a+sides,a)
   }
 }
 geometry.setIndex(triangles)
 const material=new T.ShaderMaterial({
   vertexShader:`
     varying vec3 radial;
     varying vec3 sight;
     void main(){
       vec4 p=modelViewMatrix*vec4(position,1.);
       sight=-p.xyz;
       radial=normalMatrix*normal;
       gl_Position=projectionMatrix*p;
     }`,
   fragmentShader:`
     varying vec3 radial;
     varying vec3 sight;
     void main(){
       vec3 n=normalize(radial);
       float rim=pow(1.-clamp(dot(n,normalize(sight)),0.,1.),3.);
       float shine=pow(max(0.,dot(n,normalize(vec3(.5,.8,.4)))),5.);
       gl_FragColor=vec4(vec3(.037,.051,.092)+vec3(.36,.44,.54)*(.48*rim+shine*.68),1.);
     }`
 })
 const mesh=new T.Mesh(geometry,material)
 mesh.frustumCulled=false
 mesh.visible=false
 mesh.layers.set(1)
 mesh.name='Grapple tether'
 parent.add(mesh)
 const p=new T.Vector3(),s=new T.Vector3(),t=new T.Vector3(),n=new T.Vector3()
 const d0=new T.Vector3(),d1=new T.Vector3(),v=new T.Vector3()
 const ring=Array.from({length:sides},(_,i)=>[Math.cos(i*2*Math.PI/sides),Math.sin(i*2*Math.PI/sides)])
 function cable(a,mid,b,k){
   if(k<=.001||a.distanceToSquared(b)<1e-8)return
   mesh.visible=true
   d0.subVectors(mid,a)
   d1.subVectors(b,mid)
   const radius=.023*Math.min(1,Math.sqrt(k))
   for(let j=0;j<rings;j++){
     const u=j/(rings-1),w=1-u
     p.copy(a).multiplyScalar(w*w).addScaledVector(mid,2*w*u).addScaledVector(b,u*u)
     v.lerpVectors(d0,d1,u)
     if(v.lengthSq()<1e-10)v.subVectors(b,a)
     v.normalize()
     if(!j||Math.abs(s.dot(v))>.998){
       if(Math.abs(v.y)<.95)s.set(0,1,0)
       else s.set(1,0,0)
     }
     t.crossVectors(v,s).normalize()
     s.crossVectors(t,v)
     for(let i=0;i<sides;i++){
       const index=j*sides+i
       n.copy(s).multiplyScalar(ring[i][0]).addScaledVector(t,ring[i][1])
       pos.setXYZ(index,p.x+radius*n.x,p.y+radius*n.y,p.z+radius*n.z)
       norm.setXYZ(index,n.x,n.y,n.z)
     }
   }
   pos.needsUpdate=norm.needsUpdate=true
 }
 return {cable,clear(){mesh.visible=false}}
}
