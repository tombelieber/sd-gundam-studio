const SAFE_REASON_RE=/^[A-Za-z0-9._:-]{1,80}$/

function sanitizeBootToken(raw,fallback='init_failed',maxLen=64){
  const cleaned=String(raw||'').trim().replace(/[^A-Za-z0-9._:-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,maxLen)
  return SAFE_REASON_RE.test(cleaned)?cleaned:fallback
}

function stripSensitiveText(raw){
  return String(raw||'')
    .replace(/https?:\/\/\S+/gi,'')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,'')
    .replace(/(?:\/[A-Za-z0-9._-]+){2,}/g,'')
    .replace(/\b\d{5,}\b/g,'')
    .trim()
}

export function collectErrorChain(error,maxDepth=5){
  const chain=[]
  const seen=new Set()
  let cur=error
  while(cur&&typeof cur==='object'&&!seen.has(cur)&&chain.length<maxDepth){
    seen.add(cur)
    chain.push(cur)
    cur=cur.cause
  }
  return chain
}

function readStatus(error){
  const chain=collectErrorChain(error)
  for(const item of chain){
    const s=item?.status
    if(Number.isInteger(s)&&s>=100&&s<=599)return s
  }
  const text=chain.map(item=>item?.message||'').join(' ')
  const match=text.match(/\bHTTP\s+([45]\d{2})\b|\b([45]\d{2})\b(?=\s+(?:not found|error|unavailable|gateway|bad))/i)
  const parsed=match?Number(match[1]||match[2]):NaN
  return Number.isInteger(parsed)&&parsed>=400&&parsed<=599?parsed:null
}

export function isContextLossBlocked(error){
  const chain=collectErrorChain(error)
  for(const item of chain){
    if(item?.blocked===true)return true
    const text=`${typeof item?.reason==='string'?item.reason:''} ${typeof item?.message==='string'?item.message:''}`
    if(/context\s*loss.*blocked|was\s*blocked/i.test(text))return true
  }
  return false
}

export function classifyBootReason(error,{online=true,contextLost=false}={}){
  const chain=collectErrorChain(error)
  const codes=chain.map(item=>typeof item?.code==='string'?item.code.trim().toUpperCase():'').filter(Boolean)
  const names=chain.map(item=>typeof item?.name==='string'?item.name.trim():'').filter(Boolean)
  const message=chain.map(item=>typeof item?.message==='string'?item.message:'').join(' ').trim()
  const hasCode=target=>codes.includes(target)
  const hasName=target=>names.includes(target)
  const hasTypeError=chain.some(item=>item instanceof TypeError)
  if(contextLost===true||hasCode('CONTEXT_LOST')||/context\s*lost|contextlost/i.test(message)||
    /argument\s+\d+.*shader.*webgl|must be an instance of webgl(?:shader|program)|not of type ['"]?webgl(?:shader|program|buffer|texture|framebuffer|renderbuffer|uniformlocation)|failed to execute ['"]?(?:shadersource|attachshader|compileshader|linkprogram|useprogram|getshaderparameter|getprogramparameter)['"]?/i.test(message))return 'context_lost'
  if(hasCode('WEBGL2_UNAVAILABLE')||/webgl|context/i.test(message))return 'webgl_unavailable'
  if(hasCode('OUT_OF_MEMORY')||/out of memory|\boom\b|allocation failed|array\s*buffer.*memory|could not allocate/i.test(message)||
    hasName('RangeError')&&/memory|alloc|size/i.test(message))return 'out_of_memory'
  if(hasCode('SHADER_COMPILE_FAILED')||/shader|compile|program\s*link|glsl/i.test(message))return 'shader_compile'
  if(hasCode('NETWORK_OFFLINE')||(!online&&(hasCode('ASSET_LOAD_FAILED')||hasCode('ASSET_FETCH_TIMEOUT')||
    hasTypeError||/fetch|network|load|unavailable|offline/i.test(message))))
    return 'network_offline'
  if(hasCode('ASSET_FETCH_TIMEOUT')||hasName('TimeoutError')||/timed?\s*out|timeout/i.test(message))
    return 'asset_fetch_timeout'
  const status=readStatus(error)
  if(status)return `asset_fetch_${status}`
  if(/\bnot found\b/i.test(message))return 'asset_fetch_404'
  if(/decompression|gzip|corrupt|incomplete model|version mismatch/i.test(message))return 'asset_decompress'
  if(hasCode('ASSET_LOAD_FAILED')||(hasTypeError&&/fetch|network|load/i.test(message))||
    /unavailable|incomplete|network/i.test(message))return 'asset_load_failed'
  if(hasName('AbortError'))return 'init_aborted'
  const nonGenericCode=codes.find(c=>c!=='INIT_FAILED')
  if(nonGenericCode)return sanitizeBootToken(nonGenericCode.toLowerCase())
  const nonGenericName=names.find(n=>n!=='Error'&&n!=='TypeError')
  if(nonGenericName)return sanitizeBootToken(nonGenericName.toLowerCase())
  return 'init_failed'
}

