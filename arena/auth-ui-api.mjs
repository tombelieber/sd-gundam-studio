import {credentialFor,canUsePasskeys} from './auth-ui-key.mjs'
import {cleanName} from './options.mjs'
import {validTag} from './auth-binding.mjs'

const actions=new Set(['session','login','register','logout','rename','guest'])
const errors=new Set(['invalid','expired','unverified','rate','unavailable','maintenance','paused'])
const fail=code=>Object.assign(new Error(code),{code})

function parsePilot(data,action){
  if(!data||data.error)throw fail('unavailable')
  const google=typeof data.google==='boolean'?{google:data.google}:{}
  if(data.pilot===null&&(action==='session'||action==='logout'))return {pilot:null,...google}
  const name=data.pilot?.name
  if(action==='logout'||typeof name!=='string'||!name||cleanName(name)!==name||
    !Number.isSafeInteger(data.expiresAt))throw fail('unavailable')
  if(data.expiresAt<=Date.now())throw fail('expired')
  const {region,binding}=data
  const guest=data.pilot?.guest===true
  if(region!==undefined&&!['apac','wnam','enam','weur'].includes(region))throw fail('unavailable')
  if(binding!==undefined&&!validTag(binding))throw fail('unavailable')
  return {pilot:{name,...(guest&&{guest:true}),...(region!==undefined&&{region}),...(binding!==undefined&&{binding})},expiresAt:data.expiresAt,...google}
}

async function callApi(path,signal,body){
  if(signal?.aborted)throw signal.reason
  const controller=new AbortController()
  const abort=()=>controller.abort()
  signal?.addEventListener('abort',abort,{once:true})
  const timer=setTimeout(abort,9000)
  const init={
    cache:'no-store',credentials:'same-origin',redirect:'error',
    referrerPolicy:'no-referrer',signal:controller.signal
  }
  if(body!==undefined){
    init.method='POST'
    init.headers={'Content-Type':'application/json'}
    init.body=JSON.stringify(body)
  }
  try{
    const response=await fetch(path,init)
    if(response.redirected)throw fail('unavailable')
    const data=await response.json()
    if(controller.signal.aborted)throw fail('unavailable')
    if(!response.ok||data?.error)throw fail(errors.has(data?.error)?data.error:'unavailable')
    return data
  }catch(error){
    if(signal?.aborted)throw signal.reason
    if(errors.has(error.code))throw error
    throw fail('unavailable')
  }finally{
    clearTimeout(timer)
    signal?.removeEventListener('abort',abort)
  }
}

export async function requestPilot(action,signal,name){
  if(!actions.has(action))throw fail('invalid')
  if(action==='session')return parsePilot(await callApi('/auth/session',signal),action)
  if(action==='guest')return parsePilot(await callApi('/auth/guest',signal,{}),action)
  if(action==='logout')return parsePilot(await callApi('/auth/logout',signal,{}),action)
  if(action==='rename'){
    if(!name||name!==cleanName(name))throw fail('invalid')
    return parsePilot(await callApi('/auth/profile',signal,{name}),action)
  }
  if(action==='register'&&(!name||name!==cleanName(name)))throw fail('invalid')
  if(!canUsePasskeys())throw new DOMException('Passkeys unavailable','NotSupportedError')
  const base='/auth/'+action
  const {options,flow}=await callApi(base+'/options',signal,action==='register'?{name}:{})??{}
  if(typeof flow!=='string'||!flow||typeof options?.challenge!=='string')throw fail('unavailable')
  const credential=await credentialFor(action,options,signal)
  if(!credential)throw fail('unverified')
  return parsePilot(await callApi(base+'/verify',signal,{credential,flow}),action)
}
