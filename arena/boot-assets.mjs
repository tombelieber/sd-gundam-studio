function isNonRetryableStatus(status){
  return Number.isInteger(status)&&status>=400&&status<500&&status!==408&&status!==429
}

function createTimeoutError(timeoutMs){
  return Object.assign(new Error(`Asset fetch timed out after ${timeoutMs}ms`),{
    name:'TimeoutError',
    code:'ASSET_FETCH_TIMEOUT'
  })
}

function withAttemptTimeout(run,timeoutMs,outerSignal){
  if(!(timeoutMs>0))return Promise.resolve().then(()=>run(outerSignal))
  const controller=typeof AbortController==='function'?new AbortController():null
  const onOuterAbort=()=>controller?.abort(outerSignal.reason)
  outerSignal?.addEventListener?.('abort',onOuterAbort,{once:true})
  let timer=null
  let timedOut=false
  const timeoutPromise=new Promise((_,reject)=>{
    timer=setTimeout(()=>{
      timedOut=true
      const err=createTimeoutError(timeoutMs)
      controller?.abort(err)
      reject(err)
    },timeoutMs)
  })
  return Promise.race([
    Promise.resolve().then(()=>run(controller?.signal??outerSignal)),
    timeoutPromise
  ]).catch(error=>{
    if(timedOut)throw createTimeoutError(timeoutMs)
    throw error
  }).finally(()=>{
    if(timer!==null)clearTimeout(timer)
    outerSignal?.removeEventListener?.('abort',onOuterAbort)
  })
}

export async function retryLoad(load,{
  attempts=3,
  delayMs=250,
  maxDelayMs=2500,
  jitterRatio=0,
  timeoutMs=0,
  timeoutScale=1,
  maxTimeoutMs=0,
  tag='',
  signal,
  random=Math.random,
  sleep=ms=>new Promise(r=>setTimeout(r,ms))
}={}){
  for(let attempt=1;attempt<=attempts;attempt++){
    if(signal?.aborted){
      throw signal.reason||new DOMException('Stopped','AbortError')
    }
    const attemptTimeout=timeoutMs>0
      ?(timeoutScale>1
        ?Math.min(maxTimeoutMs>0?maxTimeoutMs:Infinity,Math.round(timeoutMs*(timeoutScale**(attempt-1))))
        :timeoutMs)
      :0
    try{
      return await withAttemptTimeout(load,attemptTimeout,signal)
    }catch(error){
      const callerAborted=!!signal?.aborted
      const status=error?.status
      if(callerAborted||error?.name==='AbortError'||error?.code==='WEBGL2_UNAVAILABLE'||
        error?.code==='CONTEXT_LOST'||isNonRetryableStatus(status)){
        if(tag&&error&&typeof error==='object'&&!error.asset)try{error.asset=tag}catch{}
        throw error
      }
      if(attempt===attempts){
        const tagged=Object.assign(new Error(error?.message||'Asset load failed',{cause:error}),{
          code:'ASSET_LOAD_FAILED'
        })
        if(Number.isInteger(status))tagged.status=status
        if(tag)tagged.asset=tag
        throw tagged
      }
      const expDelay=Math.min(maxDelayMs,delayMs*(2**(attempt-1)))
      const jitter=jitterRatio>0?1+(random()*2-1)*jitterRatio:1
      await sleep(Math.max(0,Math.round(expDelay*jitter)))
    }
  }
}
