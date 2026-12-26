import { createDrsController, createGpuPacer } from './gpu-pacer.mjs'
import { applyMobileSceneLod, downsampleChartPreview, recoverRegisteredTextures, registerTextureRecovery, releasedWebGpuImageStub, releaseStaticSceneCpuMemory, totalTextureVramMb, vramBreakdown } from './texture-memory.mjs'
import { autoMaxQuality, isCoarsePointer, pixelBudget, resolveQuality, stepQualityBudget } from './quality-policy.mjs'
import * as T from 'three'
import { resolveRendererOptions } from './webgl-context.mjs'
import { createArenaRenderer } from './renderer-backend.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import { createComputeFx, PARTICLE_KIND } from './compute-fx.mjs'
import { initWasmAccel, isWasmSimdActive } from './wasm-accel.mjs'
import { initSimWasm } from './sim-wasm-host.mjs'
import { createKtx2Manager, disposeSharedKtx2Manager, getSharedKtx2Manager, loadTextureWithKtx2Fallback } from './ktx2-loader.mjs'
import { retryLoad } from './boot-assets.mjs'
import { lens } from './lens.mjs'
import { atmosphere } from './atmosphere.mjs'
import { architecture } from './architecture.mjs'
import { builders } from './landmark-builders.mjs'
import { createBreachField } from './breach-field.mjs'
import { crowds } from './crowds.mjs'
import { loadOrthophoto } from './survey-format.mjs'
import { bindDynamicOrthoLayer, createDynamicOrthoSlot } from './terrain-ortho.mjs'
import { wingStream } from './terrain-stream.mjs'
import { surveyDistricts } from './survey-districts.mjs'
import { skyline } from './skyline.mjs'
import { terrain } from './terrain.mjs'
import { shores } from './shore-art.mjs'
import { deck } from './deck.mjs'
import { relayBeacon } from './relay-beacon.mjs'
import { contact } from './contact.mjs'
import { cover } from './cover.mjs'
import { rain } from './rain.mjs'
import { water } from './water.mjs'
import { boats } from './boats.mjs'
import { roads } from './roads.mjs'
import { wakes } from './wakes.mjs'
import { aimRegistered } from './aim-registered.mjs'
import { formation } from './formation.mjs'
import { armamentOptics } from './armament-optics.mjs'
import { ruins } from './ruins.mjs'
import { rubbleMoundsMesh } from './rubble-mounds.mjs'
import { demolitionEffects } from './demolition-effects.mjs'
import { effects } from './effects.mjs'
import { chase } from './chase.mjs'
import { tour } from './tour.mjs'
import { firstPerson } from './first-person.mjs'
import { cockpit } from './cockpit.mjs'
import { neon } from './neon.mjs'
import { readRig, disposeRigAsset } from './model.mjs'
import { createUnitLoader } from './unit-loader.mjs'
import { setSortBounds } from './sort-bounds.mjs'

const safeSize=()=>[Math.max(1,innerWidth||0),Math.max(1,innerHeight||0)]

/**
 * Workaround for Three.js r185 WebGPURenderer compileAsync() callDepth=0 mismatch:
 * live PostProcessing PassNode renders at nested callDepth=1 (distinct RenderContext.id
 * hashed into RenderObject.getMaterialCacheKey()). Temporarily forwards callDepth=0 ->
 * callDepth for targetRt ONLY during compileAsync's synchronous kickoff and restores
 * _renderContexts.get, MRT, and renderTarget immediately in finally before awaiting.
 */
export function compileIntoPassAsync(renderer,sceneOrObj,cam,targetScene,targetRt,{callDepth=0,mrt=null}={}){
  if(typeof renderer?.compileAsync!=='function')return Promise.resolve()
  const prevTarget=renderer.getRenderTarget?.()??null
  const hasMrt=mrt!==null&&mrt!==undefined&&typeof renderer.setMRT==='function'
  const prevMrt=hasMrt&&typeof renderer.getMRT==='function'?renderer.getMRT():undefined
  const rcMgr=renderer._renderContexts
  const origGet=(callDepth>0&&typeof rcMgr?.get==='function')?rcMgr.get:null
  try{
    renderer.setRenderTarget?.(targetRt)
    if(hasMrt)renderer.setMRT(mrt)
    if(origGet){
      rcMgr.get=(rt,activeMrt,depth=0)=>origGet.call(
        rcMgr,
        rt,
        activeMrt,
        (depth===0&&rt===targetRt)?callDepth:depth
      )
    }
    return renderer.compileAsync(sceneOrObj,cam,targetScene??undefined)
  }finally{
    if(origGet)rcMgr.get=origGet
    if(hasMrt&&prevMrt!==undefined)renderer.setMRT(prevMrt)
    renderer.setRenderTarget?.(prevTarget)
  }
}

export function createPassCompileRenderer(renderer,targetRt,{callDepth=1,mrt=null}={}){
  if(!renderer||typeof renderer.compileAsync!=='function')return renderer
  return new Proxy(renderer,{
    get(target,prop){
      if(prop==='compileAsync'){
        return (obj,cam,tScene=null)=>compileIntoPassAsync(target,obj,cam,tScene,targetRt,{callDepth,mrt})
      }
      const val=Reflect.get(target,prop,target)
      return typeof val==='function'?val.bind(target):val
    }
  })
}

/**
 * Class-level WebGPU `compileAsync` prewarm helper: Three.js `_projectObject` skips
 * `visible === false` subtrees and drops zero-count `InstancedMesh`, zero-`instanceCount`
 * `InstancedBufferGeometry`, and empty-`drawRange` meshes during compilation.
 * Walks `root` (skipping `userData.noReflection` subtrees when `skipNoReflection` is true),
 * exposes every valid renderable object with count >= 1 for compilation, hides bumped
 * visible-but-empty objects during async `await` (zero Hangar flash), and restores all
 * mutated properties cleanly in LIFO order.
 */
export function prepareHiddenSceneForCompile(root,{skipNoReflection=false}={}){
  const savedHiddenVis=[]
  const savedNoRefl=[]
  const savedCull=[]
  const savedCount=[]
  const savedInst=[]
  const savedRange=[]
  const bumpedVisible=[]

  const markVisible=obj=>{
    let cur=obj
    while(cur&&cur!==root){
      if(!cur.visible){
        savedHiddenVis.push(cur)
        cur.visible=true
      }
      cur=cur.parent
    }
  }
  const canBumpInstancedGeo=geo=>{
    const attrs=geo.attributes
    if(!attrs)return false
    for(const key in attrs){
      const a=attrs[key]
      if(a?.isInstancedBufferAttribute&&!(a.count>=1))return false
    }
    return true
  }
  const visit=(obj,ancestorHidden)=>{
    if(!obj)return
    // CPU arrays released before upload: compiling would allocate 0-byte GPUBuffers.
    if(obj.userData?.mobileDisposed)return
    if(skipNoReflection&&obj!==root&&obj.userData?.noReflection){
      if(obj.visible){
        savedNoRefl.push(obj)
        obj.visible=false
      }
      return
    }
    const wasHidden=ancestorHidden||!obj.visible
    if(obj.isMesh||obj.isPoints||obj.isLine){
      const geo=obj.geometry
      const mat=obj.material
      const hasMat=Array.isArray(mat)?mat.length>0&&mat.every(Boolean):Boolean(mat)
      const hasPos=Boolean(geo?.attributes?.position&&geo.attributes.position.count>0)
      const skinOk=!obj.isSkinnedMesh||Boolean(obj.skeleton)
      const instMeshOk=!obj.isInstancedMesh||Boolean(obj.instanceMatrix&&obj.instanceMatrix.count>=1)
      if(hasMat&&hasPos&&skinOk&&instMeshOk){
        const needInstCount=Boolean(geo.isInstancedBufferGeometry&&(geo.instanceCount===0||!Number.isFinite(geo.instanceCount)))
        const needRange=Boolean(geo.drawRange&&geo.drawRange.count===0)
        const instGeoOk=!needInstCount||canBumpInstancedGeo(geo)
        let rangeAvail=0
        let rangeMinVerts=3
        if(needRange){
          const total=geo.index?geo.index.count:geo.attributes.position.count
          rangeAvail=total-(geo.drawRange.start||0)
          rangeMinVerts=obj.isPoints?1:(obj.isLine?2:3)
        }
        const rangeOk=!needRange||rangeAvail>=rangeMinVerts
        if(instGeoOk&&rangeOk){
          let bumped=false
          if(obj.isInstancedMesh&&obj.count===0){
            savedCount.push([obj,0])
            obj.count=1
            bumped=true
          }
          if(needInstCount){
            savedInst.push([geo,geo.instanceCount])
            geo.instanceCount=1
            bumped=true
          }
          if(needRange){
            savedRange.push([geo,geo.drawRange.start||0,geo.drawRange.count])
            geo.setDrawRange(geo.drawRange.start||0,Math.min(6,rangeAvail))
            bumped=true
          }
          if(wasHidden)markVisible(obj)
          else if(bumped)bumpedVisible.push(obj)
          if(obj.frustumCulled){
            savedCull.push(obj)
            obj.frustumCulled=false
          }
        }
      }
    }
    const children=obj.children
    if(children&&children.length){
      for(let i=0;i<children.length;i++)visit(children[i],wasHidden)
    }
  }

  visit(root,false)

  let visRestored=false
  let fullRestored=false
  const restoreVisibility=()=>{
    if(visRestored)return
    visRestored=true
    for(let i=savedCull.length-1;i>=0;i--)savedCull[i].frustumCulled=true
    for(let i=savedHiddenVis.length-1;i>=0;i--)savedHiddenVis[i].visible=false
    for(let i=savedNoRefl.length-1;i>=0;i--)savedNoRefl[i].visible=true
    for(let i=bumpedVisible.length-1;i>=0;i--)bumpedVisible[i].visible=false
  }
  const restore=()=>{
    restoreVisibility()
    if(fullRestored)return
    fullRestored=true
    for(let i=savedRange.length-1;i>=0;i--){
      const [geo,start,count]=savedRange[i]
      geo.setDrawRange(start,count)
    }
    for(let i=savedInst.length-1;i>=0;i--){
      const [geo,prev]=savedInst[i]
      geo.instanceCount=prev
    }
    for(let i=savedCount.length-1;i>=0;i--){
      const [obj,prev]=savedCount[i]
      obj.count=prev
    }
    for(let i=bumpedVisible.length-1;i>=0;i--)bumpedVisible[i].visible=true
  }
  restore.restoreVisibility=restoreVisibility
  return restore
}

// Precomputed radial outward directions (zero per-frame allocations) for multi-layer GPU kill bursts.
const KILL_RADIAL_DIRS=Object.freeze([
  [1,0.22,0],[-1,0.22,0],[0,0.22,1],[0,0.22,-1],
  [0.707,0.48,0.707],[-0.707,0.48,0.707],[0.707,0.48,-0.707],[-0.707,0.48,-0.707]
])
const KILL_PLASMA_COLOR=Object.freeze([0.36,0.96,1.0])
const KILL_SPARK_COLOR=Object.freeze([1.0,0.92,0.58])
const KILL_EMBER_COLOR=Object.freeze([1.0,0.52,0.14])

