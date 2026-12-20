import {
  WebAuthnAbortService, browserSupportsWebAuthn, startAuthentication, startRegistration
} from '@simplewebauthn/browser'
import {sanitizeAnalyticsReason} from './analytics-client.mjs'

export const PASSTHROUGH_ERROR_CODE = 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY'

const nonEmptyStr = value => (typeof value === 'string' && value.trim() ? value.trim() : '')

let sessionPasskeyBlocked = false
export function markPasskeySessionBlocked() {
  sessionPasskeyBlocked = true
}
export function isPasskeySessionBlocked() {
  return sessionPasskeyBlocked
}
export function resetPasskeySessionBlocked() {
  sessionPasskeyBlocked = false
}

export function unwrapAuthError(error){
  if(!error||typeof error!=='object'){
    return {
      name:'',
      code:'',
      causeName:'',
      causeCode:'',
      isPassthrough:false,
      reason:sanitizeAnalyticsReason(typeof error==='string'?error:'')
    }
  }
  const chain=[]
  const seen=new Set()
  let cur=error
  while(cur&&typeof cur==='object'&&!seen.has(cur)&&chain.length<5){
    seen.add(cur)
    chain.push(cur)
    cur=cur.cause
  }
  const errCode=nonEmptyStr(error.code)
  const errName=nonEmptyStr(error.name)
  const causes=chain.slice(1)
  const causeCode=causes.map(c=>nonEmptyStr(c?.code)).find(c=>c&&c!==PASSTHROUGH_ERROR_CODE)||''
  const causeName=causes.map(c=>nonEmptyStr(c?.name)).find(n=>n&&n!=='WebAuthnError'&&n!=='Error')
    ||causes.map(c=>nonEmptyStr(c?.name)).find(Boolean)||''
  const isPassthrough=errCode===PASSTHROUGH_ERROR_CODE
  const rawReason=isPassthrough
    ?(causeName||causeCode||errCode||errName)
    :(errCode||causeCode||causeName||errName)
  return {
    name:causeName||errName,
    code:isPassthrough?(causeCode||''):errCode,
    causeName,
    causeCode,
    isPassthrough,
    reason:sanitizeAnalyticsReason(rawReason)
  }
}

export function canUsePasskeys(){
  if(globalThis.isSecureContext===false)return false
  return browserSupportsWebAuthn()&&typeof globalThis.navigator!=='undefined'&&!!globalThis.navigator.credentials
}

export async function credentialFor(action,optionsJSON,signal){
  if(signal?.aborted)throw signal.reason
  if(!canUsePasskeys())
    throw new DOMException('Passkeys unavailable','NotSupportedError')
  const cancel=()=>WebAuthnAbortService.cancelCeremony()
  signal?.addEventListener('abort',cancel,{once:true})
  try{
    const start=action==='register'?startRegistration:startAuthentication
    return await start({optionsJSON})
  }finally{
    signal?.removeEventListener('abort',cancel)
  }
}
