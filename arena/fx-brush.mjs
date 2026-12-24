import * as T from 'three'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import { bindUniformProxy, createNodeMaterial, tslNoise2 } from './tsl-helpers.mjs'

// Widths are half-widths in world units. A projected minimum keeps distant
// tracers legible without placing the light in front of opaque geometry.
const lineVertex = `
  attribute vec4 direction;
  attribute vec4 dye;
  uniform float cockpit;
  varying vec4 ink;
  varying float crossSection;
  void main() {
    vec3 p=(viewMatrix*vec4(position,1.)).xyz;
    vec3 side=cross(mat3(viewMatrix)*direction.xyz,-p);
    side=dot(side,side)<1e-10 ? vec3(1.,0.,0.) : normalize(side);
    float screen=max(.001,-p.z/projectionMatrix[1][1]);
    float radius=min(abs(direction.w),screen*mix(.169,.056,cockpit));
    float limit=screen*.0021;
    crossSection=sign(direction.w);
    ink=dye;
    // Keep fine contact sparks visible against armour during point-blank
    // sword exchanges, but fade the much larger beam cones at the visor.
    float fine=1.-smoothstep(.074,.146,abs(direction.w));
    float nearFade=smoothstep(.7+cockpit*.36,2.15+cockpit*1.28,-p.z);
    // Long-range sniper beams must remain unmistakably visible across the full
    // Victoria Harbour map (up to 900u / 4,500m) instead of vanishing at 280u.
    float farFade=1.-smoothstep(520.,1200.,-p.z);
    ink.a*=mix(nearFade,smoothstep(.78,1.89,-p.z),cockpit*fine)*farFade;
    float minW=abs(direction.w)>.34 ? screen*.0042 : limit;
    ink.a*=mix(.4,1.,smoothstep(0.,minW+.0001,radius));
    gl_Position=projectionMatrix*vec4(p+side*crossSection*max(minW,radius),1.);
  }`

const lineFragment = `
  varying vec4 ink;
  varying float crossSection;
  void main() {
    float r=abs(crossSection);
    float aa=clamp(.45*fwidth(crossSection),.012,.56);
    float core=1.-smoothstep(.068-aa,.115+aa,r);
    float plasma=exp(-14.*r*r);
    float haze=exp(-3.7*r*r)*(1.-smoothstep(.78,1.,r));
    float width=min(1.,.94*plasma+.46*haze+.82*core);
    gl_FragColor=vec4(mix(ink.rgb,vec3(1.),core*.94),1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=width*ink.a;
    gl_FragColor.a=clamp((.92*plasma+.076*haze+.54*core)*ink.a,0.,1.);
  }`

const spriteVertex = `
  attribute vec4 corner;
  attribute vec4 dye;
  uniform float cockpit;
  attribute vec2 shape;
  varying vec4 ink;
  varying vec2 q;
  varying vec2 config;
  void main() {
    vec3 p=(viewMatrix*vec4(position,1.)).xyz;
    q=corner.xy;
    config=shape;
    ink=dye;
    ink.a*=smoothstep(.7+cockpit,2.4+cockpit*2.3,-p.z)*(1.-smoothstep(520.,1200.,-p.z));
    // A nearby detonation must leave enough room to see the reticle.
    float limit=max(.01,-p.z)*mix(1.15,.52,cockpit)/projectionMatrix[1][1];
    ink.a*=mix(.44,1.,smoothstep(1.7,7.5,-p.z));
    float size=min(1.,limit/max(.001,length(corner.zw)));
    gl_Position=projectionMatrix*vec4(p.xy+corner.zw*size,p.z,1.);
  }`

