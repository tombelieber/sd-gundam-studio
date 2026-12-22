const bodyLimit=12*1024
const cookiePattern=/^[0-9a-f]{64}$/
const jsonType=/^\s*application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?\s*$/i
export const sessionSeconds=90*24*60*60
export const guestSessionSeconds=2*60*60
export const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
export const isToken=value=>typeof value==='string' && cookiePattern.test(value)
export const guestCookieName=site=>site.local?'Pilot-Guest-local':'__Host-Pilot-Guest'

export class HttpError extends Error {
  constructor(status) {
    super('Invalid request')
    this.status=status
  }
}

const PROD_ORIGIN='https://sd-gundam-studio.tomtang3.ai'
const LOCAL_HOST=/^(?:localhost|127\.0\.0\.1)$/

export function previewOrigin(env=null) {
  const raw=typeof env?.PREVIEW_ORIGIN==='string'?env.PREVIEW_ORIGIN.trim().replace(/\/+$/,''):''
  if(!raw||!raw.startsWith('https://'))return ''
  try{
    const parsed=new URL(raw)
    return parsed.protocol==='https:'&&parsed.origin===raw?parsed.origin:''
  }catch{
    return ''
  }
}

export function isPreviewSiteOrigin(url,env=null) {
  const preview=previewOrigin(env)
  return Boolean(preview&&url?.origin===preview)
}

export function isAllowedSiteOrigin(url,env=null) {
  if(!url)return false
  const local=url.protocol==='http:'&&LOCAL_HOST.test(url.hostname)
  if(local||url.origin===PROD_ORIGIN)return true
  return isPreviewSiteOrigin(url,env)
}

// A passkey belongs to this exact game host. Never derive an RP ID from
// a redirect, a forwarded header, another workers.dev route or an IP.
export function checkSite(request,method,env=null) {
  const url=new URL(request.url)
  const local=url.protocol==='http:'&&LOCAL_HOST.test(url.hostname)
  if(!isAllowedSiteOrigin(url,env))throw new HttpError(403)
  if(request.method!==method)throw new HttpError(405)
  const site=request.headers.get('Sec-Fetch-Site')
  const origin=request.headers.get('Origin')
  if(site!==null && site!=='same-origin' && !(method==='GET' && site==='none'))throw new HttpError(403)
  if((method==='POST'||origin!==null) && origin!==url.origin)throw new HttpError(403)
  return {url,local,preview:isPreviewSiteOrigin(url,env),cookie:local?'Pilot-local':'__Host-Pilot'}
}

export function sessionCookie(site,value) {
  if(value!==''&&!isToken(value))throw new TypeError('Invalid session')
  const ttl=value?sessionSeconds:0
  return site.cookie+'='+value+'; Max-Age='+ttl+'; Path=/; HttpOnly; SameSite=Lax'+(site.local?'':'; Secure')
}

export function guestCookie(site,value) {
  if(value!==''&&!isToken(value))throw new TypeError('Invalid session')
  const ttl=value?guestSessionSeconds:0
  return guestCookieName(site)+'='+value+'; Max-Age='+ttl+'; Path=/; HttpOnly; SameSite=Lax'+(site.local?'':'; Secure')
}

function readNamedToken(request,cookieName) {
  const raw=request.headers.get('Cookie')
  if(!raw||raw.length>16384)return null
  let result=null
  for(const part of raw.split(';')){
    const item=part.trim()
    const split=item.indexOf('=')
    const name=(split<0?item:item.slice(0,split)).trim()
    if(name.toLowerCase()!==cookieName.toLowerCase())continue
    const value=item.slice(split+1)
    if(split!==name.length||name!==cookieName||result!==null||!isToken(value))return null
    result=value
  }
  return result
}

export function readToken(request,site) {
  return readNamedToken(request,site.cookie)
}

export function readGuestToken(request,site) {
  return readNamedToken(request,guestCookieName(site))
}

export async function readBody(request) {
  if(!jsonType.test(request.headers.get('content-type')??''))throw new HttpError(415)
  const length=request.headers.get('content-length')
  if(length!==null && !/^\d+$/.test(length))throw new HttpError(400)
  if(Number(length)>bodyLimit)throw new HttpError(413)
  if(!request.body||request.bodyUsed||request.body.locked)throw new HttpError(400)
  const reader=request.body.getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,text=''
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>bodyLimit)throw new HttpError(413)
      text+=decoder.decode(value,{stream:true})
    }
    const body=JSON.parse(text+decoder.decode())
    if(!body||Array.isArray(body)||typeof body!=='object')throw new HttpError(400)
    return body
  }catch(error){
    await reader.cancel().catch(()=>{})
    throw error instanceof HttpError ? error : new HttpError(400)
  }finally{
    reader.releaseLock()
  }
}

export function reply(body,status=200,cookie) {
  const headers=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  if(Array.isArray(cookie)){
    for(const item of cookie)if(item)headers.append('Set-Cookie',item)
  }else if(cookie){
    headers.append('Set-Cookie',cookie)
  }
  return new Response(JSON.stringify(body),{status,headers})
}
