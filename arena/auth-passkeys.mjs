import {
  generateAuthenticationOptions,generateRegistrationOptions,
  verifyAuthenticationResponse,verifyRegistrationResponse,
} from '@simplewebauthn/server'
import {
  decodeAttestationObject,decodeClientDataJSON,decodeCredentialPublicKey,isoBase64URL
} from '@simplewebauthn/server/helpers'

const ES256=-7
const encoded=(value,limit)=>typeof value==='string' && value.length<=limit && /^[A-Za-z0-9_-]+$/.test(value)

export function registrationOptions(origin,name) {
  return generateRegistrationOptions({
    rpName:'SD Gundam Studio',rpID:new URL(origin).hostname,userName:name,userDisplayName:name,
    userID:crypto.getRandomValues(new Uint8Array(32)),
    timeout:90000,attestationType:'none',supportedAlgorithmIDs:[ES256],
    authenticatorSelection:{residentKey:'required',userVerification:'required'}
  })
}

export function loginOptions(origin) {
  return generateAuthenticationOptions({
    rpID:new URL(origin).hostname,userVerification:'required',timeout:90000
  })
}

function checks(origin,challenge,response) {
  if(response?.type!=='public-key'||!encoded(response.id,1366)||response.id!==response.rawId ||
    !encoded(response.response?.clientDataJSON,4096))throw Error('Invalid credential')
  const client=decodeClientDataJSON(response.response.clientDataJSON)
  if(client.crossOrigin||client.topOrigin!==undefined)throw Error('Unexpected cross-origin ceremony')
  return {response,expectedChallenge:challenge,expectedOrigin:origin,
    expectedRPID:new URL(origin).hostname,requireUserVerification:true}
}

export async function enrol(origin,challenge,response) {
  const params=checks(origin,challenge,response)
  const object=response.response.attestationObject
  if(!encoded(object,8192)||response.clientExtensionResults?.credProps?.rk===false)return null
  // We never request attestation. Reject other formats before dispatching
  // to a vendor certificate verifier.
  if(decodeAttestationObject(isoBase64URL.toBuffer(object)).get('fmt')!=='none')return null
  const {verified,registrationInfo:info}=await verifyRegistrationResponse({...params,requireUserPresence:true,supportedAlgorithmIDs:[ES256]})
  if(!verified||!info?.userVerified||info.fmt!=='none'||info.origin!==origin||info.rpID!==params.expectedRPID)return null
  const key=info.credential
  if(key.id!==response.id||key.publicKey.length>512)return null
  const cose=decodeCredentialPublicKey(key.publicKey)
  // The EC2 coordinate pair is public. The optional d field (-4) is private
  // and must never be included in stored credential data.
  if(!(cose instanceof Map)||cose.has(-4)||cose.get(1)!==2||cose.get(3)!==ES256||cose.get(-1)!==1)return null
  const x=cose.get(-2),y=cose.get(-3)
  if(!(x instanceof Uint8Array)||!(y instanceof Uint8Array)||x.length!==32||y.length!==32)return null
  await crypto.subtle.importKey('raw',new Uint8Array([4,...x,...y]),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  return key
}

export async function authenticate(origin,challenge,response,record) {
  const params=checks(origin,challenge,response)
  const {authenticatorData,userHandle,signature}=response.response
  if(!record||record.id!==response.id||record.handle!==userHandle||
    !encoded(authenticatorData,4096)||!encoded(signature,128))return null
  const {verified,authenticationInfo:info}=await verifyAuthenticationResponse({...params,credential:record})
  if(!verified||!info?.userVerified||info.credentialID!==record.id||info.origin!==origin||info.rpID!==params.expectedRPID)return null
  return {...record,counter:info.newCounter}
}