function compactMessageToken(raw){
  const clean=stripSensitiveText(raw)
  if(!clean)return ''
  const safariEval=clean.match(/(null|undefined)\s+is not an object\s*\(evaluating\s+['"]?([^)'"]+)['"]?\)/i)
  if(safariEval){
    const kind=safariEval[1].toLowerCase()==='undefined'?'undef':'null'
    const expr=sanitizeBootToken(safariEval[2],'',36)
    return expr?`${kind}_eval_${expr}`:`${kind}_eval`
  }
  const v8Read=clean.match(/cannot read propert(?:y|ies) of (null|undefined)\s*\(reading\s+['"]?([^)'"]+)['"]?\)/i)
  if(v8Read){
    const kind=v8Read[1].toLowerCase()==='undefined'?'undef':'null'
    const prop=sanitizeBootToken(v8Read[2],'',36)
    return prop?`${kind}_read_${prop}`:`${kind}_read`
  }
  const legacyRead=clean.match(/cannot read propert(?:y|ies)\s+['"]?([^'"\s]+)['"]?\s+of\s+(null|undefined)/i)
  if(legacyRead){
    const kind=legacyRead[2].toLowerCase()==='undefined'?'undef':'null'
    const prop=sanitizeBootToken(legacyRead[1],'',36)
    return prop?`${kind}_read_${prop}`:`${kind}_read`
  }
  return sanitizeBootToken(clean.split(/\s+/).slice(0,6).join('_'),'',44)
}

