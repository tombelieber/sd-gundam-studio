import * as T from 'three'
import {setSortBounds} from './sort-bounds.mjs'
import {coatLights} from './armament-optics-coat.mjs'
import {sleeve} from './sleeve.mjs'
import {enamel,beamShields} from './model.mjs'
import {localPaint,markPanels,envelope} from './panel-paint.mjs'
import {gripShade} from './grip-shade.mjs'

const region=/^(Upper arm|Elbow|Guard|Halo|Wrist|Finger [1-5]\.[1-3]|Petal|Bloom|Set|Clasp|Slide|Extension|Blade|Saber|Offset|Sash|Plume[0-3])\.([LR])$/
const parts=['hand','rifle','rail','cuff','upper','pod0','pod1','pod2','pod3']

const frontArcVertex=`
  varying vec2 vNdc;
  void main(){
    vNdc=position.xy;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  }
`
const frontArcFragment=`
  uniform float strength;
  uniform float clock;
  uniform float impact;
  uniform float aspect;
  uniform vec2 guardSides;
  varying vec2 vNdc;

  float hexDist(vec2 p){
    vec2 pitch=vec2(1.0,1.7320508);
    vec2 a=mod(p,pitch)-0.5*pitch;
    vec2 b=mod(p+0.5*pitch,pitch)-0.5*pitch;
    vec2 q=abs(dot(a,a)<dot(b,b)?a:b);
    return max(dot(q,vec2(0.5,0.8660254)),q.x);
  }

  void main(){
    // Guaranteed crystal-clear center reticle window (radius <= 0.46 stays strictly transparent).
    vec2 p=vNdc;
    float sideMask=p.x<0.0?guardSides.x:guardSides.y;
    float centerBlend=mix(guardSides.x,guardSides.y,smoothstep(-0.22,0.22,p.x));
    float sideWeight=max(sideMask*smoothstep(0.04,0.24,abs(p.x)),centerBlend*smoothstep(-0.35,-0.82,p.y));
    float r=length(vec2(p.x*0.92,p.y*1.12));
    float outerZone=smoothstep(0.46,0.78,r);
    if(outerZone*sideWeight*strength<=0.002)discard;

    // Sleek curved inner holographic rim bracket framing the open aiming window.
    float rimArc=exp(-pow((r-0.68)*18.0,2.0))*smoothstep(-0.92,-0.15,-p.y+0.38);
    float outerRim=smoothstep(0.76,1.08,r);
    vec2 hexUv=vec2(p.x*aspect,p.y)*11.5;
    float h=hexDist(hexUv);
    float hw=max(0.016,fwidth(h));
    float hexLine=smoothstep(0.45-hw,0.45+hw,h)*(1.0-smoothstep(0.18,0.38,hw));
    float sweep=exp(-pow(abs(fract(r*0.85-clock*0.58)-0.5)*7.5,2.0));
    float shock=impact*exp(-pow(abs(fract(r*1.4-clock*4.2)-0.5)*8.5,2.0));
    float breathe=0.90+0.10*sin(clock*4.8);

    vec3 cyan=vec3(0.14,0.88,1.0);
    vec3 ice=vec3(0.84,0.99,1.0);
    float energy=(outerZone*(0.11+0.26*hexLine*(0.45+0.55*outerRim)+0.16*sweep*hexLine)+rimArc*0.58+outerRim*0.22+shock*0.75)*sideWeight*breathe*strength;
    vec3 col=mix(cyan,ice,clamp(rimArc*0.65+shock*0.85+impact*0.35,0.0,1.0))*energy;
    float alpha=clamp(energy*0.82,0.0,0.68);
    gl_FragColor=vec4(col,alpha);
    #include <colorspace_fragment>
  }
`

