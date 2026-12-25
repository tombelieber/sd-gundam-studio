function isNonRetryableStatus(status){
  return Number.isInteger(status)&&status>=400&&status<500&&status!==408&&status!==429
}

function createTimeoutError(timeoutMs){
  return Object.assign(new Error(`Asset fetch timed out after ${timeoutMs}ms`),{
    name:'TimeoutError',
    code:'ASSET_FETCH_TIMEOUT'
  })
}

function withAttemptTimeout(run,timeoutMs,outerSignal,hardTimeoutMs=0){
  if(!(timeoutMs>0))return Promise.resolve().then(()=>run(outerSignal,()=>{}))
  const controller=typeof AbortController==='function'?new AbortController():null
  const onOuterAbort=()=>controller?.abort(outerSignal.reason)
  outerSignal?.addEventListener?.('abort',onOuterAbort,{once:true})
  const ceilingMs=hardTimeoutMs>timeoutMs?hardTimeoutMs:0
  let stallTimer=null
  let hardTimer=null
  let timedOutMs=0
  let settled=false
  let rejectTimeout=null
  const triggerTimeout=ms=>{
    if(settled)return
    settled=true
    timedOutMs=ms
    const err=createTimeoutError(ms)
    controller?.abort(err)
    rejectTimeout?.(err)
  }
  const armStallTimer=()=>{
    if(settled)return
    if(stallTimer!==null)clearTimeout(stallTimer)
    stallTimer=setTimeout(()=>triggerTimeout(timeoutMs),timeoutMs)
  }
  const touchProgress=()=>{
    if(settled||!(ceilingMs>0))return
    armStallTimer()
  }
  const timeoutPromise=new Promise((_,reject)=>{
    rejectTimeout=reject
    armStallTimer()
    if(ceilingMs>0){
      hardTimer=setTimeout(()=>triggerTimeout(ceilingMs),ceilingMs)
    }
  })
  return Promise.race([
    Promise.resolve().then(()=>run(controller?.signal??outerSignal,touchProgress)),
    timeoutPromise
  ]).catch(error=>{
    if(timedOutMs>0)throw createTimeoutError(timedOutMs)
    throw error
  }).finally(()=>{
    settled=true
    if(stallTimer!==null)clearTimeout(stallTimer)
    if(hardTimer!==null)clearTimeout(hardTimer)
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
  hardTimeoutMs=0,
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
      return await withAttemptTimeout(load,attemptTimeout,signal,hardTimeoutMs)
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
