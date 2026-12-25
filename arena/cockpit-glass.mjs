import * as T from 'three'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import { bindUniformProxy, createNodeMaterial } from './tsl-helpers.mjs'

// The virtual image and the rain on the outer camera ports share a curved
// projection surface. Flatten the wings behind the console on ultrawides.
const surface=`
  vec3 curved(vec2 uv) {
    vec2 a=uv*vec2(1.09,.66);
    float radius=max(1260.,945./max(.04,cos(a.x)*cos(a.y)));
    float d=radius*cos(a.y);
    return vec3(d*sin(a.x),radius*sin(a.y),815.-d*cos(a.x));
  }
`
const visorVertex=surface+`
  varying vec2 local;
  varying vec3 n;
  void main(){
    local=position.xy;
    vec3 p=curved(local);
    n=normalize(p-vec3(0.,0.,815.));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`
const visorFragment=`
  uniform vec4 activation,effects,flash;
  uniform vec3 sun;
  uniform vec2 resolution;
  varying vec2 local;
  varying vec3 n;
  void main(){
    vec2 p=gl_FragCoord.xy/resolution*2.-1.;
    float rim=smoothstep(.61,.99,abs(p.x));
    float low=smoothstep(.35,.75,-p.y);
    float glint=pow(max(dot(normalize(n),sun),0.),18.);
    float side=abs(p.x)-.87;
    float seam=abs(side-.13*p.y);
    float streak=exp(-seam*71.)*(1.-smoothstep(.07,.48,abs(p.y)));
    float aperture=abs(p.x)+.12*p.y;
    float px=1./resolution.x;
    float guide=1.-smoothstep(px,px*5.,abs(aperture-.776));
    guide*=1.-smoothstep(.13,.43,abs(p.y));
    float dash=(1.-smoothstep(.008,.086,abs(p.y+.67+.43*p.x*p.x)))*(1.-smoothstep(.06,.21,abs(p.x)));
    vec3 tint=vec3(.12,.37,.49);
    tint+=glint*vec3(1.,.67,.23)+vec3(.03,.46,.54)*streak+vec3(.5,.1,0.)*effects.y;
    float reflectance=.028*rim+.012*low+.04*glint+.029*streak+.06*dash;
    float awake=guide*activation.y;
    tint=mix(tint,vec3(1.3,.55,.074),awake);
    reflectance+=awake*(.28+.28*activation.z);
    float flicker=effects.x*rim*(1.+.75*flash.w*p.x);
    tint+=flash.rgb*flicker*.57;
    reflectance+=min(flicker,.74)*.064;
    gl_FragColor=vec4(tint,reflectance);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
const dropVertex=surface+`
  uniform vec4 climate,flow;
  attribute vec4 bead;
  varying vec2 uvDrop;
  varying vec3 ray;
  varying float fill;
  void main(){
    vec2 at=bead.xy;
    float size=bead.z, phase=bead.w;
    // Pinned beads grow on impact and let go once heavy enough. Slip below
    // cruising speed is governed by gravity, above it by airflow.
    // On a wet seal, condensation clings to the corners until it
    // evaporates. Beads farther in slip out of the pilot's line of sight.
    float seal=smoothstep(.58,.93,abs(bead.x));
    at.x=atan(bead.x/projectionMatrix[0][0])/1.09;
    float u=fract(phase+flow.x*(.19+size*.32)*(1.-.94*seal));
    float slip=max(u-.63,0.)*2.703*size*size*(1.-.7*seal)*climate.x;
    at+=slip*slip*vec2(flow.y,flow.z);
    float wet=max(flow.w*seal*seal*.86,(.16+.84*seal)*climate.x);
    fill=smoothstep(0.,.13,u)*(1.-smoothstep(.88,1.,u))*wet;
    float r=(1.1+4.8*size*size)*sqrt(fill);
    uvDrop=position.xy;
    vec2 delta=uvDrop*vec2(r,r*(1.+2.*slip))*vec2(.00088,.00122);
    delta.x-=delta.y*flow.y;
    vec3 p=curved(at+delta);
    ray=normalize(p-vec3(0.,0.,815.));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`
const dropFragment=`
  uniform vec3 sun;
  uniform vec4 climate;
  uniform vec2 resolution;
  uniform bool vision;
  uniform sampler2D outside;
  varying vec2 uvDrop;
  varying vec3 ray;
  varying float fill;
  void main(){
    vec2 d=uvDrop;
    float r2=dot(d,d);
    if(r2>1.||fill<.008)discard;
    float edge=1.-smoothstep(.58,1.,r2);
    float z=sqrt(max(1.-r2,.0));
    vec3 normal=normalize(vec3(d,z));
    vec3 src=normalize(vec3(sun.xy,abs(sun.z)+.37));
    float glint=pow(max(dot(src,normal),.0),24.);
    glint+=pow(max(.0,dot(normalize(ray),sun)),17.)*pow(max(.0,z),14.);
    vec3 color=vec3(.07,.15,.24);
    if(vision){
      vec2 samplePoint=gl_FragCoord.xy/resolution-(d*.018)/(.79+z);
      color=texture2D(outside,clamp(samplePoint,.001,.999)).rgb;
    }
    float focus=smoothstep(.12,.67,-d.y);
    color=color*(1.-.38*r2)+vec3(.12,.16,.19)*focus*fill+vec3(.65,.68,.72)*glint*fill;
    color+=vec3(.18,.22,.32)*climate.w*fill;
    gl_FragColor=vec4(color,edge*clamp(fill,0.,1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function buildGlazingTSL(uniforms,pane,drops){
  const {WebGPU,TSL}=requireTslRuntime()
  const {
    Fn,float,vec2,vec3,vec4,attribute,varying,uniform,texture,
    mix,clamp,smoothstep,abs,max,min,pow,sin,cos,exp,sqrt,atan,fract,dot,normalize,length,
    positionLocal,modelViewMatrix,cameraProjectionMatrix,screenCoordinate,select,
    acesFilmicToneMapping,sRGBTransferOETF
  }=TSL
  const wrap=(src,fallback)=>uniform(src&&'value' in src?src.value:fallback)
  const uActivation=wrap(uniforms.activation,new WebGPU.Vector4())
  const uEffects=wrap(uniforms.effects,new WebGPU.Vector4())
  const uFlash=wrap(uniforms.flash,new WebGPU.Vector4())
  const uSun=wrap(uniforms.sun,new WebGPU.Vector3(0,1,0))
  const uRes=wrap(uniforms.resolution,new WebGPU.Vector2(1280,720))
  const uClimate=wrap(uniforms.climate,new WebGPU.Vector4())
  const uFlow=wrap(uniforms.flow,new WebGPU.Vector4())
  const uVision=wrap(uniforms.vision,0)
  const dummyOutside=new WebGPU.DataTexture(new Uint8Array([0,0,0,255]),1,1)
  dummyOutside.magFilter=dummyOutside.minFilter=WebGPU.LinearFilter
  dummyOutside.generateMipmaps=false
  dummyOutside.needsUpdate=true
  const tOutside=texture(uniforms.outside?.value||dummyOutside)
  const origOutsideUpdate=tOutside.update!==WebGPU.Node.prototype.update?tOutside.update.bind(tOutside):null
  tOutside.onUpdate((frame)=>{
    tOutside.value=uniforms.outside?.value||dummyOutside
    return origOutsideUpdate?.(frame)
  },TSL.NodeUpdateType.OBJECT)

  const curvedTSL=(uv2)=>{
    const ax=uv2.x.mul(1.09),ay=uv2.y.mul(0.66)
    const rad=max(1260,float(945).div(max(0.04,cos(ax).mul(cos(ay)))))
    const d=rad.mul(cos(ay))
    return vec3(d.mul(sin(ax)),rad.mul(sin(ay)),float(815).sub(d.mul(cos(ax))))
  }

  const visorMat=createNodeMaterial('base',{transparent:true,depthWrite:false,toneMapped:false})
  const vN=varying(vec3(0,0,1),'vVisorN')
  visorMat.vertexNode=Fn(()=>{
    const p=curvedTSL(positionLocal.xy)
    vN.assign(normalize(p.sub(vec3(0,0,815))))
    return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(p,1)))
  })()
  visorMat.fragmentNode=Fn(()=>{
    const p=screenCoordinate.xy.div(max(uRes,vec2(1,1))).mul(2).sub(1)
    const rim=smoothstep(0.61,0.99,abs(p.x))
    const low=smoothstep(0.35,0.75,p.y.negate())
    const glint=pow(max(dot(normalize(vN),uSun),0),18)
    const seam=abs(abs(p.x).sub(0.87).sub(p.y.mul(0.13)))
    const streak=exp(seam.mul(-71)).mul(float(1).sub(smoothstep(0.07,0.48,abs(p.y))))
    const aperture=abs(p.x).add(p.y.mul(0.12))
    const px=float(1).div(max(uRes.x,1))
    const guide=float(1).sub(smoothstep(px,px.mul(5),abs(aperture.sub(0.776)))).mul(float(1).sub(smoothstep(0.13,0.43,abs(p.y))))
    const dash=float(1).sub(smoothstep(0.008,0.086,abs(p.y.add(0.67).add(p.x.mul(p.x).mul(0.43))))).mul(float(1).sub(smoothstep(0.06,0.21,abs(p.x))))
    let tint=vec3(0.12,0.37,0.49).add(vec3(1,0.67,0.23).mul(glint)).add(vec3(0.03,0.46,0.54).mul(streak)).add(vec3(0.5,0.1,0).mul(uEffects.y))
    let refl=rim.mul(0.028).add(low.mul(0.012)).add(glint.mul(0.04)).add(streak.mul(0.029)).add(dash.mul(0.06))
    const awake=guide.mul(uActivation.y)
    tint=mix(tint,vec3(1.3,0.55,0.074),awake)
    refl=refl.add(awake.mul(float(0.28).add(uActivation.z.mul(0.28))))
    const flicker=uEffects.x.mul(rim).mul(float(1).add(uFlash.w.mul(p.x).mul(0.75)))
    tint=tint.add(uFlash.rgb.mul(flicker).mul(0.57))
    refl=refl.add(min(flicker,0.74).mul(0.064))
    return vec4(sRGBTransferOETF(acesFilmicToneMapping(max(tint,vec3(0,0,0)),float(1.05))),clamp(refl,0,1))
  })()
  bindUniformProxy(visorMat,{activation:uActivation,effects:uEffects,flash:uFlash,sun:uSun,resolution:uRes})

  const rainMat=createNodeMaterial('base',{transparent:true,depthWrite:false,toneMapped:false})
  const aBead=attribute('bead','vec4')
  const vDropUv=varying(vec2(0,0),'vDropUv')
  const vRay=varying(vec3(0,0,1),'vDropRay')
  const vFill=varying(float(0),'vDropFill')
  rainMat.vertexNode=Fn(()=>{
    const size=aBead.z,phase=aBead.w
    const seal=smoothstep(0.58,0.93,abs(aBead.x))
    const ax=atan(aBead.x.div(max(cameraProjectionMatrix.element(0).element(0),0.05))).div(1.09)
    const u=fract(phase.add(uFlow.x.mul(float(0.19).add(size.mul(0.32))).mul(float(1).sub(seal.mul(0.94)))))
    const slip=max(u.sub(0.63),0).mul(2.703).mul(size).mul(size).mul(float(1).sub(seal.mul(0.7))).mul(uClimate.x)
    const at=vec2(ax,aBead.y).add(vec2(uFlow.y,uFlow.z).mul(slip.mul(slip)))
    const wet=max(uFlow.w.mul(seal).mul(seal).mul(0.86),float(0.16).add(seal.mul(0.84)).mul(uClimate.x))
    const fill=smoothstep(0,0.13,u).mul(float(1).sub(smoothstep(0.88,1,u))).mul(wet)
    const r=float(1.1).add(size.mul(size).mul(4.8)).mul(sqrt(max(fill,0)))
    const dx=positionLocal.x.mul(r).mul(0.00088)
    const dy=positionLocal.y.mul(r).mul(float(1).add(slip.mul(2))).mul(0.00122)
    const p=curvedTSL(at.add(vec2(dx.sub(dy.mul(uFlow.y)),dy)))
    vDropUv.assign(positionLocal.xy)
    vRay.assign(normalize(p.sub(vec3(0,0,815))))
    vFill.assign(fill)
    return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(p,1)))
  })()
  rainMat.fragmentNode=Fn(()=>{
    const d=vDropUv
    const r2=dot(d,d)
    const valid=float(1).sub(smoothstep(0.985,1,r2)).mul(smoothstep(0.008,0.02,vFill))
    const edge=float(1).sub(smoothstep(0.58,1,r2))
    const z=sqrt(max(float(1).sub(r2),0))
    const n=normalize(vec3(d.x,d.y,z))
    const src=normalize(vec3(uSun.x,uSun.y,abs(uSun.z).add(0.37)))
    const glint=pow(max(dot(src,n),0),24).add(pow(max(dot(normalize(vRay),uSun),0),17).mul(pow(max(z,0),14)))
    let col=vec3(0.07,0.15,0.24)
    const sp=clamp(screenCoordinate.xy.div(max(uRes,vec2(1,1))).sub(d.mul(0.018).div(z.add(0.79))),vec2(0.001,0.001),vec2(0.999,0.999))
    col=select(uVision.greaterThan(0.5),tOutside.sample(sp).rgb,col)
    const focus=smoothstep(0.12,0.67,d.y.negate())
    col=col.mul(float(1).sub(r2.mul(0.38))).add(vec3(0.12,0.16,0.19).mul(focus).mul(vFill)).add(vec3(0.65,0.68,0.72).mul(glint).mul(vFill)).add(vec3(0.18,0.22,0.32).mul(uClimate.w).mul(vFill))
    const alpha=edge.mul(clamp(vFill,0,1)).mul(valid)
    return vec4(sRGBTransferOETF(acesFilmicToneMapping(max(col,vec3(0,0,0)),float(1.05))),alpha)
  })()
  bindUniformProxy(rainMat,{sun:uSun,climate:uClimate,flow:uFlow,resolution:uRes,vision:uVision})
  const visor=new T.Mesh(pane,visorMat)
  visor.frustumCulled=false;visor.renderOrder=1
  const rain=new T.Mesh(drops,rainMat)
  rain.renderOrder=2;rain.frustumCulled=false
  return {visor,rain}
}