export function emitKillComputeBurst(computeFx,x,y,z){
  if(!computeFx?.active)return 0
  let spawned=0
  // 1. Intense plasma core flash
  spawned+=computeFx.spawnBurst(x,y,z,0,3.5,0,42,PARTICLE_KIND.PLASMA,KILL_PLASMA_COLOR,0.44)
  // 2. High-velocity radial outward spark spray
  for(let i=0;i<KILL_RADIAL_DIRS.length;i++){
    const d=KILL_RADIAL_DIRS[i]
    spawned+=computeFx.spawnBurst(x,y,z,d[0]*22,6+d[1]*14,d[2]*22,14,PARTICLE_KIND.SPARK,KILL_SPARK_COLOR,0.24)
  }
  // 3. Expanding glowing ember plumes
  for(let i=0;i<KILL_RADIAL_DIRS.length;i+=2){
    const d=KILL_RADIAL_DIRS[i]
    spawned+=computeFx.spawnBurst(x,y,z,d[0]*11,5.5+d[1]*7,d[2]*11,18,PARTICLE_KIND.EMBER,KILL_EMBER_COLOR,0.30)
  }
  // 4. Charred metallic debris shrapnel thrown outward
  for(let i=1;i<KILL_RADIAL_DIRS.length;i+=2){
    const d=KILL_RADIAL_DIRS[i]
    spawned+=computeFx.spawnBurst(x,y,z,d[0]*15,9+d[1]*8,d[2]*15,12,PARTICLE_KIND.DEBRIS,null,0.28)
  }
  return spawned
}

function fallbackSkyTexture(){
  const tex=new T.DataTexture(new Uint8Array([
    140,190,235,255, 185,218,244,255,
    100,155,215,255,  70,125,195,255
  ]),2,2,T.RGBAFormat)
  tex.magFilter=tex.minFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}

function fallbackPavementTexture(){
  const tex=new T.DataTexture(new Uint8Array([
    102,108,114,255, 96,102,108,255,
     96,102,108,255, 102,108,114,255
  ]),2,2,T.RGBAFormat)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.magFilter=tex.minFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}

async function loadTextureWithAbort(url,signal,loader){
  const hasDomImage=typeof globalThis.Image==='function'
  if(typeof fetch!=='function'||typeof createImageBitmap!=='function'){
    if(!hasDomImage)throw new Error('Image decode unavailable in worker')
    return loader.loadAsync(url)
  }
  const res=await fetch(url,{mode:'same-origin',priority:'high',...(signal?{signal}:{})})
  if(!res.ok)throw Object.assign(new Error(`Texture unavailable (HTTP ${res.status})`),{status:res.status})
  const blob=await res.blob()
  try{
    const bitmap=await createImageBitmap(blob,{imageOrientation:'flipY',colorSpaceConversion:'none',premultiplyAlpha:'none'})
    if(bitmap&&bitmap.width>0&&bitmap.height>0&&!bitmap.closed){
      const tex=new T.Texture(bitmap)
      tex.flipY=false
      tex.needsUpdate=true
      return tex
    }
    bitmap?.close?.()
  }catch{}
  // iOS Safari WebKit can reject createImageBitmap options; retry plain createImageBitmap before DOM fallback.
  try{
    const bitmap=await createImageBitmap(blob)
    if(bitmap&&bitmap.width>0&&bitmap.height>0&&!bitmap.closed){
      const tex=new T.Texture(bitmap)
      tex.flipY=true
      tex.needsUpdate=true
      return tex
    }
    bitmap?.close?.()
  }catch{}
  if(!hasDomImage)throw new Error('createImageBitmap failed in worker')
  return loader.loadAsync(url)
}

