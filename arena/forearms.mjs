import * as T from 'three'
import {setSortBounds} from './sort-bounds.mjs'
import {coatLights} from './armament-optics-coat.mjs'
import {irises} from '../stage/iris.js'
import {layer} from '../stage/effects.js'
import {sleeve} from './sleeve.mjs'
import {enamel} from './model.mjs'
import {localPaint,markPanels,envelope} from './panel-paint.mjs'
import {gripShade} from './grip-shade.mjs'
import {isActiveWebGPU,requireTslRuntime} from './renderer-backend.mjs'
import {bindUniformProxy,makeAdditiveNodeMat,upgradeGeometryForWebGPU} from './tsl-helpers.mjs'

const region=/^(Upper arm|Elbow|Guard|Halo|Wrist|Finger [1-5]\.[1-3]|Petal|Bloom|Set|Clasp|Slide|Extension|Blade|Saber|Offset|Sash|Plume[0-3])\.([LR])$/
const parts=['hand','rifle','cannon','sword','saber','boomerang','grapple','shield','rail','cuff','upper','pod0','pod1','pod2','pod3']

function classifyCartridgeBone(name, hideSet){
  if(hideSet&&hideSet.has(name))return 'hidden'
  if(/^(?:Fatum|Wing|Vane|Disc|Pack|Foot|Knee|Hip|Head|Torso|Waist|RifleStore)/.test(name))return 'hidden'
  if(/^Cannon(?:Tip|Fold|Grip|Barrel|Rail|L|R)?(?:$|[^a-z])/.test(name))return 'cannonR'
  if(/^Sword(?:Tip|Base|Point|Fold|Guard|End)?/.test(name))return 'swordR'
  if(/^Rifle(?:Tip|Slide|Grip|Barrel|Scope)?(?:$|[^a-z])/.test(name))return 'rifleR'
  if(/^SaberR(?:$|[^a-z])/.test(name))return 'saberR'
  if(/^SaberL(?:$|[^a-z])/.test(name))return 'saberL'
  if(/^Boomerang(?:Tip)?|^BoomWing|^Boom[LR]/.test(name))return 'boomerangR'
  if(/^Grapple(?:Tip|Tail)?/.test(name))return 'grappleL'
  if(/^Carrier[LR]?(?:$|[^a-z])/.test(name))return 'hidden'
  if(/^Shield(?:Top|Bottom|Edge|Rim|Core|L)?(?:$|[^a-z])/.test(name))return 'shieldL'
  if(/^(?:ForearmL|ElbowL|ForearmMountL)/.test(name))return 'cuffL'
  if(/^(?:ForearmR|ElbowR|ForearmMountR)/.test(name))return 'cuffR'
  if(/^(?:HandL|WristL|PalmFrameL|PalmSeatL|PalmaL|GripL|Finger\dL|Knuckle\dL|ThumbL)/.test(name))return 'handL'
  if(/^(?:HandR|WristR|PalmFrameR|PalmSeatR|PalmaR|GripR|Finger\dR|Knuckle\dR|ThumbR)/.test(name))return 'handR'
  if(/^(?:ArmL|ShoulderL)/.test(name))return 'upperL'
  if(/^(?:ArmR|ShoulderR)/.test(name))return 'upperR'
  const podMatch=/^Pod([0-7])(?:$|[^0-9])/.exec(name)
  if(podMatch){
    const podIdx=Number(podMatch[1])
    return 'pod'+(podIdx>>1)+(podIdx%2?'R':'L')
  }
  return ''
}

