import {BufferGeometry,Float32BufferAttribute,Vector3} from 'three'
import {layer} from '../stage/effects.js'

// A continuous stroke through the tip's swept locus. The grip, physical
// rotation axis and actual luminous tip define its plane even in a bank.
// Only the cross-section faces the eye. The trajectory stays in world space.
const vertex=`
 uniform vec3 hub,radius,spinAxis;
 uniform float sweep;
 varying vec2 st;
 void main(){
  st=position.xy;
  float a=st.y*sweep;
  vec3 d=cos(a)*radius+sin(a)*cross(spinAxis,radius);
  vec3 p=hub+d;
  vec3 tangent=cross(spinAxis,d);
  vec3 width=cross(tangent,cameraPosition-p);
  float w=dot(width,width);
  vec3 side=w<1e-8?normalize(d):width*inversesqrt(w);
  p+=side*st.x*.53;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }`

const fragment=`
 void main(){
  float phase=st.y*6.2831853;
  float y=abs(st.x);
  float aa=min(.18,.57*fwidth(st.x));
  float wave=.067*sin(phase*3.-clock*23.)+.025*sin(phase*8.+clock*11.);
  float w=.233+wave*.42;
  float core=1.-smoothstep(w-aa,w+.094+aa,y);
  float halo=exp(-y*y*5.54)*.87+.39*exp(-y*4.67);
  float fringe=.29*exp(-abs(y-.432-wave)*47.);
  float tail=1.-smoothstep(.65,1.,st.y)*(1.-smoothstep(.71,1.,strength));
  float heat=.852+.148*cos(phase);
  vec3 c=tint*(halo+fringe)+vec3(1.,.94,1.)*core*1.81;
  gl_FragColor=vec4(c*strength*tail*heat,0.);
 }`

const pink=[1.23,.072,.474]

function ribbon(){
 // Reuse the Studio ribbon topology with one pair of vertices per station.
 // Both hands share the immutable vertex buffer and have separate uniforms.
 const count=96,stations=[],triangles=[]
 for(let i=0;i<=count;i++){
  stations.push(-1,i/count,0,1,i/count,0)
  const j=2*i
  if(i<count)triangles.push(j,j+1,j+3,j,j+3,j+2)
 }
 const path=new BufferGeometry()
 path.setAttribute('position',new Float32BufferAttribute(stations,3))
 path.setIndex(triangles)
 return path
}

// Grip and tip are world-space points. Pass the rotation axis explicitly
// when a carrier's authored normal differs from the default local +Z.
export function sweepTrail(scene,name,path=ribbon()){
 const trail=layer(scene,path,fragment,vertex)
 trail.item.name=name
 const hub=new Vector3(),radius=new Vector3(),spinAxis=new Vector3()
 const sweep={value:0}
 Object.assign(trail.uniforms,{hub:{value:hub},radius:{value:radius},spinAxis:{value:spinAxis},sweep})
 function draw(s,t,boom,grip,tip,k,axis){
  if(axis)spinAxis.copy(axis).normalize()
  else spinAxis.set(0,0,1).transformDirection(boom.matrixWorld)
  radius.subVectors(tip,grip)
  hub.copy(grip).addScaledVector(spinAxis,radius.dot(spinAxis))
  radius.subVectors(tip,hub)
  sweep.value=-s*2*Math.PI*k
  trail.show(pink,k,t)
 }
 return {item:trail.item,draw}
}

export function trails(scene,expose){
 const path=ribbon()
 const side=name=>({...sweepTrail(scene,'Flash sweep '+name,path),sign:name==='R'?1:-1,name,ignite:0,k:0,saber:false})
 const blades=[side('R'),side('L')]
 function queue(s,ignite,k,saber){
  const b=blades[s>0?0:1]
  b.ignite=ignite
  b.k=k
  b.saber=saber
 }
 function render(r,t,side,emit){
  for(const b of blades){
   b.item.visible=false
   if(b.ignite&&(!side||side===b.name))expose(r,b.sign,t,b.ignite,b.k,b.saber,b.draw,emit)
  }
 }
 function clear(){
  for(const b of blades){b.item.visible=false;b.ignite=0}
 }
 return {queue,render,clear}
}