function extractSafeStackHint(error){
  const stack=typeof error?.stack==='string'?error.stack:''
  if(!stack)return ''
  for(const line of stack.split('\n').slice(0,6)){
    const v8=line.match(/^\s*at\s+(?:new\s+)?([A-Za-z_$][A-Za-z0-9_$.]{0,36})\s+\(/)
    if(v8&&v8[1]!=='Object.anonymous')return sanitizeBootToken(v8[1],'',32)
    const wk=line.match(/^\s*([A-Za-z_$][A-Za-z0-9_$.]{0,36})@/)
    if(wk)return sanitizeBootToken(wk[1],'',32)
  }
  return ''
}

export function extractBootDetail(error){
  const chain=collectErrorChain(error)
  if(!chain.length)return ''
  const asset=chain.map(item=>typeof item?.asset==='string'?item.asset.trim():'').find(Boolean)
  const leaf=chain.at(-1)
  const webglErr=chain.find(item=>item?.code==='WEBGL2_UNAVAILABLE')
  if(webglErr){
    const parts=[]
    if(webglErr.webgl1)parts.push('webgl1_only')
    if(typeof webglErr.reason==='string'&&webglErr.reason.trim()){
      const clean=sanitizeBootToken(stripSensitiveText(webglErr.reason),'',48)
      if(clean)parts.push(clean)
    }
    return parts.length?sanitizeBootToken(parts.join(':'),'',80):''
  }
  const leafName=typeof leaf?.name==='string'&&leaf.name.trim()?leaf.name.trim():''
  const leafCode=typeof leaf?.code==='string'&&leaf.code.trim()?leaf.code.trim().toLowerCase():''
  const leafStatus=Number.isInteger(leaf?.status)?`http_${leaf.status}`:''
  const msgToken=compactMessageToken(leaf?.message||chain[0]?.message||'')
  const parts=[]
  if(asset)parts.push(sanitizeBootToken(asset,'',20))
  if(leafStatus)parts.push(leafStatus)
  else if(leafCode&&leafCode!=='asset_load_failed'&&leafCode!=='init_failed')parts.push(sanitizeBootToken(leafCode,'',32))
  else if(leafName&&leafName!=='Error')parts.push(sanitizeBootToken(leafName,'',28))
  if(msgToken&&!parts.some(p=>msgToken.toLowerCase().includes(p.toLowerCase())))parts.push(msgToken)
  if(!parts.length&&msgToken)parts.push(msgToken)
  if(!parts.length){
    const frameHint=extractSafeStackHint(leaf)||extractSafeStackHint(chain[0])
    if(frameHint)parts.push(`at_${frameHint}`)
    else if(leafName)parts.push(sanitizeBootToken(leafName.toLowerCase(),'',28))
  }
  return parts.length?sanitizeBootToken(parts.join(':'),'',80):''
}

export function describeBootError(error,t,env={}){
  const code=String(error?.code||'').toUpperCase()
  const message=error?.message||''
  const inApp=!!env?.inApp
  const platform=env?.platform||'other'
  const persistent=!!env?.persistent
  if(code==='CONTEXT_LOST'){
    if(inApp&&persistent){
      return {
        code:'CONTEXT_LOST',
        title:t('Graphics interrupted in in-app browser.','內置瀏覽器顯示中斷。'),
        detail:platform==='ios'
          ?t('Tap Reload, or tap ••• / Share → Open in Safari for stable 3D graphics.','請按重新載入，或點「•••」／分享 → 用 Safari 開啟以獲得穩定 3D 畫面。')
          :platform==='android'
            ?t('Tap Open in Chrome below, or tap Reload to try again.','請按下面「用 Chrome 開啟」，或按重新載入再試。')
            :t('Open this page in Safari or Chrome for stable 3D graphics, or tap Reload.','請用 Safari 或 Chrome 開啟以獲得穩定 3D 畫面，或按重新載入。')
      }
    }
    return {
      code:'CONTEXT_LOST',
      title:t('Graphics interrupted. Restoring…','顯示中斷，正在自動恢復…'),
      detail:t('Waiting for graphics driver. Tap Reload if this persists.','正等待圖像驅動程式恢復，如持續未恢復可按重新載入。')
    }
  }
  if(isContextLossBlocked(error))return {
    code:'WEBGL2_UNAVAILABLE',
    title:t('Graphics was paused after repeated resets.','3D 畫面因重複重設被瀏覽器暫停。'),
    detail:inApp
      ?(platform==='ios'
        ?t('Tap ••• or Share → Open in Safari, or copy the link below instead of reloading.','請點「•••」或分享 → 用 Safari 開啟，或複製下面連結開啟，而唔好重複重新載入。')
        :platform==='android'
          ?t('Tap Open in Chrome below instead of reloading this in-app browser.','請按下面「用 Chrome 開啟」，而唔好喺內置瀏覽器重複重新載入。')
          :t('Close and reopen this tab (or open in Chrome / Safari) instead of reloading.','請關閉並重新開啟呢個分頁（或改用 Chrome / Safari 開啟），而唔好重複重新載入。'))
      :t('Close and reopen this tab (or open in Chrome / Safari) instead of reloading.','請關閉並重新開啟呢個分頁（或改用 Chrome / Safari 開啟），而唔好重複重新載入。')
  }
  if(code==='WEBGL2_UNAVAILABLE'||/webgl|context/i.test(message)){
    if(inApp)return {
      code:'WEBGL2_UNAVAILABLE',
      title:t('This in-app browser could not start 3D graphics.','呢個內置瀏覽器未能啟動 3D 畫面。'),
      detail:platform==='ios'
        ?t('Tap ••• or Share → Open in Safari, or copy the link below.','請點「•••」或分享 → 用 Safari 開啟，或複製下面連結。')
        :platform==='android'
          ?t('Tap Open in Chrome below, or copy the link to open in Chrome.','請按下面「用 Chrome 開啟」，或複製連結用 Chrome 開啟。')
          :t('Open this page in Safari or Chrome for full 3D support.','請用 Safari 或 Chrome 開啟以支援完整 3D 畫面。')
    }
    return {
      code:'WEBGL2_UNAVAILABLE',
      title:t('WebGL 2 is unavailable in this browser.','瀏覽器未能啟用 WebGL 2。'),
      detail:t('Enable Graphics Acceleration in browser settings, then relaunch your browser.','請喺瀏覽器設定開啟「圖像加速」，再重新啟動瀏覽器。')
    }
  }
  if(code==='SHADER_COMPILE_FAILED')return {
    code:'SHADER_COMPILE_FAILED',
    title:t('Could not compile 3D shaders.','未能編譯 3D 著色器。'),
    detail:t('Try reloading or switching to a lower graphics setting.','請嘗試重新載入或降低畫質設定。')
  }
  if(code==='NETWORK_OFFLINE')return {
    code:'NETWORK_OFFLINE',
    title:t('You appear to be offline.','似乎未連接網絡。'),
    detail:t('Reconnect to the internet — the game will reload automatically.','請重新連線，遊戲會自動重新載入。')
  }
  if(code==='ASSET_FETCH_TIMEOUT')return {
    code:'ASSET_FETCH_TIMEOUT',
    title:t('Game asset download timed out.','下載遊戲檔案逾時。'),
    detail:t('Check your connection speed and tap Reload.','請檢查網絡速度，再按重新載入。')
  }
  if(code==='ASSET_LOAD_FAILED'||(error instanceof TypeError&&/fetch|network|load/i.test(message))||
    /unavailable|incomplete|network/i.test(message))return {
    code:'ASSET_LOAD_FAILED',
    title:t('Could not download game assets.','未能下載遊戲檔案。'),
    detail:t('Check your connection and tap Reload.','請檢查網絡連線，再按重新載入。')
  }
  return {
    code:'INIT_FAILED',
    title:t('Could not start 3D graphics.','未能啟動 3D 畫面。'),
    detail:t('Reload the page or update your browser.','請重新載入頁面或更新瀏覽器。')
  }
}

export const LOW_GPU_KEY='sdGundamLowGpuAt'
export const LOW_GPU_TTL_MS=30*60_000

export function markLowGpuSession(storage=globalThis.sessionStorage,now=Date.now()){
  try{storage?.setItem?.(LOW_GPU_KEY,String(now))}catch{}
}

export function isLowGpuSession(storage=globalThis.sessionStorage,now=Date.now(),ttlMs=LOW_GPU_TTL_MS){
  try{
    const raw=storage?.getItem?.(LOW_GPU_KEY)
    if(!raw)return false
    const prev=Number(raw)
    if(Number.isFinite(prev)&&now-prev>=0&&now-prev<ttlMs)return true
    try{storage?.removeItem?.(LOW_GPU_KEY)}catch{}
    return false
  }catch{return false}
}

export function shouldAutoReloadContext({hasGame=false,blocked=false,startedLowGpu=false,hidden=false,canAutoReload=false}={}){
  if(hasGame||blocked||startedLowGpu||hidden||!canAutoReload)return false
  return true
}

export function shouldAutoReloadOnRestore({blocked=false,startedLowGpu=false,hidden=false,canAutoReload=false}={}){
  if(blocked||startedLowGpu||hidden||!canAutoReload)return false
  return true
}

export function createBootErrorGate({hiddenGraceMs=2500}={}){
  let bootFailed=false
  let contextLost=false
  let contextLostTracked=false
  let wasHidden=false
  let visibleSince=null
  return {
    isContextLost:()=>contextLost,
    isBootFailed:()=>bootFailed,
    onVisibilityChange(hidden,now=Date.now()){
      if(hidden){
        wasHidden=true
        visibleSince=null
      }else if(wasHidden){
        wasHidden=false
        visibleSince=now
      }
    },
    onContextLost({hidden=false,hasGame=false,now=Date.now()}={}){
      if(bootFailed&&!hasGame)return {ignore:true,track:false}
      const alreadyLost=contextLost
      contextLost=true
      const resumeFromHidden=!hidden&&visibleSince!==null&&(now-visibleSince)<=hiddenGraceMs
      const track=!hidden&&!alreadyLost&&!resumeFromHidden
      if(track&&!hasGame)contextLostTracked=true
      return resumeFromHidden?{ignore:false,track:false,resumeFromHidden:true}:{ignore:false,track}
    },
    onContextRestored(){
      contextLost=false
      contextLostTracked=false
    },
    onInitError(reason,{hidden=false}={}){
      bootFailed=true
      if(reason==='context_lost'&&(contextLost||contextLostTracked||hidden)){
        return {track:false,showUi:!contextLost}
      }
      return {track:true,showUi:true}
    }
  }
}