function makePlaceholderGeo(baseGeo){
  const g=new T.BufferGeometry()
  const pos=new Float32Array(9)
  const norm=new Float32Array([0,0,1,0,0,1,0,0,1])
  const col=new Float32Array(9)
  const fin=new Float32Array(9)
  const cav=new Float32Array(3)
  const si=new Uint16Array(12)
  const sw=new Float32Array([1,0,0,0,1,0,0,0,1,0,0,0])
  const pp=new Float32Array(12)
  g.setAttribute('position',new T.BufferAttribute(pos,3))
  g.setAttribute('normal',new T.BufferAttribute(norm,3))
  g.setAttribute('color',new T.BufferAttribute(col,3))
  g.setAttribute('finish',new T.BufferAttribute(fin,3))
  g.setAttribute('cavity',new T.BufferAttribute(cav,1))
  g.setAttribute('skinIndex',new T.BufferAttribute(si,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(sw,4))
  g.setAttribute('panelPosition',new T.BufferAttribute(pp,4))
  g.setIndex([0,1,2])
  if(baseGeo?.userData?._wgUpgraded)upgradeGeometryForWebGPU(g)
  return g
}

// These are index views of the real pilot's top-detail mesh. The bind and
// skeleton still belong to the actor. No extra pose solver or animation clock.
function sections(asset){
  const full=asset?.lod?.[0]
  if(!full?.index?.array||!full.getAttribute('skinIndex'))return {}
  const links=Array.isArray(asset.links)?asset.links:[]
  const isLegacy=links.some(([name])=>region.test(name))
  let tags
  if(isLegacy){
    tags=links.map(([name])=>{
      const part=name.match(region)
      if(!part)return ''
      const key=/^(Offset|Sash)$/.test(part[1])?'rail':
        /^Plume[0-3]$/.test(part[1])?'pod'+part[1][5]:
        /^(Set|Clasp|Slide|Extension)$/.test(part[1])?'rifle':
        /^(Elbow|Guard|Halo)$/.test(part[1])?'cuff':
        part[1]==='Upper arm'?'upper':'hand'
      return key+part[2]
    })
  }else{
    const hideList=Array.isArray(asset?.spec?.hideIn1P)?asset.spec.hideIn1P:null
    const hideSet=hideList?new Set(hideList):null
    tags=links.map((_,i)=>{
      let cur=i
      const seen=new Set()
      while(cur>=0&&cur<links.length&&!seen.has(cur)){
        seen.add(cur)
        const tag=classifyCartridgeBone(links[cur][0]||'',hideSet)
        if(tag)return tag==='hidden'?'':tag
        cur=links[cur][1]
      }
      return ''
    })
  }
  const skin=full.getAttribute('skinIndex').array
  const groups={}
  const ids=full.index.array
  for(let i=0;i<ids.length;i+=3){
    const id=tags[skin[4*ids[i]]]
    if(id)(groups[id]??=[]).push(ids[i],ids[i+1],ids[i+2])
  }
  if(!isLegacy){
    if(!groups.cuffL&&groups.handL)groups.cuffL=groups.handL.slice()
    if(!groups.cuffR&&groups.handR)groups.cuffR=groups.handR.slice()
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
  const _offsetM=new T.Matrix4(),_pX=new T.Vector3(),_pY=new T.Vector3(),_pZ=new T.Vector3(),_pM=new T.Matrix4()
  const _camQ=new T.Quaternion()
  const nodes={}
  for(const key of ['Halo.L','Halo.R']){
    const guard=nodes[key]=new T.Group()
    guard.name='First person '+key
    guard.matrixAutoUpdate=false
    scene.add(guard)
  }
  const panel=irises({nodes},(...args)=>{
    const fx=isActiveWebGPU()
      ? (()=>{
          const [parent,geo]=args
          const {WebGPU,TSL}=requireTslRuntime()
          const mat=makeAdditiveNodeMat({
            side:WebGPU.DoubleSide,
            blendDst:WebGPU.OneMinusSrcAlphaFactor,
            blendDstAlpha:WebGPU.OneMinusSrcAlphaFactor
          })
          const uniforms={
            tint:TSL.uniform(new WebGPU.Vector3(1,1,1)),
            strength:TSL.uniform(0),
            clock:TSL.uniform(0),
            seed:TSL.uniform(0)
          }
          bindUniformProxy(mat,uniforms)
          const item=new T.Mesh(geo,mat)
          item.name='Optical layer';item.frustumCulled=false;item.visible=false
          parent.add(item)
          const show=(color,intensity,time=0)=>{
            if(intensity<=.0001)return
            item.visible=true;uniforms.strength.value=intensity
            uniforms.tint.value.fromArray(color);uniforms.clock.value=time
          }
          return {item,show,uniforms}
        })()
      : layer(...args)
    fx.item.layers.set(0)
    fx.item.renderOrder=26
    fx.item.material.side=T.DoubleSide
    return fx
  })
  // Deep skeleton-level invariant: regardless of any third-person clip's Wrist-to-Elbow
  // local twist, roll the forearm cuff purely around the Elbow->Wrist axis so the red
  // MX2200 emitter (Guard +Z) ALWAYS faces strictly outward laterally (idle), smoothly
  // outward-forward (G passive side shield), or boldly forward (E active front brace).
  function alignGuardOutward(cuffMatrix,side,elbow,wrist,guard,frontBrace,passiveWeight=0){
    if(!guard||!elbow||!wrist)return
    _pivot.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(cuffMatrix)
    _forearm.setFromMatrixPosition(elbow.matrixWorld).applyMatrix4(cuffMatrix).sub(_pivot)
    if(_forearm.lengthSq()<1e-10)return
    _forearm.normalize()
    _tmpM.multiplyMatrices(cuffMatrix,guard.matrixWorld)
    _curN.set(_tmpM.elements[8],_tmpM.elements[9],_tmpM.elements[10])
    const sign=side==='R'?1:-1
    _camRot.setFromMatrix4(cam)
    if(frontBrace)_desN.set(sign*.18,-.35,-.92).applyMatrix3(_camRot)
    else if(passiveWeight>0.01){
      const pw=Math.max(0,Math.min(1,passiveWeight))
      // Keep default G passive shield strictly on the OUTER LATERAL SIDE of the forearm
      // (+-0.95 X, +0.22 Y, -0.22 Z) — NEVER rolled underneath (-Y) the cuff!
      _desN.set(
        sign*(1-(1-.95)*pw),
        .08+(.22-.08)*pw,
        -.05-(.22-.05)*pw
      ).normalize().applyMatrix3(_camRot)
    }else _desN.set(sign,.08,-.05).applyMatrix3(_camRot)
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
  function shields(pilot,gear,time,quiet,passiveMask=0,impact=0,shieldBroken=false){
    const activeL=gear.panels?.L||0,activeR=gear.panels?.R||0
    const activeStrength=Math.max(activeL,activeR,gear.shield||0)
    const impactPower=quiet?0:Math.max(0,Math.min(1.4,impact||0))
    let passiveOnAny=false,passiveMax=0
    for(const side of ['L','R']){
      const bit=side==='L'?1:2
      const active=side==='L'?activeL:activeR
      const rawPassive=shieldBroken?0:(gear.passive!=null?(gear.passive[side]||0):((passiveMask&bit)?1:0))
      const passive=Math.max(0,Math.min(1,rawPassive))
      const part=arms[side].cuff,node=nodes['Halo.'+side]
      const emitter=pilot.byName['Guard.'+side]
      const socket=pilot.byName['Halo.'+side]
      const anchor=emitter||socket
      const activeOn=active>.02&&part.visible&&!!anchor
      const passiveOn=!activeOn&&passive>.02&&part.visible&&!!anchor
      if(activeOn||passiveOn){
        if(passiveOn){
          passiveOnAny=true
          if(passive>passiveMax)passiveMax=passive
        }
        // Anchor the authentic Studio MX2200 beam shield at the canonical Halo rest offset
        // (0, -0.281, 0.236) on Guard so its core aperture aligns directly over the raised
        // faceted red forearm gem without inheriting 3P Halo world offsets.
        const deploy=activeOn?T.MathUtils.smoothstep(active,.02,.92):T.MathUtils.smoothstep(passive,.02,.92)
        node.scale.setScalar(deploy)
        _tmpM.multiplyMatrices(part.matrix,anchor.matrixWorld)
        if(emitter){
          _offsetM.makeTranslation(0,-.281,.236)
          _tmpM.multiply(_offsetM)
        }
        _tmpM.decompose(_haloPos,_haloQ,_haloS)
        // Use true world-space scale from part.matrix * anchor.matrixWorld only —
        // never mix in part.matrix.getMaxScaleOnAxis() which carries 1/rootScale (2.551x).
        // Keep Halo 100% coplanar with the real forearm Guard emitter gem for BOTH E active
        // guard AND G passive side shield (ZERO detached camera-space quaternion override!).
        const baseScale=Math.max(_haloS.x,_haloS.y,_haloS.z)
        const shieldScale=baseScale*(activeOn?1.68:1.08)*deploy
        node.matrix.compose(_haloPos,_haloQ,_haloS.setScalar(shieldScale))
        node.matrixWorldNeedsUpdate=true
      }else{
        node.scale.setScalar(0)
      }
    }
    const power=quiet?0:Math.min(1.35,Math.max(activeStrength*.36,passiveMax*.28)+impactPower)
    panel(power,quiet?0:time,activeStrength>.02||passiveOnAny)
  }
  function ensureSubset(asset){
    if(!asset)return null
    let subset=geometries.get(asset)
    if(!subset){
      subset=sections(asset)
      geometries.set(asset,subset)
    }
    return subset
  }
  const armsByAsset=new Map()
  const seedAsset=Array.isArray(assets)?(assets.find(Boolean)||null):null
  const placeholderGeo=makePlaceholderGeo(seedAsset?.lod?.[0])
  if(Array.isArray(assets)){
    for(const asset of assets)if(asset)ensureSubset(asset)
  }
  function ensureAssetArms(asset){
    if(!asset)return null
    let entry=armsByAsset.get(asset)
    if(entry)return entry
    const subset=ensureSubset(asset)||{}
    const group=new T.Group()
    group.name='First person asset rig'
    group.visible=false
    const bySide={}
    for(const side of ['L','R']){
      const partsForSide=bySide[side]={}
      for(const part of parts){
        const partGeo=subset[part+side]
        const mesh=new T.SkinnedMesh(partGeo||placeholderGeo,paints)
        mesh.userData.hasPart=Boolean(partGeo)
        mesh.bindMode=T.DetachedBindMode
        mesh.frustumCulled=mesh.matrixAutoUpdate=false
        mesh.visible=false
        mesh.name='First person '+part+' '+side
        partsForSide[part]=mesh
        if(partGeo)group.add(mesh)
      }
    }
    scene.add(group)
    entry={group,bySide,subset}
    armsByAsset.set(asset,entry)
    return entry
  }
  let activeAssetEntry=ensureAssetArms(seedAsset)
  if(activeAssetEntry)activeAssetEntry.group.visible=true
  arms.L=activeAssetEntry?.bySide.L||{}
  arms.R=activeAssetEntry?.bySide.R||{}
  const seats={}
  let current
  function bind(pilot){
    if(!pilot?.asset)return
    const nextEntry=ensureAssetArms(pilot.asset)
    if(!nextEntry)return
    if(activeAssetEntry&&activeAssetEntry!==nextEntry){
      activeAssetEntry.group.visible=false
      for(const side of ['L','R'])for(const part of parts)activeAssetEntry.bySide[side][part].visible=false
    }
    activeAssetEntry=nextEntry
    activeAssetEntry.group.visible=true
    arms.L=activeAssetEntry.bySide.L
    arms.R=activeAssetEntry.bySide.R
    const subset=activeAssetEntry.subset
    current=pilot
    const subList=Object.values(subset)
    if(subList.length&&!subList[0].getAttribute('panelPosition')){
      const attribute=localPaint(pilot.asset.lod[0],pilot.asset.links,pilot.mesh.skeleton.boneInverses)
      for(const g of subList){
        g.setAttribute('panelPosition',attribute)
        upgradeGeometryForWebGPU(g)
      }
    }
    for(const [side,meshes] of Object.entries(arms)){
      const socket=pilot.byName['Set.'+side]
      const rest=socket&&pilot.byName['ZGMF-X20A']&&pilot.asset.poses?.rest?.[pilot.bones?.indexOf(socket)]
      seats[side]=rest&&socket.parent===pilot.byName['Wrist.'+side]
        ?new T.Matrix4().compose(rest.p,rest.q,rest.s).invert():null
      for(const part of parts){
        const mesh=meshes[part]
        const partGeo=subset[part+side]
        if(partGeo){
          mesh.userData.hasPart=true
          mesh.bind(current.mesh.skeleton,identity)
          setSortBounds(mesh)
        }else{
          mesh.userData.hasPart=false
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
    const night=weather.night??0,cloud=weather.cloud??0
    const flash=weather.lightning??0
    sky.intensity=1.12-.58*night-.46*cloud+flash*1.65
    rim.intensity=.78+night*.69+flash*1.7
    envelope(paints.userData.envelope.value,weather)
    sun.intensity=2.4*(1-.83*night)*(1-.48*cloud)
    target.position.copy(view.position)
    sun.position.copy(weather?.sun??axes.set(1,2,0)).add(view.position)
    rim.position.set(-.7,.55,-.7).applyQuaternion(view.quaternion).add(view.position)
    scene.environment=world.environment
    scene.environmentIntensity=world.environmentIntensity*(.93-.37*cloud-.31*night)
    paints.userData.ammo.value=ammo
    paints.userData.panelWet.value=weather.rain??0
    paints.userData.edgeLight.value.copy(pilot.mat.userData.edgeLight.value)
  }
  function place(side,part,frame,base,frontBrace=false,alignGuard=0){
    const passiveWeight=typeof alignGuard==='number'?alignGuard:(alignGuard?1:0)
    const mesh=arms[side][part]
    if(!mesh.userData.hasPart||!mesh.geometry||!base||Math.abs(base.matrixWorld.determinant())<1e-18)return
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
    if(part==='hand'||part==='shield'){
      if(current.byName['ZGMF-X20A']&&base===current.byName['Set.'+side])grips.hold(side,frame,seat?1:base.scale.x)
      const {cuff,upper}=arms[side]
      const n=current.byName
      const elbow=n['Elbow.'+side]||n['Arm'+side],wrist=n['Wrist.'+side]||n['Hand'+side],bicep=n['Upper arm.'+side]||n['Arm'+side],guard=n['Guard.'+side]||n['Guard'+side]||n.Guard
      if(part==='hand'&&cuff.geometry){
        cuff.matrix.copy(mesh.matrix)
        if(base===n['Petal.'+side]&&elbow&&wrist&&bicep&&upper.geometry){
          const sign=side==='R'?1:-1
          const pw=frontBrace?0:Math.max(0,Math.min(1,passiveWeight))
          shoulder.set(sign*(.702+.12*pw),-.72-.12*pw,-.23-.12*pw).applyMatrix4(cam)
          connect(cuff.matrix,mesh.matrix,elbow,wrist,shoulder)
          if(frontBrace||pw>0.01)alignGuardOutward(cuff.matrix,side,elbow,wrist,guard,frontBrace,pw)
          shoulder.set(sign*.59,-.86,-.055).applyMatrix4(cam)
          connect(upper.matrix,cuff.matrix,bicep,elbow,shoulder)
          upper.matrixWorldNeedsUpdate=upper.visible=true
        }else if(base===wrist&&elbow){
          // Anchor unarmed forearms to a fixed camera-space shoulder line so third-person clip
          // wrist-to-elbow bends never twist or shift the cockpit forearm unpredictably.
          // On front brace (E), sweep into heroic frontal brace; on passive side shield (G),
          // keep a natural lateral forearm line so the red MX2200 gem + shield stay cleanly on the SIDE.
          const sign=side==='R'?1:-1
          const pw=frontBrace?0:Math.max(0,Math.min(1,passiveWeight))
          const shX=frontBrace?1.48:(.84+.14*pw)
          const shY=frontBrace?-1.90:(-.96-.10*pw)
          const shZ=frontBrace?-.82:(.12-.12*pw)
          shoulder.set(sign*shX,shY,shZ).applyMatrix4(cam)
          connect(cuff.matrix,mesh.matrix,elbow,wrist,shoulder)
          alignGuardOutward(cuff.matrix,side,elbow,wrist,guard,frontBrace,pw)
        }else if(frontBrace||passiveWeight>0.01){
          if(elbow&&wrist&&passiveWeight>0.01&&!frontBrace){
            const sign=side==='R'?1:-1
            const pw=Math.max(0,Math.min(1,passiveWeight))
            shoulder.set(sign*(.92+.10*pw),-.88-.08*pw,-.06-.10*pw).applyMatrix4(cam)
            connect(cuff.matrix,mesh.matrix,elbow,wrist,shoulder)
          }
          alignGuardOutward(cuff.matrix,side,elbow,wrist,guard,frontBrace,passiveWeight)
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
    const savedVis=[]
    const savedCull=[]
    scene.traverse(o=>{
      if(o?.geometry)upgradeGeometryForWebGPU(o.geometry)
      if(o===scene)return
      if(activeAssetEntry&&o.name==='First person asset rig'&&o!==activeAssetEntry.group)return
      if(o.isSkinnedMesh&&(!o.userData?.hasPart||!o.geometry||!o.skeleton||o.parent!==activeAssetEntry?.group))return
      if((o.isMesh||o.isPoints||o.isLine)&&(!o.geometry?.attributes?.position||o.geometry.attributes.position.count===0))return
      if(!o.visible){
        savedVis.push(o)
        o.visible=true
      }
      if((o.isMesh||o.isPoints||o.isLine)&&o.frustumCulled){
        savedCull.push(o)
        o.frustumCulled=false
      }
    })
    try{
      await renderer.compileAsync(scene,camera)
      if(renderer?.isWebGPURenderer)return
      const rect=renderer.getScissor(new T.Vector4()),enabled=renderer.getScissorTest()
      try{
        renderer.setScissor(0,0,0,0)
        renderer.setScissorTest(true)
        render(renderer,camera)
      }finally{
        renderer.setScissor(rect)
        renderer.setScissorTest(enabled)
      }
    }finally{
      for(let i=savedCull.length-1;i>=0;i--)savedCull[i].frustumCulled=true
      for(let i=savedVis.length-1;i>=0;i--)savedVis[i].visible=false
    }
  }
  return {begin,place,render,prepare,shields}
}
