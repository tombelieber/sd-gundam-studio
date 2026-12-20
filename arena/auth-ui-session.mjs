import {validTag} from './auth-binding.mjs'

// Account data is display state. Only the worker can admit a room member.
// An earlier lookup cannot overwrite a passkey operation or resume its room.
export function sessionGate(request,update){
  let session,pending,controller,expiry,googleFlag=false,hydrated=false
  let sequence=0
  const current=()=>session?.expiresAt>Date.now()?session.pilot:null
  const googleEnabled=()=>googleFlag
  const stale=signal=>signal?.reason??new DOMException('Superseded','AbortError')
  function save(next){
    hydrated=true
    if(typeof next?.google==='boolean')googleFlag=next.google
    const previous=session?.pilot
    clearTimeout(expiry)
    session=next
    const pilot=current()
    if(previous?.name!==pilot?.name||Boolean(previous?.guest)!==Boolean(pilot?.guest)||previous?.binding!==pilot?.binding||previous?.region!==pilot?.region)update()
    if(pilot){
      expiry=setTimeout(()=>save(current()?session:null),Math.min(next.expiresAt-Date.now(),2147483647))
      expiry.unref?.()
    }
    return pilot
  }
  async function perform(action,signal,name){
    if(!['login','register','logout','rename','guest'].includes(action))throw new RangeError('Invalid action')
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
  // Only the just-verified host dialog can skip a second menu lookup.
  // A new request or a different login invalidates this callback immediately.
  function issueHostContinuation(pilot){
    const issuedSequence=sequence,issuedAt=performance.now()
    const fresh=validTag(pilot?.binding)&&!pilot?.guest&&pilot===current()&&!pending&&!controller
    let consumed=false
    return ()=>{
      if(consumed)return
      consumed=true
      if(!fresh||sequence!==issuedSequence||pending||controller||pilot!==current())return
      const elapsed=performance.now()-issuedAt
      if(elapsed>=0&&elapsed<=5000)return pilot
    }
  }
  return {current,googleEnabled,isHydrated:()=>hydrated,refresh,verify,perform,issueHostContinuation}
}