export function glazing(uniforms){
  const pane=new T.PlaneGeometry(2.22,2.2,34,16)
  const drops=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry(2,2)
  drops.setAttribute('position',quad.getAttribute('position'))
  drops.setIndex(quad.index)
  const count=3400
  const beads=new Float32Array(count*4)
  let seed=541
  const random=()=> (seed=Math.imul(seed,48271)>>>0)/4294967296
  for(let i=0;i<count;i++){
    const place=random()
    beads[4*i]=i%3?place*2.2-1.1:(.74+.29*place)*(i%2?1:-1)
    beads[4*i+1]=random()*1.78-.89
    beads[4*i+2]=random()
    beads[4*i+3]=random()
  }
  drops.setAttribute('bead',new T.InstancedBufferAttribute(beads,4))
  let visor,rain
  if(isActiveWebGPU()){
    ({visor,rain}=buildGlazingTSL(uniforms,pane,drops))
  }else{
    const transparent={uniforms,transparent:true,depthWrite:false}
    visor=new T.Mesh(pane,new T.ShaderMaterial({...transparent,
      vertexShader:visorVertex,fragmentShader:visorFragment}))
    visor.frustumCulled=false
    visor.renderOrder=1
    rain=new T.Mesh(drops,new T.ShaderMaterial({...transparent,
      vertexShader:dropVertex,fragmentShader:dropFragment}))
    rain.renderOrder=2
    rain.frustumCulled=false
  }
  function setQuality(q){
    drops.instanceCount=[400,1350,count][q]
    visor.visible=q>0
  }
  function dispose(){
    for(const mesh of [rain,visor]){
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
  return {visor,rain,setQuality,dispose}
}
