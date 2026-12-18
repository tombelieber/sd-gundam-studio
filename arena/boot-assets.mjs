export async function retryLoad(load,{attempts=3,delayMs=250,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  for(let attempt=1;attempt<=attempts;attempt++){
    try{
      return await load()
    }catch(error){
      if(error?.name==='AbortError'||error?.code==='WEBGL2_UNAVAILABLE')throw error
      if(attempt===attempts){
        throw Object.assign(new Error(error?.message||'Asset load failed',{cause:error}),{code:'ASSET_LOAD_FAILED'})
      }
      await sleep(delayMs*attempt)
    }
  }
}