export async function airspace(canvas,paths,progress,profiler=null,onStage=null,options=null){
  onStage?.('renderer')
  const scene=new T.Scene()
  const [initialWidth,initialHeight]=safeSize()
  const camera=new T.PerspectiveCamera(54,initialWidth/initialHeight,.14,4800)
  const coarseMobile=isCoarsePointer()
  const lowGpu=!!options?.lowGpu
  const qualityCap=Number.isFinite(options?.qualityCap)?Math.max(0,Math.min(2,Math.round(options.qualityCap))):2
  const maxDprCap=Number.isFinite(options?.maxDpr)?Math.max(.5,Math.min(2,options.maxDpr)):2
  const autoFitMeta=options?.autoFit||null
  const inApp=!!options?.inApp
  const constrainedBoot=coarseMobile||lowGpu||inApp
  const rendererOpts=resolveRendererOptions({coarseMobile,lowGpu})
  const loader=new T.TextureLoader()
  const textureLoadOpts={attempts:coarseMobile?2:3,delayMs:250,maxDelayMs:1500,jitterRatio:.2,timeoutMs:coarseMobile?8000:12000,timeoutScale:1.4,maxTimeoutMs:coarseMobile?12000:24000}
  const rigLoadOpts={attempts:coarseMobile?3:4,delayMs:300,maxDelayMs:2000,jitterRatio:.2,timeoutMs:coarseMobile?18000:25000,timeoutScale:1.4,maxTimeoutMs:coarseMobile?30000:45000,hardTimeoutMs:coarseMobile?90000:120000,tag:'rig0'}
  const optionalRigOpts={attempts:2,delayMs:250,maxDelayMs:1500,jitterRatio:.2,timeoutMs:10000,timeoutScale:1.4,maxTimeoutMs:20000,hardTimeoutMs:60000}
  const rigUrls=Array.isArray(paths.rigs)?paths.rigs:[]
  const requestedUnit=Number.isInteger(options?.unit)&&options.unit>=0?options.unit:0
  const initialUnit=rigUrls[requestedUnit]?requestedUnit:0
  const rig0Url=rigUrls[initialUnit]??rigUrls[0]??null
  // Wave-1 parallel boot: start the player's selected initial rig, sky.ktx2, pavement.ktx2, clouds,
  // and WASM SIMD fetches concurrently WITH createArenaRenderer() instead of waiting
  // for WebGPU/WebGL2 renderer initialization to finish before hitting the network.
  // Secondary unit .bin rigs remain strictly lazy on-demand via unit-loader.mjs!
  const prefetchedKtx2=new Map()
  const startKtx2Prefetch=url=>{
    if(!url||typeof fetch!=='function')return null
    const p=fetch(url,{mode:'same-origin',priority:'high'})
      .then(async res=>{
        if(!res?.ok)return null
        const buf=await res.arrayBuffer()
        return {ok:true,status:res.status,arrayBuffer:async()=>buf}
      })
      .catch(()=>null)
    prefetchedKtx2.set(url,p)
    return p
  }
  const hasKtx2Boot=Boolean(paths.ktx2&&paths.basis)
  if(hasKtx2Boot){
    startKtx2Prefetch(paths.ktx2.sky)
    startKtx2Prefetch(paths.ktx2.pavement)
  }
  const rig0Wave1=rig0Url?retryLoad((signal,touchProgress)=>readRig(rig0Url,signal,touchProgress,{coarseMobile}),rigLoadOpts):Promise.resolve(null)
  rig0Wave1.catch(()=>{})
  const skyWebpWave1=!hasKtx2Boot&&paths.sky
    ? retryLoad(signal=>loadTextureWithAbort(paths.sky,signal,loader),{...textureLoadOpts,tag:'sky'}).catch(error=>{console.warn('Sky texture fallback used',error);return fallbackSkyTexture()})
    : null
  const pavementWebpWave1=!hasKtx2Boot&&paths.pavement
    ? retryLoad(signal=>loadTextureWithAbort(paths.pavement,signal,loader),{...textureLoadOpts,tag:'pavement'}).catch(error=>{console.warn('Pavement texture fallback used',error);return fallbackPavementTexture()})
    : null
  const loadCloudVolume=paths.clouds?retryLoad(signal=>
    fetch(paths.clouds,signal?{signal}:undefined).then(r=>r.ok?r.arrayBuffer():null),
  {attempts:coarseMobile?1:2,delayMs:300,maxDelayMs:1200,jitterRatio:.2,timeoutMs:coarseMobile?6000:10000,tag:'clouds'}).catch(()=>null):Promise.resolve(null)
  if(paths.wasmSimd)initWasmAccel(paths.wasmSimd).catch(()=>{})
  const simWasmReady=paths.simCoreWasm?initSimWasm(paths.simCoreWasm).catch(()=>null):null
  const arenaBackend=await createArenaRenderer(canvas,{
    ...rendererOpts,
    coarseMobile,
    lowGpu,
    preference:options?.enginePreference,
    skipAdapterProbe:Boolean(options?.skipAdapterProbe),
    adapter:options?.adapter||null,
    adapterInfo:options?.adapterInfo||null,
    onGpuError:options?.onGpuError,
    search:typeof options?.search==='string'?options.search:(typeof location==='object'?location.search:'')
  })
  if(simWasmReady)await simWasmReady
  const {renderer,degraded,desynchronized,isWebGPU,backend,fallbackReason='',fallbackError=''}=arenaBackend
  const prefetchAwareFetch=(url,init)=>{
    const hit=prefetchedKtx2.get(url)
    if(hit){
      prefetchedKtx2.delete(url)
      return hit.then(res=>res||fetch(url,init))
    }
    return fetch(url,init)
  }
  const ktx2Manager=hasKtx2Boot
    ? (prefetchedKtx2.size>0
      ? createKtx2Manager({renderer,transcoderPath:paths.basis,workerUrl:paths.ktx2Worker||null,fetchImpl:prefetchAwareFetch})
      : getSharedKtx2Manager(renderer,paths.basis,paths.ktx2Worker||null))
    : null
  if(!ktx2Manager?.isSupported)prefetchedKtx2.clear()
  let ktx2Count=0
  profiler?.setDesynchronized?.(desynchronized)
  const constrainedGpu=degraded||lowGpu
  if(renderer.debug)renderer.debug.checkShaderErrors=false
  if(renderer.shadowMap){
    renderer.shadowMap.enabled=true
    renderer.shadowMap.type=T.PCFShadowMap
  }
  renderer.toneMapping=isWebGPU?(arenaBackend.webgpu?.ACESFilmicToneMapping??T.ACESFilmicToneMapping):T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.05
  if(renderer.info)renderer.info.autoReset=false
  const pacer=createGpuPacer(renderer,profiler)
  const maxTargetHz=Number.isFinite(options?.maxTargetHz)&&options.maxTargetHz>0?options.maxTargetHz:240
  const drs=createDrsController({coarseMobile,maxTargetHz})
  const optics=lens(renderer,{keepHdrOnDrop:true,coarseMobile})
  onStage?.('assets')
  async function imagery(spec,chartPreview=false,tag='ortho',orthoKey=null){
    if(!spec)return
    let chartImage=null
    const ktx2Url=orthoKey?paths.ktx2?.ortho?.[orthoKey]:null
    const loadOpts={
      ...(chartPreview?{onBeforeRelease:bitmap=>{chartImage=downsampleChartPreview(bitmap)}}:{}),
      ...(ktx2Url&&ktx2Manager?.isSupported?{ktx2Url,ktx2Manager,flipY:true,name:tag}:{})
    }
    const texture=await retryLoad(
      signal=>loadOrthophoto(spec.url,loader,undefined,undefined,{...loadOpts,...(signal?{signal}:{})}),
      {attempts:coarseMobile?1:2,delayMs:350,maxDelayMs:1200,jitterRatio:.2,timeoutMs:coarseMobile?8000:16000,tag}
    ).catch(()=>null)
    if(!texture)return
    if(texture.isCompressedTexture)ktx2Count++
    registerTextureRecovery(texture,async()=>{
      const fresh=await loadOrthophoto(spec.url,loader,undefined,undefined,ktx2Url&&ktx2Manager?.isSupported?{ktx2Url,ktx2Manager,flipY:true,name:tag}:undefined).catch(()=>null)
      if(!fresh)return null
      const data=fresh.source?.data??null
      if(data)fresh.source.data=isWebGPU?releasedWebGpuImageStub(data):null
      fresh.dispose()
      return data
    })
    const [west,north,width,height]=spec.rect
    return {texture,west,north,east:west+width,south:north+height,rect:spec.rect,
      get chartImage(){return chartImage}}
  }
  // Stage A: await critical core assets (sky, pavement, primary rig0) concurrently over HTTP/2
  // so cellular networks never pay a 2-wave waterfall.
  // Stage B: on mobile WebGPU, stream the 4.2 MB optional terrain orthophotos (ortho_hills + ortho_playfield)
  // asynchronously after Stage A without blocking Hangar Frame 1; desktop awaits them during boot so
  // 4K KTX2 GPU uploads never land mid-combat.
  const deferOrthos = isWebGPU && coarseMobile
  let loadedSteps=0
  const bootAssetStep = deferOrthos ? .07 : .045
  const bumpProgress=()=>{
    loadedSteps++
    progress(Math.min(.56,.28+loadedSteps*bootAssetStep))
  }
  const trackBootAsset=p=>Promise.resolve(p).finally(bumpProgress)
  const hillsPromise=imagery(paths.ortho?.hills,true,'ortho_hills','hills').catch(()=>null)
  const playfieldPromise=imagery(paths.ortho?.playfield,false,'ortho_playfield','playfield').catch(()=>null)
  const [sky,pavement,rig0,awaitedHills,awaitedPlayfield,volume]=await Promise.all([
    trackBootAsset(skyWebpWave1||retryLoad(signal=>loadTextureWithKtx2Fallback({
      ktx2Url:paths.ktx2?.sky,
      webpUrl:paths.sky,
      ktx2Manager,
      options:{flipY:false,colorSpace:T.SRGBColorSpace,name:'sky',signal},
      loadWebp:url=>loadTextureWithAbort(url,signal,loader)
    }),{...textureLoadOpts,tag:'sky'})
      .then(tex=>{if(tex?.isCompressedTexture)ktx2Count++;return tex})
      .catch(error=>{console.warn('Sky texture fallback used',error);return fallbackSkyTexture()})),
    trackBootAsset(pavementWebpWave1||retryLoad(signal=>loadTextureWithKtx2Fallback({
      ktx2Url:paths.ktx2?.pavement,
      webpUrl:paths.pavement,
      ktx2Manager,
      options:{flipY:false,colorSpace:T.SRGBColorSpace,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,name:'pavement',signal},
      loadWebp:url=>loadTextureWithAbort(url,signal,loader)
    }),{...textureLoadOpts,tag:'pavement'})
      .then(tex=>{if(tex?.isCompressedTexture)ktx2Count++;return tex})
      .catch(error=>{console.warn('Pavement texture fallback used',error);return fallbackPavementTexture()})),
    trackBootAsset(rig0Wave1),
    deferOrthos?Promise.resolve(null):trackBootAsset(hillsPromise),
    deferOrthos?Promise.resolve(null):trackBootAsset(playfieldPromise),
    trackBootAsset(loadCloudVolume)
  ])
  const optionalModels=[]
  prefetchedKtx2.clear()
  const upgradeRigModel=mdl=>{
    if(!isWebGPU)return
    const baseGeo=mdl?.lod?.[0]
    if(!baseGeo)return
    upgradeGeometryForWebGPU(baseGeo)
    for(let i=1;i<mdl.lod.length;i++){
      const g=mdl.lod[i]
      if(!g||g===baseGeo)continue
      for(const k of Object.keys(g.attributes))delete g.attributes[k]
      for(const [k,attr] of Object.entries(baseGeo.attributes))g.setAttribute(k,attr)
      g.userData._wgUpgraded=baseGeo.userData._wgUpgraded
      g.userData._wgUpgradedSig=baseGeo.userData._wgUpgradedSig
    }
  }
  if(isWebGPU){
    if(rig0?.lod?.length){
      const baseGeo=rig0.lod[0]
      if(baseGeo)upgradeRigModel(rig0)
    }
    for(const mdl of optionalModels)upgradeRigModel(mdl)
  }
  let airspaceDisposed=false
  let hills=awaitedHills
  let playfield=awaitedPlayfield
  const models=new Array(Math.max(4,rigUrls.length)).fill(null)
  models[initialUnit]=rig0
  const unitLoader=createUnitLoader({
    rigUrls,
    models,
    loadRig:(url,idx)=>retryLoad((signal,touchProgress)=>readRig(url,signal,touchProgress,{coarseMobile,yieldFrame:true}),{...optionalRigOpts,tag:`rig${idx}`}),
    onUpgrade:mdl=>upgradeRigModel(mdl),
    onEvict:(id,asset)=>{
      try{fleet?.evictAsset?.(asset,id)}catch{}
      disposeRigAsset(asset)
    },
    maxResident:autoFitMeta?.maxResidentRigs??(coarseMobile?3:8),
    softGpuMb:autoFitMeta?.rigSoftGpuMb??(coarseMobile?320:620),
    hardGpuMb:autoFitMeta?.rigHardGpuMb??(coarseMobile?350:680),
    getGpuMb:()=>vramBreakdown().unifiedGpuMb,
    pinnedIds:[initialUnit],
    onError:(idx,error)=>console.warn('Optional rig load failed',idx,error)
  })
  onStage?.('scene')
  // Let the browser paint the loader between CPU-heavy geometry batches.
  // Timers also make progress while the tab is offscreen.
  const yieldToBrowser=()=>new Promise(resolve=>setTimeout(resolve,0))
  const bootYield=options?.offscreenWorker?()=>Promise.resolve():yieldToBrowser
  progress(.58)
  scene.updateMatrix()
  scene.matrixAutoUpdate=false
  scene.matrixWorldNeedsUpdate=false
  const freezeStaticObject=root=>{
    if(!root||root.isLight||root.isCamera)return
    root.updateMatrixWorld(true)
    root.userData.staticFrozen=true
    root.traverse?.(obj=>{
      if(obj.isLight||obj.isCamera)return
      obj.matrixAutoUpdate=false
    })
  }
  const updateDynamicSceneMatrices=()=>{
    if(scene.matrixWorldNeedsUpdate){
      scene.matrixWorld.copy(scene.matrix)
      scene.matrixWorldNeedsUpdate=false
    }
    const kids=scene.children
    for(let i=0,n=kids.length;i<n;i++){
      const c=kids[i]
      if(c.visible===false||c.userData?.staticFrozen||c.userData?.manualMatrixWorld)continue
      c.updateMatrixWorld()
    }
  }
  const freezeStaticSlice=fromIdx=>{
    for(let i=fromIdx;i<scene.children.length;i++)freezeStaticObject(scene.children[i])
  }
  const skybox=atmosphere(scene,sky,renderer,volume,{coarseMobile})
  pavement.colorSpace=T.SRGBColorSpace
  const signsStartIdx=scene.children.length
  const signs=neon(scene)
  freezeStaticSlice(signsStartIdx)
  const hillsSlot=deferOrthos?createDynamicOrthoSlot():null
  const playfieldSlot=deferOrthos?createDynamicOrthoSlot():null
  const wings=(deferOrthos?Boolean(paths.ortho):Boolean(playfield||hills))
    ? wingStream(paths.ortho,undefined,pacer,{ktx2Ortho:paths.ktx2?.ortho,ktx2Manager})
    : null
  const hillsOrtho=deferOrthos
    ? {isDynamicOrtho:true,inner:hillsSlot,outer:null,wing:wings?.uniforms??null}
    : hills
  const groundOrtho=deferOrthos
    ? {isDynamicOrtho:true,inner:playfieldSlot,outer:hillsSlot,wing:wings?.uniforms??null}
    : (playfield?{...playfield,outer:hills}:hills)
  const syncAerialMap=()=>{
    const live=playfield?{...playfield,outer:hills}:hills
    if(live&&wings){
      live.wing=wings.uniforms
      if(hills)hills.wing=wings.uniforms
    }
    scene.userData.aerialMap=live
  }
  if(!deferOrthos){
    if(wings&&groundOrtho){
      groundOrtho.wing=wings.uniforms
      if(hills)hills.wing=wings.uniforms
    }
    scene.userData.aerialMap=groundOrtho
  }else{
    scene.userData.aerialMap=null
    hillsPromise.then(layer=>{
      if(!layer)return
      if(airspaceDisposed){layer.texture?.dispose?.();return}
      const apply=()=>{
        if(airspaceDisposed){layer.texture?.dispose?.();return}
        hills=layer
        bindDynamicOrthoLayer(hillsSlot,layer)
        syncAerialMap()
      }
      if(layer.texture&&pacer)pacer.enqueueTexture(layer.texture,0,0,apply)
      else apply()
    })
    playfieldPromise.then(layer=>{
      if(!layer)return
      if(airspaceDisposed){layer.texture?.dispose?.();return}
      const apply=()=>{
        if(airspaceDisposed){layer.texture?.dispose?.();return}
        playfield=layer
        bindDynamicOrthoLayer(playfieldSlot,layer)
        syncAerialMap()
      }
      if(layer.texture&&pacer)pacer.enqueueTexture(layer.texture,0,0,apply)
      else apply()
    })
  }
  await bootYield()
  const breaches=createBreachField(scene)
  const staticCityStartIdx=scene.children.length
  const city=skyline(scene),landmarks=architecture(scene,builders)
  await bootYield()
  const districts=surveyDistricts(scene,paths,(id, visible = true) => {
    city.onReady(id, visible)
    if (id === 17) streets.surveyPeak(visible)
    if (id === 17 || id === 19) relief.surveyPeak(visible, id)
    landmarks.onReady(id, visible)
  },city.uniforms,undefined,pacer,{coarseMobile,isWebGPU,renderer})
  const relief=terrain(scene,hillsOrtho,{coarseMobile})
  await bootYield()
  const quays=shores(scene,groundOrtho)
  await bootYield()
  const streets=roads(scene,pavement,{coarseMobile})
  const building=[relief,quays,signs,streets,city,landmarks,crowds(scene),districts]
  freezeStaticSlice(staticCityStartIdx)
  progress(.72)
  await bootYield()
  const staticBoatsStartIdx=scene.children.length
  const traffic=boats(scene,{coarseMobile})
  freezeStaticSlice(staticBoatsStartIdx)
  const clouds=rain(scene)
  const fleet=formation(scene,models,{coarseMobile,ensureUnit:unitLoader.ensureUnit,getUnitAsset:unitLoader.getUnitAsset,onActiveUnits:unitLoader.setActiveUnits})
  const registerAim=aimRegistered(fleet)
  const motion=new T.Vector3()
  const emission=armamentOptics(scene,fleet.pilot)
  const computeFx=createComputeFx(scene,{renderer,coarseMobile,quality:2})
  const hands=firstPerson(scene,models,fleet)
  const fx=effects(scene,hands.anchor,emission)
  const demolition=demolitionEffects(scene,districts.released),damage=ruins(scene,city.uniforms)
  const rubble=rubbleMoundsMesh(scene,city.uniforms)
  const track=tour(scene)
  const mirrorThrottle=options?.mirrorThrottle??null
  const staticDeckStartIdx=scene.children.length
  const hull=deck(scene,renderer,pavement,undefined,pacer,{coarseMobile,mirrorThrottle})
  const cargo=cover(scene)
  freezeStaticSlice(staticDeckStartIdx)
  const ocean=water(scene,renderer,pacer,{coarseMobile,mirrorThrottle}),spray=wakes(scene)
  const all=[...building,damage,rubble,traffic,clouds,cargo,contact(scene),relayBeacon(scene)]
  const flight=chase(camera),pod=cockpit(scene)
  let cockpitConsole=false
  const qualityTargets=[...all,skybox,hull,ocean,spray,fleet,pod,demolition]
  let q=2,mode='auto',clock=0,inMenu=true
  const budgetState={mode,q,slow:0}
  let width=0,height=0,pixel=0,basePixel=0,cachedW=initialWidth,cachedH=initialHeight,cachedDpr=devicePixelRatio||1,staticBuffersReleased=false
  function applyBufferSize(forceOptics=false){
    const w=cachedW,h=cachedH
    const {limit,ratio:maxRatio}=pixelBudget(q,coarseMobile)
    const baseScale=Math.min(cachedDpr,maxDprCap,maxRatio,Math.sqrt(limit/(w*h)))
    const ratio=Math.max(baseScale,1/w,1/h)
    const drsRatio=mode==='auto'?drs.applyBudget(baseScale):baseScale
    const renderScale=Math.max(.75,Math.min(1,drsRatio/Math.max(.001,baseScale)))
    // Reallocate drawing buffer & lens HDR RTs only on viewport/base-quality changes.
    // DRS adjustments scale the viewport inside pre-allocated RTs (0 mid-combat stalls).
    if(width!==w||height!==h||Math.abs(basePixel-ratio)>=0.015){
      width=w
      height=h
      basePixel=ratio
      pixel=Math.max(drsRatio,1/w,1/h)
      renderer.setDrawingBufferSize(width,height,ratio)
      optics.resize(q)
      optics.setRenderScale?.(renderScale)
      return
    }
    pixel=Math.max(drsRatio,1/w,1/h)
    if(forceOptics)optics.resize(q)
    optics.setRenderScale?.(renderScale)
  }
  function resize(){
    if(mode==='auto'){
      const cap=Math.min(autoMaxQuality({degraded:constrainedGpu}),qualityCap)
      if(q>cap){set(cap);return}
    }
    const [w,h]=safeSize()
    cachedW=w
    cachedH=h
    cachedDpr=devicePixelRatio||1
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    applyBufferSize(true)
  }
  function set(q2){
    q=q2
    budgetState.q=q
    drs.reset()
    emission.setQuality?.(q,coarseMobile)
    computeFx.setQuality?.(q,coarseMobile)
    for(let i=0;i<qualityTargets.length;++i)qualityTargets[i].setQuality?.(q)
    if(coarseMobile)applyMobileSceneLod(scene,coarseMobile,q)
    resize()
  }
  function quality(k){
    mode=k
    budgetState.mode=k
    budgetState.slow=0
    drs.setEnabled(k==='auto')
    const target=resolveQuality(k,{degraded:constrainedGpu})
    set(k==='auto'?Math.min(target,qualityCap):target)
  }
  function budget(dt,rawMs=dt*1000){
    const hidden=!!globalThis.document?.hidden
    const budgetDt=Number.isFinite(rawMs)?(rawMs>0?rawMs/1000:0):dt
    const nextQ=stepQualityBudget(budgetState,budgetDt,hidden)
    if(nextQ!==q){set(nextQ);return}
    if(mode==='auto'&&drs.sample(rawMs,hidden))applyBufferSize(false)
  }
  const angles={yaw:0,zoom:1}
  function display(p,t){
    const mobile=camera.aspect<.94||(width<716&&height>=495)
    const cx=6,cz=53.5,cy=.48
    p.x=cx;p.y=cy;p.z=cz
    p.yaw=1.004+angles.yaw+.122*Math.sin(t*.24)
    p.vx=p.vy=p.vz=p.pitch=p.invuln=p.guard=p.passiveShield=0
    camera.fov=mobile?41:32
    camera.updateProjectionMatrix()
    // Frame the entire wing sweep across tablets and very narrow displays.
    const d=(mobile?Math.max(12.8,6.95/camera.aspect):Math.max(9.91,16.9/camera.aspect))*angles.zoom
    const a=-2.683+.038*Math.sin(t*.09)
    camera.position.set(cx-Math.sin(a)*d,cy+1.04+.21*Math.sin(t*.29),cz+Math.cos(a)*d)
    camera.lookAt(cx,cy+1.26,cz)
    camera.setViewOffset(width,height,mobile?width*.077:-width*.11,mobile?height*.184:height*.055,width,height)
    camera.updateMatrixWorld()
  }
  function draw(state,me,events,input,dt,menu,settings,view,passiveShield,rawFrameMs,cameraOverride){
    const sampleMs=rawFrameMs===undefined?dt*1000:rawFrameMs
    const pose=view?.state??state,actor=view?.me??me,cues=view?.events??events
    const passiveMask=menu?0:(passiveShield!==undefined?passiveShield:(actor?.passiveShield??0))
    if(actor){
      if(menu){
        actor.passiveShield=0
        const slot=pose?.players?.[actor.id]
        if(slot&&slot!==actor)slot.passiveShield=0
      }else if(passiveShield!==undefined){
        actor.passiveShield=passiveMask
        const slot=pose?.players?.[actor.id]
        if(slot&&slot!==actor)slot.passiveShield=passiveMask
      }
    }
    renderer.info.reset()
    pacer.beginFrame(sampleMs)
    clock+=dt
    let hide=false
    const isFreeCam=Boolean(!menu&&cameraOverride?.freeCam)
    if(menu)display(me,clock)
    else if(isFreeCam){
      if(camera.view?.enabled)camera.clearViewOffset()
      const cp=cameraOverride.position
      const yaw=cameraOverride.yaw||0,pitch=cameraOverride.pitch||0
      camera.fov=cameraOverride.fov||54
      camera.updateProjectionMatrix()
      camera.position.set(cp.x,cp.y,cp.z)
      camera.lookAt(
        cp.x+Math.sin(yaw)*Math.cos(pitch)*10,
        cp.y+Math.sin(pitch)*10,
        cp.z-Math.cos(yaw)*Math.cos(pitch)*10
      )
      camera.updateMatrixWorld()
      budget(dt,sampleMs)
    }else {
      if(camera.view?.enabled)camera.clearViewOffset()
      hide=flight.update(actor,input,dt,cues,clock,state,settings.reduced)
      budget(dt,sampleMs)
    }
    const weather=skybox.update(menu?clock:state.time,dt,camera,settings.weather,me,menu,settings.reduced)
    const shadowBusy=Boolean(renderer.shadowMap?.needsUpdate)
    scene.userData.shadowBusyFrame=shadowBusy
    scene.userData.pacerBusyFrame=false
    if(shadowBusy){
      pacer.markShadowUpdate?.()
      if(isWebGPU)renderer.shadowMap.needsUpdate=false
    }
    wings?.update(camera.position.x,dt,!menu&&state.flight&&q>0)
    breaches.update(state,events)
    for(let i=0;i<all.length;++i)all[i].update?.(clock,dt,camera,weather,state,me)
    const scopedView=!menu&&!isFreeCam&&flight.scope.open>.35&&actor.hp>0
    const inside=!menu&&!isFreeCam&&flight.cockpit&&actor.hp>0&&!scopedView&&!flight.showcasing
    inActiveClash=!menu&&!!state?.clash&&!inside
    fleet.update(pose,cues,actor,dt,clock,camera,menu,hide||scopedView,weather,settings.reduced)
    const contacts=menu?null:registerAim(actor,pose,cues,dt,settings.reduced)
    hands.update(inside,actor,cues,dt,clock,camera,weather,settings.reduced,contacts,passiveMask,state)
    fx.update(pose,menu?[]:(view?.fx??events),actor,dt,clock,camera,inside||scopedView,weather,settings.reduced)
    if(menu){
      if(!inMenu){
        fx.clear();demolition.clear();flight.resetCollapse();inMenu=true
        if(!linked&&!linking&&isWebGPU)prepareFlightAsync().catch(()=>{})
      }
    }else{
      if(inMenu){demolition.clear();flight.resetCollapse();inMenu=false}
      demolition.update(state,events,me,dt,clock,camera,inside,weather,settings.reduced)
      if(demolition.impulses.length)flight.ingestCollapse(demolition.impulses,camera.position,settings.reduced)
      if(computeFx.active&&cues&&cues.length){
        let remoteComputeBursts=0
        for(let i=0;i<cues.length;++i){
          const ev=cues[i]
          if(!ev)continue
          const isLocalEv=ev.id===actor.id||ev.target===actor.id
          if(ev.type==='kill'){
            const tgt=Number.isInteger(ev.target)?pose?.players?.[ev.target]:null
            const kx=Number.isFinite(ev.x)?ev.x:(tgt?.x??actor.x)
            const ky=Number.isFinite(ev.y)?ev.y:(tgt?(tgt.y+1.6):(actor.y+1.4))
            const kz=Number.isFinite(ev.z)?ev.z:(tgt?.z??actor.z)
            emitKillComputeBurst(computeFx,kx,ky,kz)
          }else if(ev.type==='hit'){
            if(!isLocalEv&&remoteComputeBursts>=8)continue
            if(!isLocalEv)remoteComputeBursts++
            const hx=ev.x??actor.x,hy=ev.y??actor.y+1.2,hz=ev.z??actor.z
            computeFx.spawnBurst(hx,hy,hz,0,4,0,22,PARTICLE_KIND.EMBER)
            computeFx.spawnBurst(hx,hy,hz,0,6.5,0,14,PARTICLE_KIND.SPARK)
          }else if(ev.type==='burst'){
            const src=ev.id===actor.id?actor:pose?.players?.[ev.id]
            if(src&&!src.vacant&&(isLocalEv||remoteComputeBursts++<8)){
              computeFx.spawnBurst(src.x,src.y+1.6,src.z,src.vx??0,src.vy??0,src.vz??0,64,PARTICLE_KIND.PLASMA)
            }
          }else if(ev.type==='dash'){
            const src=ev.id===actor.id?actor:pose?.players?.[ev.id]
            if(src&&!src.vacant&&(isLocalEv||remoteComputeBursts++<8)){
              computeFx.spawnBurst(src.x,src.y+0.8,src.z,-(src.vx??0)*0.3,1,-(src.vz??0)*0.3,18,PARTICLE_KIND.SPARK)
            }
          }
        }
      }
      if(computeFx.active&&demolition.impulses.length){
        const imp=demolition.impulses[0]
        if(imp&&Number.isFinite(imp.x))computeFx.spawnBurst(imp.x,imp.y??2,imp.z,0,6,0,72,PARTICLE_KIND.DEBRIS)
      }
    }
    if(computeFx.active)computeFx.update(renderer,dt)
    const before=track.index
    track.update(clock,dt,camera,weather,state,me)
    pod.update(inside&&cockpitConsole,clock,dt,camera,weather,actor,cues,settings.reduced,models[me.unit??me.role]?(me.unit??me.role):initialUnit,state,track.active)
    if(track.active&&track.index>before)events.push({type:'gate',index:track.index,finish:track.finish})
    spray.update(clock,dt,camera,weather,state,me,events)
    ocean.impacts?.(events)
    if(demolition.splashes.length)ocean.impacts?.(demolition.splashes)
    if(hk3dStreamer||livingCity||(!menu&&(state?.flight||state?.shared||state?.arenaId==='kaitak'))){
      const showHk3d=!menu&&Boolean(state?.flight||state?.shared||state?.arenaId==='kaitak')
      if(showHk3d){
        ensureWorldV2()
        if(hk3dReady){
          hk3dStreamer?.update(camera.position.x,camera.position.y,camera.position.z,weather,clock,{
            screenHeight:height||900,
            fovDeg:camera.fov||54,
            fogColor:scene.fog?.color||null
          })
          syncOuterProceduralMask(true)
          livingCity?.update(camera.position.x,camera.position.z,dt,weather,clock)
          if(demolition.impulses.length&&livingCity){
            const imp=demolition.impulses[0]
            if(imp&&Number.isFinite(imp.x))livingCity.triggerHazard(imp.x,imp.z,55)
          }
        }
      }else{
        syncOuterProceduralMask(false)
        hk3dStreamer?.hide()
        livingCity?.hide()
      }
    }
    profiler?.markPhase(1)
    updateDynamicSceneMatrices()
    const prevSceneAutoMatrix=scene.matrixWorldAutoUpdate
    scene.matrixWorldAutoUpdate=false
    try {
      ocean.update(clock,dt,camera,weather,state,me,spray.jet)
      hull.update(clock,dt,camera,weather,state,me)
      scene.userData.pacerBusyFrame=Boolean(pacer.pumpUploads(menu))
      profiler?.markPhase(2)
      const focus=menu?Math.hypot(camera.position.x-me.x,camera.position.z-me.z):0
      if(settings.reduced||menu||inside||scopedView||flight.showcasing||isFreeCam||me.hp<=0)motion.set(0,0,0)
      else{
        const speed=Math.hypot(me.vx,me.vy,me.vz)
        const force=me.dashing?T.MathUtils.smoothstep(speed,14,55)*.67:0
        motion.z=T.MathUtils.damp(motion.z,force,14,dt)
        motion.x=motion.z*(me.vx*Math.cos(me.yaw)+me.vz*Math.sin(me.yaw))*.008
        motion.y=motion.z*me.vy*.008
      }
      city.clip(camera)
      if(options?.onBeforeOptics){
        options.onBeforeOptics(camera,weather,clock)
        updateDynamicSceneMatrices()
      }
      try {
        optics.render(scene,camera,focus,weather,inside?hands.render:null,motion,mode==='2')
      } finally {
        city.restore()
      }
    } finally {
      scene.matrixWorldAutoUpdate=prevSceneAutoMatrix
    }
    if(inside&&cockpitConsole)pod.render(renderer,optics.colorMap)
    profiler?.markPhase(3)
    return weather
  }
  function reset(){
    wings?.reset()
    fleet.reset()
    fx.clear()
    inMenu=false
    demolition.clear()
    damage.clear()
    rubble.clear()
    spray.clear()
    ocean.clear?.()
    track.stop()
    motion.set(0,0,0)
    flight.reset()
  }
  progress(.87)
  onStage?.('shaders')
  await bootYield()
  quality('auto')
  if(isWebGPU)optics.prepare?.(scene,camera)
  const isLost=()=>isWebGPU?false:!!renderer.getContext?.()?.isContextLost?.()
  if(isLost())throw Object.assign(new Error('WebGL context lost during boot'),{code:'CONTEXT_LOST'})
  // Compile into the same HDR target as a sortie. Otherwise Three caches
  // display-space programs and repeats the work on the first low pass.
  const old=renderer.getRenderTarget()
  renderer.setRenderTarget(optics.frameBuffer??null)
  const enableShadowCasterLayer=obj=>{
    if(!isWebGPU||!obj)return
    let cur=obj
    while(cur&&cur!==scene){
      cur.layers?.enable?.(1)
      cur=cur.parent
    }
  }
  const upgradeSceneGeometries=()=>{
    if(!isWebGPU)return
    scene.traverse(obj=>{
      if(obj?.geometry)upgradeGeometryForWebGPU(obj.geometry)
      if(obj?.castShadow)enableShadowCasterLayer(obj)
    })
  }
  const seated=fleet.prepare()
  upgradeSceneGeometries()
  // Ensure ruins/damage buffer exists before the compile pass so destruction never stalls.
  damage.prepare()
  const WARM_VFX_NAMES=new Set([
    'Vanguard fields','Backpack nozzles','Combat trails','Combat embers','Combat fragments','Rose afterglow',
    'Entrained foam','Thruster spray','Pilot contact shade',
    'Fractured edges','Exposed structure','Rubble mounds','Masonry dust','Released survey facade',
    'Distant pilots','Colour ribbon','Corona','Light filaments','Chalk','Bloom','Vapour',
    'Engraved light','Air light','Luminous spine','Stardust','Fragments','Optical layer','WebGPU Compute FX'
  ])
  function pushWarmVfx(){
    const savedVis=[]
    const savedCount=[]
    const savedInst=[]
    const savedRange=[]
    const markVisible=obj=>{
      let cur=obj
      while(cur&&cur!==scene){
        if(!cur.visible){
          savedVis.push(cur)
          cur.visible=true
        }
        cur=cur.parent
      }
    }
    scene.traverse(obj=>{
      if(!obj.isMesh&&!obj.isPoints&&!obj.isLine)return
      const geo=obj.geometry
      if(!geo?.attributes?.position||geo.attributes.position.count===0)return
      const isWarm=WARM_VFX_NAMES.has(obj.name)||obj.name?.startsWith('Falling ')||obj.name?.startsWith('Street detail · ')||obj.name?.startsWith('Harbour • ')||obj.name?.startsWith('Walkers · ')||obj.isSkinnedMesh||obj.parent?.name==='Pilot light'||obj.parent?.name==='Remote wing light'||obj.parent?.name==='Remote pilot light'||obj.parent?.name==='Full burst wing light'
      if(!isWarm)return
      markVisible(obj)
      if(obj.isInstancedMesh&&obj.count===0){
        savedCount.push(obj)
        obj.count=1
      }
      if(geo.isInstancedBufferGeometry&&(geo.instanceCount===0||!Number.isFinite(geo.instanceCount))){
        savedInst.push([geo,geo.instanceCount])
        geo.instanceCount=1
      }
      if(geo.drawRange&&geo.drawRange.count===0){
        const maxCount=geo.index?geo.index.count:geo.attributes.position.count
        if(maxCount>=3){
          savedRange.push([geo,geo.drawRange.start,geo.drawRange.count])
          geo.setDrawRange(geo.drawRange.start,Math.min(6,maxCount))
        }
      }
    })
    let visRestored=false
    let countsRestored=false
    const restoreVisibility=()=>{
      if(visRestored)return
      visRestored=true
      for(let i=savedVis.length-1;i>=0;i--)savedVis[i].visible=false
    }
    const restore=()=>{
      if(!countsRestored){
        countsRestored=true
        for(let i=savedRange.length-1;i>=0;i--){
          const [geo,start,count]=savedRange[i]
          geo.setDrawRange(start,count)
        }
        for(let i=savedInst.length-1;i>=0;i--){const [g,c]=savedInst[i];g.instanceCount=Number.isFinite(c)?c:0}
        for(let i=savedCount.length-1;i>=0;i--)savedCount[i].count=0
      }
      restoreVisibility()
    }
    restore.restoreVisibility=restoreVisibility
    return restore
  }
  const ensureTargetGpu=(rt)=>{
    if(rt&&renderer?._initialized!==false&&typeof renderer?.initRenderTarget==='function'){
      try{renderer.initRenderTarget(rt)}catch{}
    }
  }
  const macroYield=()=>typeof globalThis.scheduler?.yield==='function'
    ? globalThis.scheduler.yield()
    : new Promise(resolve=>setTimeout(resolve,0))
  let webgpuCombatWarmed=!isWebGPU
  let webgpuMirrorWarmed=!isWebGPU||coarseMobile||lowGpu||qualityCap<=1
  const compilePass=(sceneOrObj,cam,targetScene,targetRt,callDepth=0)=>{
    const mrt=(targetRt&&targetRt===optics.frameBuffer)?(optics.mrt??null):null
    return compileIntoPassAsync(renderer,sceneOrObj,cam,targetScene,targetRt,{callDepth,mrt})
  }
  const passCompilerFor=(targetRt,callDepth=isWebGPU?1:0)=>{
    if(!isWebGPU)return renderer
    const mrt=(targetRt&&targetRt===optics.frameBuffer)?(optics.mrt??null):null
    return createPassCompileRenderer(renderer,targetRt,{callDepth,mrt})
  }
  async function warmWebGpuCombatPassAsync(){
    if(webgpuCombatWarmed||!isWebGPU)return
    const prevTarget=renderer.getRenderTarget?.()??null
    const extraWarmMeshes=[]
    const restoreWarmVfx=pushWarmVfx()
    const restoreCrowdWarm=fleet.prewarmCrowdMeshes?.()
    let restoreHidden=null
    try{
      // Upload models[0..3].lod[0..3] index buffers (s1/s2/s3) during Hangar warmup instead
      // of triggering writeBuffer + geometry setup on Clash Frame 1 or online rival spawn.
      if(seated?.mesh&&models[initialUnit]?.lod){
        for(const lvl of [0,1,2,3]){
          const g=models[initialUnit].lod[lvl]
          if(!g||g===seated.mesh.geometry)continue
          const m=new T.SkinnedMesh(g,seated.mesh.material)
          m.bind(seated.mesh.skeleton,seated.mesh.bindMatrix)
          setSortBounds(m,seated.mesh.boundingSphere)
          m.frustumCulled=false
          scene.add(m)
          extraWarmMeshes.push(m)
        }
      }
      if(!coarseMobile&&Array.isArray(fleet.rigs)){
        for(let mi=1;mi<models.length;mi++){
          const mdl=models[mi]
          if(!mdl?.lod)continue
          const sampleRig=fleet.rigs.find(r=>r&&r.asset===mdl&&r!==seated)
          if(!sampleRig?.mesh)continue
          for(const lvl of [0,1,2,3]){
            const g=mdl.lod[lvl]
            if(!g||g===sampleRig.mesh.geometry)continue
            const m=new T.SkinnedMesh(g,sampleRig.mesh.material)
            m.bind(sampleRig.mesh.skeleton,sampleRig.mesh.bindMatrix)
            setSortBounds(m,sampleRig.mesh.boundingSphere)
            m.frustumCulled=false
            scene.add(m)
            extraWarmMeshes.push(m)
          }
        }
      }
      const distSample=districts.getPreparedSample?.(renderer)??null
      if(distSample&&!distSample.parent){
        distSample.visible=true
        scene.add(distSample)
        extraWarmMeshes.push(distSample)
      }
      for(let i=0;i<extraWarmMeshes.length;i++){
        if(extraWarmMeshes[i]?.castShadow)enableShadowCasterLayer(extraWarmMeshes[i])
      }
      upgradeSceneGeometries()
      restoreHidden=prepareHiddenSceneForCompile(scene,{skipNoReflection:false})
      if(typeof renderer.compileAsync==='function'){
        // Single-pass async WGSL/Metal pipeline prewarm into live PostProcessing PassNode's
        // nested callDepth=1 RenderContext (ctxId match -> 0 mid-combat cache misses).
        // Restore visibility & renderTarget immediately after synchronous projection (0 Hangar flash).
        const fb=optics.frameBuffer??null
        ensureTargetGpu(fb)
        const compilePromise=compilePass(scene,camera,null,fb,1)
        if(distSample)distSample.removeFromParent()
        restoreHidden.restoreVisibility()
        for(let i=extraWarmMeshes.length-1;i>=0;i--)extraWarmMeshes[i].visible=false
        restoreCrowdWarm?.()
        restoreWarmVfx.restoreVisibility()
        await compilePromise
        if(distSample)districtsWarmed=true
      }else{
        const prevAutoClear=renderer.autoClear
        const prevScissorTest=renderer.getScissorTest?.()??false
        const prevScissor=prevScissorTest&&renderer.getScissor?renderer.getScissor(new T.Vector4()):null
        const prevShadowNeedsUpdate=renderer.shadowMap?renderer.shadowMap.needsUpdate:false
        try{
          renderer.autoClear=false
          renderer.setScissor?.(0,0,1,1)
          renderer.setScissorTest?.(true)
          renderer.setRenderTarget?.(optics.frameBuffer??null)
          if(renderer.shadowMap)renderer.shadowMap.needsUpdate=true
          renderer.render(scene,camera)
        }finally{
          if(renderer.shadowMap)renderer.shadowMap.needsUpdate=prevShadowNeedsUpdate
          renderer.setScissorTest?.(prevScissorTest)
          if(prevScissor)renderer.setScissor?.(prevScissor)
          renderer.autoClear=prevAutoClear
          renderer.info?.reset?.()
        }
      }
      if(computeFx.active)computeFx.update(renderer,0)
      webgpuCombatWarmed=true
    }finally{
      for(let i=extraWarmMeshes.length-1;i>=0;i--)extraWarmMeshes[i].removeFromParent()
      restoreCrowdWarm?.()
      restoreHidden?.()
      restoreWarmVfx()
      renderer.setRenderTarget?.(prevTarget)
      upgradeSceneGeometries()
    }
  }
  async function warmWebGpuMirrorPassAsync(){
    if(webgpuMirrorWarmed||!isWebGPU||coarseMobile||lowGpu||qualityCap<=1)return
    const warmTargets=[]
    const oceanMirrorQ=ocean.mirrorQuality?.(q)??q
    ocean.reflection?.warmSize?.(oceanMirrorQ)
    hull.mirror?.warmSize?.(q>=2?1:0)
    if(oceanMirrorQ>0&&ocean.reflection?.target)warmTargets.push(ocean.reflection.target)
    if(q>=2&&hull.mirror?.target)warmTargets.push(hull.mirror.target)
    for(let i=0;i<warmTargets.length;i++){
      if(warmTargets[i]&&renderer.initRenderTarget){
        try{renderer.initRenderTarget(warmTargets[i])}catch{}
      }
    }
    if(!warmTargets[0]){
      webgpuMirrorWarmed=true
      return
    }
    const prevTarget=renderer.getRenderTarget?.()??null
    const pausedShadows=[]
    const extraWarmMeshes=[]
    const restoreWarmVfx=pushWarmVfx()
    let restoreHidden=null
    try{
      // Include models[0..3].lod[0..3] + combat/WOL VFX + all reflective hidden/zero-count
      // scene objects (e.g. Harbour scud) in ocean mirror precompilation while skipping noReflection subtrees.
      if(seated?.mesh&&models[initialUnit]?.lod){
        for(const lvl of [0,1,2,3]){
          const g=models[initialUnit].lod[lvl]
          if(!g||g===seated.mesh.geometry)continue
          const m=new T.SkinnedMesh(g,seated.mesh.material)
          m.bind(seated.mesh.skeleton,seated.mesh.bindMatrix)
          setSortBounds(m,seated.mesh.boundingSphere)
          m.frustumCulled=false
          scene.add(m)
          extraWarmMeshes.push(m)
        }
      }
      if(!coarseMobile&&Array.isArray(fleet.rigs)){
        for(let mi=1;mi<models.length;mi++){
          const mdl=models[mi]
          if(!mdl?.lod)continue
          const sampleRig=fleet.rigs.find(r=>r&&r.asset===mdl&&r!==seated)
          if(!sampleRig?.mesh)continue
          for(const lvl of [0,1,2,3]){
            const g=mdl.lod[lvl]
            if(!g||g===sampleRig.mesh.geometry)continue
            const m=new T.SkinnedMesh(g,sampleRig.mesh.material)
            m.bind(sampleRig.mesh.skeleton,sampleRig.mesh.bindMatrix)
            setSortBounds(m,sampleRig.mesh.boundingSphere)
            m.frustumCulled=false
            scene.add(m)
            extraWarmMeshes.push(m)
          }
        }
      }
      const distSample=districts.getPreparedSample?.(renderer)??null
      if(distSample&&!distSample.parent){
        distSample.visible=true
        scene.add(distSample)
        extraWarmMeshes.push(distSample)
      }
      if(typeof renderer.compileAsync==='function'){
        restoreHidden=prepareHiddenSceneForCompile(scene,{skipNoReflection:true})
        scene.traverse(obj=>{
          if(!obj.visible)return
          if(obj.isLight&&obj.castShadow&&obj.shadow&&(obj.shadow.autoUpdate||obj.shadow.needsUpdate)){
            pausedShadows.push(obj.shadow,obj.shadow.autoUpdate,obj.shadow.needsUpdate)
            obj.shadow.autoUpdate=false
            obj.shadow.needsUpdate=false
          }
        })
        const p0=compilePass(scene,camera,null,warmTargets[0],0)
        if(distSample)distSample.removeFromParent()
        for(let i=pausedShadows.length-3;i>=0;i-=3){
          pausedShadows[i].autoUpdate=pausedShadows[i+1]
          pausedShadows[i].needsUpdate=pausedShadows[i+2]
        }
        pausedShadows.length=0
        restoreHidden.restoreVisibility()
        for(let i=extraWarmMeshes.length-1;i>=0;i--)extraWarmMeshes[i].visible=false
        restoreWarmVfx.restoreVisibility()
        await p0
        restoreHidden()
        restoreHidden=null
        if(!inActiveClash){
          for(let tIdx=1;tIdx<warmTargets.length;tIdx++){
            if(inActiveClash)break
            await macroYield()
            const rt=warmTargets[tIdx]
            const restoreNextVfx=pushWarmVfx()
            let restoreNextHidden=null
            try{
              for(let i=0;i<extraWarmMeshes.length;i++)extraWarmMeshes[i].visible=true
              if(distSample&&!distSample.parent)scene.add(distSample)
              restoreNextHidden=prepareHiddenSceneForCompile(scene,{skipNoReflection:true})
              scene.traverse(obj=>{
                if(!obj.visible)return
                if(obj.isLight&&obj.castShadow&&obj.shadow&&(obj.shadow.autoUpdate||obj.shadow.needsUpdate)){
                  pausedShadows.push(obj.shadow,obj.shadow.autoUpdate,obj.shadow.needsUpdate)
                  obj.shadow.autoUpdate=false
                  obj.shadow.needsUpdate=false
                }
              })
              const pNext=compilePass(scene,camera,null,rt,0)
              if(distSample)distSample.removeFromParent()
              for(let i=pausedShadows.length-3;i>=0;i-=3){
                pausedShadows[i].autoUpdate=pausedShadows[i+1]
                pausedShadows[i].needsUpdate=pausedShadows[i+2]
              }
              pausedShadows.length=0
              restoreNextHidden.restoreVisibility()
              for(let i=extraWarmMeshes.length-1;i>=0;i--)extraWarmMeshes[i].visible=false
              restoreNextVfx.restoreVisibility()
              await pNext
            }finally{
              if(distSample)distSample.removeFromParent()
              restoreNextHidden?.()
              restoreNextVfx()
            }
            if(!inActiveClash&&!distSample)await districts.preparePass?.(passCompilerFor(rt,0),camera)
          }
        }
      }else{
        restoreHidden=prepareHiddenSceneForCompile(scene,{skipNoReflection:true})
        scene.traverse(obj=>{
          if(!obj.visible)return
          if(obj.isLight&&obj.castShadow&&obj.shadow&&(obj.shadow.autoUpdate||obj.shadow.needsUpdate)){
            pausedShadows.push(obj.shadow,obj.shadow.autoUpdate,obj.shadow.needsUpdate)
            obj.shadow.autoUpdate=false
            obj.shadow.needsUpdate=false
          }
        })
        const prevAutoClear=renderer.autoClear
        const prevScissorTest=renderer.getScissorTest?.()??false
        const prevScissor=prevScissorTest&&renderer.getScissor?renderer.getScissor(new T.Vector4()):null
        try{
          renderer.autoClear=false
          for(let tIdx=0;tIdx<warmTargets.length;tIdx++){
            renderer.setRenderTarget?.(warmTargets[tIdx])
            renderer.setScissor?.(0,0,1,1)
            renderer.setScissorTest?.(true)
            renderer.render(scene,camera)
          }
        }finally{
          renderer.setScissorTest?.(prevScissorTest)
          if(prevScissor)renderer.setScissor?.(prevScissor)
          renderer.autoClear=prevAutoClear
          renderer.info?.reset?.()
        }
      }
      webgpuMirrorWarmed=true
    }finally{
      for(let i=extraWarmMeshes.length-1;i>=0;i--)extraWarmMeshes[i].removeFromParent()
      for(let i=pausedShadows.length-3;i>=0;i-=3){
        pausedShadows[i].autoUpdate=pausedShadows[i+1]
        pausedShadows[i].needsUpdate=pausedShadows[i+2]
      }
      restoreHidden?.()
      restoreWarmVfx()
      renderer.setRenderTarget?.(prevTarget)
    }
  }
  try{
    if(isWebGPU){
      // Keep Hangar boot fast (<1.8s) and compile combat/districts/mirror/cockpit
      // WGSL pipelines asynchronously off-thread via prepareFlightAsync() starting on
      // Hangar frame 1 (strictly non-blocking compileAsync, zero synchronous render stalls).
      upgradeSceneGeometries()
      renderer.info?.reset?.()
    }else if(constrainedBoot){
      if(typeof renderer.compileAsync==='function')await renderer.compileAsync(scene,camera)
      renderer.setRenderTarget(old)
      await yieldToBrowser()
      if(isLost())throw Object.assign(new Error('WebGL context lost during shader compile'),{code:'CONTEXT_LOST'})
      renderer.setRenderTarget(optics.frameBuffer??null)
      await districts.prepare(renderer,camera)
      renderer.setRenderTarget(old)
      await yieldToBrowser()
      if(isLost())throw Object.assign(new Error('WebGL context lost during shader compile'),{code:'CONTEXT_LOST'})
      renderer.setRenderTarget(optics.frameBuffer??null)
      await hands.prepare(renderer,camera,seated)
    }else{
      await Promise.all([typeof renderer.compileAsync==='function'?renderer.compileAsync(scene,camera):Promise.resolve(),districts.prepare(renderer,camera)])
      await hands.prepare(renderer,camera,seated)
    }
  }catch(error){
    if(isLost())throw Object.assign(new Error('WebGL context lost during shader compile',{cause:error}),{code:'CONTEXT_LOST'})
    throw Object.assign(new Error(error?.message||'Shader compile failed',{cause:error}),{code:'SHADER_COMPILE_FAILED'})
  }finally{renderer.setRenderTarget(old)}
  progress(.96)
  if(isLost())throw Object.assign(new Error('WebGL context lost during boot'),{code:'CONTEXT_LOST'})
  try{
    if(isLost())throw Object.assign(new Error('WebGL context lost during boot warmup'),{code:'CONTEXT_LOST'})
    if(!isWebGPU)await pod.prepare(renderer)
    if(constrainedBoot){
      await yieldToBrowser()
      if(isLost())throw Object.assign(new Error('WebGL context lost during boot warmup'),{code:'CONTEXT_LOST'})
    }
    if(isLost())throw Object.assign(new Error('WebGL context lost during boot warmup'),{code:'CONTEXT_LOST'})
    if(!isWebGPU){
      const warmTargets=[]
      if(!coarseMobile&&!lowGpu){
        const oceanMirrorQ=ocean.mirrorQuality?.(q)??q
        ocean.reflection?.warmSize?.(oceanMirrorQ)
        hull.mirror?.warmSize?.(q>=2?1:0)
        if(oceanMirrorQ>0&&ocean.reflection?.target)warmTargets.push(ocean.reflection.target)
        if(q>=2&&hull.mirror?.target)warmTargets.push(hull.mirror.target)
      }
      if(isLost())throw Object.assign(new Error('WebGL context lost during boot warmup'),{code:'CONTEXT_LOST'})
      const extraWarmMeshes=[]
      if(coarseMobile){
        const lod0=models[initialUnit]?.lod?.[0]
        if(lod0&&lod0!==models[initialUnit]?.lod?.[1]&&lod0!==seated?.mesh?.geometry&&!isWebGPU)lod0.setIndex(null)
        if(seated?.mesh){
          for(const lvl of [2,3]){
            const g=models[initialUnit]?.lod?.[lvl]
            if(!g)continue
            if(!g.boundingSphere)try{g.computeBoundingSphere()}catch{}
            const m=new T.SkinnedMesh(g,seated.mesh.material)
            m.bind(seated.mesh.skeleton,seated.mesh.bindMatrix)
            setSortBounds(m,seated.mesh.boundingSphere)
            m.frustumCulled=false
            scene.add(m)
            extraWarmMeshes.push(m)
          }
        }
        releaseStaticSceneCpuMemory(scene,{releaseHiddenStatic:q<=1,renderer})
        staticBuffersReleased=true
      }
      const restoreWarmVfx=pushWarmVfx()
      try{
        if(constrainedBoot){
          await pacer.warmBootAsync(scene,camera,optics.frameBuffer,warmTargets,{yieldFn:yieldToBrowser,batchSize:(lowGpu||(inApp&&coarseMobile))?1:2,isLost})
        }else{
          pacer.warmBoot(scene,camera,optics.frameBuffer,warmTargets)
        }
      }finally{
        for(let i=0;i<extraWarmMeshes.length;i++)extraWarmMeshes[i].removeFromParent()
        restoreWarmVfx()
      }
    }else{
      // Enable WebGPU static CPU buffer release (hooks WebGPUAttributeUtils.createAttribute
      // and releases already-uploaded static VBOs/IBOs + registers VRAM tracking context).
      releaseStaticSceneCpuMemory(scene,{releaseHiddenStatic:coarseMobile&&q<=1,renderer})
    }
  }catch(error){
    if(isLost())throw Object.assign(new Error('WebGL context lost during boot warmup',{cause:error}),{code:'CONTEXT_LOST'})
    throw Object.assign(new Error(error?.message||'Shader warmup failed',{cause:error}),{code:'SHADER_COMPILE_FAILED'})
  }
  let inActiveClash=false,linked=false,linking=null,cockpitWarmed=!isWebGPU,districtsWarmed=false,extraWarmed=!options?.onWarmExtra,trafficWarmed=false,streetsWarmed=false,reliefWarmed=false,flightSubtreesWarmed=!isWebGPU
  async function compileSubtreeIntoPass(roots,targetRt,callDepth,skipNoReflection=false){
    if(!Array.isArray(roots)||!roots.length||typeof renderer.compileAsync!=='function')return
    for(let i=0;i<roots.length;i++){
      if(isLost()||inActiveClash)return
      const root=roots[i]
      if(!root)continue
      root.traverse?.(o=>{if(o?.geometry)upgradeGeometryForWebGPU(o.geometry)})
      const savedAncestors=[]
      let anc=root
      while(anc&&anc!==scene){
        if(!anc.visible){savedAncestors.push(anc);anc.visible=true}
        anc=anc.parent
      }
      const restoreSub=prepareHiddenSceneForCompile(root,{skipNoReflection})
      let p
      try{
        p=compilePass(root,camera,scene,targetRt,callDepth)
        restoreSub.restoreVisibility()
        for(let a=savedAncestors.length-1;a>=0;a--)savedAncestors[a].visible=false
        await p
      }finally{
        restoreSub()
        for(let a=savedAncestors.length-1;a>=0;a--)savedAncestors[a].visible=false
      }
      await macroYield()
    }
  }
  const stepYield=()=>new Promise(resolve=>setTimeout(resolve,options?.offscreenWorker?4:8))
  function prepareFlight(){
    ensureWorldV2()
    if(linked)return
    // Never block the Join Free Flight transition with a synchronous full-scene render
    // (which freezes iOS WebKit for several seconds on a pitch-black frame). Kick off
    // non-blocking async pipeline prewarm so Frame 1 of flight paints immediately.
    upgradeSceneGeometries()
    prepareFlightAsync().catch(()=>{})
  }
  let desktopUnitsWarmed=coarseMobile||lowGpu
  let hk3dStreamer=null
  let livingCity=null
  let hk3dLoading=null
  let hk3dReady=false
  let pendingFullPhotoMode=null
  let fullPhotoHiddenNodes=null
  let outerProceduralHidden=null
  function syncOuterProceduralMask(active){
    const hideOuter=Boolean(active&&hk3dStreamer&&(hk3dStreamer.getStats().visibleCount>0))
    if(hideOuter&&!outerProceduralHidden){
      outerProceduralHidden=[]
      for(let i=0;i<scene.children.length;i++){
        const ch=scene.children[i]
        if(!ch?.userData?.skylineGroup)continue
        for(let j=0;j<ch.children.length;j++){
          const m=ch.children[j]
          const box=m?.geometry?.boundingBox
          if(!box)continue
          const cx=(box.min.x+box.max.x)*0.5
          const cz=(box.min.z+box.max.z)*0.5
          if(cx<-248||cx>248||cz<-308||cz>308){
            outerProceduralHidden.push([m,m.visible])
            m.visible=false
          }
        }
      }
    }else if(!hideOuter&&outerProceduralHidden){
      for(let i=0;i<outerProceduralHidden.length;i++){
        const [m,wasVis]=outerProceduralHidden[i]
        if(m)m.visible=wasVis
      }
      outerProceduralHidden=null
    }
  }
  function ensureWorldV2(){
    if(hk3dStreamer||hk3dLoading||airspaceDisposed)return hk3dStreamer
    hk3dLoading=import('./hk3d-world-bundle.mjs').then(async mod=>{
      if(airspaceDisposed)return null
      hk3dStreamer=mod.createHk3dTilesStreamer(scene,T,{
        baseUrl:paths?.hk3d||'/api/hk3d/',
        ktx2Manager,
        budgetBytes:mod.resolveHk3dBudgetBytes(q,coarseMobile),
        upgradeGeometry:isWebGPU?upgradeGeometryForWebGPU:null
      })
      hk3dStreamer.ensureInit()
      livingCity=mod.createLivingCityRenderer(scene,T,{
        maxVehicles:coarseMobile?48:96,
        maxPedestrians:coarseMobile?48:96,
        upgradeGeometry:isWebGPU?upgradeGeometryForWebGPU:null
      })
      if(isWebGPU&&typeof renderer.compileAsync==='function'){
        if(linking)await linking.catch(()=>{})
        if(airspaceDisposed||isLost())return null
        const fb=optics.frameBuffer??null
        ensureTargetGpu(fb)
        const oceanRt=!coarseMobile&&(ocean.mirrorQuality?.(q)??q)>0?ocean.reflection?.target:null
        const roots=[...hk3dStreamer.prewarmRoots(),...livingCity.prewarmRoots()]
        await compileSubtreeIntoPass(roots,fb,1,false)
        if(oceanRt&&!inActiveClash)await compileSubtreeIntoPass(roots,oceanRt,0,true)
      }
      hk3dReady=true
      if(pendingFullPhotoMode!==null){
        const next=pendingFullPhotoMode
        pendingFullPhotoMode=null
        setFullPhotoMode(next)
      }
      return hk3dStreamer
    }).catch(()=>{
      hk3dLoading=null
      return null
    })
    return hk3dStreamer
  }
  function setFullPhotoMode(enabled){
    const want=Boolean(enabled)
    ensureWorldV2()
    if(!hk3dStreamer){
      pendingFullPhotoMode=want
      return want
    }
    const next=hk3dStreamer.setFullPhotoMode(want)
    if(next&&!fullPhotoHiddenNodes){
      fullPhotoHiddenNodes=[]
      for(let i=0;i<scene.children.length;i++){
        const ch=scene.children[i]
        if(!ch||ch===hk3dStreamer.root||ch===livingCity?.root)continue
        const nm=String(ch.name||'')
        if(nm==='Harbour landmarks'||nm.startsWith('Survey district')||ch.userData?.skylineGroup){
          fullPhotoHiddenNodes.push([ch,ch.visible])
          ch.visible=false
        }
      }
    }else if(!next&&fullPhotoHiddenNodes){
      for(let i=0;i<fullPhotoHiddenNodes.length;i++){
        const [ch,wasVis]=fullPhotoHiddenNodes[i]
        if(ch)ch.visible=wasVis
      }
      fullPhotoHiddenNodes=null
    }
    return next
  }
  async function prepareFlightAsync(){
    if(linked||isLost())return
    if(linking)return linking
    linking=(async()=>{
      const target=renderer.getRenderTarget()
      try{
        if(!desktopUnitsWarmed){
          for(let u=0;u<rigUrls.length;u++){
            if(isLost()||linked)return
            if(!models[u]){
              await unitLoader.ensureUnit(u)
              await macroYield()
            }
          }
          fleet.warmUnitAssets?.()
          upgradeSceneGeometries()
          desktopUnitsWarmed=true
        }
        if(isWebGPU){
          // Serialize async WGSL/Metal pipeline compilation passes so concurrent
          // compileAsync loops never clobber renderer._currentRenderContext or _renderLists.
          if(!webgpuCombatWarmed){
            await warmWebGpuCombatPassAsync()
            releaseStaticSceneCpuMemory(scene,{releaseHiddenStatic:coarseMobile&&q<=1,renderer})
            renderer.setRenderTarget(target)
            await macroYield()
            await stepYield()
            if(isLost()||linked)return
          }
          if(!districtsWarmed){
            const fb=optics.frameBuffer??null
            ensureTargetGpu(fb)
            await Promise.resolve(districts.prepare(passCompilerFor(fb,1),camera))
            districtsWarmed=true
            renderer.setRenderTarget(target)
            await macroYield()
            await stepYield()
            if(isLost()||linked)return
          }
          if(!webgpuMirrorWarmed){
            await warmWebGpuMirrorPassAsync()
            await macroYield()
            await stepYield()
            if(isLost()||linked)return
          }
          if(inActiveClash)return
          if(!flightSubtreesWarmed){
            const fb=optics.frameBuffer??null
            ensureTargetGpu(fb)
            const oceanRt=!coarseMobile&&(ocean.mirrorQuality?.(q)??q)>0?ocean.reflection?.target:null
            const shelterRoots=traffic.prewarmSceneMeshes?.()||[]
            for(let i=0;i<shelterRoots.length;i++)freezeStaticObject(shelterRoots[i])
            await compileSubtreeIntoPass(shelterRoots,fb,1,false)
            if(oceanRt&&!inActiveClash)await compileSubtreeIntoPass(shelterRoots,oceanRt,0,true)
            trafficWarmed=true
            await stepYield()
            if(isLost()||linked||inActiveClash)return
            const streetRoots=streets.prewarmSceneMeshes?.()||[]
            const reliefRoots=relief.prewarmSceneMeshes?.()||[]
            for(let i=0;i<streetRoots.length;i++)freezeStaticObject(streetRoots[i])
            for(let i=0;i<reliefRoots.length;i++)freezeStaticObject(reliefRoots[i])
            const extraRigRoots=!coarseMobile?(fleet.prewarmFlightRigs?.(10,14)||[]):[]
            await compileSubtreeIntoPass([...streetRoots,...reliefRoots,...extraRigRoots],fb,1,false)
            if(oceanRt&&!inActiveClash&&extraRigRoots.length)await compileSubtreeIntoPass(extraRigRoots,oceanRt,0,true)
            streetsWarmed=true
            reliefWarmed=true
            flightSubtreesWarmed=true
            releaseStaticSceneCpuMemory(scene,{releaseHiddenStatic:false,renderer})
            await stepYield()
            if(isLost()||linked||inActiveClash)return
          }
          if(!inActiveClash&&!extraWarmed){
            await Promise.resolve(options?.onWarmExtra?.())
            extraWarmed=true
            await macroYield()
            await stepYield()
            if(isLost()||linked||inActiveClash)return
          }
          if(!inActiveClash&&!cockpitWarmed){
            const fb=optics.frameBuffer??null
            ensureTargetGpu(fb)
            await hands.prepare(passCompilerFor(fb,1),camera,seated)
            renderer.setRenderTarget(target)
            await stepYield()
            if(isLost()||linked||inActiveClash)return
            await pod.prepare(renderer)
            upgradeSceneGeometries()
            cockpitWarmed=true
            await stepYield()
            if(isLost()||linked)return
          }
          if(flightSubtreesWarmed&&extraWarmed&&cockpitWarmed){
            upgradeSceneGeometries()
            linked=true
            return
          }
        }
        if(!inMenu||inActiveClash)return
        if(!extraWarmed){
          await Promise.resolve(options?.onWarmExtra?.())
          extraWarmed=true
          await macroYield()
          await stepYield()
          if(isLost()||linked||!inMenu||inActiveClash)return
        }
        if(!cockpitWarmed){
          const fb=optics.frameBuffer??null
          ensureTargetGpu(fb)
          if(!isWebGPU)renderer.setRenderTarget(fb)
          await hands.prepare(passCompilerFor(fb,1),camera,seated)
          renderer.setRenderTarget(target)
          await stepYield()
          if(isLost()||linked||!inMenu||inActiveClash)return
          await pod.prepare(renderer)
          upgradeSceneGeometries()
          cockpitWarmed=true
          await stepYield()
          if(isLost()||linked||!inMenu||inActiveClash)return
        }
        if(!trafficWarmed){
          const fb=optics.frameBuffer??null
          ensureTargetGpu(fb)
          if(!isWebGPU)renderer.setRenderTarget(fb)
          await traffic.prepareFlightAsync?.(passCompilerFor(fb,1),camera)
          trafficWarmed=true
          renderer.setRenderTarget(target)
          await stepYield()
          if(isLost()||linked||!inMenu||inActiveClash)return
        }
        if(!streetsWarmed){
          const fb=optics.frameBuffer??null
          ensureTargetGpu(fb)
          if(!isWebGPU)renderer.setRenderTarget(fb)
          await streets.prepareFlightAsync?.(passCompilerFor(fb,1),camera)
          streetsWarmed=true
          renderer.setRenderTarget(target)
          await stepYield()
          if(isLost()||linked||!inMenu||inActiveClash)return
        }
        if(!reliefWarmed){
          const fb=optics.frameBuffer??null
          ensureTargetGpu(fb)
          if(!isWebGPU)renderer.setRenderTarget(fb)
          await relief.prepareFlightAsync?.(passCompilerFor(fb,1),camera)
          reliefWarmed=true
          renderer.setRenderTarget(target)
          await stepYield()
          if(isLost()||linked||!inMenu||inActiveClash)return
        }
        upgradeSceneGeometries()
        linked=true
      }catch(error){
        console.warn('Async flight prewarm skipped',error)
      }finally{
        renderer.setRenderTarget(target)
        linking=null
      }
    })()
    return linking
  }
  function recoverContext(){
    if(staticBuffersReleased)return false
    width=0;height=0;pixel=0;basePixel=0
    drs.reset()
    optics.recover?.()
    skybox.recover?.()
    if(ocean.reflection?.recover)ocean.reflection.recover()
    else if(ocean.reflection?.target)ocean.reflection.target.dispose?.()
    if(hull.mirror?.recover)hull.mirror.recover()
    else if(hull.mirror?.target)hull.mirror.target.dispose?.()
    // Re-flag all textures that still retain CPU backing data (breachIndex,
    // dustClouds, rain, skyline procedural DataTextures, pavement, sky).
    const seen=new Set()
    const mark=tex=>{
      if(!tex||!tex.isTexture||seen.has(tex))return
      seen.add(tex)
      if(tex.isCompressedTexture&&!tex.mipmaps?.[0]?.data)return
      const data=tex.source?.data
      if(data&&!data.closed&&!data._released)tex.needsUpdate=true
    }
    mark(sky)
    mark(pavement)
    mark(breaches?.index)
    const matTexKeys=['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap','alphaMap','bumpMap','envMap']
    scene.traverse(obj=>{
      const mats=Array.isArray(obj.material)?obj.material:obj.material?[obj.material]:[]
      for(const mat of mats){
        for(const k of matTexKeys)mark(mat[k])
        if(mat.uniforms){
          for(const k in mat.uniforms)mark(mat.uniforms[k]?.value)
        }
      }
    })
    recoverRegisteredTextures(renderer)
    if(renderer.shadowMap)renderer.shadowMap.needsUpdate=true
    resize()
  }
  function dispose(){
    airspaceDisposed=true
    hk3dStreamer?.dispose?.()
    hk3dStreamer=null
    livingCity?.dispose?.()
    livingCity=null
    fullPhotoHiddenNodes=null
    unitLoader.dispose()
    prefetchedKtx2.clear()
    wings?.reset?.()
    fx.clear?.()
    computeFx.dispose?.()
    ktx2Manager?.dispose?.()
    disposeSharedKtx2Manager()
    demolition.dispose?.()
    damage.dispose?.()
    rubble.dispose?.()
    for(const sys of all)sys.dispose?.()
    fleet.clear?.()
    ocean.dispose?.()
    hull.dispose?.()
    spray.dispose?.()
    breaches.dispose?.()
    optics.recover?.()
    arenaBackend.dispose?.()
    renderer.renderLists?.dispose?.()
  }
  const WASM_CALLS_KEY=Symbol.for('sdg.arena.wasmCalls')
  const engineInfo={
    get backend(){return backend},
    get isWebGPU(){return isWebGPU},
    get offscreenWorker(){return !!options?.offscreenWorker},
    get gpuHud(){return !!optics.gpuHud},
    get wasmSimd(){return isWasmSimdActive()},
    get wasmCalls(){return globalThis[WASM_CALLS_KEY]||0},
    get ktx2Supported(){return !!ktx2Manager?.isSupported},
    get ktx2Count(){return ktx2Count},
    get vramMb(){return totalTextureVramMb()},
    get vram(){return vramBreakdown()},
    get geometryMb(){return vramBreakdown().geometryMb},
    get unifiedGpuMb(){return vramBreakdown().unifiedGpuMb},
    get computeActive(){return computeFx.active},
    get computeCapacity(){return computeFx.capacity},
    get combatReady(){return Boolean(webgpuCombatWarmed&&(!isWebGPU||linked))},
    get ios120Active(){return false},
    get gpuErrors(){return arenaBackend.gpuDiagnostics?.uncapturedErrors||0},
    get zeroSizeBuffers(){return arenaBackend.gpuDiagnostics?.zeroSizeBufferAttempts||0},
    get gpuDeviceLost(){return arenaBackend.gpuDiagnostics?.deviceLost||''},
    get lastGpuError(){return arenaBackend.gpuDiagnostics?.lastError||''},
    get fallbackReason(){return fallbackReason},
    get fallbackError(){return fallbackError},
    get autoFit(){return autoFitMeta}
  }
  if(typeof window==='object'&&window)window.__arenaEngine=engineInfo
  return {draw,reset,recoverContext,dispose,prepareFlight,prepareFlightAsync,ensureWorldV2,setFullPhotoMode,getHk3dStats:()=>hk3dStreamer?.getStats?.()??null,getLivingCityStats:()=>livingCity?.getStats?.()??null,getWorldV2Stats:()=>hk3dStreamer?.getStats?.()??null,track,angles,resize,quality,scene,camera,get photo(){return hills},cycle:flight.cycle,renderer,degraded,
    ensureUnit:unitLoader.ensureUnit,getUnitAsset:unitLoader.getUnitAsset,unitLoader,
    backend,isWebGPU,fallbackReason,fallbackError,optics,computeFx,engineInfo,
    pendingUploads:pacer.pendingCount,noteEvent:pacer.noteEvent,
    get drsScale(){return drs.scale},get drsTargetHz(){return drs.targetHz},
    get drsMaxTargetHz(){return drs.maxTargetHz},setMaxTargetHz(hz){return drs.setMaxTargetHz(hz)},
    get cockpit(){return flight.cockpit},toggle:flight.toggle,
    get view(){return flight.view},get side(){return flight.side},
    get aim(){return flight.aim},get aimYaw(){return flight.aimYaw},get aimPitch(){return flight.aimPitch},
    get showcasing(){return flight.showcasing},
    get scope(){return flight.scope},stepScopeZoom:flight.stepScopeZoom,setScopeZoom:flight.setScopeZoom,cycleScopeZoom:flight.cycleScopeZoom,
    get console(){return cockpitConsole},toggleConsole(){cockpitConsole=!cockpitConsole;return cockpitConsole},
    collapseImpulses:demolition.impulses,
    getDistrictDebug:()=>districts.inspect?.()??scene.userData?.surveyDistricts?.inspect?.()??null,
    get q(){return q},get clock(){return clock}}
}