const spriteFragment = `
  varying vec4 ink;
  varying vec2 q;
  varying vec2 config;
  float hash(vec2 p) {
    vec3 k=fract(p.xyx*vec3(.1031,.11369,.13787));
    k+=dot(k,k.yzx+19.19);
    return fract((k.x+k.y)*k.z);
  }
  float noise(vec2 p) {
    vec2 u=fract(p);
    u=u*u*(3.-2.*u);
    vec2 a=floor(p);
    return mix(mix(hash(a),hash(a+vec2(1,0)),u.x),
               mix(hash(a+vec2(0,1)),hash(a+vec2(1,1)),u.x),u.y);
  }
  void main() {
    float d=dot(q,q);
    if(d>=1.) discard;
    float opacity;
    float luminance;
    vec3 rgb=ink.rgb;
    if(config.x<1.5) {
      float ball=exp(-18.*d);
      float haze=exp(-4.5*d);
      float streak=exp(-42.*abs(q.y)-5.*abs(q.x));
      float edge=1.-smoothstep(.6,1.,d);
      float star=streak*config.x;
      float white=min(1.,exp(-85.*d)+star);
      rgb=mix(rgb,vec3(1.),white);
      luminance=min(1.,(ball+.34*haze+star)*edge);
      opacity=(.79*ball+.054*haze+star)*edge;
    }else if(config.x<2.5) {
      // Rolled edges and backlit upper lobes on lingering smoke.
      vec2 p=q*3.2+config.y;
      float n=noise(p);
      float turbulence=.55*n+.29*noise(p*2.42+n)+.16*noise(p*6.7);
      float cloud=1.-smoothstep(.04,.87,d+.60-1.15*turbulence);
      opacity=cloud*(.47+.56*turbulence)*(1.-smoothstep(.67,1.,d));
      rgb*=.23+1.23*turbulence+.21*q.y;
      rgb+=.084*cloud*(1.-cloud)+.036*max(0.,q.y);
      luminance=opacity;
    }else if(config.x>3.5) {
      // A turbulent combustion front cools from white to amber, red and
      // finally dark soot. New tongues emerge as the flame rolls outward.
      float age=fract(config.y);
      vec2 p=q*(2.45+age*1.15)+floor(config.y)*7.1;
      p.y+=age*1.6;
      float twist=noise(p);
      vec2 r=p*2.14+vec2(twist,-twist)*2.1;
      float n=.54*twist+.25*noise(r)+.14*noise(r*2.7)+.07*noise(p*19.);
      float burn=1.25*n+.31-.62*age-.86*d;
      float mask=smoothstep(.09,.25,burn)*(1.-smoothstep(.59,1.,d));
      vec3 coal=mix(vec3(.034,.019,.024),vec3(.45,.025,.004),smoothstep(.13,.42,burn));
      vec3 flame=mix(ink.rgb*1.95,vec3(2.72,1.65,.45),smoothstep(.48,.76,burn));
      rgb=mix(coal,flame,smoothstep(.29,.55,burn));
      rgb=mix(rgb,vec3(3.,2.8,2.22),smoothstep(.75,.97,burn));
      luminance=mask;
      opacity=mask*.94;
    }else {
      vec2 arms=abs(q);
      float mark=1.-smoothstep(.17,.23,min(arms.x,arms.y));
      mark*=1.-smoothstep(.57,.63,max(arms.x,arms.y));
      rgb=mix(rgb,vec3(1.),.52*mark);
      luminance=mark+.28*exp(-4.*d);
      opacity=.87*mark;
    }
    gl_FragColor=vec4(rgb,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=luminance*ink.a;
    gl_FragColor.a=clamp(opacity*ink.a,0.,1.);
  }`

// Premultiplied blending lets the white filament cover bright clouds while
// keeping the spill around it additive on darker buildings.
export const transparentLight = {
  transparent:true, depthWrite:false, depthTest:true, toneMapped:false,
  side:T.DoubleSide, forceSinglePass:true,
  blending:T.CustomBlending, blendSrc:T.OneFactor, blendDst:T.OneMinusSrcAlphaFactor,
}

