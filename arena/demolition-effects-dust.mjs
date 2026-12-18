import * as T from 'three'
import { clamp,seed } from './fx-shapes.mjs'
import { batch } from './demolition-effects-mesh.mjs'

// A small repeating field supplies independent turbulent scales. The rolling
// flows stay in lobe coordinates, so there is no swimming across the skyline.
function turbulence(){
  const data=new Uint8Array(128*128)
  for(let i=0;i<data.length;i++)data[i]=seed(173+i)*256
  const map=new T.DataTexture(data,128,128,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

const vertexShader=`
  attribute vec4 center,extent,phase;
  varying vec2 point;
  varying vec4 layer;
  varying vec3 incident;
  varying float density;
  uniform vec3 sun;
  void main(){
    point=position.xy;
    layer=phase;
    incident=mat3(viewMatrix)*sun;
    vec4 eye=viewMatrix*vec4(center.xyz,1.);
    if(phase.x<0.){
      eye=viewMatrix*vec4(center.xyz+vec3(point.x*extent.x,0.,point.y*extent.y),1.);
    }else{
      eye.xy+=point*extent.xy;
      // Pull the core toward the eye very slightly on large bursts.
      eye.z+=extent.z;
    }
    density=center.w;
    gl_Position=projectionMatrix*eye;
  }
`

const fragmentShader=`
  varying vec2 point;
  varying vec4 layer;
  varying vec3 incident;
  varying float density;
  uniform sampler2D field;
  uniform vec4 climate;
  float noise(vec2 uv){return texture2D(field,uv).r;}
  void main(){
    float r2=dot(point,point);
    if(r2>1.)discard;
    if(layer.x<0.){
      gl_FragColor=vec4(.011,.009,.008,density*(1.-r2)*(1.-r2));
      return;
    }
    float t=layer.x,seed=layer.y;
    vec2 uv=point*.018+vec2(seed,fract(27.*seed));
    vec2 push=vec2(.0042*seed,.012)*t;
    vec2 curl=vec2(noise(uv-push),noise(uv.yx+push))-.5;
    uv+=curl*.012-push;
    float a=noise(uv*1.81);
    float b=noise(uv*4.33+push);
    float c=noise(uv*9.17+2.*push);
    float d=noise(uv*19.8+push);
    float f=a*.49+b*.28+c*.15+d*.08;
    float depth=1.-r2+(f-.5)*1.42;
    float alpha=smoothstep(.07,.72,depth)*(1.-smoothstep(.67,.99,r2))
      *density*clamp(1.07+f*1.6-t*1.21,.0,1.);
    vec3 normal=normalize(vec3(point+curl*.38,sqrt(max(.001,depth))));
    float key=clamp(.51+.57*dot(normal,incident)+.38*(a-.5),0.,1.);
    float rim=pow(1.-normal.z,2.)*(.8+.6*f);
    float shade=smoothstep(-1.,.9,point.y-.42*(1.-f));
    vec3 fill=mix(vec3(.045,.039,.036),vec3(.214,.202,.178),shade);
    vec3 light=climate.x*fill+climate.y*(key*.27+rim*.29)*vec3(.97,.84,.69);
    light*=mix(.64,1.36,f)*layer.w;
    // Short-lived secondary illumination dies long before the dust disperses.
    light+=vec3(1.72,.49,.089)*layer.z*(.66+f);
    gl_FragColor=vec4(light,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const cap=100,shadows=40
export function dustClouds(scene,shared){
  const shape=new T.InstancedBufferGeometry()
  shape.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  shape.setIndex([0,1,2,2,1,3])
  const field=turbulence()
  const material=new T.ShaderMaterial({
    uniforms:{...shared,field:{value:field}},vertexShader,fragmentShader,
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true
  })
  const group=batch(scene,'Masonry dust',shape,material,cap+shadows,['center','extent','phase'])
  group.mesh.renderOrder=31
  group.mesh.userData.noReflection=true
  const pool=Array.from({length:cap},()=>({life:0,age:0}))
  let cursor=0,count=0
  function puff(key,x,y,z,dx,dy,dz,radius,life,alpha,delay,heat,flat=1){
    const b=pool[cursor]
    cursor=(cursor+1)%cap
    b.age=-delay
    b.life=life
    b.key=seed(key+5)
    b.light=.67+.44*seed(key+42)
    b.x=x;b.y=y;b.z=z
    b.dx=dx;b.dy=dy;b.dz=dz
    b.radius=radius
    b.flat=flat
    b.alpha=alpha
    b.heat=heat
  }
  function write(x,y,z,alpha,w,h,offset,t,key,heat,light){
    const data=group.data
    let i=count++*12
    data[i++]=x;data[i++]=y;data[i++]=z;data[i++]=alpha
    data[i++]=w;data[i++]=h;data[i++]=offset;data[i++]=0
    data[i++]=t;data[i++]=key;data[i++]=heat;data[i++]=light
  }
  function shadow(b,fade){
    const h=b.p.y-b.floor
    if(count>=shadows||h>=3||h<0)return
    const r=.34+.64*Math.max(b.size.x,b.size.y)+.19*h
    write(b.p.x,b.floor+.028,b.p.z,.63*fade*(1-h/3),r,r,0,-1,0,0,0)
  }
  function update(dt,camera,inside,weather,reduced,quality){
    const windX=weather?.windX??2,windZ=weather?.windZ??-1
    const opacity=(reduced?.38:1)*(1-.38*(weather?.rain??0))
    // Budget projected coverage separately from instance count. Several
    // close impacts should not cost dozens of fullscreen smoke passes.
    let budget=(inside?.68:1)*(reduced?.71:quality===2?4.4:quality===1?2.8:1.6)
    const lens=camera.projectionMatrix.elements[5]**2/camera.aspect
    for(let i=0;i<cap;i++){
      const b=pool[(cursor+cap-i-1)%cap]
      if(b.age>=b.life)continue
      const a=b.age+=dt
      if(a<=0||a>=b.life||budget<.004)continue
      const t=a/b.life
      const growth=.12+.51*(1-Math.exp(-a*6.2))+.37*t
      const r=b.radius*growth
      const blow=1-Math.exp(-a*3.4)
      const breeze=.14*a*blow
      const x=b.x+b.dx*blow+breeze*windX
      const z=b.z+b.dz*blow+breeze*windZ
      const y=b.y+b.dy*blow+.44*a
      const eye=camera.position
      const distance=Math.hypot(x-eye.x,y-eye.y,z-eye.z)
      const near=clamp((distance-r-(inside?3:1.5))/(r+2.1))
      const alpha=opacity*near*b.alpha*clamp(a*23)*clamp((.99-t)*1.34)**1.4
      if(alpha<.009)continue
      const cost=lens*1.17*b.flat*(r/distance)**2
      const gain=clamp(budget/cost)
      const size=r*Math.sqrt(gain)
      write(x,y,z,alpha*gain,size*1.17,size*b.flat,.09*r,t,b.key,b.heat*Math.exp(-a*14),b.light)
      budget-=cost
    }
    group.upload(count)
    count=0
  }
  function clear(){
    for(const b of pool)b.life=b.age=0
    cursor=count=0
    group.upload(0)
  }
  function dispose(){
    field.dispose()
    material.dispose()
    group.dispose()
  }
  return {clear,update,puff,shadow,dispose}
}
