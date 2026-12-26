import test from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {join,posix} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const skip=new Set(['node_modules','output','.git'])

function* sources(dir=''){
  for(const entry of readdirSync(join(root,dir),{withFileTypes:true})){
    const path=posix.join(dir,entry.name)
    if(entry.isDirectory()){
      if(!skip.has(entry.name))yield* sources(path)
    }else if(entry.isFile()&&/\.m?js$/.test(entry.name)&&!entry.name.includes('.test.')){
      yield path
    }
  }
}

function violations(path,source){
  const errors=[]
  if(source.includes('Check your connection and WebGL 2 support.'))errors.push('vague WebGL 2 message')
  const code=source.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,' ')
  if(path!=='arena/webgl-context.mjs'&&/\bnew\s+(?:[\w$]+\s*\.\s*)*WebGLRenderer\s*\(/.test(code)){
    errors.push('use createRenderer')
  }
  if(/\bPerspectiveCamera\s*\((?:[^(),;]|\([^()]*\))*,\s*\(*\s*(?:window\s*\.\s*)?innerWidth\s*\/\s*(?:window\s*\.\s*)?innerHeight\b/.test(code)){
    errors.push('clamp camera dimensions')
  }
  return errors.map(error=>path+': '+error)
}

test('Studio sources use shared WebGL setup, safe camera aspects and actionable errors',()=>{
  const errors=[]
  for(const path of sources())errors.push(...violations(path,readFileSync(join(root,path),'utf8')))
  assert.deepEqual(errors,[])
})

test('binary asset decoders avoid redundant whole-buffer slice copies',()=>{
  for(const path of ['arena/model.mjs','arena/survey-format.mjs','arena/survey-header.mjs']){
    const src=readFileSync(join(root,path),'utf8')
    const code=src.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,' ')
    assert.equal(/\b(?:data|mesh|bytes)\s*\.\s*slice\s*\(/.test(code),false,path+': unexpected .slice() copy on binary payload')
  }
})

test('WebGL guard distinguishes executable calls from comments and literal examples',()=>{
  const path='viewer.js'
  const renderer='new T.WebGLRenderer({context})'
  const camera='new PerspectiveCamera(fov(1,2), window.innerWidth / innerHeight, 1, 100)'
  assert.deepEqual(violations(path,`// ${renderer}
    /* ${camera} */ "${renderer}"; '${camera}'; \`${renderer}\``),[])
  assert.deepEqual(violations(path,`new /* comment */ T.WebGLRenderer({context})
    ${camera}
    'Check your connection and WebGL 2 support.'`),[
    'viewer.js: vague WebGL 2 message','viewer.js: use createRenderer','viewer.js: clamp camera dimensions'
  ])
})

test('production boot, auth, telemetry, and mobile freeze invariants stay locked',()=>{
  const read=rel=>readFileSync(join(root,rel),'utf8')
  const main=read('arena/main.mjs')
  const airspace=read('arena/airspace.mjs')
  const atmosphere=read('arena/atmosphere.mjs')
  const water=read('arena/water.mjs')
  const districts=read('arena/survey-districts.mjs')
  const authUi=read('arena/auth-ui.mjs')
  const authKey=read('arena/auth-ui-key.mjs')
  const authApi=read('arena/auth-ui-api.mjs')
  const hangar=read('arena/hangar.mjs')

  // 1. Error telemetry classification & numeric DOMException.code guard
  assert.ok(main.includes('classifyBootReason('),'main.mjs must classify boot_error via classifyBootReason')
  assert.ok(main.includes('extractBootDetail('),'main.mjs must attach zero-PII error_detail on boot_error')
  assert.ok(main.includes('boot_stage:'),'main.mjs must attach boot_stage on boot_error')
  assert.ok(main.includes('createBootErrorGate('),'main.mjs must deduplicate boot_error via createBootErrorGate')
  assert.equal(/analytics\.track\(\s*['"]boot_error['"][^)]*error\?\.name/.test(main),false,'boot_error must not log raw error?.name')
  for(const [name,src] of [['auth-ui.mjs',authUi],['hangar.mjs',hangar]]){
    assert.equal(/(?:error|err)\?\.code\s*\|\|/.test(src),false,name+': bare error?.code || leaks numeric DOMException.code')
  }

  // 2. WebGL2 context-loss recovery & degraded-GPU / zero-recompile guards
  assert.ok(main.includes('webglcontextlost')&&main.includes('webglcontextrestored'),'main.mjs must handle webglcontextrestored')
  assert.ok(main.includes('recoverContext?.()')&&airspace.includes('recoverContext'),'airspace.mjs/main.mjs must rebuild targets on context restore')
  assert.ok(/\{\s*renderer\s*,\s*degraded(?:\s*,\s*desynchronized)?[^}]*\}\s*=\s*(?:arenaBackend|create(?:Arena)?Renderer)/.test(airspace),'airspace.mjs must honor degraded WebGL2/WebGPU flag')
  assert.ok(airspace.includes('keepHdrOnDrop:true')||airspace.includes('keepHdrOnDrop: true'),'airspace.mjs must keep HDR target on q:1->0 drop')

  // 3. Passkey passthrough, pre-options capability, & Worker await guards
  const authServer=read('arena/auth.mjs')
  const workerSrc=read('arena/worker.mjs')
  assert.ok(authKey.includes('ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY'),'auth-ui-key.mjs must unwrap SimpleWebAuthn passthrough errors')
  assert.ok(authApi.includes('canUsePasskeys()'),'auth-ui-api.mjs must check canUsePasskeys() before /options fetch')
  assert.ok(authServer.includes('await startGoogleAuth')&&authServer.includes('await finishGoogleAuth'),'auth.mjs must await Google OAuth handlers inside try/catch')
  assert.equal(/catch\s*\(\s*err\s*\)\s*\{[^}]*\bthrow\s+err\b/.test(workerSrc),false,'worker.mjs fetch must not re-throw uncaught scriptThrewException')

  // 4. Mobile freeze budget & telemetry delta guards
  const analyticsClient=read('arena/analytics-client.mjs')
  const telemetryClient=read('arena/telemetry-client.mjs')
  assert.ok(/SHADOW_SIZES\s*=\s*\[\s*512\s*,\s*1024\s*,\s*2048\s*\]/.test(atmosphere),'atmosphere.mjs must scale shadow map sizes by quality')
  assert.ok(atmosphere.includes('quality===0')&&atmosphere.includes('shadowMenu!==menu||!light.map'),'atmosphere.mjs must skip continuous q=0 flight shadow updates')
  assert.ok(analyticsClient.includes('localStorage.getItem(VISIT_KEY)')&&analyticsClient.includes('localStorage.setItem(VISIT_KEY,'),'analytics-client.mjs must persist VISIT_KEY in localStorage')
  assert.ok(analyticsClient.includes('sessionStorage.getItem(QA_KEY)')&&analyticsClient.includes('sessionStorage.setItem(QA_KEY,')&&!/localStorage\.(?:get|set|remove)Item\(\s*QA_KEY\b/.test(analyticsClient),'analytics-client.mjs must keep QA_KEY strictly in sessionStorage')
  assert.ok(telemetryClient.includes('intervalStats')&&telemetryClient.includes('commitInterval'),'telemetry-client.mjs must emit interval deltas, not cumulative totals')
  assert.ok(telemetryClient.includes("rep.verdict === 'smooth'")&&telemetryClient.includes("isSmooth ? 'smooth'")&&telemetryClient.includes("isSmooth ? ''"),'telemetry-client.mjs must preserve cause: smooth and clear tag when verdict is smooth')
  assert.ok(telemetryClient.includes('rep.total.p95 <= 25'),'telemetry-client.mjs fallback must use 25ms smooth p95 threshold')
  assert.ok(water.includes('coarseMobile')&&water.includes('<= 1'),'water.mjs must gate planar mirror on coarseMobile q<=1')
  assert.ok(districts.includes('coarseMobile')&&districts.includes('<= 1'),'survey-districts.mjs must gate 4K detail atlas on coarseMobile q<=1')
  const webglContext=read('arena/webgl-context.mjs')
  assert.ok(airspace.includes('warmBootAsync')&&airspace.includes('resolveRendererOptions({coarseMobile,lowGpu})')&&webglContext.includes('antialias:false'),'airspace.mjs must drop mobile MSAA backbuffer and pace shader warmup')
  assert.ok(webglContext.includes("powerPreference:'default',desynchronized:false"),'webgl-context.mjs must force default powerPreference and disable desynchronized on mobile/low-GPU')
  assert.ok(airspace.includes('Stage A')&&airspace.includes('Stage B')&&airspace.includes('rig0Url'),'airspace.mjs must stage rig0 loading before optional terrain orthophotos')
  const preparePrograms=read('arena/prepare-programs.mjs')
  assert.equal((preparePrograms.match(/isContextLost\?\.\(\)/g)||[]).length>=3,true,'prepare-programs.mjs must guard lost WebGL contexts on entry, per batch, and per program')
  assert.ok(workerSrc.includes("'X-Shard-Error': '1'"),'worker.mjs BattleRoom 503 catch must set X-Shard-Error header')
  assert.ok(main.includes('isLowGpuSession(')&&main.includes('markLowGpuSession('),'main.mjs must persist low-GPU safe mode after context_lost')
  assert.ok(main.includes('shouldAutoReloadContext(')&&main.includes('loadRecovery'),'main.mjs must guard auto-reload loops and render IAB boot recovery actions')
  assert.ok(webglContext.includes('isContextLost()'),'webgl-context.mjs must reject already-lost WebGL2 contexts before Renderer construction')
  assert.ok(
    airspace.includes('lod0!==models[initialUnit]?.lod?.[1]')&&airspace.includes('lod0!==seated?.mesh?.geometry'),
    'airspace.mjs must never clear index buffer on aliased mobile lod[0]===lod[1] geometry'
  )
})