function stripBuffer(parent, sprite, cockpit) {
  const stride=sprite?13:11
  const vertices=sprite?3072:20480
  const capacity=vertices/4
  const geometry=new T.BufferGeometry()
  const data=new T.InterleavedBuffer(new Float32Array(stride*vertices),stride)
  data.setUsage(T.DynamicDrawUsage)
  const set=(name,size,offset)=>geometry.setAttribute(name,new T.InterleavedBufferAttribute(data,size,offset))
  set('position',3,0)
  set(sprite?'corner':'direction',4,3)
  set('dye',4,7)
  if(sprite)set('shape',2,11)
  const indices=new Uint16Array(capacity*6)
  for(let i=0;i<capacity;i++){
    const j=i*4
    indices.set([j,j+1,j+2,j+2,j+1,j+3],i*6)
  }
  geometry.setIndex(new T.BufferAttribute(indices,1))
  let material
  if(isActiveWebGPU()){
    const {WebGPU,TSL}=requireTslRuntime()
    const {
      Fn,If,Discard,float,vec2,vec3,vec4,attribute,varyingProperty,uniform,
      mix,clamp,smoothstep,abs,sign,floor,fract,max,min,exp,dot,cross,normalize,length,fwidth,
      positionLocal,cameraViewMatrix,cameraProjectionMatrix,select
    }=TSL
    const uCockpit=uniform(cockpit.value)
    const desc=Object.getOwnPropertyDescriptor(cockpit,'value')
    if(!desc||desc.configurable){
      let cur=cockpit.value
      Object.defineProperty(cockpit,'value',{
        configurable:true,enumerable:true,
        get(){return uCockpit.value},
        set(v){cur=v;uCockpit.value=v}
      })
      uCockpit.value=cur
    }
    material=createNodeMaterial('base',{
      transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
      side:WebGPU.DoubleSide,forceSinglePass:true,
      blending:WebGPU.CustomBlending,blendSrc:WebGPU.OneFactor,blendDst:WebGPU.OneMinusSrcAlphaFactor,
      blendSrcAlpha:WebGPU.OneFactor,blendDstAlpha:WebGPU.OneMinusSrcAlphaFactor
    })
    if(!sprite){
      const aDir=attribute('direction','vec4')
      const aDye=attribute('dye','vec4')
      const vInk=varyingProperty('vec4','vBrushLineInk')
      const vCross=varyingProperty('float','vBrushLineCross')
      material.vertexNode=Fn(()=>{
        const p=cameraViewMatrix.mul(vec4(positionLocal,1)).xyz
        const tang=cameraViewMatrix.mul(vec4(aDir.xyz,0)).xyz
        const rawSide=cross(tang,p.negate())
        const side=select(dot(rawSide,rawSide).lessThan(1e-10),vec3(1,0,0),normalize(rawSide))
        const screen=max(0.001,p.z.negate().div(cameraProjectionMatrix.element(1).element(1)))
        const radius=min(abs(aDir.w),screen.mul(mix(0.169,0.056,uCockpit)))
        const limit=screen.mul(0.0021)
        const cs=sign(aDir.w)
        vCross.assign(cs)
        const fine=float(1).sub(smoothstep(0.074,0.146,abs(aDir.w)))
        const nearFade=smoothstep(uCockpit.mul(0.36).add(0.7),uCockpit.mul(1.28).add(2.15),p.z.negate())
        const farFade=float(1).sub(smoothstep(520,1200,p.z.negate()))
        const minW=select(abs(aDir.w).greaterThan(0.34),screen.mul(0.0042),limit)
        const alpha=aDye.a.mul(mix(nearFade,smoothstep(0.78,1.89,p.z.negate()),uCockpit.mul(fine))).mul(farFade).mul(mix(0.4,1,smoothstep(0,minW.add(0.0001),radius)))
        vInk.assign(vec4(aDye.rgb,alpha))
        return cameraProjectionMatrix.mul(vec4(p.add(side.mul(cs).mul(max(minW,radius))),1))
      })()
      material.fragmentNode=Fn(()=>{
        const r=abs(vCross)
        const aa=clamp(fwidth(vCross).mul(0.45),0.012,0.56)
        const core=float(1).sub(smoothstep(float(0.068).sub(aa),float(0.115).add(aa),r))
        const plasma=exp(r.mul(r).mul(-14))
        const haze=exp(r.mul(r).mul(-3.7)).mul(float(1).sub(smoothstep(0.78,1,r)))
        const width=min(1,plasma.mul(0.94).add(haze.mul(0.46)).add(core.mul(0.82)))
        const rgb=mix(vInk.rgb,vec3(1,1,1),core.mul(0.94)).mul(width).mul(vInk.a)
        const alpha=clamp(plasma.mul(0.92).add(haze.mul(0.076)).add(core.mul(0.54)).mul(vInk.a),0,1)
        return vec4(rgb,alpha)
      })()
    }else{
      const aCorner=attribute('corner','vec4')
      const aDye=attribute('dye','vec4')
      const aShape=attribute('shape','vec2')
      const vInk=varyingProperty('vec4','vBrushSprInk')
      const vQ=varyingProperty('vec2','vBrushSprQ')
      const vCfg=varyingProperty('vec2','vBrushSprCfg')
      const sprHash=Fn(([p])=>{
        const k=fract(p.xyx.mul(vec3(0.1031,0.11369,0.13787))).toVar()
        k.addAssign(dot(k,k.yzx.add(19.19)))
        return fract(k.x.add(k.y).mul(k.z))
      }).setLayout({name:'fxSprHash',type:'float',inputs:[{name:'p',type:'vec2'}]})
      const sprNoise=Fn(([p])=>{
        const i=floor(p),f=fract(p)
        const u=f.mul(f).mul(vec2(3,3).sub(f.mul(2)))
        return mix(
          mix(sprHash(i),sprHash(i.add(vec2(1,0))),u.x),
          mix(sprHash(i.add(vec2(0,1))),sprHash(i.add(vec2(1,1))),u.x),
          u.y
        )
      }).setLayout({name:'fxSprNoise',type:'float',inputs:[{name:'p',type:'vec2'}]})
      const evalSpr=Fn(([q,cfg,ink])=>{
        const d=dot(q,q)
        If(d.greaterThanEqual(1.0),()=>{Discard()})
        const rgb=ink.rgb.toVar()
        const lum=float(0).toVar()
        const op=float(0).toVar()
        If(cfg.x.lessThan(1.5),()=>{
          const ball=exp(d.mul(-18)),haze=exp(d.mul(-4.5))
          const streak=exp(abs(q.y).mul(-42).sub(abs(q.x).mul(5)))
          const edge=float(1).sub(smoothstep(0.6,1,d))
          const star=streak.mul(cfg.x)
          const white=min(1,exp(d.mul(-85)).add(star))
          rgb.assign(mix(rgb,vec3(1,1,1),white))
          lum.assign(min(1,ball.add(haze.mul(0.34)).add(star).mul(edge)))
          op.assign(ball.mul(0.79).add(haze.mul(0.054)).add(star).mul(edge))
        }).ElseIf(cfg.x.lessThan(2.5),()=>{
          const pS=q.mul(3.2).add(cfg.y)
          const nS=sprNoise(pS)
          const turb=nS.mul(0.55).add(sprNoise(pS.mul(2.42).add(nS)).mul(0.29)).add(sprNoise(pS.mul(6.7)).mul(0.16))
          const cloud=float(1).sub(smoothstep(0.04,0.87,d.add(0.6).sub(turb.mul(1.15))))
          op.assign(cloud.mul(float(0.47).add(turb.mul(0.56))).mul(float(1).sub(smoothstep(0.67,1,d))))
          rgb.assign(rgb.mul(float(0.23).add(turb.mul(1.23)).add(q.y.mul(0.21))).add(cloud.mul(float(1).sub(cloud)).mul(0.084).add(max(0,q.y).mul(0.036))))
          lum.assign(op)
        }).ElseIf(cfg.x.greaterThan(3.5),()=>{
          const age=fract(cfg.y)
          const pF=q.mul(float(2.45).add(age.mul(1.15))).add(floor(cfg.y).mul(7.1)).add(vec2(0,age.mul(1.6)))
          const twist=sprNoise(pF)
          const rF=pF.mul(2.14).add(vec2(twist,twist.negate()).mul(2.1))
          const nF=twist.mul(0.54).add(sprNoise(rF).mul(0.25)).add(sprNoise(rF.mul(2.7)).mul(0.14)).add(sprNoise(pF.mul(19)).mul(0.07))
          const burn=nF.mul(1.25).add(0.31).sub(age.mul(0.62)).sub(d.mul(0.86))
          const mask=smoothstep(0.09,0.25,burn).mul(float(1).sub(smoothstep(0.59,1,d)))
          const coal=mix(vec3(0.034,0.019,0.024),vec3(0.45,0.025,0.004),smoothstep(0.13,0.42,burn))
          const flame=mix(rgb.mul(1.95),vec3(2.72,1.65,0.45),smoothstep(0.48,0.76,burn))
          rgb.assign(mix(mix(coal,flame,smoothstep(0.29,0.55,burn)),vec3(3,2.8,2.22),smoothstep(0.75,0.97,burn)))
          lum.assign(mask)
          op.assign(mask.mul(0.94))
        }).Else(()=>{
          const arms=abs(q)
          const mark=float(1).sub(smoothstep(0.17,0.23,min(arms.x,arms.y))).mul(float(1).sub(smoothstep(0.57,0.63,max(arms.x,arms.y))))
          rgb.assign(mix(rgb,vec3(1,1,1),mark.mul(0.52)))
          lum.assign(mark.add(exp(d.mul(-4)).mul(0.28)))
          op.assign(mark.mul(0.87))
        })
        return vec4(rgb.mul(lum).mul(ink.a),clamp(op.mul(ink.a),0,1))
      }).setLayout({
        name:'fxSprEval',type:'vec4',
        inputs:[{name:'q',type:'vec2'},{name:'cfg',type:'vec2'},{name:'ink',type:'vec4'}]
      })
      material.vertexNode=Fn(()=>{
        const p=cameraViewMatrix.mul(vec4(positionLocal,1)).xyz
        vQ.assign(aCorner.xy)
        vCfg.assign(aShape)
        const near=smoothstep(uCockpit.add(0.7),uCockpit.mul(2.3).add(2.4),p.z.negate())
        const far=float(1).sub(smoothstep(520,1200,p.z.negate()))
        const mid=mix(0.44,1,smoothstep(1.7,7.5,p.z.negate()))
        vInk.assign(vec4(aDye.rgb,aDye.a.mul(near).mul(far).mul(mid)))
        const limit=max(0.01,p.z.negate()).mul(mix(1.15,0.52,uCockpit)).div(cameraProjectionMatrix.element(1).element(1))
        const sz=min(1,limit.div(max(0.001,length(aCorner.zw))))
        return cameraProjectionMatrix.mul(vec4(p.xy.add(aCorner.zw.mul(sz)),p.z,1))
      })()
      material.fragmentNode=evalSpr(vQ,vCfg,vInk)
    }
    bindUniformProxy(material,{cockpit:uCockpit})
  }else{
    material=new T.ShaderMaterial({
      ...transparentLight, uniforms:{cockpit},
      vertexShader:sprite?spriteVertex:lineVertex,
      fragmentShader:sprite?spriteFragment:lineFragment,
    })
  }
  const mesh=new T.Mesh(geometry,material)
  mesh.name=sprite?'Combat embers':'Combat trails'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.userData.noReflection=true
  mesh.renderOrder=sprite?42:43
  parent.add(mesh)
  function upload(count) {
    mesh.visible=count>0
    geometry.setDrawRange(0,count*6)
    if(!count)return
    data.clearUpdateRanges()
    data.addUpdateRange(0,count*4*stride)
    data.needsUpdate=true
  }
  function dispose() {
    mesh.removeFromParent()
    geometry.dispose()
    material.dispose()
  }
  return {upload,dispose,capacity,a:data.array}
}