// These are index views of the real pilot's top-detail mesh. The bind and
// skeleton still belong to the actor. No extra pose solver or animation clock.
function sections(asset){
  const full=asset.lod[0]
  const tags=asset.links.map(([name])=>{
    const part=name.match(region)
    if(!part)return ''
    const key=/^(Offset|Sash)$/.test(part[1])?'rail':
      /^Plume[0-3]$/.test(part[1])?'pod'+part[1][5]:
      /^(Set|Clasp|Slide|Extension)$/.test(part[1])?'rifle':
      /^(Elbow|Guard|Halo)$/.test(part[1])?'cuff':
      part[1]==='Upper arm'?'upper':'hand'
    return key+part[2]
  })
  const skin=full.getAttribute('skinIndex').array
  const groups={}
  const ids=full.index.array
  for(let i=0;i<ids.length;i+=3){
    const id=tags[skin[4*ids[i]]]
    if(id)(groups[id]??=[]).push(ids[i],ids[i+1],ids[i+2])
  }
  const geometry={}
  for(const [id,indices] of Object.entries(groups)){
    const g=geometry[id]=new T.BufferGeometry()
    for(const [key,a] of Object.entries(full.attributes))g.setAttribute(key,a)
    g.setIndex(new T.Uint32BufferAttribute(indices,1))
  }
  return geometry
}

