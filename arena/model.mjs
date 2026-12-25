import * as T from 'three'
import {getRestBounds,installSkinnedMeshBoundsGuard,setSortBounds} from './sort-bounds.mjs'
import fan from '../fans.json' with {type:'json'}
import silhouette from '../parts/silhouette.json' with {type:'json'}
import { layer } from '../stage/effects.js'
import { irises } from '../stage/iris.js'
import {integrateExhibit} from './sortie-enamel.mjs'
import { rigPaint } from './rig-paint.mjs'
import { decodeMotion } from './articulation.mjs'
import { createArenaSlab, dequantizeInt16, viewTypedArray } from './zero-copy.mjs'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import { bindUniformProxy, createNodeMaterial, makeAdditiveNodeMat, tslLocalFn, tslLuma, tslSrgbToLin, upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import { registerCartridgeSpec } from './unit-kit-resolver.mjs'

installSkinnedMeshBoundsGuard(T.SkinnedMesh)

export async function readRig(url, signal, onProgress = null, opts = null) {
  const skipLod0 = Boolean(opts?.coarseMobile)
  const yieldFrame = Boolean(opts?.yieldFrame)
  const nextMacrotask = () => new Promise(resolve => setTimeout(resolve, 0))
  const res = await fetch(url, signal ? { signal, priority: 'high' } : { priority: 'high' })
  if (!res.ok) throw Object.assign(Error(`Model unavailable (HTTP ${res.status})`), { status: res.status })
  onProgress?.()
  let stream = res.body
  if (typeof onProgress === 'function' && stream && typeof TransformStream === 'function') {
    stream = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        if (chunk?.byteLength > 0) onProgress()
        controller.enqueue(chunk)
      }
    }))
  }
  const data = await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const n = new DataView(data).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)))
  if(head.version!==2&&head.version!==3&&head.version!==4)throw Error('Model version mismatch')
  if(head.spec&&head.spec.schemaVersion===2){
    registerCartridgeSpec(head.spec)
  }
  let offset = n+4
  const [position,normal,paint,rig,t0,t1,t2,t3,cavityView] = [Int16Array,Int8Array,Uint8Array,Uint8Array,
    Uint32Array,Uint32Array,Uint32Array,Uint32Array,Uint8Array].map((Type,i)=>{
    const start = offset
    offset+=head.counts[i]*Type.BYTES_PER_ELEMENT
    return viewTypedArray(Type,data,start,head.counts[i])
  })
  if(offset!==data.byteLength)throw Error('Incomplete model')
  const vCount = rig.length
  const useLod1As0 = skipLod0 && t1.length > 0
  const { views: [posF32, normI8, colors, finish, indices, weights, cavity, s0, s1, s2, s3] } = createArenaSlab([
    [Float32Array, position.length],
    [Int8Array, normal.length],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 4],
    [Uint8Array, vCount * 4],
    [Uint8Array, cavityView.length],
    [Uint32Array, useLod1As0 ? 0 : t0.length],
    [Uint32Array, t1.length],
    [Uint32Array, t2.length],
    [Uint32Array, t3.length]
  ])
  dequantizeInt16(position, posF32, 1 / 1024)
  normI8.set(normal)
  cavity.set(cavityView)
  if (!useLod1As0) s0.set(t0)
  s1.set(t1); s2.set(t2); s3.set(t3)
  const maxBone = Math.max(0, (Array.isArray(head.links) ? head.links.length : 1) - 1)
  for (let i = 0, c3 = 0, p6 = 0, k4 = 0; i < vCount; i++, c3 += 3, p6 += 6, k4 += 4) {
    const boneIdx = rig[i]
    indices[k4] = boneIdx <= maxBone ? boneIdx : 0
    weights[k4] = 255
    colors[c3] = paint[p6]
    colors[c3 + 1] = paint[p6 + 1]
    colors[c3 + 2] = paint[p6 + 2]
    finish[c3] = paint[p6 + 3]
    finish[c3 + 1] = paint[p6 + 4]
    finish[c3 + 2] = paint[p6 + 5]
  }
  if (yieldFrame && !signal?.aborted) await nextMacrotask()
  const attrs={
    ...rigPaint(head,position,rig,paint),
    cavity:new T.BufferAttribute(cavity,1,true),
    position:new T.BufferAttribute(posF32,3),
    normal:new T.BufferAttribute(normI8,3,true),
    color:new T.BufferAttribute(colors,3,true),
    finish:new T.BufferAttribute(finish,3,true),
    skinIndex:new T.BufferAttribute(indices,4),
    skinWeight:new T.BufferAttribute(weights,4,true)
  }
  head.hasFinish=!!head.shellPaint&&head.links.some(([name])=>name==='ZGMF-X20A')
  head.singleBoneRigid=true
  delete head.shellPaint
  const makeGeo=arr=>{
    const g=new T.BufferGeometry()
    for(const [key,attr] of Object.entries(attrs))g.setAttribute(key,attr)
    g.setIndex(new T.BufferAttribute(arr,1))
    return g
  }
  const g1=makeGeo(s1), g2=makeGeo(s2), g3=makeGeo(s3)
  const g0=useLod1As0?g1:makeGeo(s0)
  const lod=[g0,g1,g2,g3]
  if (yieldFrame && !signal?.aborted) await nextMacrotask()
  shareRigBounds(lod)
  upgradeRigAssetForWebGPU({lod})
  if (yieldFrame && !signal?.aborted) await nextMacrotask()
  const poses={}
  for(const [name,pose] of Object.entries(head.poses)){
    poses[name]=pose.map(v=>({
      p:new T.Vector3().fromArray(v),q:new T.Quaternion().fromArray(v,3).normalize(),s:new T.Vector3().fromArray(v,7)
    }))
  }
  return {...head,lod,poses,motion:decodeMotion(head.motion)}
}

/**
 * Dispose deduplicated BufferGeometries owned by a streamed rig asset so WebGPU/WebGL2
 * release vertex/index GPUBuffers immediately on LRU eviction.
 */
export function disposeRigAsset(asset){
  if(!asset||!Array.isArray(asset.lod))return 0
  const seen=new Set()
  let count=0
  for(let i=0;i<asset.lod.length;i++){
    const g=asset.lod[i]
    if(!g||seen.has(g))continue
    seen.add(g)
    g.dispose?.()
    count++
  }
  return count
}

