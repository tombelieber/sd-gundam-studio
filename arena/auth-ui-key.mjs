import {
  WebAuthnAbortService, browserSupportsWebAuthn, startAuthentication, startRegistration
} from '@simplewebauthn/browser'
import {sanitizeAnalyticsReason} from './analytics-client.mjs'

export const PASSTHROUGH_ERROR_CODE = 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY'

const nonEmptyStr = value => (typeof value === 'string' && value.trim() ? value.trim() : '')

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
  const cause=error.cause&&typeof error.cause==='object'?error.cause:null
  const errCode=nonEmptyStr(error.code)
  const errName=nonEmptyStr(error.name)
  const causeCode=nonEmptyStr(cause?.code)
  const causeName=nonEmptyStr(cause?.name)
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
