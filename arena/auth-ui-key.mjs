import {
  WebAuthnAbortService, browserSupportsWebAuthn, startAuthentication, startRegistration
} from '@simplewebauthn/browser'

export async function credentialFor(action,optionsJSON,signal){
  if(signal?.aborted)throw signal.reason
  if(!browserSupportsWebAuthn()||!navigator.credentials)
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
