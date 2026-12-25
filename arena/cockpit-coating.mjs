import * as T from 'three'
import {opticShader} from './cockpit-optic.mjs'
import {reliefShader} from './cockpit-depth.mjs'
import {isActiveWebGPU,requireTslRuntime} from './renderer-backend.mjs'
import {bindUniformProxy,createNodeMaterial} from './tsl-helpers.mjs'

// Shared undercoat, brushed alloys, lamp glass and the carbon glare shield.
// The background reflection turns with the flight camera. Microstructure
// stays on the part through the soft movement of the pilot's head.
const palette=[
  [0x12161c,.73,.02], [0x394058,.41,.53], [0xc9d6e0,.39,.20],
  [0x677082,.34,.61], [0xb9c0c8,.16,.91], [0x292f38,.43,.14],
  [0xd3a467,.26,.69], [0x57e3ff,.22,.27], [0xffb24a,.21,.55],
  [0x080c12,.66,.01], [0x868ca3,.36,.46], [0x93192b,.21,.29], [0xe6dbbe,.33,.28],
  [0x060917,.31,.59], [0x261641,.12,.18]
]

function grit(){
  const data=new Uint8Array(128*128*4)
  let seed=631
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    data[i]=seed>>>24
  }
  const texture=new T.DataTexture(data,128,128)
  texture.wrapT=texture.wrapS=T.RepeatWrapping
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  return texture
}

// Accumulate the energy from the same live emitters as the exterior armour.
// This also catches the long rifle charging before its shot event arrives.
export function weaponLight(){
  const left=new T.Vector3(),right=new T.Vector3()
  const pos=new T.Vector3(),ink=new T.Vector3(),amber=new T.Vector3(1,.54,.091)
  function source(camera,point,tint,power){
    if(point.w<=.0001)return
    pos.set(point.x,point.y,point.z).applyMatrix4(camera.matrixWorldInverse)
    const bias=T.MathUtils.clamp(pos.x*.56,-.44,.44)
    const flux=power*point.w/(1+.34*pos.lengthSq())
    ink.set(tint.x,tint.y,tint.z)
    left.addScaledVector(ink,flux*(.5-bias))
    right.addScaledVector(ink,flux*(.5+bias))
  }
  function update(camera,lights,reduced){
    left.setScalar(0)
    right.setScalar(0)
    if(!lights||reduced)return
    const gain=lights.strength.value
    for(let i=0;i<lights.lightCount.value;i++){
      source(camera,lights.lightPoint.value[i],lights.lightColor.value[i],gain)
    }
    for(const pulse of lights.pulseLight.value)source(camera,pulse,amber,gain)
    left.clampScalar(0,.75)
    right.clampScalar(0,.75)
  }
  return {left,right,update}
}

const vertexShader=`
  uniform vec3 paints[15];
  uniform vec2 metals[15];
  attribute vec4 finish;
  varying vec3 point,eye,norm,coat;
  varying vec4 surface;
  varying vec2 pattern;
  void main(){
    point=position;
    pattern=finish.zw;
    vec4 vertex=modelViewMatrix*vec4(position,1.);
    eye=-vertex.xyz;
    norm=normalMatrix*normal;
    int k=int(finish.x+.5);
    coat=paints[k];
    surface=vec4(metals[k],finish.yx);
    gl_Position=projectionMatrix*vertex;
  }
`

