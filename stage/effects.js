import * as T from 'three'

export const blend={
 transparent:true,depthWrite:false,depthTest:true,
 blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,
 blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
}
const vertex=`
 varying vec2 st;
 void main(){
  st=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`
const light=`
 uniform vec3 tint;
 uniform float strength,clock;
 varying vec2 st;
`
export function layer(parent,geo,fragment,vert=vertex){
 const uniforms={tint:{value:new T.Vector3()},strength:{value:0},clock:{value:0},seed:{value:0}}
 const mat=new T.ShaderMaterial({...blend,side:T.DoubleSide,forceSinglePass:true,uniforms,vertexShader:vert,fragmentShader:light+fragment})
 const item=new T.Mesh(geo,mat)
 item.name='Optical layer';item.frustumCulled=false;item.visible=false
 item.layers.set(1);parent.add(item)
 const show=(color,intensity,time=0)=>{
    if(intensity<=.0001)return
    item.visible=true;uniforms.strength.value=intensity
    uniforms.tint.value.fromArray(color);uniforms.clock.value=time
 }
 return {item,show,uniforms}
}
const radial=`
 void main(){
    vec2 p=st*2.-1.;
    float r=length(p);
    float col=exp(-r*r*7.82)*.372+.42*exp(-r*8.);
    float hor=exp(-abs(p.y)*109.-abs(p.x)*2.41);
    float ver=exp(-abs(p.x+p.y*.11)*88.-abs(p.y)*4.95);
    float star=pow(1.-smoothstep(.05,.28,r),4.);
    vec3 f=tint*(col+hor*.774+ver*.54)+mix(tint,vec3(1.),.61)*star*1.74;
    gl_FragColor=vec4(f*(1.-smoothstep(.77,1.,r))*strength,0.);
 }`
const streak=`
 uniform float seed;
 void main(){
    float x=st.x,y=st.y*2.-1.;
    float speed=clock*8.441+seed;
    float z=smoothstep(-.01,.036,x)*(1.-smoothstep(.78,1.,x));
    float fluct=sin(speed*4.312+x*34.)*.067+sin(speed*1.85+x*11.)*.022;
    float m=abs(y)/(1.+fluct+.05*sin(speed+x*12.));
    float band=exp(-m*m*9.5)*.56+exp(-m*4.16)*.4;
    float outer=exp(-pow(abs(m-.36+.043*sin(speed+x*37.))*31.,2.))*.17;
    float w=.081+.021*sin(x*13.-speed);
    float core=1.-smoothstep(w,w+.057,m);
    float wave=smoothstep(.66,1.,sin(x*24.-speed*1.28+seed+abs(y)*1.3));
    float spec=wave*pow(max(0.,1.-m),3.)*.43;
    vec3 c=(band+outer+spec)*tint+core*mix(vec3(1.),tint,.35);
    gl_FragColor=vec4(c*strength*z,0.);
 }`
export function palette(scene,camera){
 const pool=[],flare=[],lines=[]
 const screen=new T.PlaneGeometry(1,1)
 let n=0,m=0
 const make=(g,s)=>{const p=layer(scene,g,s);pool.push(p);return p}
 const zero=new T.Vector3(),dir=new T.Vector3(),edge=new T.Vector3()
 function glow(p,size,color,k,t,roll=0){
   if(k<=.001)return
   const h=flare[n++]??(flare[n-1]=make(screen,radial))
   h.item.position.copy(p);h.item.scale.setScalar(size)
   h.item.quaternion.copy(camera.quaternion)
   h.item.rotateZ(roll)
   h.show(color,k,t)
 }
 function stroke(start,end,width,color,k,t,seed=1,tail=.84){
   if(k<=.001||start.distanceToSquared(end)<1e-7)return
   const {item,show,uniforms}=lines[m++]??(lines[m-1]=make(screen.clone(),streak))
   const g=item.geometry.attributes.position
   dir.copy(end).sub(start)
   edge.crossVectors(zero.copy(camera.position).sub(start),dir).normalize().multiplyScalar(width)
   for(let i=0;i<4;i++){
     zero.copy(i%2?end:start).addScaledVector(edge,(i<2?1:-1)*(i%2?tail:1))
     g.setXYZ(i,zero.x,zero.y,zero.z)
   }
   g.needsUpdate=true
   uniforms.seed.value=seed
   show(color,k,t)
 }
 function clear(){for(const o of pool)o.item.visible=false;n=m=0}
 return {stroke,glow,clear}
}
