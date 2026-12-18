// Account data is display state. Only the worker can admit a room member.
// An earlier lookup cannot overwrite a passkey operation or resume its room.
export function sessionGate(request,update){
  let session,pending,controller,expiry
  let sequence=0
  const current=()=>session?.expiresAt>Date.now()?session.pilot:null
  const stale=signal=>signal?.reason??new DOMException('Superseded','AbortError')
  function save(next){
    const previous=session?.pilot?.name
    clearTimeout(expiry)
    session=next
    const pilot=current()
    if(previous!==pilot?.name)update()
    if(pilot){
      expiry=setTimeout(()=>save(current()?session:null),Math.min(next.expiresAt-Date.now(),2147483647))
      expiry.unref?.()
    }
    return pilot
  }
  async function perform(action,signal,name){
    if(!['login','register','logout'].includes(action))throw new RangeError('Invalid action')
    if(signal?.aborted)throw stale(signal)
    const id=++sequence
    controller?.abort()
    const call=controller=new AbortController()
    const abort=()=>call.abort()
    signal?.addEventListener('abort',abort,{once:true})
    try{
      const data=await request(action,call.signal,name)
      if(id!==sequence||call.signal.aborted)throw stale(call.signal)
      const pilot=save(data)
      if(action!=='logout'&&!pilot)throw Object.assign(new Error('expired'),{code:'expired'})
      return pilot
    }finally{
      signal?.removeEventListener('abort',abort)
      if(id===sequence)controller=null
    }
  }
  function refresh(){
    if(controller&&!controller.signal.aborted)return Promise.reject(stale())
    if(pending?.id===sequence)return pending.promise
    const id=++sequence
    const promise=request('session').then(next=>{
      if(id!==sequence)throw stale()
      return save(next)
    }).finally(()=>{
      if(pending?.id===id)pending=null
    })
    pending={id,promise}
    return promise
  }
  async function verify(signal){
    if(signal.aborted)throw stale(signal)
    const pilot=await refresh()
    if(signal.aborted)throw stale(signal)
    return pilot
  }
  return {current,refresh,verify,perform}
}