export function forearms(world,assets){
  const scene=new T.Scene()
  const paints=enamel(false)
  coatLights(paints,world.userData.armamentLights)
  markPanels(paints)
  const grips=gripShade(paints)
  const sky=new T.HemisphereLight(0xe4f4ff,0xa6b9d4,1.1)
  const sun=new T.DirectionalLight(0xfff4e1,2.4)
  const rim=new T.DirectionalLight(0x8ccfff,1)
  const target=new T.Object3D()
  sun.target=rim.target=target
  scene.add(sky,sun,rim,target)
  const geometries=new Map()
  const axes=new T.Vector3(),inv=new T.Matrix4(),compensate=new T.Matrix4()
  const identity=new T.Matrix4(),cam=new T.Matrix4()
  const arms={},connect=sleeve(),shoulder=new T.Vector3()
  const _pivot=new T.Vector3(),_forearm=new T.Vector3(),_curN=new T.Vector3(),_desN=new T.Vector3()
  const _cross=new T.Vector3(),_rot=new T.Matrix4(),_q=new T.Quaternion(),_tmpM=new T.Matrix4()
  const _camRot=new T.Matrix3(),_haloPos=new T.Vector3(),_haloQ=new T.Quaternion(),_haloS=new T.Vector3()
  const _emitZ=new T.Vector3(),_arcM=new T.Matrix4()
  let viewHalfX=1,viewHalfY=.6,viewAspect=1.6
  const nodes={}
  for(const key of ['Halo.L','Halo.R']){
    const guard=nodes[key]=new T.Group()
    guard.name='First person '+key
    guard.matrixAutoUpdate=false
    scene.add(guard)
  }
  const panel=beamShields(nodes,{enemy:false,firstPerson:true,layerIndex:0,renderOrder:26})
  const arcUniforms={
    strength:{value:0},
    clock:{value:0},
    impact:{value:0},
    aspect:{value:1.6},
    guardSides:{value:new T.Vector2(0,0)}
  }
  const frontArc=new T.Mesh(
    new T.PlaneGeometry(2,2),
    new T.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:false,side:T.DoubleSide,forceSinglePass:true,
      blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
      uniforms:arcUniforms,vertexShader:frontArcVertex,fragmentShader:frontArcFragment
    })
  )
  frontArc.name='First person guard arc'
  frontArc.frustumCulled=false
  frontArc.matrixAutoUpdate=false
  frontArc.renderOrder=25
  frontArc.visible=false
  scene.add(frontArc)
  // Deep skeleton-level invariant: regardless of any third-person clip's Wrist-to-Elbow
  // local twist, roll the forearm cuff purely around the Elbow->Wrist axis so the red
  // MX2200 emitter (Guard +Z) ALWAYS faces strictly outward laterally (or forward on front brace).
  function alignGuardOutward(cuffMatrix,side,elbow,wrist,guard,frontBrace){
    if(!guard||!elbow||!wrist)return
    _pivot.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(cuffMatrix)
    _forearm.setFromMatrixPosition(elbow.matrixWorld).applyMatrix4(cuffMatrix).sub(_pivot)
    if(_forearm.lengthSq()<1e-10)return
    _forearm.normalize()
    _tmpM.multiplyMatrices(cuffMatrix,guard.matrixWorld)
    _curN.set(_tmpM.elements[8],_tmpM.elements[9],_tmpM.elements[10])
    const sign=side==='R'?1:-1
    _camRot.setFromMatrix4(cam)
    if(frontBrace)_desN.set(sign*.30,.14,-.94).applyMatrix3(_camRot)
    else _desN.set(sign,.08,-.05).applyMatrix3(_camRot)
    _curN.addScaledVector(_forearm,-_curN.dot(_forearm))
    _desN.addScaledVector(_forearm,-_desN.dot(_forearm))
    if(_curN.lengthSq()<1e-8||_desN.lengthSq()<1e-8)return
    _curN.normalize()
    _desN.normalize()
    const sin=_cross.crossVectors(_curN,_desN).dot(_forearm)
    const cos=Math.max(-1,Math.min(1,_curN.dot(_desN)))
    const angle=Math.atan2(sin,cos)
    if(Math.abs(angle)<1e-4)return
    _q.setFromAxisAngle(_forearm,angle)
    _rot.makeRotationFromQuaternion(_q)
    _cross.copy(_pivot).applyQuaternion(_q).negate().add(_pivot)
    _rot.setPosition(_cross)
    cuffMatrix.premultiply(_rot)
  }
  function shields(pilot,gear,time,quiet,passiveMask=0,impact=0){
    const activeL=gear.panels?.L||0,activeR=gear.panels?.R||0
    const activeStrength=Math.max(activeL,activeR,gear.shield||0)
    const impactPower=quiet?0:Math.max(0,Math.min(1.4,impact||0))
    for(const side of ['L','R']){
      const bit=side==='L'?1:2
      const active=side==='L'?activeL:activeR
      const passive=!!(passiveMask&bit)
      const part=arms[side].cuff,node=nodes['Halo.'+side]
      const emitter=pilot.byName['Guard.'+side]
      const socket=pilot.byName['Halo.'+side]
      const anchor=emitter||socket
      const activeOn=active>.02&&part.visible&&!!anchor
      const passiveOn=passive&&part.visible&&!!anchor
      if(activeOn||passiveOn){
        // Anchor directly at the forearm MX2200 emitter (Guard) in 1P so 3P Halo offsets
        // never distort cockpit proportions. Project cleanly forward on active E guard,
        // or sleek laterally outward on F passive shield.
        const deploy=activeOn?T.MathUtils.smoothstep(active,.02,.92):1
        node.scale.setScalar(deploy)
        _tmpM.multiplyMatrices(part.matrix,anchor.matrixWorld)
        _tmpM.decompose(_haloPos,_haloQ,_haloS)
        const baseScale=Math.max(_haloS.x,_haloS.y,_haloS.z,part.matrix.getMaxScaleOnAxis()*0.68)
        const shieldScale=baseScale*(activeOn?0.44:0.40)*deploy
        _emitZ.set(0,0,1).applyQuaternion(_haloQ).normalize()
        _haloPos.addScaledVector(_emitZ,baseScale*(activeOn?0.36*deploy:0.22))
        node.matrix.compose(_haloPos,_haloQ,_haloS.setScalar(shieldScale))
        node.matrixWorldNeedsUpdate=true
      }else{
        node.scale.setScalar(0)
      }
    }
    panel(impactPower,quiet?0:time,{
      enabled:true,
      modeL:activeL>.02?1:.68,
      modeR:activeR>.02?1:.68
    })
    // Peripheral translucent holographic shield arc during active E guard (center reticle 100% clear).
    const showArc=activeStrength>.03
    frontArc.visible=showArc
    if(showArc){
      const depth=1.22
      _arcM.makeScale(viewHalfX*depth,viewHalfY*depth,1)
      _arcM.setPosition(0,0,-depth)
      frontArc.matrix.multiplyMatrices(cam,_arcM)
      frontArc.matrixWorldNeedsUpdate=true
      const arcDeploy=T.MathUtils.smoothstep(activeStrength,.03,.92)
      arcUniforms.strength.value=arcDeploy*(quiet?.62:.95)
      arcUniforms.clock.value=quiet?0:time
      arcUniforms.impact.value=impactPower
      arcUniforms.aspect.value=viewAspect
      arcUniforms.guardSides.value.set(
        T.MathUtils.smoothstep(activeL,.03,.85),
        T.MathUtils.smoothstep(activeR,.03,.85)
      )
    }else{
      arcUniforms.strength.value=0
      arcUniforms.guardSides.value.set(0,0)
    }
  }
  for(const asset of assets)if(asset)geometries.set(asset,sections(asset))
  for(const side of ['L','R']){
    const partsForSide=arms[side]={}
    for(const part of parts){
      const mesh=new T.SkinnedMesh(geometries.get(assets[0])[part+side],paints)
      mesh.bindMode=T.DetachedBindMode
      mesh.frustumCulled=mesh.matrixAutoUpdate=false
      mesh.visible=false
      mesh.name='First person '+part+' '+side
      partsForSide[part]=mesh
      scene.add(mesh)
    }
  }
  const seats={}
  let current
  function bind(pilot){
    current=pilot
    const subset=geometries.get(pilot.asset)
    if(!Object.values(subset)[0]?.getAttribute('panelPosition')){
      const attribute=localPaint(pilot.asset.lod[0],pilot.asset.links,pilot.mesh.skeleton.boneInverses)
      for(const g of Object.values(subset))g.setAttribute('panelPosition',attribute)
    }
    for(const [side,meshes] of Object.entries(arms)){
      const socket=pilot.byName['Set.'+side]
      const rest=socket&&pilot.byName['ZGMF-X20A']&&pilot.asset.poses?.rest?.[pilot.bones?.indexOf(socket)]
      seats[side]=rest&&socket.parent===pilot.byName['Wrist.'+side]
        ?new T.Matrix4().compose(rest.p,rest.q,rest.s).invert():null
      for(const part of parts){
        const mesh=meshes[part]
        mesh.geometry=subset[part+side]
        if(mesh.geometry){
          mesh.bind(current.mesh.skeleton,identity)
          setSortBounds(mesh)
        }
        mesh.visible=false
      }
    }
  }
  function begin(pilot,view,weather,ammo=0){
    if(current!==pilot)bind(pilot)
    grips.clear()
    for(const side of ['L','R'])for(const kind of parts)arms[side][kind].visible=false
    cam.copy(view.matrixWorld)
    const proj=view.projectionMatrix?.elements
    if(proj&&proj[0]&&proj[5]){
      viewHalfX=1/proj[0]
      viewHalfY=1/proj[5]
      viewAspect=view.aspect||(viewHalfX/viewHalfY)
    }
    const night=weather.night??0,cloud=weather.cloud??0
    const flash=weather.lightning??0
    sky.intensity=1.12-.58*night-.46*cloud+flash*1.65
    rim.intensity=.78+night*.69+flash*1.7
    envelope(paints.userData.envelope.value,weather)
    sun.intensity=2.4*(1-.83*night)*(1-.48*cloud)
    target.position.copy(view.position)
    sun.position.copy(weather.sun??axes.set(1,2,0)).add(view.position)
    rim.position.set(-.7,.55,-.7).applyQuaternion(view.quaternion).add(view.position)
    scene.environment=world.environment
    scene.environmentIntensity=world.environmentIntensity*(.93-.37*cloud-.31*night)
    paints.userData.ammo.value=ammo
    paints.userData.panelWet.value=weather.rain??0
    paints.userData.edgeLight.value.copy(pilot.mat.userData.edgeLight.value)
  }
  function place(side,part,frame,base,frontBrace=false){
    const mesh=arms[side][part]
    if(!mesh.geometry||!base||base.matrixWorld.determinant()<1e-10)return
    mesh.matrix.multiplyMatrices(cam,frame)
    // The third-person transfer moves Set relative to its wrist and fades
    // it by scaling. In the cockpit use the seated wrist, even mid-transfer.
    const seat=base===current.byName['Set.'+side]&&seats[side]
    if(seat&&part==='hand'){
      mesh.matrix.multiply(seat).multiply(inv.copy(base.parent.matrixWorld).invert())
    }else{
      if(!seat)mesh.matrix.multiply(compensate.makeScale(base.scale.x,base.scale.y,base.scale.z))
      mesh.matrix.multiply(inv.copy(base.matrixWorld).invert())
    }
    mesh.matrixWorldNeedsUpdate=true
    mesh.visible=true
    if(part==='hand'){
      if(current.byName['ZGMF-X20A']&&base===current.byName['Set.'+side])grips.hold(side,frame,seat?1:base.scale.x)
      const {cuff,upper}=arms[side]
      const n=current.byName
      const elbow=n['Elbow.'+side],wrist=n['Wrist.'+side],bicep=n['Upper arm.'+side],guard=n['Guard.'+side]
      if(cuff.geometry){
        cuff.matrix.copy(mesh.matrix)
        if(base===n['Petal.'+side]&&elbow&&wrist&&bicep&&upper.geometry){
          const sign=side==='R'?1:-1
          shoulder.set(sign*.702,-.72,-.23).applyMatrix4(cam)
          connect(cuff.matrix,mesh.matrix,elbow,wrist,shoulder)
          alignGuardOutward(cuff.matrix,side,elbow,wrist,guard,frontBrace)
          shoulder.set(sign*.59,-.86,-.055).applyMatrix4(cam)
          connect(upper.matrix,cuff.matrix,bicep,elbow,shoulder)
          upper.matrixWorldNeedsUpdate=upper.visible=true
        }else if(base===wrist&&elbow){
          // Anchor unarmed forearms to a fixed camera-space shoulder line so third-person clip
          // wrist-to-elbow bends never twist or shift the cockpit forearm unpredictably.
          // On front brace, widen and slightly advance the virtual shoulder so the armored outer
          // forearm sweeps heroically across the front without exposing the hollow rear cuff.
          const sign=side==='R'?1:-1
          shoulder.set(sign*(frontBrace?1.18:.84),frontBrace?-.66:-.96,frontBrace?-.76:.12).applyMatrix4(cam)
          connect(cuff.matrix,mesh.matrix,elbow,wrist,shoulder)
          alignGuardOutward(cuff.matrix,side,elbow,wrist,guard,frontBrace)
        }else{
          alignGuardOutward(cuff.matrix,side,elbow,wrist,guard,frontBrace)
        }
        cuff.matrixWorldNeedsUpdate=cuff.visible=true
      }
    }
    return mesh.matrix
  }
  function render(renderer,view){
    const clear=renderer.autoClear
    try{
      renderer.autoClear=false
      renderer.clearDepth()
      renderer.render(scene,view)
    }finally{renderer.autoClear=clear}
  }
  async function prepare(renderer,camera,pilot){
    begin(pilot,camera,{})
    for(const side of ['L','R'])for(const kind of parts)arms[side][kind].visible=!!arms[side][kind].geometry
    await renderer.compileAsync(scene,camera)
    const rect=renderer.getScissor(new T.Vector4()),enabled=renderer.getScissorTest()
    try{
      renderer.setScissor(0,0,0,0)
      renderer.setScissorTest(true)
      render(renderer,camera)
    }finally{
      renderer.setScissor(rect)
      renderer.setScissorTest(enabled)
    }
  }
  return {begin,place,render,prepare,shields}
}