const fragmentShader=`
  uniform float detail;
  uniform sampler2D grain, panorama, digits;
  uniform bool photo,compact;
  uniform vec3 sun, sunLight, ambient, port, starboard;
  uniform mat3 worldFromView;
  uniform vec4 effects, climate, flash;
  uniform vec2 arms;
  varying vec3 point,eye,norm,coat;
  varying vec4 surface;
  varying vec2 pattern;
  ${opticShader}
  ${reliefShader}
  vec3 reflection(vec3 r, float rough){
    vec3 dir=worldFromView*r;
    vec3 sky=mix(vec3(.04,.055,.065),vec3(.83,.96,1.1),smoothstep(-.18,.34,dir.y));
    if(photo && detail>0.){
      vec2 xy=vec2(atan(dir.z,dir.x)*.159155+.5,.5+asin(clamp(dir.y,-1.,1.))*.31831);
      sky=mix(sky,texture2D(panorama,xy,rough*4.).rgb,.74);
    }
    // The panoramic walls carry the sky color. The seat and the
    // instrument bay break up the remaining specular lobe.
    float open=1.-smoothstep(.17,.72,r.z);
    vec3 seat=vec3(.018,.028,.041)+smoothstep(.28,.89,r.y)*vec3(.14,.18,.215);
    // The polished edge sees the actual skyline and the weapon on that side.
    if(vision&&detail>1.&&rough<.49&&r.z<-.14){
      vec2 uv=.5+r.xy*vec2(.414,.72)/(-r.z);
      float inView=1.-smoothstep(.39,.49,max(abs(uv.x-.5),abs(uv.y-.5)));
      vec3 city=min(texture2D(outside,clamp(uv,.01,.99)).rgb,vec3(2.));
      sky=mix(sky,city,inView*(.82-rough));
    }
    return mix(seat,sky,open);
  }
  vec3 painted(vec3 n,vec3 v,float mat,vec3 reflected){
    vec3 albedo=coat;
    float rough=surface.x;
    float metal=surface.y;
    float edge=surface.z;
    vec2 mm=vec2(point.x+.51*point.z,point.y-.44*point.z);
    vec4 patina=texture2D(grain,mm/470.);
    vec4 grain1=texture2D(grain,mm/171.);
    float graphite=1.-smoothstep(.01,.2,abs(mat-5.));
    vec2 weave=(mm+vec2(mm.y,-mm.x))*vec2(.75,.75);
    vec2 thread=sin(weave*1.16);
    float fiber=(thread.x*thread.y)*graphite*(1.-smoothstep(.6,2.8,fwidth(mm.x)));
    if(detail>0.){
      // Finish wears first on the chamfers. Sparse flecks expose the primer.
      float worn=smoothstep(.77,.91,patina.g*.83+grain1.b*.17+.085*edge);
      float mark=texture2D(grain,mm*vec2(.00065,.0132)).b;
      float rub=clamp(.034*edge+.21*worn+.074*smoothstep(.74,.89,mark)*edge,0.,.94);
      if(mat<.1||mat>6.9||graphite>.9)rub*=.24;
      albedo=mix(albedo,vec3(.31,.29,.26),rub);
      albedo*=.81+.21*grain1.r+.115*patina.a+.38*fiber;
      rough=clamp(rough+.108*(patina.b-.5)-.082*edge-.07*rub,.1,.87);
      n=normalize(n+vec3((grain1.rg-.5)*(.034-.017*metal)+.025*fiber,0.));
      albedo*=mix(vec3(1.),vec3(.43,.37,.31),smoothstep(.75,.94,patina.r)*.68);
    }
    float nv=max(.001,dot(n,v));
    vec3 h=normalize(v+sun);
    float nh=max(0.,dot(n,h)),vh=max(0.,dot(v,h)),nl=max(0.,dot(n,sun));
    float a=rough*rough,a2=a*a;
    float d=nh*nh*(a2-1.)+1.;
    float k=pow(rough+1.,2.)*.125;
    float ggx=min(6.,.07958*a2/max(.00001,d*d*mix(nl,1.,k)*mix(nv,1.,k)));
    vec3 f0=mix(vec3(.035),albedo,metal);
    vec3 spec=mix(f0,vec3(1.),pow(1.-vh,5.));
    float grazing=pow(1.-nv,3.);
    float hemi=.48+.34*n.y-.13*n.z;
    float film=1.-.28*smoothstep(337.,522.,-point.y);
    float surround=smoothstep(280.,394.,-point.y)*(1.-smoothstep(19.,50.,abs(point.x)-275.));
    vec3 ambientSpec=mix(f0,vec3(1.-rough*.63),grazing);
    vec3 c=albedo*hemi*(1.-metal*.62)+ambientSpec*reflected*(.98-.48*rough);
    c*=ambient*film*(1.-surround*.21);
    c+=(albedo*(1.-metal*.86)*.3183+spec*ggx)*sunLight*nl;
    c+=sunLight*(.05+.063*edge)*grazing*max(.0,1.-abs(dot(v,sun))*.55);
    c*=visibility(point,n);
    // The optical lamp fittings spill into nearby rolled surfaces.
    float side=mix(arms.x,arms.y,step(0.,-eye.x));
    vec2 xy=vec2(abs(pattern.x),pattern.y);
    vec2 bulb=xy-vec2(164.,807.);
    vec2 contact=xy-vec2(0.,846.);
    float led=exp(-bulb.y*bulb.y*.009)*(1.-smoothstep(35.,63.,abs(bulb.x)));
    float rim=exp(-abs(length(contact)-78.)*.10);
    vec3 glow=mix(vec3(.06,.29,.23),vec3(.59,.28,.06),activation.y);
    vec3 status=mix(vec3(.88,.5,.009),vec3(1.,.023,.015),effects.y);
    vec3 light=mix(vec3(.003,.62,.88),vec3(.012,1.,.16),side);
    c+=light*led*(.093+.23*side)+glow*rim*.32;
    float frame=exp(-abs(xy.y-858.)*.048)*(1.-smoothstep(207.,300.,xy.x));
    c+=vec3(.11,.18,.38)*frame*.15;
    if(abs(mat-7.)<.1)c+=light*(.85+side+.26*effects.z);
    if(abs(mat-8.)<.1)c+=status*(1.42+2.*effects.x+effects.w);
    if(abs(mat-11.)<.1)c+=vec3(.74,.001,.014)*(.4+1.*activation.y+.41*effects.x);
    float firingSide=1.+flash.w*clamp(-eye.x/815.,-.82,.82);
    c+=(.17+.89*albedo)*flash.rgb*effects.x*.76*firingSide;
    vec3 spill=mix(port,starboard,smoothstep(-316.,316.,-eye.x));
    float bevel=max(0.,n.y*.87+abs(n.x)*.57);
    c+=spill*(.16+.52*bevel)*(.42+1.05*albedo+.63*metal*edge);
    float lip=max(0.,dot(n,normalize(sun+vec3(0.,.49,.58))));
    c+=sunLight*(edge*edge)*lip*(.049+.115*metal)*(1.-.73*climate.y);
    c+=sunLight*edge*max(0.,dot(n,-sun))*.047;
    float highlight=smoothstep(.16,.33,reflect(-v,n).y);
    c+=vec3(.053,.077,.13)*edge*highlight*metal;
    return c;
  }
  vec3 glass(vec2 q,vec3 reflected){
    // In narrow portrait views the thumb controls occupy the auxiliary
    // faces. Switch them to dim backing glass while the HUD shows telemetry.
    if(compact)return vec3(.004,.013,.024)+reflected*.018;
    vec2 uv=vec2(.5+q.x/664.,1.-(q.y-812.)/96.);
    vec3 c=texture2D(digits,uv,-.45).rgb;
    if(abs(q.x)<227.)c+=vec3(.053,.035,.135)*activation.y;
    c*=1.-.31*smoothstep(.67,.99,climate.z);
    c+=reflected*.053+vec3(.024,.047,.078)*effects.x;
    float gleam=exp(-abs(q.x*.071+q.y-846.)*.19);
    return c+vec3(.036,.048,.078)*gleam;
  }
  void main(){
    vec3 v=normalize(eye), n=normalize(norm);
    if(dot(n,v)<0.)n=-n;
    vec3 reflected=reflection(reflect(-v,n),surface.x);
    vec3 c;
    if(surface.w>13.5)c=projector(pattern,v,n,reflected);
    else if(surface.w>12.5)c=glass(pattern,reflected);
    else c=painted(n,v,surface.w,reflected);
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function buildFinishesTSL(uniforms,grain){
  const {WebGPU,TSL}=requireTslRuntime()
  const {
    Fn,float,int,vec2,vec3,vec4,attribute,varying,uniform,uniformArray,texture,
    mix,clamp,smoothstep,step,abs,max,min,pow,sin,cos,exp,atan,asin,dot,normalize,length,reflect,
    positionLocal,normalLocal,modelViewMatrix,modelNormalMatrix,cameraProjectionMatrix,
    fwidth,select,acesFilmicToneMapping,sRGBTransferOETF
  }=TSL
  const paint=createNodeMaterial('base',{side:WebGPU.DoubleSide,toneMapped:false})
  const wrap=(src,fallback)=>uniform(src&&'value' in src?src.value:fallback)
  const uDetail=wrap(uniforms.detail,2)
  const uCompact=wrap(uniforms.compact,0)
  const uPhoto=wrap(uniforms.photo,0)
  const uVision=wrap(uniforms.vision,0)
  const uSun=wrap(uniforms.sun,new WebGPU.Vector3(0,1,0))
  const uSunLight=wrap(uniforms.sunLight,new WebGPU.Color(1,1,1))
  const uAmbient=wrap(uniforms.ambient,new WebGPU.Color(0.4,0.45,0.55))
  const uPort=wrap(uniforms.port,new WebGPU.Vector3())
  const uStarboard=wrap(uniforms.starboard,new WebGPU.Vector3())
  const uWorldFromView=wrap(uniforms.worldFromView,new WebGPU.Matrix3())
  const uEffects=wrap(uniforms.effects,new WebGPU.Vector4())
  const uClimate=wrap(uniforms.climate,new WebGPU.Vector4())
  const uFlash=wrap(uniforms.flash,new WebGPU.Vector4())
  const uActivation=wrap(uniforms.activation,new WebGPU.Vector4())
  const uFlightCourse=wrap(uniforms.flightCourse,new WebGPU.Vector4(0,0,-2,0))
  const uArms=wrap(uniforms.arms,new WebGPU.Vector2())
  const uBlips=uniformArray(uniforms.blips?.value||Array.from({length:5},()=>new WebGPU.Vector4()),'vec4')
  const uPaints=uniformArray(palette.map(([rgb])=>new WebGPU.Color(rgb)),'color')
  const uMetals=uniformArray(palette.map(([,r,m])=>new WebGPU.Vector2(r,m)),'vec2')

  const tGrain=texture(grain)
  const tDigits=uniforms.digits?.value?texture(uniforms.digits.value):null
  const tPanorama=uniforms.panorama?.value?texture(uniforms.panorama.value):null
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
  const tEmboss=uniforms.emboss?.value?texture(uniforms.emboss.value):null

  const aFinish=attribute('finish','vec4')
  const vPoint=varying(vec3(0,0,0),'vCkPt')
  const vEye=varying(vec3(0,0,1),'vCkEye')
  const vNorm=varying(vec3(0,0,1),'vCkNorm')
  const vCoat=varying(vec3(0,0,0),'vCkCoat')
  const vSurf=varying(vec4(0,0,0,0),'vCkSurf')
  const vPat=varying(vec2(0,0),'vCkPat')

  paint.vertexNode=Fn(()=>{
    vPoint.assign(positionLocal)
    vPat.assign(aFinish.zw)
    const vertex=modelViewMatrix.mul(vec4(positionLocal,1))
    vEye.assign(vertex.xyz.negate())
    vNorm.assign(modelNormalMatrix.mul(normalLocal))
    const k=int(aFinish.x.add(0.5))
    vCoat.assign(uPaints.element(k))
    vSurf.assign(vec4(uMetals.element(k),aFinish.y,aFinish.x))
    return cameraProjectionMatrix.mul(vertex)
  })()

  paint.fragmentNode=Fn(()=>{
    const v=normalize(vEye)
    const nRaw=normalize(vNorm)
    const n=select(dot(nRaw,v).lessThan(0),nRaw.negate(),nRaw).toVar()
    const rough=vSurf.x.toVar()
    const metal=vSurf.y
    const edge=vSurf.z
    const matId=vSurf.w
    const refl=reflect(v.negate(),n)
    const dir=uWorldFromView.mul(refl)
    let sky=mix(vec3(0.04,0.055,0.065),vec3(0.83,0.96,1.1),smoothstep(-0.18,0.34,dir.y))
    if(tPanorama){
      const pxy=vec2(atan(dir.z,dir.x).mul(0.159155).add(0.5),float(0.5).add(asin(clamp(dir.y,-1,1)).mul(0.31831)))
      sky=mix(sky,tPanorama.sample(pxy).rgb,select(uPhoto.greaterThan(0.5).and(uDetail.greaterThan(0)),float(0.74),float(0)))
    }
    const open=float(1).sub(smoothstep(0.17,0.72,refl.z))
    const seat=vec3(0.018,0.028,0.041).add(smoothstep(0.28,0.89,refl.y).mul(vec3(0.14,0.18,0.215)))
    const ouv=vec2(float(0.5).add(refl.x.mul(0.414).div(max(refl.z.negate(),0.05))),float(0.5).add(refl.y.mul(0.72).div(max(refl.z.negate(),0.05))))
    const inView=float(1).sub(smoothstep(0.39,0.49,max(abs(ouv.x.sub(0.5)),abs(ouv.y.sub(0.5)))))
    const canRefl=uVision.greaterThan(0.5).and(uDetail.greaterThan(1)).and(rough.lessThan(0.49)).and(refl.z.lessThan(-0.14))
    sky=mix(sky,min(tOutside.sample(clamp(ouv,vec2(0.01,0.01),vec2(0.99,0.99))).rgb,vec3(2,2,2)),select(canRefl,inView.mul(float(0.82).sub(rough)),float(0)))
    const reflected=mix(seat,sky,open)

    // Painted chassis
    const mm=vec2(vPoint.x.add(vPoint.z.mul(0.51)),vPoint.y.sub(vPoint.z.mul(0.44)))
    const patina=tGrain.sample(mm.div(470))
    const grain1=tGrain.sample(mm.div(171))
    const graphite=float(1).sub(smoothstep(0.01,0.2,abs(matId.sub(5))))
    const weave=vec2(mm.x.add(mm.y),mm.y.sub(mm.x)).mul(0.75)
    const fiber=sin(weave.x.mul(1.16)).mul(sin(weave.y.mul(1.16))).mul(graphite).mul(float(1).sub(smoothstep(0.6,2.8,fwidth(mm.x))))
    let albedo=vCoat
    const worn=smoothstep(0.77,0.91,patina.g.mul(0.83).add(grain1.b.mul(0.17)).add(edge.mul(0.085)))
    const rub=clamp(edge.mul(0.034).add(worn.mul(0.21)),0,0.94)
    const rubMul=select(matId.lessThan(0.1).or(matId.greaterThan(6.9)).or(graphite.greaterThan(0.9)),float(0.24),float(1))
    const activeDetail=step(0.5,uDetail)
    albedo=mix(albedo,mix(albedo,vec3(0.31,0.29,0.26),rub.mul(rubMul)),activeDetail)
    albedo=albedo.mul(mix(float(1),float(0.81).add(grain1.r.mul(0.21)).add(patina.a.mul(0.115)).add(fiber.mul(0.38)),activeDetail))
    const rFinal=mix(rough,clamp(rough.add(patina.b.sub(0.5).mul(0.108)).sub(edge.mul(0.082)),0.1,0.87),activeDetail)
    const nv=max(0.001,dot(n,v))
    const h=normalize(v.add(uSun))
    const nh=max(0,dot(n,h)),vh=max(0,dot(v,h)),nl=max(0,dot(n,uSun))
    const a=rFinal.mul(rFinal),a2=a.mul(a)
    const denomD=nh.mul(nh).mul(a2.sub(1)).add(1)
    const k=pow(rFinal.add(1),2).mul(0.125)
    const ggx=min(6,a2.mul(0.07958).div(max(1e-5,denomD.mul(denomD).mul(mix(nl,1,k)).mul(mix(nv,1,k)))))
    const f0=mix(vec3(0.035,0.035,0.035),albedo,metal)
    const spec=mix(f0,vec3(1,1,1),pow(float(1).sub(vh),5))
    const grazing=pow(float(1).sub(nv),3)
    const hemi=float(0.48).add(n.y.mul(0.34)).sub(n.z.mul(0.13))
    const ambientSpec=mix(f0,vec3(float(1).sub(rFinal.mul(0.63))),grazing)
    let painted=albedo.mul(hemi).mul(float(1).sub(metal.mul(0.62))).add(ambientSpec.mul(reflected).mul(float(0.98).sub(rFinal.mul(0.48)))).mul(uAmbient)
    painted=painted.add(albedo.mul(float(1).sub(metal.mul(0.86)).mul(0.3183)).add(spec.mul(ggx)).mul(uSunLight).mul(nl))
    if(tEmboss){
      const euv=clamp(vec2(vPoint.x.add(400),vPoint.y.add(560)).div(vec2(800,320)),vec2(0,0),vec2(1,1))
      const ez=tEmboss.sample(euv).r.mul(255).sub(96)
      const gap=dot(n,vec3(0,0,ez.sub(vPoint.z)))
      const vis=clamp(float(1).sub(smoothstep(0.74,5.1,gap).mul(float(1).sub(smoothstep(26,69,gap))).mul(0.45)),0.35,1)
      painted=painted.mul(mix(1,vis,activeDetail))
    }
    const sideAmt=mix(uArms.x,uArms.y,step(0,vEye.x.negate()))
    const xy=vec2(abs(vPat.x),vPat.y)
    const bulb=xy.sub(vec2(164,807))
    const led=exp(bulb.y.mul(bulb.y).mul(-0.009)).mul(float(1).sub(smoothstep(35,63,abs(bulb.x))))
    const lampCol=mix(vec3(0.003,0.62,0.88),vec3(0.012,1,0.16),sideAmt)
    const statusCol=mix(vec3(0.88,0.5,0.009),vec3(1,0.023,0.015),uEffects.y)
    painted=painted.add(lampCol.mul(led).mul(float(0.093).add(sideAmt.mul(0.23))))
    painted=painted.add(select(abs(matId.sub(7)).lessThan(0.1),lampCol.mul(float(0.85).add(sideAmt).add(uEffects.z.mul(0.26))),vec3(0,0,0)))
    painted=painted.add(select(abs(matId.sub(8)).lessThan(0.1),statusCol.mul(float(1.42).add(uEffects.x.mul(2)).add(uEffects.w)),vec3(0,0,0)))
    painted=painted.add(select(abs(matId.sub(11)).lessThan(0.1),vec3(0.74,0.001,0.014).mul(float(0.4).add(uActivation.y).add(uEffects.x.mul(0.41))),vec3(0,0,0)))
    const spill=mix(uPort,uStarboard,smoothstep(-316,316,vEye.x.negate()))
    const bevel=max(0,n.y.mul(0.87).add(abs(n.x).mul(0.57)))
    painted=painted.add(spill.mul(float(0.16).add(bevel.mul(0.52))).mul(albedo.mul(1.05).add(0.42).add(metal.mul(edge).mul(0.63))))
    const firingSide=float(1).add(uFlash.w.mul(clamp(vEye.x.negate().div(815),-0.82,0.82)))
    painted=painted.add(albedo.mul(0.89).add(0.17).mul(uFlash.rgb).mul(uEffects.x).mul(0.76).mul(firingSide))

    // Glass console screen
    const dUv=vec2(float(0.5).add(vPat.x.div(664)),float(1).sub(vPat.y.sub(812).div(96)))
    const digitsCol=tDigits?tDigits.sample(clamp(dUv,vec2(0,0),vec2(1,1))).rgb:vec3(0.02,0.05,0.08)
    const activeGlass=digitsCol.mul(float(1).sub(smoothstep(0.67,0.99,uClimate.z).mul(0.31))).add(reflected.mul(0.053)).add(vec3(0.024,0.047,0.078).mul(uEffects.x))
    const glassCol=select(uCompact.greaterThan(0.5),vec3(0.004,0.013,0.024).add(reflected.mul(0.018)),activeGlass)

    // Optical projector lens (sensorScope / compass)
    const sp=vPat.sub(vec2(0,846)).div(72)
    const sr=length(sp)
    const spx=clamp(fwidth(sr),0.008,0.046)
    const sTrace=(d,w)=>float(1).sub(smoothstep(w,w.add(spx),abs(d))).add(exp(abs(d).negate().div(float(0.016).add(w))).mul(0.3))
    const mint=vec3(0.009,1.15,0.085),honey=vec3(1.37,0.81,0.077)
    const guide=mix(mix(mint,honey,uActivation.y),vec3(0.3,0.83,1.17),uActivation.w.mul(0.48))
    let proj=vec3(0.014,0.019,0.028).add(vec3(0.071,0.02,0.119).mul(float(0.13).add(exp(sr.mul(-4.1)).mul(0.88))))
    proj=proj.add(guide.mul(sTrace(sr.sub(0.868),float(0.007)).mul(0.65)))
    proj=proj.add(vec3(2.38,0.49,0.037).mul(uActivation.z).mul(sTrace(sr.sub(float(0.14).add(float(1).sub(uActivation.z).mul(0.7))),float(0.024))))
    proj=proj.add(reflected.mul(float(0.034).add(pow(sr,3).mul(0.17))))
    proj=proj.add(uFlash.rgb.mul(uEffects.x).mul(0.17))
    proj=proj.mul(float(1).sub(smoothstep(0.929,1,sr).mul(0.56)))
    void uBlips; void uFlightCourse; void cos

    const outCol=select(matId.greaterThan(13.5),proj,select(matId.greaterThan(12.5),glassCol,painted))
    return vec4(sRGBTransferOETF(acesFilmicToneMapping(max(outCol,vec3(0,0,0)),float(1.05))),1)
  })()

  bindUniformProxy(paint,{
    detail:uDetail,compact:uCompact,photo:uPhoto,vision:uVision,sun:uSun,sunLight:uSunLight,
    ambient:uAmbient,port:uPort,starboard:uStarboard,worldFromView:uWorldFromView,
    effects:uEffects,climate:uClimate,flash:uFlash,activation:uActivation,
    flightCourse:uFlightCourse,arms:uArms,grain:uniform(grain)
  })
  paint.addEventListener('dispose',()=>grain.dispose())
  return paint
}

export function finishes(uniforms) {
  const grain=grit()
  if(isActiveWebGPU())return buildFinishesTSL(uniforms,grain)
  const paint=new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{...uniforms,grain:{value:grain},
      paints:{value:palette.map(([rgb])=>new T.Color(rgb))},
      metals:{value:palette.map(([,rough,metal])=>new T.Vector2(rough,metal))}
    },
    vertexShader,fragmentShader
  })
  paint.addEventListener('dispose',()=>grain.dispose())
  return paint
}
