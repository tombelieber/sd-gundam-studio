import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {vaporNoise} from './bake-weather.mjs'
import {buildCityDataAsset} from './city-data-pack.mjs'
import {bakeArenaKtx2} from '../scripts/bake-ktx2.mjs'
import {resolveArenaCacheDir} from '../scripts/harness-lib.mjs'

const CRITICAL_DYNAMIC_ENTRY_RE = /(?:^|\/)(?:arena\/(?:airspace|armament-optics)\.mjs|three\.webgpu\.js|three\.tsl\.js|BloomNode\.js)$/

export function collectStartupPreloadKeys(outputs, bootOutKey, mainOutKey) {
  const preloadKeys = new Set()
  const visitStatic = key => {
    if (!key || preloadKeys.has(key) || !outputs?.[key]) return
    preloadKeys.add(key)
    for (const imp of outputs[key].imports || []) {
      if (imp.kind === 'import-statement' && outputs[imp.path]) visitStatic(imp.path)
    }
  }
  visitStatic(bootOutKey)
  if (mainOutKey) visitStatic(mainOutKey)
  // Preload critical WebGPU/TSL/airspace dynamic entry chunks in Wave 1 of play.html
  // to cut the 6-wave 5G cold-boot waterfall while keeping release-notes, non-English
  // locale dicts, and optional gpu-hud strictly lazy.
  for (const key of Object.keys(outputs || {})) {
    const ep = outputs[key]?.entryPoint || ''
    if (CRITICAL_DYNAMIC_ENTRY_RE.test(ep)) visitStatic(key)
  }
  return preloadKeys
}