// Preserve the per-piece metal, clear lacquer and glowing optics in one rigid
// draw. All Gundams retain 100% canon paint; enemies carry a crisp crimson rim fresnel.
function buildEnamelTSL(enemy,coated,crowdOpts=null){
  const {WebGPU,TSL}=requireTslRuntime()
  const {
    Fn,If,float,uint,add,vec3,vec4,attribute,uniform,storage,instanceIndex,
    mix,clamp,smoothstep,step,max,min,pow,dot,length,
    normalize,reflect,sqrt,exp,abs,positionGeometry,normalGeometry,normalLocal,
    positionView,normalView,modelViewMatrix,select,color:tslColor
  }=TSL
  const isCrowd=Boolean(crowdOpts&&crowdOpts.boneStorage&&(crowdOpts.metaStorage||(crowdOpts.condStorage&&crowdOpts.emissiveSlotStorage)))
  const effectiveCoated=Boolean(coated&&!isCrowd)
  const mat=createNodeMaterial('standard',{
    vertexColors:false,roughness:0.43,metalness:0.45,envMapIntensity:1.25
  })
  const edgeLightVec=new WebGPU.Vector3()
  const uEdgeLight=uniform(edgeLightVec)
  const uStateTint=uniform(new WebGPU.Vector3(1,1,1))
  const uStateEmissive=uniform(new WebGPU.Vector3(0,0,0))
  const uCloakAlpha=uniform(1)
  const uInstCondition=uniform(new WebGPU.Vector4(0,0,0,0))
  const uStatusEmissive=uniform(new WebGPU.Vector3(0,0,0))
  const edgeLight={
    get value(){return edgeLightVec},
    set value(v){if(v&&v.isVector3)edgeLightVec.copy(v)}
  }
  const paintHero={value:false}
  const uPaintHero=uniform(0)
  if(effectiveCoated){
    Object.defineProperty(paintHero,'value',{
      configurable:true,enumerable:true,
      get(){return Boolean(uPaintHero.value)},
      set(v){uPaintHero.value=v?1:0}
    })
  }
  mat.userData.edgeLight=edgeLight
  mat.userData.edgeLightNode=uEdgeLight
  mat.userData.uStateTint=uStateTint
  mat.userData.uStateEmissive=uStateEmissive
  mat.userData.uCloakAlpha=uCloakAlpha
  mat.userData.uInstCondition=uInstCondition
  mat.userData.uStatusEmissive=uStatusEmissive
  if(effectiveCoated){
    mat.userData.paintHero=paintHero
    mat.userData.paintHeroNode=uPaintHero
  }
  let condNode=uInstCondition
  let crowdEmissiveNode=null
  if(isCrowd){
    const maxInst=Math.max(1,crowdOpts.maxInstances|0)
    const maxBones=Math.max(1,crowdOpts.maxBones|0)
    const bonesBuf=storage(crowdOpts.boneStorage,'mat4',maxInst*maxBones).toReadOnly()
    let instCondVary,emSlot
    if(crowdOpts.metaStorage){
      const metaBuf=storage(crowdOpts.metaStorage,'vec4',maxInst*2).toReadOnly()
      const baseIdx=instanceIndex.mul(uint(2))
      instCondVary=metaBuf.element(baseIdx).toVarying('vCrowdCond')
      emSlot=metaBuf.element(baseIdx.add(uint(1)))
    }else{
      const condBuf=storage(crowdOpts.condStorage,'vec4',maxInst).toReadOnly()
      const emSlotBuf=storage(crowdOpts.emissiveSlotStorage,'vec4',maxInst).toReadOnly()
      instCondVary=condBuf.element(instanceIndex).toVarying('vCrowdCond')
      emSlot=emSlotBuf.element(instanceIndex)
    }
    const instEmVary=emSlot.xyz.toVarying('vCrowdEmissive')
    condNode=instCondVary
    crowdEmissiveNode=instEmVary
    mat.positionNode=Fn(()=>{
      const baseBone=uint(emSlot.w).mul(uint(maxBones))
      const si=attribute('skinIndex','uvec4')
      const sw=attribute('skinWeight','vec4')
      const skinMat=crowdOpts.singleBoneRigid
        ? bonesBuf.element(baseBone.add(si.x))
        : add(
            bonesBuf.element(baseBone.add(si.x)).mul(sw.x),
            bonesBuf.element(baseBone.add(si.y)).mul(sw.y),
            bonesBuf.element(baseBone.add(si.z)).mul(sw.z),
            bonesBuf.element(baseBone.add(si.w)).mul(sw.w)
          )
      const rawN=skinMat.mul(vec4(normalGeometry,0.0)).xyz
      const safeN=rawN.div(max(length(rawN),1e-4))
      normalLocal.assign(safeN)
      return skinMat.mul(vec4(positionGeometry,1.0)).xyz
    })()
    mat.customProgramCacheKey=()=>enemy?'crowd-crimson-tsl':'crowd-cobalt-tsl'
  }else{
    mat.customProgramCacheKey=()=>enemy?'crimson-tsl':effectiveCoated?'regalia-tsl':'cobalt-tsl'
  }

  // Evaluate view-space normal and direction unconditionally BEFORE any TSL.If
  // so WebKit WGSL keeps var<private> <= 2,048B and maxProgramsDelta === 0.
  const nViewShared=normalize(normalView)
  const vDirShared=normalize(positionView.negate())

  const vColor=attribute('color','vec3').toVarying('vEnamelCol')
  const vCoat=attribute('finish','vec3').toVarying('vEnamelCoat')
  const vVis=attribute('cavity','float').toVarying('vEnamelVis')

  const baseColor=Fn(()=>{
    const c=vColor.toVar()
    const lin=pow(max(c,vec3(0,0,0)),vec3(2.18,2.18,2.18)).mul(uStateTint)
    const scorchMask=clamp(float(1).sub(smoothstep(0.05,0.72,vVis)).mul(0.85).add(0.25),0,1)
    const scorched=mix(lin,vec3(0.06,0.055,0.05),clamp(condNode.y.mul(scorchMask),0,0.88))
    const flashed=mix(scorched,vec3(1.0,0.92,0.85),clamp(condNode.x.mul(0.65),0,0.75))
    const gray=dot(flashed,vec3(0.299,0.587,0.114))
    const condCol=mix(flashed,vec3(gray,gray,gray),clamp(condNode.w,0,1))
    const occ=float(0.27).add(smoothstep(0.05,0.97,vVis).mul(0.73))
    return condCol.mul(mix(vec3(0.92,0.96,1).mul(occ),vec3(1,1,1),0.2))
  })()

  const invAcesFilmic=Fn(([targetSrgb])=>{
    const c=clamp(targetSrgb,0,1)
    const lin=tslSrgbToLin(c)
    const u0=vec3(
      dot(vec3(0.64304,0.31119,0.04578),lin),
      dot(vec3(0.05927,0.93144,0.00929),lin),
      dot(vec3(0.00596,0.06393,0.93012),lin)
    )
    const over=max(u0.sub(0.92),vec3(0,0,0))
    const u=min(u0,vec3(0.92,0.92,0.92)).add(over.div(vec3(1,1,1).add(over.mul(4))))
    const a=max(vec3(1,1,1).sub(u.mul(0.983729)),vec3(1e-4,1e-4,1e-4))
    const b=vec3(0.0245786,0.0245786,0.0245786).sub(u.mul(0.4329510))
    const cc=vec3(-0.000090537,-0.000090537,-0.000090537).sub(u.mul(0.238081))
    const v=b.negate().add(sqrt(max(b.mul(b).sub(a.mul(cc).mul(4)),vec3(0,0,0)))).div(a.mul(2))
    const out=vec3(
      dot(vec3(1.76474,-0.67578,-0.08896),v),
      dot(vec3(-0.14703,1.16025,-0.01322),v),
      dot(vec3(-0.03634,-0.16244,1.19877),v)
    )
    return max(out.mul(0.6/1.05),vec3(0,0,0))
  }).setLayout({
    name:'enamelInvAces',
    type:'vec3',
    inputs:[{name:'targetSrgb',type:'vec3'}]
  })

  let exhibitBlendWeight=null
  let exhibitEmissiveAdd=null
  if(effectiveCoated){
    // Exact 1:1 TSL port of sortie-enamel.mjs + helmet-coat.js + wing-coat.js,
    // gated behind a true WGSL `if (isExhibit)` branch inside a function-local
    // tslLocalFn so non-hero / distant / body fragments skip all Studio helmet,
    // wing, and invAcesFilmic ALU while keeping WebKit var<private> <= 2,048B.
    const vStudioPoint=attribute('studioPoint','vec4').toVarying('vStudioPoint')
    const vStudioFinish=attribute('studioFinish','vec3').toVarying('vStudioFinish')
    const evalExhibit=tslLocalFn(TSL,([c,visIn,spIn,sfIn,n,eye,mv])=>{
      const result=vec4(0,0,0,0).toVar()
      const sFinishX=sfIn.x.mul(255)
      const isExhibit=uPaintHero.greaterThan(0.5)
        .and(spIn.w.greaterThan(0.5))
        .and(spIn.w.lessThan(1.5).or(sFinishX.greaterThan(0.5)))
      If(isExhibit,()=>{
        const isHelmet=spIn.w.lessThan(1.5)
        const isGlass=isHelmet.and(sFinishX.greaterThan(2.5))
        const facing=clamp(dot(n,eye),0,1)
        const eyePanel=spIn.xyz
        If(isGlass,()=>{
          const hotLens=float(1).sub(smoothstep(0,0.22,abs(eyePanel.x)))
          const amberCore=smoothstep(0.175,0.245,c.b)
          const visorLens=vec3(0,0,0).toVar()
          If(sFinishX.greaterThan(3.5),()=>{
            visorLens.assign(mix(vec3(0,0.48,0.67),vec3(0,1.13,1.24),hotLens).mul(float(0.9).add(facing.mul(0.1))))
          }).Else(()=>{
            visorLens.assign(invAcesFilmic(mix(vec3(0.991,0.714,0.063),vec3(0.984,0.947,0.246),amberCore).add(vec3(0,0.022,0.068).mul(amberCore).mul(smoothstep(-0.33,-0.11,eyePanel.y)))))
          })
          result.assign(vec4(visorLens,float(1)))
        }).Else(()=>{
          const ray=reflect(eye.negate(),n)
          const keyDir=normalize(vec3(0.76,1,0.57))
          const f=dot(n,keyDir)
          const light=clamp(float(0.14).add(visIn.mul(1.05)),0,1)
          const dusk=clamp(uEdgeLight.x,0,1)
          const shade=clamp(float(0.5).add(f.mul(0.5)).mul(light),0,1)
          const targetSrgb=vec3(0,0,0).toVar()
          const sel=float(0.52).toVar()
          const brass=float(0).toVar()
          If(isHelmet,()=>{
            const isGold=step(1.5,sFinishX)
            const h0=normalize(mv.mul(vec4(1,0,0,0)).xyz)
            const h1=normalize(mv.mul(vec4(0,1,0,0)).xyz)
            const h2=normalize(mv.mul(vec4(0,0,1,0)).xyz)
            const P=h0.mul(eyePanel.x).add(h1.mul(eyePanel.y)).add(h2.mul(eyePanel.z))
            const keyPower=smoothstep(-0.18,0.94,f).mul(float(0.2).add(light.mul(0.8)))
            const skyLight=smoothstep(-0.6,0.78,n.y)
            const edgeH=pow(max(float(1).sub(facing),0),2)
            const cool=pow(max(dot(n,normalize(vec3(0.88,0.26,-0.38))),0),6)
            const kick=pow(max(dot(n,normalize(vec3(-0.93,0.17,-0.25))),0),6)
            const rims=vec3(0.15,0.33,0.64).mul(cool.add(edgeH.mul(0.35))).add(vec3(0.36,0.47,0.68).mul(kick))
            const card=normalize(vec3(-0.69,0.78,0.48).sub(P.mul(0.32)))
            const shineCard=max(dot(ray,card),0)
            const soft=pow(max(shineCard,0),5)
            const hard=pow(max(shineCard,0),36)
            const bandH=ray.y.add(ray.x.mul(0.21)).add(P.y.mul(0.29)).sub(P.x.mul(0.15))
            const stripLine=exp(bandH.sub(0.45).mul(10).mul(bandH.sub(0.45).mul(10)).negate())

            const pearl=smoothstep(0.5,0.8,min(c.b,c.g)).mul(float(1).sub(isGold))
            const ruby=smoothstep(0.32,0.61,c.r.sub(c.b)).mul(float(1).sub(isGold))
            const shaded=c.mul(mix(vec3(0.34,0.38,0.58),vec3(1.05,1.06,1.08),shade)).mul(mix(vec3(1,1,1),vec3(1.12,0.52,0.5),ruby))

            const helmetStudio=vec3(0,0,0).toVar()
            If(isGold.greaterThan(0.5),()=>{
              const uG=dot(P,vec3(-0.24,0.82,0.05)).add(ray.y.mul(0.26)).add(ray.x.mul(0.16))
              const wideG=exp(uG.sub(0.77).mul(3.6).mul(uG.sub(0.77).mul(3.6)).negate())
              const lineG=exp(uG.sub(0.84).mul(28).mul(uG.sub(0.84).mul(28)).negate())
              const flagG=exp(uG.sub(0.44).mul(7).mul(uG.sub(0.44).mul(7)).negate())
              const toneG=clamp(float(0.24).add(keyPower.mul(0.22)).add(skyLight.mul(0.24)).add(ray.y.mul(0.14)).add(P.y.mul(0.11)).add(light.mul(0.08)).sub(flagG.mul(0.29)),0,1)
              let alloy=mix(vec3(0.355,0.154,0.023),vec3(1,0.801,0.153),toneG)
              alloy=mix(alloy,vec3(1,0.875,0.625),wideG.mul(0.51).add(lineG.mul(0.43)))
              alloy=alloy.add(vec3(0.14,0.11,0.10).mul(hard)).add(vec3(0.25,0.22,0.14).mul(edgeH))
              alloy=alloy.add(rims.mul(vec3(0.8,0.53,0.16))).add(vec3(0.169,0.15,0.13).mul(stripLine))
              const goldRaw=mix(shaded,alloy,0.91)
              const knee=vec3(0.88,0.764,0.51),gSpan=vec3(0.065,0.072,0.136)
              const goldHi=max(goldRaw.sub(knee),vec3(0,0,0))
              helmetStudio.assign(min(goldRaw,knee).add(gSpan.mul(vec3(1,1,1).sub(exp(goldHi.negate().div(gSpan))))))
            }).ElseIf(pearl.greaterThan(0.25),()=>{
              const lift=pow(max(dot(n,normalize(vec3(-0.32,-0.17,0.79))),0),4)
              const plane=skyLight.mul(0.18).add(keyPower.mul(0.82))
              const pTint=mix(vec3(0.222,0.275,0.438),vec3(1,0.996,0.992),plane)
              const sheenDir=normalize(vec3(0.62,0.1,0.65).sub(P.mul(0.63)))
              const sheenPower=pow(max(dot(ray,sheenDir),0),5)
              const bounceP=pow(max(dot(n,normalize(vec3(0.62,-0.67,0.25))),0),5)
              let pBase=c.mul(pTint).mul(float(0.96).add(P.y.mul(0.13))).add(vec3(0.93,0.923,1).mul(lift.mul(0.198)))
              pBase=pBase.add(soft.mul(0.113).add(hard.mul(0.082)).add(stripLine.mul(0.054)).add(sheenPower.mul(0.24)))
              pBase=pBase.add(vec3(0.056,0.118,0.217).mul(bounceP))
              let pearlCol=mix(shaded,pBase,pearl.mul(0.77)).add(rims.mul(0.88))
              const whiteCard=pow(max(dot(ray,normalize(vec3(0.42,-0.24,0.72).sub(P.mul(0.30)))),0),5)
              const railPArg=P.y.add(P.x.mul(0.18)).add(ray.y.mul(0.14)).add(0.5)
              const railP=exp(railPArg.mul(railPArg).mul(-16))
              pearlCol=pearlCol.add(vec3(0.102,0.094,0.086).mul(railP).mul(whiteCard))
              pearlCol=pearlCol.add(vec3(0.038,0.052,0.09).mul(pow(max(n.x.negate(),0),6)))
              pearlCol=pearlCol.add(vec3(0.104,0.085,0.047).mul(soft).mul(lift))
              pearlCol=pearlCol.add(vec3(0.114,0.099,0.081).mul(pow(max(dot(n,normalize(vec3(-0.92,-0.14,0.52))),0),3)))
              helmetStudio.assign(pearlCol.sub(max(pearlCol.sub(0.88),vec3(0,0,0)).mul(0.54)))
            }).Else(()=>{
              const coatLineArg=P.y.add(P.x.mul(0.44)).add(ray.y.mul(0.31)).sub(0.22)
              const coatLine=exp(coatLineArg.mul(coatLineArg).mul(-121))
              let otherCol=shaded.mul(mix(vec3(0.6,0.66,0.79),vec3(1.04,0.98,0.97),keyPower))
              otherCol=otherCol.add(rims.mul(0.37)).add(mix(vec3(1,1,1),vec3(0.98,0.53,0.43),ruby).mul(soft.mul(0.055).add(hard.mul(0.12)).add(stripLine.mul(0.12))))
              helmetStudio.assign(otherCol.add(vec3(0.205,0.053,0.036).mul(ruby).mul(float(0.62).add(coatLine.mul(0.87)).add(ray.y.mul(0.43)))))
            })

            let hs=mix(helmetStudio,min(helmetStudio.mul(vec3(1.035,1.042,1.04)).add(vec3(0.062,0.022,0)),vec3(0.975,0.875,0.66)),isGold)
            hs=hs.mul(mix(vec3(1,1,1),vec3(float(1.022).add(f.mul(0.098)),float(1.016).add(f.mul(0.084)),1.067),pearl))
            hs=hs.mul(mix(vec3(0.942,0.942,0.962),vec3(0.964,0.954,0.973),isGold))
            const underH=float(1).sub(smoothstep(0.19,0.59,max(c.r,c.g)))
            hs=hs.mul(float(1).sub(underH.mul(0.24).mul(float(1).sub(max(isGold,ruby)))))
            const rollH=max(hs.sub(0.78),vec3(0,0,0))
            hs=min(hs,vec3(0.78,0.78,0.78)).add(rollH.div(vec3(1,1,1).add(rollH.mul(float(2.65).mul(float(1).sub(max(isGold,ruby)))))))
            hs=hs.mul(float(1).sub(isGold.mul(0.18).mul(float(1).sub(smoothstep(0.21,0.78,eyePanel.y)))))
            hs=hs.mul(mix(vec3(1,1,1),vec3(0.92,0.61,0.57),ruby))
            targetSrgb.assign(hs)
            sel.assign(float(0.83).add(isGold.mul(0.12)).add(ruby.mul(0.134)))
            brass.assign(isGold)
          }).Else(()=>{
            // Exact wingFinish with all 4 finish IDs.
            const paintID=sFinishX
            const wingRough=sfIn.y
            const wingU=sfIn.z
            const incidence=smoothstep(-0.42,0.88,f)
            const wExp=float(0.50).add(incidence.mul(0.50)).mul(float(0.65).add(light.mul(0.35)))
            const gloss=pow(max(dot(n,normalize(keyDir.add(eye))),0),mix(116,12,wingRough))
            const softbox=smoothstep(0.09,0.93,dot(ray,normalize(vec3(0.12,0.85,0.46))))
            const wLight=float(0.34).add(light.mul(0.66)).mul(gloss.mul(0.74).add(softbox.mul(0.26))).mul(float(1).sub(wingRough))
            const wRim=pow(max(float(1).sub(facing),0),3)
            const wEdge=float(0.33).add(light.mul(0.67)).mul(wRim)
            const wRimLight=smoothstep(0.35,0.94,dot(n,normalize(vec3(0.87,0.51,-0.12)))).mul(float(0.27).add(light.mul(0.73)))
            const wOff=wingU.sub(float(0.817).add(ray.y.mul(0.082))).div(max(float(0.062).add(wingRough.mul(0.34)),1e-4))
            const wRoll=exp(wOff.mul(wOff).negate())
            const wSheen=float(0.18).add(light.mul(0.82)).mul(float(0.54).add(incidence.mul(0.46)))
            const wLacquer=smoothstep(-0.57,0.59,f).mul(float(0.46).add(light.mul(0.54)))
            const endFade=smoothstep(0.28,0.68,eyePanel.y).mul(float(1).sub(smoothstep(2.55,3.57,eyePanel.y)))
            const wCobalt=mix(vec3(0.060,0.150,0.566),vec3(0.122,0.332,0.951),wExp.mul(0.42).add(wLacquer.mul(0.58)))
              .add(vec3(0.134,0.310,0.189).mul(wRoll).mul(wSheen).mul(float(0.49).add(endFade.mul(0.51))))
              .add(vec3(0.018,0.043,0.072).mul(smoothstep(0.60,0.93,wingU)).mul(light))
            const wUltra=mix(vec3(0.024,0.052,0.241),vec3(0.074,0.164,0.551),wExp.mul(0.61).add(wingU.mul(0.39)))
              .add(vec3(0.042,0.112,0.247).mul(smoothstep(0.192,0.53,wingU)).mul(wExp))
            const wGlacier=mix(vec3(0.146,0.260,0.532),vec3(0.437,0.725,1),wExp.mul(0.54).add(wLacquer.mul(0.46)))
            const wReflex=mix(vec3(0.082,0.196,0.570),vec3(0.306,0.590,1),wLacquer)
            let wingCol=select(paintID.greaterThan(1.5).and(paintID.lessThan(2.5)),wUltra,select(paintID.greaterThan(2.5).and(paintID.lessThan(3.5)),wGlacier,select(paintID.greaterThan(3.5).and(paintID.lessThan(4.5)),wReflex,wCobalt)))
            wingCol=wingCol.add(vec3(0.151,0.198,0.110).mul(wLight)).add(vec3(0.052,0.126,0.191).mul(wEdge)).add(vec3(0.11,0.287,0.33).mul(wRimLight))
            targetSrgb.assign(min(vec3(0.073,0.117,0.103).add(vec3(0.97,0.727,0.716).mul(wingCol)).add(vec3(0.035,0.042,0).mul(wingCol.b)),vec3(0.59,0.79,0.953)))
          })
          const strength=sel.mul(float(1).sub(dusk.mul(0.40))).mul(float(0.6).add(light.mul(0.4)))
          const coverBase=mix(float(0.54),float(1.12),smoothstep(0.03,1.9,float(1.0)))
          const cover=mix(coverBase,float(0.96),brass.mul(float(1).sub(dusk)).mul(0.58)).mul(select(isHelmet,mix(float(0.72),float(1.09),max(brass,shade)),float(1)))
          const exhibitPaint=invAcesFilmic(targetSrgb).mul(cover)
          result.assign(vec4(exhibitPaint.mul(strength),strength))
        })
      })
      return result
    },{
      name:'enamelExhibit',
      type:'vec4',
      inputs:[
        {name:'c',type:'vec3'},
        {name:'visIn',type:'float'},
        {name:'spIn',type:'vec4'},
        {name:'sfIn',type:'vec3'},
        {name:'n',type:'vec3'},
        {name:'eye',type:'vec3'},
        {name:'mv',type:'mat4'}
      ]
    })
    const exhibitOut=evalExhibit(vColor,vVis,vStudioPoint,vStudioFinish,nViewShared,vDirShared,modelViewMatrix)
    exhibitBlendWeight=exhibitOut.w
    exhibitEmissiveAdd=exhibitOut.xyz
  }

  const occlusionNode=float(0.27).add(smoothstep(0.05,0.97,vVis).mul(0.73))
  mat.colorNode=exhibitBlendWeight?baseColor.mul(float(1).sub(exhibitBlendWeight)):baseColor
  mat.roughnessNode=clamp(vCoat.g.mul(0.88).add(condNode.y.mul(0.32)),0.18,0.92)
  mat.metalnessNode=vCoat.r.mul(0.78).mul(float(1).sub(condNode.y.mul(0.45)))
  mat.aoNode=occlusionNode
  mat.opacityNode=uCloakAlpha

  const evalEnamelRim=tslLocalFn(TSL,([c,baseCol,coat,occ,n,eye])=>{
    const ray=reflect(eye.negate(),n)
    const edge=pow(clamp(float(1).sub(dot(n,eye)),0,1),3)
    const upper=smoothstep(0.35,0.42,ray.y.add(ray.x.mul(0.18))).mul(float(1).sub(smoothstep(0.43,0.58,ray.y.add(ray.x.mul(0.18)))))
    const sheen=pow(max(0,dot(n,normalize(eye.add(vec3(0.38,0.72,0.5))))),86)
    const side=pow(max(0,dot(n,normalize(vec3(0.6,0.58,-0.51)))),4)
    const bounced=pow(max(0,n.y.negate()),2).mul(uEdgeLight.z)
    const lacquer=smoothstep(0.16,0.58,c.b).mul(float(1).sub(smoothstep(0.12,0.46,c.r)))
    const ridge=pow(max(0,dot(n,normalize(vec3(-0.52,0.72,-0.29)))),3)
    const wash=mix(vec3(0.17,0.61,1),vec3(0.95,0.42,0.18),uEdgeLight.y)
    let em=baseCol.mul(coat.b.mul(6.7).add(0.046))
    em=em.add(vec3(0.84,0.92,1).mul(upper.mul(0.077).add(sheen.mul(0.19))).mul(occ))
    em=em.add(vec3(0.69,0.85,1).mul(side.mul(0.39))
      .add(vec3(0.083,0.163,0.28).mul(edge))
      .add(uEdgeLight.x.mul(vec3(0.20,0.48,0.78).mul(ridge).mul(float(0.28).add(lacquer)).add(baseCol.mul(lacquer.mul(0.47)))))
      .add(wash.mul(bounced).mul(baseCol.mul(0.58).add(0.21)))
      .mul(occ))
    return em
  },{
    name:'enamelRim',
    type:'vec3',
    inputs:[
      {name:'c',type:'vec3'},
      {name:'baseCol',type:'vec3'},
      {name:'coat',type:'vec3'},
      {name:'occ',type:'float'},
      {name:'n',type:'vec3'},
      {name:'eye',type:'vec3'}
    ]
  })

  const enamelEmissive=Fn(()=>{
    let em=evalEnamelRim(vColor,baseColor,vCoat,occlusionNode,nViewShared,vDirShared)
    if(enemy){
      const crimsonRim=pow(max(float(1).sub(abs(dot(nViewShared,vDirShared))),0),3.2)
      em=em.add(vec3(1.15,0.14,0.16).mul(crimsonRim))
    }
    if(crowdEmissiveNode){
      em=em.add(crowdEmissiveNode)
    }else{
      em=em.add(uStateEmissive).add(uStatusEmissive.mul(float(0.35).add(condNode.z.mul(0.65))))
    }
    if(exhibitEmissiveAdd){
      em=em.add(exhibitEmissiveAdd)
      void tslColor
      void tslLuma
    }
    return em
  })()

  mat.emissiveNode=enamelEmissive
  mat.userData.baseEmissiveNode=enamelEmissive
  bindUniformProxy(mat,{
    edgeLight:uEdgeLight,
    uStateTint,
    uStateEmissive,
    uCloakAlpha,
    uInstCondition,
    uStatusEmissive,
    ...(effectiveCoated?{paintHero:uPaintHero}:{})
  })
  return mat
}

