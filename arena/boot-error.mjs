const SAFE_REASON_RE=/^[A-Za-z0-9._:-]{1,80}$/

function sanitizeBootToken(raw){
  const cleaned=String(raw||'').trim().replace(/[^A-Za-z0-9._:-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,64)
  return SAFE_REASON_RE.test(cleaned)?cleaned:'init_failed'
}

function readStatus(error){
  const direct=error?.status
  if(Number.isInteger(direct)&&direct>=100&&direct<=599)return direct
  const nested=error?.cause?.status
  if(Number.isInteger(nested)&&nested>=100&&nested<=599)return nested
  const text=`${error?.message||''} ${error?.cause?.message||''}`
  const match=text.match(/\bHTTP\s+([45]\d{2})\b|\b([45]\d{2})\b(?=\s+(?:not found|error|unavailable|gateway|bad))/i)
  const parsed=match?Number(match[1]||match[2]):NaN
  return Number.isInteger(parsed)&&parsed>=400&&parsed<=599?parsed:null
}

export function classifyBootReason(error,{online=true}={}){
  const code=String(error?.code||error?.cause?.code||'').toUpperCase()
  const name=String(error?.name||'')
  const causeName=String(error?.cause?.name||'')
  const message=`${error?.message||''} ${error?.cause?.message||''}`.trim()
  if(code==='CONTEXT_LOST'||/context\s*lost|contextlost/i.test(message))return 'context_lost'
  if(code==='WEBGL2_UNAVAILABLE'||/webgl|context/i.test(message))return 'webgl_unavailable'
  if(code==='OUT_OF_MEMORY'||/out of memory|\boom\b|allocation failed|array\s*buffer.*memory|could not allocate/i.test(message)||
    (name==='RangeError'||causeName==='RangeError')&&/memory|alloc|size/i.test(message))return 'out_of_memory'
  if(code==='SHADER_COMPILE_FAILED'||/shader|compile|program\s*link|glsl/i.test(message))return 'shader_compile'
  if(code==='NETWORK_OFFLINE'||(!online&&(code==='ASSET_LOAD_FAILED'||code==='ASSET_FETCH_TIMEOUT'||
    error instanceof TypeError||error?.cause instanceof TypeError||/fetch|network|load|unavailable|offline/i.test(message))))
    return 'network_offline'
  if(code==='ASSET_FETCH_TIMEOUT'||name==='TimeoutError'||causeName==='TimeoutError'||/timed?\s*out|timeout/i.test(message))
    return 'asset_fetch_timeout'
  const status=readStatus(error)
  if(status)return `asset_fetch_${status}`
  if(/\bnot found\b/i.test(message))return 'asset_fetch_404'
  if(/decompression|gzip|corrupt|incomplete model|version mismatch/i.test(message))return 'asset_decompress'
  if(code==='ASSET_LOAD_FAILED'||(error instanceof TypeError&&/fetch|network|load/i.test(message))||
    (error?.cause instanceof TypeError&&/fetch|network|load/i.test(message))||
    /unavailable|incomplete|network/i.test(message))return 'asset_load_failed'
  if(name==='AbortError'||causeName==='AbortError')return 'init_aborted'
  if(code&&code!=='INIT_FAILED')return sanitizeBootToken(code.toLowerCase())
  if(name&&name!=='Error'&&name!=='TypeError')return sanitizeBootToken(name.toLowerCase())
  return 'init_failed'
}

export function describeBootError(error,t){
  const code=String(error?.code||'').toUpperCase()
  const message=error?.message||''
  if(code==='CONTEXT_LOST')return {
    code:'CONTEXT_LOST',
    title:t('Graphics interrupted. Restoring…','顯示中斷，正在自動恢復…'),
    detail:t('Waiting for graphics driver. Tap Reload if this persists.','正等待圖像驅動程式恢復，如持續未恢復可按重新載入。')
  }
  if(code==='WEBGL2_UNAVAILABLE'||/webgl|context/i.test(message))return {
    code:'WEBGL2_UNAVAILABLE',
    title:t('WebGL 2 is unavailable in this browser.','瀏覽器未能啟用 WebGL 2。'),
    detail:t('Enable Graphics Acceleration in browser settings, then relaunch your browser.','請喺瀏覽器設定開啟「圖像加速」，再重新啟動瀏覽器。')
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

export function createBootErrorGate(){
  let bootFailed=false
  let contextLost=false
  let contextLostTracked=false
  return {
    isContextLost:()=>contextLost,
    isBootFailed:()=>bootFailed,
    onContextLost({hidden=false,hasGame=false}={}){
      if(bootFailed&&!hasGame)return {ignore:true,track:false}
      const alreadyLost=contextLost
      contextLost=true
      const track=!hidden&&!alreadyLost
      if(track&&!hasGame)contextLostTracked=true
      return {ignore:false,track}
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