async function runPack() {
const [input,dest]=process.argv.slice(2).map(p=>path.resolve(p))
const site=path.join(dest,'site')
const output=path.join(site,'sortie')
const assets=path.resolve(process.env.STUDIO_ARENA||path.join(input,'..','public-arena'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const check=(file,hash)=>{
  if(!fs.lstatSync(file).isFile()||sha(fs.readFileSync(file))!==hash)throw Error('Unapproved arena asset '+path.basename(file))
  return file
}
fs.mkdirSync(output,{recursive:true})
const write=(data,ext)=>{
  const name=sha(data).slice(0,16)+'.'+ext
  fs.writeFileSync(path.join(output,name),data)
  return '/sortie/'+name
}
const read=name=>fs.readFileSync('arena/'+name,'utf8')
const cache=resolveArenaCacheDir()
fs.mkdirSync(cache,{recursive:true})
async function bakeUnitSpec(spec,input,assets,cache,read,sha,write,check){
  const isLegacy=Boolean(spec.capabilities?.hasLegacyBodyFrame)
  const file=isLegacy
    ? path.join(input,'Freedom.glb')
    : path.join(input,'trio',spec.slug,'model.glb')
  if(!fs.existsSync(file)||!fs.lstatSync(file).isFile())return null
  const fileHash=isLegacy
    ? (check(file,'eda2e16ff123b3444d6678ac7f2de3a5e286e7ce7a86d2d50f06ada64a84df76'),sha(fs.readFileSync(file)))
    : sha(fs.readFileSync(file))
  const extraGlb=isLegacy?path.join(input,'sf-ggen-actions.glb'):''
  const hasExtraGlb=Boolean(extraGlb&&fs.existsSync(extraGlb)&&fs.lstatSync(extraGlb).isFile())
  const extraHash=hasExtraGlb?sha(fs.readFileSync(extraGlb)):''
  const specText=JSON.stringify(spec)
  const coatings=isLegacy?(read('bake-paint.mjs')+read('../enamel.js')+read('../wing-coat.js')+read('../fans.json')):''
  const id=sha('cartridge-v4:'+spec.slug+':'+fileHash+extraHash+specText+coatings+read('bake-rig.mjs')+read('bake-motion.mjs')+read('occlusion.mjs')+read('../motion-player.js')+read('../package-lock.json'))
  const stored=path.join(cache,'cart-'+id+'.bin')
  if(!fs.existsSync(stored)){
    const tmp=stored+'.'+process.pid
    const {importUnitCartridge}=await import('../scripts/import-unit-cartridge.mjs')
    const stageDir=path.join(cache,'tmp-'+process.pid+'-'+spec.slug)
    const specPath=path.resolve('units',spec.slug,'unit.spec.json')
    await importUnitCartridge({slug:spec.slug,glb:file,extraActionsGlb:hasExtraGlb?extraGlb:'',spec:specPath,outDir:stageDir,quiet:true})
    fs.renameSync(path.join(stageDir,spec.slug+'.cartridge.bin'),tmp)
    fs.rmSync(stageDir,{recursive:true,force:true})
    fs.renameSync(tmp,stored)
  }
  return write(fs.readFileSync(stored),'bin')
}
function discoverUnitSpecs(){
  const unitsRoot=path.resolve('units')
  if(!fs.existsSync(unitsRoot))return []
  const specs=[]
  for(const entry of fs.readdirSync(unitsRoot).sort()){
    const specFile=path.join(unitsRoot,entry,'unit.spec.json')
    if(!fs.existsSync(specFile))continue
    specs.push(JSON.parse(fs.readFileSync(specFile,'utf8')))
  }
  specs.sort((a,b)=>(a.unitId??999)-(b.unitId??999))
  return specs
}
const texture=(name,hash)=>write(fs.readFileSync(check(path.join(assets,name+'.webp'),hash)),'webp')
const {ortho,survey}=JSON.parse(read('geography.json'))
function cityData(hash,ext){
  if(!/^[0-9a-f]{64}$/.test(hash))throw Error('Invalid geography key')
  return write(fs.readFileSync(check(path.join(assets,'hk',hash+'.'+ext),hash)),ext)
}
const cityAsset=await buildCityDataAsset({gzip:true})
const ktx2Baked=await bakeArenaKtx2({
  assetsDir:assets,
  geography:{ortho,survey},
  cacheDir:path.join(cache,'ktx2'),
  logger:console
})
let basisPath=null
let ktx2Paths=null
if(ktx2Baked){
  // Keep basis transcoder files flat in /sortie/ so publish/build.cjs readdir/readFile never hits a subdir.
  const basisSrc=path.resolve('node_modules/three/examples/jsm/libs/basis')
  fs.copyFileSync(path.join(basisSrc,'basis_transcoder.js'),path.join(output,'basis_transcoder.js'))
  fs.copyFileSync(path.join(basisSrc,'basis_transcoder.wasm'),path.join(output,'basis_transcoder.wasm'))
  basisPath='/sortie/'
  ktx2Paths={
    sky:write(ktx2Baked.sky.bytes,'ktx2'),
    pavement:write(ktx2Baked.pavement.bytes,'ktx2'),
    ortho:Object.fromEntries(Object.entries(ktx2Baked.ortho).map(([key,entry])=>[key,write(entry.bytes,'ktx2')]))
  }
}
const paths={
  city:write(cityAsset.bytes,'bin'),
  clouds:write(vaporNoise(),'bin'),
  ortho:Object.fromEntries(Object.entries(ortho).map(([key,{hash,rect}])=>[key,{url:cityData(hash,'webp'),rect}])),
  survey:survey.map(({id,base,detail})=>({id,base:cityData(base,'bin'),detail:cityData(detail,'bin')})),
  sky:texture('sky','3d3cf519c19477b64ec0d2b0fec796db2dee80aa384f39133c7e8dec6004f94d'),
  pavement:texture('pavement','ea99dc0b84e67f2b21b4ab9390256892f91ec31c7add59c05889a08cd634298d'),
  ...(ktx2Paths?{ktx2:ktx2Paths,basis:basisPath}:{}),
  worldV2:fs.existsSync(path.join(assets,'world-v2','manifest.json'))?'/world-v2/':null,
  hk3d:'/api/hk3d/',
  wasmSimd:fs.existsSync('arena/wasm/arena_simd.wasm')?write(fs.readFileSync('arena/wasm/arena_simd.wasm'),'wasm'):null,
  simCoreWasm:fs.existsSync('arena/wasm/sim_core.wasm')?write(fs.readFileSync('arena/wasm/sim_core.wasm'),'wasm'):null,
  unitTable:fs.existsSync('arena/wasm/unit_table.bin')?write(fs.readFileSync('arena/wasm/unit_table.bin'),'bin'):null,
  proBotWeights:fs.existsSync('arena/wasm/pro_bot_weights.bin')?write(fs.readFileSync('arena/wasm/pro_bot_weights.bin'),'bin'):null,
  scenes:[
    texture('mode-deck-9862ad68','9862ad68d6c5f7e654cd7bc285ddb80e3a7446d7356854924485f036d4f8cb23'),
    texture('mode-relay-19c1a8a0','19c1a8a0ac3b876afab310effa43b732fb6b822a418b8808322f06fa5aabbe2b'),
    texture('mode-clash-3bff37e1','3bff37e1dfa68e7248622ff5b87e6e911d8ac9798cf8137e6f7c993921956453')
  ],
  rigs:await Promise.all(discoverUnitSpecs().map(spec=>bakeUnitSpec(spec,input,assets,cache,read,sha,write,check)))
}
fs.copyFileSync("node_modules/@simplewebauthn/browser/LICENSE.md",path.join(output,"passkey-license.txt"))
fs.copyFileSync("arena/meshopt-license.txt",path.join(output,"meshopt-license.txt"))
fs.copyFileSync("node_modules/three/LICENSE",path.join(output,"three-license.txt"))
for(const [from,to] of [
  ['barlow-condensed-latin-900-italic.woff2','mark.woff2'],
  ['barlow-condensed-latin-700-normal.woff2','label.woff2'],
  ['OFL.txt','OFL.txt']
])fs.copyFileSync('arena/fonts/'+from,path.join(output,to))
const mediaSizes={}
const reelDir=path.join(site,'reel')
if(fs.existsSync(reelDir)){
  for(const name of fs.readdirSync(reelDir).sort()){
    if(!/\.(?:m4s|mp4)$/.test(name))continue
    const stat=fs.lstatSync(path.join(reelDir,name))
    if(stat.isFile()&&stat.size>0)mediaSizes['/reel/'+name]=stat.size
  }
}
for(const unit of ['destiny','infinite-justice','legend']){
  const unitDir=path.join(site,'trio',unit)
  if(!fs.existsSync(unitDir))continue
  for(const name of fs.readdirSync(unitDir).sort()){
    if(!name.endsWith('.mp4'))continue
    const stat=fs.lstatSync(path.join(unitDir,name))
    if(stat.isFile()&&stat.size>0)mediaSizes['/trio/'+unit+'/'+name]=stat.size
  }
}
const common={bundle:true,minify:true,format:'esm',legalComments:'inline',target:'es2022'}
const hasSimCoreWasm=fs.existsSync('arena/wasm/sim_core.wasm')
if(hasSimCoreWasm)fs.copyFileSync('arena/wasm/sim_core.wasm',path.join(dest,'sim_core.wasm'))
await build({
  ...common,
  entryPoints:['arena/worker.mjs'],
  platform:'neutral',
  mainFields:['module','main'],
  external:hasSimCoreWasm?['cloudflare:workers','./sim_core.wasm']:['cloudflare:workers'],
  ...(hasSimCoreWasm?{banner:{js:"import __cfSimWasm from './sim_core.wasm';"}}:{}),
  define:{
    __PUBLIC_MEDIA_SIZES__:JSON.stringify(mediaSizes),
    ...(hasSimCoreWasm?{__CF_SIM_WASM__:'__cfSimWasm'}:{})
  },
  outfile:path.join(dest,'worker.mjs')
})
const workerBundle=await build({...common,entryPoints:['arena/survey-worker-entry.mjs'],platform:'browser',format:'iife',write:false})
const cityTargets=new Set([
  path.resolve('arena/skyline-data.mjs'),
  path.resolve('arena/roads-data.mjs'),
  path.resolve('arena/skyline-north.mjs'),
  path.resolve('arena/roads-promenades.mjs')
])
const cityStub=path.resolve('arena/city-data-stub.mjs')
const localePreload=path.resolve('arena/locale-preload-node.mjs')
const simEmbeddedBrowser=path.resolve('arena/wasm/sim-core-embedded-browser.mjs')
const browserSplitPlugin={
  name:'arena-browser-split',
  setup(b){
    b.onResolve({filter:/^\.\/(?:skyline-data|roads-data|skyline-north|roads-promenades|locale-preload-node)\.mjs$/},args=>{
      const resolved=path.resolve(args.resolveDir,args.path)
      if(cityTargets.has(resolved))return {path:cityStub}
      if(resolved===localePreload)return {path:'locale-preload-stub',namespace:'empty-stub'}
      return null
    })
    b.onResolve({filter:/^\.\/wasm\/sim-core-embedded\.mjs$/},()=>({path:simEmbeddedBrowser}))
    b.onLoad({filter:/.*/,namespace:'empty-stub'},()=>({contents:'',loader:'js'}))
  }
}
const bundle=await build({
  ...common,
  entryPoints:{boot:'arena/boot.mjs',renderWorker:'arena/render-worker-entry.mjs',ktx2Worker:'arena/ktx2-worker-entry.mjs',canyonWorklet:'arena/audio-canyon-worklet.mjs'},
  platform:'browser',
  splitting:true,
  outdir:'out',
  entryNames:'entry-[hash]',
  chunkNames:'chunk-[hash]',
  loader:{'.css':'text'},
  define:{__SURVEY_WORKER_CODE__:JSON.stringify(workerBundle.outputFiles[0].text)},
  plugins:[browserSplitPlugin],
  metafile:true,
  write:false
})
const nameMap=new Map()
const chunkTexts=new Map()
for(const file of bundle.outputFiles){
  const orig=path.basename(file.path)
  const hashed=sha(file.contents).slice(0,16)+'.js'
  nameMap.set(orig,hashed)
  chunkTexts.set(orig,file.text)
}
if(new Set(nameMap.values()).size!==nameMap.size)throw Error('Chunk hash collision')
const refKeys=[...nameMap.keys()].map(k=>k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')
const refRe=new RegExp('([\'"])\\./('+refKeys+')\\1','g')
const allChunks=[]
for(const [orig,text] of chunkTexts){
  const rewritten=text.replace(refRe,(_,q,target)=>q+'./'+nameMap.get(target)+q)
  const hashed=nameMap.get(orig)
  fs.writeFileSync(path.join(output,hashed),rewritten)
  allChunks.push(rewritten)
}
const outputs=bundle.metafile.outputs
const bootOutKey=Object.keys(outputs).find(k=>outputs[k].entryPoint==='arena/boot.mjs')
if(!bootOutKey)throw Error('Missing boot entry chunk')
const workerOutKey=Object.keys(outputs).find(k=>outputs[k].entryPoint==='arena/render-worker-entry.mjs')
if(!workerOutKey)throw Error('Missing render worker entry chunk')
paths.renderWorker='/sortie/'+nameMap.get(path.basename(workerOutKey))
const ktx2WorkerOutKey=Object.keys(outputs).find(k=>outputs[k].entryPoint==='arena/ktx2-worker-entry.mjs')
if(!ktx2WorkerOutKey)throw Error('Missing ktx2 worker entry chunk')
paths.ktx2Worker='/sortie/'+nameMap.get(path.basename(ktx2WorkerOutKey))
const canyonWorkletOutKey=Object.keys(outputs).find(k=>outputs[k].entryPoint==='arena/audio-canyon-worklet.mjs')
if(!canyonWorkletOutKey)throw Error('Missing canyon worklet entry chunk')
paths.canyonWorklet='/sortie/'+nameMap.get(path.basename(canyonWorkletOutKey))
const mainOutKey=Object.keys(outputs).find(k=>{
  const inputs=outputs[k].inputs||{}
  return Object.keys(inputs).some(i=>i.endsWith('arena/main.mjs'))
})
const preloadKeys=collectStartupPreloadKeys(outputs,bootOutKey,mainOutKey)
const bootHref='/sortie/'+nameMap.get(path.basename(bootOutKey))
const preloadTags=Array.from(preloadKeys,k=>'/sortie/'+nameMap.get(path.basename(k)))
  .filter(href=>href!==bootHref)
  .map(href=>`<link rel="modulepreload" href="${href}">`)
  .join('\n  ')
const html=read('play.html').replace('/*ARENA_CSS*/',()=>['play','panel','responsive','chart'].map(file=>read(file+'.css')).join('\n'))
  .replace('<!--ARENA_PRELOAD-->',preloadTags)
  .replace('ASSET_PATHS',JSON.stringify(paths)).replace('ARENA_JS',bootHref)
if(/\/Users\/|\.blend\b|model\/gltf-binary|\.glb\b/.test(html+allChunks.join('\n')))throw Error('Private source in game')
const worldV2Src=path.join(assets,'world-v2')
if(fs.existsSync(path.join(worldV2Src,'manifest.json'))){
  const worldV2Dest=path.join(site,'world-v2')
  fs.cpSync(worldV2Src,worldV2Dest,{recursive:true})
}
fs.writeFileSync(path.join(site,'play.html'),html)
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await runPack()
}