export function brush(parent) {
  const cockpit={value:0}
  const lines=stripBuffer(parent,false,cockpit),quads=stripBuffer(parent,true,cockpit)
  let segments=0,sprites=0

  // Each segment carries its own endpoints, so adjacent unrelated polylines
  // never need to be joined by a giant transparent triangle.
  function line(a,b,w0,w1,color,alpha,end=alpha,ta,tb) {
    if(segments>=lines.capacity||Math.max(alpha,end)<.004)return
    const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z
    const data=lines.a
    let i=segments*44
    for(let j=0;j<4;j++){
      const p=j<2?a:b
      data[i++]=p.x; data[i++]=p.y; data[i++]=p.z
      const tangent=j<2?ta:tb
      data[i++]=tangent?.x??x; data[i++]=tangent?.y??y; data[i++]=tangent?.z??z
      data[i++]=(j%2===0?1:-1)*Math.max(.00001,j<2?w0:w1)
      data[i++]=color[0]; data[i++]=color[1]; data[i++]=color[2]
      data[i++]=j<2?alpha:end
    }
    segments++
  }
  function sprite(p,w,h,color,gain,kind=0,angle=0,seed=0) {
    if(sprites>=quads.capacity||gain<.004)return
    const c=Math.cos(angle),s=Math.sin(angle)
    const data=quads.a
    let i=sprites++*52
    for(let j=0;j<4;j++){
      const x=j%2===0?1:-1,y=j<2?1:-1
      data[i++]=p.x; data[i++]=p.y; data[i++]=p.z
      data[i++]=x; data[i++]=y
      data[i++]=x*c*w-y*s*h; data[i++]=y*c*h+x*s*w
      data[i++]=color[0]; data[i++]=color[1]; data[i++]=color[2]; data[i++]=gain
      data[i++]=kind; data[i++]=seed
    }
  }
  function end(){
    lines.upload(segments)
    quads.upload(sprites)
    segments=0
    sprites=0
  }
  function dispose(){
    lines.dispose()
    quads.dispose()
  }
  return {line,sprite,end,dispose,cockpit}
}
