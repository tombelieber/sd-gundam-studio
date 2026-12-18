import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {vaporNoise} from './bake-weather.mjs'
import {bakeRig} from './bake-rig.mjs'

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
const cache=path.resolve('output/arena-cache')
fs.mkdirSync(cache,{recursive:true})
async function rig(file,hash){
  check(file,hash)
  const coatings=read('bake-paint.mjs')+read('../enamel.js')+read('../wing-coat.js')+read('../fans.json')
  const id=sha(hash+coatings+read('bake-rig.mjs')+read('bake-motion.mjs')+read('occlusion.mjs')+read('../motion-player.js')+read('../package-lock.json'))
  const stored=path.join(cache,id+'.bin')
  if(!fs.existsSync(stored)){
    const tmp=stored+'.'+process.pid
    fs.writeFileSync(tmp,await bakeRig(file))
    fs.renameSync(tmp,stored)
  }
  return write(fs.readFileSync(stored),'bin')
}
const texture=(name,hash)=>write(fs.readFileSync(check(path.join(assets,name+'.webp'),hash)),'webp')
const {ortho,survey}=JSON.parse(read('geography.json'))
function cityData(hash,ext){
  if(!/^[0-9a-f]{64}$/.test(hash))throw Error('Invalid geography key')
  return write(fs.readFileSync(check(path.join(assets,'hk',hash+'.'+ext),hash)),ext)
}
const paths={
  clouds:write(vaporNoise(),'bin'),
  ortho:Object.fromEntries(Object.entries(ortho).map(([key,{hash,rect}])=>[key,{url:cityData(hash,'webp'),rect}])),
  survey:survey.map(({id,base,detail})=>({id,base:cityData(base,'bin'),detail:cityData(detail,'bin')})),
  sky:texture('sky','3d3cf519c19477b64ec0d2b0fec796db2dee80aa384f39133c7e8dec6004f94d'),
  pavement:texture('pavement','ea99dc0b84e67f2b21b4ab9390256892f91ec31c7add59c05889a08cd634298d'),
  scenes:[
    texture('mode-deck-9862ad68','9862ad68d6c5f7e654cd7bc285ddb80e3a7446d7356854924485f036d4f8cb23'),
    texture('mode-relay-19c1a8a0','19c1a8a0ac3b876afab310effa43b732fb6b822a418b8808322f06fa5aabbe2b'),
    texture('mode-clash-3bff37e1','3bff37e1dfa68e7248622ff5b87e6e911d8ac9798cf8137e6f7c993921956453')
  ],
  rigs:[
    await rig(path.join(input,'Freedom.glb'),'eda2e16ff123b3444d6678ac7f2de3a5e286e7ce7a86d2d50f06ada64a84df76'),
    null,null
  ]
}
fs.copyFileSync("node_modules/@simplewebauthn/browser/LICENSE.md",path.join(output,"passkey-license.txt"))
fs.copyFileSync("arena/meshopt-license.txt",path.join(output,"meshopt-license.txt"))
fs.copyFileSync("node_modules/three/LICENSE",path.join(output,"three-license.txt"))
for(const [from,to] of [
  ['barlow-condensed-latin-900-italic.woff2','mark.woff2'],
  ['barlow-condensed-latin-700-normal.woff2','label.woff2'],
  ['OFL.txt','OFL.txt']
])fs.copyFileSync('arena/fonts/'+from,path.join(output,to))
const common={bundle:true,minify:true,format:'esm',legalComments:'inline',target:'es2022'}
await build({...common,entryPoints:['arena/worker.mjs'],platform:'neutral',mainFields:['module','main'],external:['cloudflare:workers'],outfile:path.join(dest,'worker.mjs')})
const workerBundle=await build({...common,entryPoints:['arena/survey-worker-entry.mjs'],platform:'browser',format:'iife',write:false})
const bundle=await build({...common,entryPoints:['arena/main.mjs'],platform:'browser',loader:{'.css':'text'},define:{__SURVEY_WORKER_CODE__:JSON.stringify(workerBundle.outputFiles[0].text)},write:false})
const script=bundle.outputFiles[0].text
const html=read('play.html').replace('/*ARENA_CSS*/',()=>['play','panel','responsive','chart'].map(file=>read(file+'.css')).join('\n'))
  .replace('ASSET_PATHS',JSON.stringify(paths)).replace('ARENA_JS',write(script,'js'))
if(/\/Users\/|\.blend\b|model\/gltf-binary|\.glb\b/.test(html+script))throw Error('Private source in game')
fs.writeFileSync(path.join(site,'play.html'),html)