export function buildCrowdEnamelTSL(enemy,crowdOpts){
  return buildEnamelTSL(enemy,false,crowdOpts)
}

export function enamel(enemy,coated=false) {
  if(isActiveWebGPU())return buildEnamelTSL(enemy,coated)
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.43,metalness:.45,envMapIntensity:1.25})
  const edgeLight={value:new T.Vector3()}
  const uStateTint={value:new T.Vector3(1,1,1)}
  const uStateEmissive={value:new T.Vector3(0,0,0)}
  const uCloakAlpha={value:1}
  const uInstCondition={value:new T.Vector4(0,0,0,0)}
  const uStatusEmissive={value:new T.Vector3(0,0,0)}
  mat.userData.edgeLight=edgeLight
  mat.userData.uStateTint=uStateTint
  mat.userData.uStateEmissive=uStateEmissive
  mat.userData.uCloakAlpha=uCloakAlpha
  mat.userData.uInstCondition=uInstCondition
  mat.userData.uStatusEmissive=uStatusEmissive
  if(coated)mat.userData.paintHero={value:false}
  mat.customProgramCacheKey=()=>enemy?'crimson':coated?'regalia':'cobalt'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.edgeLight=edgeLight
    shader.uniforms.uStateTint=uStateTint
    shader.uniforms.uStateEmissive=uStateEmissive
    shader.uniforms.uCloakAlpha=uCloakAlpha
    shader.uniforms.uInstCondition=uInstCondition
    shader.uniforms.uStatusEmissive=uStatusEmissive
    shader.vertexShader='attribute vec3 finish; attribute float cavity; varying float vis; varying vec3 coat;\n'+shader.vertexShader.replace(
      '#include <color_vertex>', '#include <color_vertex>\ncoat=finish; vis=cavity;')
    shader.fragmentShader='uniform vec3 edgeLight, uStateTint, uStateEmissive, uStatusEmissive; uniform vec4 uInstCondition; uniform float uCloakAlpha; varying float vis; varying vec3 coat;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 c=diffuseColor.rgb;
        vec3 linCol=pow(max(vec3(0.),c),vec3(2.18))*uStateTint;
        float scorchMask=clamp((1.-smoothstep(.05,.72,vis))*.85+.25,0.,1.);
        vec3 scorchedCol=mix(linCol,vec3(.06,.055,.05),clamp(uInstCondition.y*scorchMask,0.,.88));
        vec3 flashCol=mix(scorchedCol,vec3(1.,.92,.85),clamp(uInstCondition.x*.65,0.,.75));
        float condLuma=dot(flashCol,vec3(.299,.587,.114));
        diffuseColor.rgb=mix(flashCol,vec3(condLuma),clamp(uInstCondition.w,0.,1.));
        diffuseColor.a*=uCloakAlpha;
        float occlusion=.27+.73*smoothstep(.05,.97,vis);
        diffuseColor.rgb*=mix(vec3(.92,.96,1.)*occlusion,vec3(1.),.2);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(coat.g*.88+uInstCondition.y*.32,.18,.92);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=coat.r*.78*(1.-uInstCondition.y*.45);')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=occlusion;
        reflectedLight.indirectSpecular*=.19+.81*occlusion;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (coat.b*6.7+.046) + uStateEmissive + uStatusEmissive * (.35 + uInstCondition.z * .65);
        vec3 eye=normalize(vViewPosition);
        float edge=pow(clamp(1.0-dot(normal,eye),0.,1.),3.);
        ${enemy?'float crimsonRim=pow(max(1.0-abs(dot(normal,eye)),0.0),3.2); totalEmissiveRadiance += vec3(1.15,0.14,0.16)*crimsonRim;':''}
        vec3 ray=reflect(-eye,normal);
        float upper=smoothstep(.35,.42,ray.y+.18*ray.x)*(1.-smoothstep(.43,.58,ray.y+.18*ray.x));
        float sheen=pow(max(0.,dot(normal,normalize(eye+vec3(.38,.72,.5)))),86.);
        totalEmissiveRadiance += vec3(.84,.92,1.)*(upper*.077+.19*sheen)*occlusion;
        float side=pow(max(0.,dot(normal,normalize(vec3(.6,.58,-.51)))),4.);
        float bounced=pow(max(0.,-normal.y),2.)*edgeLight.z;
        float lacquer=smoothstep(.16,.58,c.b)*(1.-smoothstep(.12,.46,c.r));
        float ridge=pow(max(0.,dot(normal,normalize(vec3(-.52,.72,-.29)))),3.);
        vec3 wash=mix(vec3(.17,.61,1.),vec3(.95,.42,.18),edgeLight.y);
        totalEmissiveRadiance += (.39*side*vec3(.69,.85,1.)+vec3(.083,.163,.28)*edge
          +edgeLight.x*(vec3(.20,.48,.78)*ridge*(.28+lacquer)+.47*lacquer*diffuseColor.rgb)
          +wash*bounced*(diffuseColor.rgb*.58+.21))*occlusion;`)
    if(coated)integrateExhibit(shader,mat.userData.paintHero)
  }
  return mat
}

// Precompute ONE shared boundingBox + boundingSphere on lod[0] position and
// assign the same objects to lod[0..3] so Frame 1 never runs computeBoundingSphere().
function shareRigBounds(lod){
  if(!Array.isArray(lod)||!lod[0])return
  const base=lod[0]
  const basePos=base.attributes?.position
  if(!base.boundingBox||!base.boundingSphere){
    const bounds=getRestBounds(basePos)
    if(bounds){
      if(!base.boundingBox&&!bounds.box.isEmpty())base.boundingBox=bounds.box
      if(!base.boundingSphere&&!bounds.sphere.isEmpty()&&Number.isFinite(bounds.sphere.radius))base.boundingSphere=bounds.sphere
    }
  }
  if(!base.boundingBox&&!base.boundingSphere)return
  for(let i=1;i<lod.length;i++){
    const g=lod[i]
    if(!g)continue
    if(basePos&&g.attributes?.position===basePos){
      if(!g.boundingBox&&base.boundingBox)g.boundingBox=base.boundingBox
      if(!g.boundingSphere&&base.boundingSphere)g.boundingSphere=base.boundingSphere
    }
  }
}

// Upgrade lod[0] ONCE into compact 4-byte hardware buffers (snorm8x4/unorm8x4/float16x4)
// and share the exact same GPU vertex buffers + upgrade signature across lod[1..3].
export function upgradeRigAssetForWebGPU(asset){
  if(!isActiveWebGPU()||!Array.isArray(asset?.lod)||!asset.lod[0])return asset
  const base=asset.lod[0]
  const basePos=base.attributes?.position
  upgradeGeometryForWebGPU(base)
  for(let i=1;i<asset.lod.length;i++){
    const g=asset.lod[i]
    if(!g)continue
    if(basePos&&g.attributes?.position===basePos&&base.userData?._wgUpgraded){
      for(const [key,attr] of Object.entries(base.attributes))g.setAttribute(key,attr)
      g.userData={...g.userData,_wgUpgraded:true,_wgUpgradedSig:base.userData._wgUpgradedSig}
    }else{
      upgradeGeometryForWebGPU(g)
    }
  }
  return asset
}

export function suit(asset,enemy=false,options=null){
  let isEnemy=Boolean(enemy)
  let allyMat=isEnemy?null:enamel(false,asset.hasFinish)
  let enemyMat=isEnemy?enamel(true,false):null
  let mat=isEnemy?enemyMat:allyMat
  shareRigBounds(asset.lod)
  upgradeRigAssetForWebGPU(asset)
  const initialLod=options?.coarseMobile&&asset.lod[1]?asset.lod[1]:asset.lod[0]
  const mesh=new T.SkinnedMesh(initialLod,mat)
  const root=new T.Group()
  const bones=[], byName={}
  const {poses,links}=asset
  for (const [i,[name,parent]] of links.entries()) {
    const bone=new T.Bone()
    bone.name=name
    byName[name]=bone
    bones.push(bone)
    const base=(poses.bind||poses.rest)[i]
    bone.position.copy(base.p)
    bone.quaternion.copy(base.q)
    bone.scale.copy(base.s)
    ;(parent<0?mesh:bones[parent]).add(bone)
  }
  mesh.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  mesh.frustumCulled=false
  setSortBounds(mesh)
  mesh.userData.reflectionGeometry=asset.lod[2]??asset.lod[1]
  // Render shadows with the compact lod[2] index buffer (13K tris vs 254K hero /
  // 63.5K close rival) using the exact same skeleton & vertex buffers.
  const shadowIndex=mesh.userData.reflectionGeometry?.index??null
  if(shadowIndex){
    if(isActiveWebGPU()){
      // On WebGPU, mutating geometry.index invalidates cached GPUBuffer bindings, whereas
      // geometry.setDrawRange() slices one persistent combined index buffer at zero bind cost.
      const shadowArr=shadowIndex.array
      for(let k=0;k<=1;k++){
        const g=asset.lod?.[k]
        const curIdx=g?.index
        if(!g||!curIdx?.array||curIdx.count<=shadowIndex.count||g.userData?.shadowDrawRange)continue
        const mainCount=curIdx.count
        const IndexCtor=curIdx.array.constructor
        const combined=new IndexCtor(mainCount+shadowIndex.count)
        combined.set(curIdx.array,0)
        combined.set(shadowArr,mainCount)
        g.setIndex(new T.BufferAttribute(combined,1))
        g.setDrawRange(0,mainCount)
        g.userData={...g.userData,mainDrawCount:mainCount,shadowDrawRange:[mainCount,shadowIndex.count]}
      }
      mesh.onBeforeShadow=()=>{
        const sr=mesh.geometry?.userData?.shadowDrawRange
        if(sr)mesh.geometry.setDrawRange(sr[0],sr[1])
      }
      mesh.onAfterShadow=()=>{
        const mc=mesh.geometry?.userData?.mainDrawCount
        if(mc!==undefined)mesh.geometry.setDrawRange(0,mc)
      }
    }else{
      let savedIndex=null
      mesh.onBeforeShadow=()=>{
        const cur=mesh.geometry?.index
        if(cur&&cur.count>shadowIndex.count){
          savedIndex=cur
          mesh.geometry.index=shadowIndex
        }
      }
      mesh.onAfterShadow=()=>{
        if(savedIndex){
          mesh.geometry.index=savedIndex
          savedIndex=null
        }
      }
    }
  }
  mesh.castShadow=true
  mesh.receiveShadow=true
  const scale=3.22/(asset.top-asset.bottom)
  mesh.scale.setScalar(scale)
  mesh.position.y=-asset.bottom*scale
  root.add(mesh)
  function pose(i,name,weight=1){
    const b=bones[i],value=(poses[name]||poses.rest)[i]
    b.position.lerp(value.p,weight)
    b.quaternion.slerp(value.q,weight)
    b.scale.lerp(value.s,weight)
  }
  const anchors=effectSockets(byName)
  const shields=[]
  const guard=byName['Halo.L'] && byName['Halo.R'] ? irises({nodes:byName},(...args)=>{
    const result=isActiveWebGPU()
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
    result.item.layers.set(0)
    result.item.renderOrder=26
    result.item.userData.noReflection=true
    result.item.material.side=T.DoubleSide
    shields.push(result.item)
    return result
  }) : null
  if(shields.length)root.userData.noReflectionChildren=shields
  // Mark non-renderable bone & socket subtrees visible=false (preserving the ancestor
  // chain of Halo.L / Halo.R Optical layer shield meshes). Three.js updateMatrixWorld()
  // and Skeleton.update() never check object.visible, whereas Renderer._projectObject()
  // exits immediately on visible===false — skipping ~176 recursive node visits per rig.
  const keepVisible=new Set([root,mesh])
  for(let i=0;i<shields.length;i++){
    let cur=shields[i]?.parent
    while(cur&&cur!==root){
      keepVisible.add(cur)
      cur=cur.parent
    }
  }
  for(let i=0;i<bones.length;i++){
    if(!keepVisible.has(bones[i]))bones[i].visible=false
  }
  const anchorList=Object.values(anchors)
  for(let i=0;i<anchorList.length;i++){
    if(anchorList[i]&&!keepVisible.has(anchorList[i]))anchorList[i].visible=false
  }
  const haloBones=[byName['Halo.L'],byName['Halo.R']].filter(Boolean)
  root.userData.manualMatrixWorld=true
  root.updateMatrixWorld(true)
  const origSkeletonUpdate=mesh.skeleton.update.bind(mesh.skeleton)
  let poseFrozen=false
  mesh.skeleton.update=()=>{
    if(poseFrozen)return
    origSkeletonUpdate()
  }
  function unfreezePose(){
    poseFrozen=false
  }
  function translateOnly(x,y,z){
    poseFrozen=true
    const prevX=root.matrixWorld.elements[12]
    const prevY=root.matrixWorld.elements[13]
    const prevZ=root.matrixWorld.elements[14]
    const dx=x-prevX,dy=y-prevY,dz=z-prevZ
    root.position.set(x,y,z)
    root.matrix.elements[12]=x
    root.matrix.elements[13]=y
    root.matrix.elements[14]=z
    root.matrixWorld.elements[12]=x
    root.matrixWorld.elements[13]=y
    root.matrixWorld.elements[14]=z
    mesh.matrixWorld.elements[12]+=dx
    mesh.matrixWorld.elements[13]+=dy
    mesh.matrixWorld.elements[14]+=dz
    const bm=mesh.skeleton?.boneMatrices
    if(bm){
      for(let bi=0,bn=bones.length*16;bi<bn;bi+=16){
        bm[bi+12]+=dx;bm[bi+13]+=dy;bm[bi+14]+=dz
      }
    }
    for(let i=0;i<haloBones.length;i++){
      const he=haloBones[i].matrixWorld.elements
      he[12]+=dx;he[13]+=dy;he[14]+=dz
    }
    for(let i=0;i<shields.length;i++){
      const se=shields[i].matrixWorld.elements
      se[12]+=dx;se[13]+=dy;se[14]+=dz
    }
  }
  function setEnemy(next){
    const want=Boolean(next)
    if(want===isEnemy)return mat
    isEnemy=want
    if(want){
      if(!enemyMat)enemyMat=enamel(true,false)
      mat=enemyMat
    }else{
      if(!allyMat)allyMat=enamel(false,asset.hasFinish)
      mat=allyMat
    }
    mesh.material=mat
    return mat
  }
  function dispose(){
    for(const shield of shields){shield.geometry.dispose();shield.material.dispose()}
    delete root.userData.noReflectionChildren
    root.removeFromParent()
    mesh.skeleton.dispose()
    allyMat?.dispose()
    enemyMat?.dispose()
  }
  return {
    root,mesh,bones,byName,anchors,shields,pose,guard,setEnemy,unfreezePose,translateOnly,dispose,
    get poseFrozen(){return poseFrozen},
    get mat(){return mat},
    get enemy(){return isEnemy},
  }
}

// The two original pilots carry exact effect markers in their own units.
// An omitted marker should fall back to the game's local launch pattern,
// never to offsets measured on the Studio body.
export function effectSockets(byName){
  const authored=!!(byName.Kite||byName.Breaker)
  const anchors={}
  for(const side of ['L','R']){
    const sign=side==='L'?1:-1
    const create=(tag,key,x=0,y=0,z=0)=>{
      if(!byName[key])return
      const anchor=new T.Object3D()
      anchor.position.set(x,y,z)
      byName[key].add(anchor)
      anchors[tag+side]=anchor
    }
    if(byName['Muzzle.'+side])create('gun','Muzzle.'+side)
    else if(byName['Slide.'+side])create('gun','Slide.'+side,0,.761,.033)
    else create('gun','Set.'+side,0,3.29,-.29)
    if(authored)create('rail','Rail.'+side)
    else create('rail','Offset.'+side,0,-1.186-silhouette.pendantExtension,silhouette.pendantFace)
    create('shield','Halo.'+side)
    create('edge','Halo.'+side,.99,.021,.02)
    if(authored&&byName['Blade.'+side]&&byName['Saber.'+side]){
      create('blade','Blade.'+side)
      create('tip','Saber.'+side)
    }else{
      create('blade','Bloom.'+side)
      create('tip','Bloom.'+side,0,3.12)
    }
    for(let i=0;i<4;i++){
      if(authored){create('plume'+i,'Port'+i+'.'+side);continue}
      const across=sign*fan.flank[i]*fan.width[i]
      const lip=across*((fan.profile.tip+fan.profile.outside)*.5-fan.offset)
      create('plume'+i,'Plume'+i+'.'+side,lip,fan.length[i]-fan.socket)
    }
    if(byName['Jet.'+side])create('jet','Jet.'+side)
    else if(sign<0)create('jet','Backpack',0,.2,-2.04)
    else create('jet','Backpack',0,-.485,-1.96)
    if(byName['Saber.'+side])create('saber','Saber.'+side)
    else create('saber','Bloom.'+side,0,3.54,0)
    if(byName['Wing.'+side])create('wing','Wing.'+side)
    else create('wing','Fan0.'+side,-sign*.458,4.957,.0047)
  }
  if(authored&&byName.Core){
    byName.Core.add(anchors.chest=new T.Object3D())
  }else if(byName['ZGMF-X20A']){
    const tip=anchors.chest=new T.Object3D()
    tip.position.set(0,-.413,1.18)
    byName['ZGMF-X20A'].add(tip)
  }else if(byName.Torso){
    const tip=anchors.chest=new T.Object3D()
    tip.position.set(0,.15,.65)
    byName.Torso.add(tip)
  }
  // Register direct Contract v1 / Trio 3D weapon muzzle sockets when present.
  const bindDirect=(tag,key)=>{
    if(!byName[key])return
    const a=new T.Object3D()
    byName[key].add(a)
    anchors[tag]=a
  }
  if(byName.RifleTip&&!anchors.gunR)bindDirect('gunR','RifleTip')
  if(byName.RifleTip)bindDirect('rifleTip','RifleTip')
  if(byName.CannonTip)bindDirect('cannonTip','CannonTip')
  if(byName.CannonTipL){bindDirect('cannonTipL','CannonTipL');if(!anchors.railL)bindDirect('railL','CannonTipL')}
  if(byName.CannonTipR){bindDirect('cannonTipR','CannonTipR');if(!anchors.railR)bindDirect('railR','CannonTipR')}
  if(byName.PalmaL)bindDirect('palmaL','PalmaL')
  if(byName.PalmaR)bindDirect('palmaR','PalmaR')
  if(byName.SwordPoint)bindDirect('swordTip','SwordPoint')
  if(byName.SwordBase)bindDirect('swordBase','SwordBase')
  if(byName.BoomTipL)bindDirect('boomTipL','BoomTipL')
  if(byName.BoomTipR)bindDirect('boomTipR','BoomTipR')
  if(byName.BoomerangTip)bindDirect('boomerangTip','BoomerangTip')
  if(byName.GrappleTip)bindDirect('grappleTip','GrappleTip')
  if(byName.SaberTipL)bindDirect('saberTipL','SaberTipL')
  if(byName.SaberTipR)bindDirect('saberTipR','SaberTipR')
  if(byName.Eye1P)bindDirect('eye1P','Eye1P')
  for(let i=0;i<10;i++){
    if(byName['Tip'+i])bindDirect('podTip'+i,'Tip'+i)
    if(byName['Tail'+i])bindDirect('podTail'+i,'Tail'+i)
    if(byName['Pod'+i])bindDirect('pod'+i,'Pod'+i)
    const side=i%2===0?'L':'R'
    const tier=i>>1
    if(byName['Tip'+i]&&!anchors['plume'+tier+side]&&tier<4)bindDirect('plume'+tier+side,'Tip'+i)
  }
  for(const s of ['A','B','C','D']){
    if(byName['Spike0'+s])bindDirect('spike0'+s,'Spike0'+s)
    if(byName['Spike1'+s])bindDirect('spike1'+s,'Spike1'+s)
  }
  return anchors
}
