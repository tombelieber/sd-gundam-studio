import test from 'node:test'
import assert from 'node:assert/strict'
import {requestPilot} from './auth-ui-api.mjs'
import {sessionGate} from './auth-ui-session.mjs'
import {unwrapAuthError, PASSTHROUGH_ERROR_CODE, resetPasskeySessionBlocked} from './auth-ui-key.mjs'
import {isInAppBrowser, inAppPlatform, sanitizeAnalyticsReason, createAnalyticsClient} from './analytics-client.mjs'
import {androidChromeIntentUrl,inAppGuideCopy,copyTextWithFallback,mountLogin} from './auth-ui-form.mjs'

const valid=()=>({pilot:{name:'Flight 5'},expiresAt:Date.now()+60000})
const guest={pilot:null}

function stubFetch(t,responses){
  const calls=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push({path,...options})
    return responses.shift()
  })
  return calls
}

test('Pilot endpoints keep cookies on this origin and leave invitations out of referrers',async t=>{
  const pilot=valid()
  const calls=stubFetch(t,[pilot,guest,guest].map(data=>Response.json(data)))
  assert.deepEqual(await requestPilot('session'),pilot)
  assert.deepEqual(await requestPilot('session'),guest)
  assert.deepEqual(await requestPilot('logout'),guest)
  assert.deepEqual(calls.map(c=>[c.path,c.method??'GET']),[
    ['/auth/session','GET'],['/auth/session','GET'],['/auth/logout','POST']
  ])
  for(const c of calls){
    assert.equal(c.credentials,'same-origin')
    assert.equal(c.cache,'no-store')
    assert.equal(c.redirect,'error')
    assert.equal(c.referrerPolicy,'no-referrer')
  }
  assert.equal(calls[2].headers['Content-Type'],'application/json')
  assert.deepEqual(JSON.parse(calls[2].body),{})
})

test('Reject abandoned operations, malformed accounts and denial before opening a match',async t=>{
  const redirect=Response.json(valid())
  Object.defineProperty(redirect,'redirected',{value:true})
  const calls=stubFetch(t,[
    redirect,new Response('{'),Response.json({...valid(),expiresAt:'ms'}),
    Response.json({...valid(),pilot:{name:'<bad>'}}),Response.json({...valid(),expiresAt:Date.now()-1}),
    Response.json({error:'rate'},{status:429}),Response.json(guest),Response.json(valid())
  ])
  for(const action of ['../admin','__proto__','delete',''])await assert.rejects(requestPilot(action),{code:'invalid'})
  await assert.rejects(requestPilot('register',undefined,'<>'),{code:'invalid'})
  await assert.rejects(requestPilot('session',AbortSignal.abort()),{name:'AbortError'})
  assert.equal(calls.length,0)
  for(const code of ['unavailable','unavailable','unavailable','unavailable','expired'])
    await assert.rejects(requestPilot('session'),{code})
  const hadCredentials=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  Object.defineProperty(globalThis,'navigator',{
    configurable:true,
    value:{credentials:{create:async()=>null,get:async()=>null}}
  })
  const hadPK=globalThis.PublicKeyCredential
  globalThis.PublicKeyCredential=class PublicKeyCredential{}
  try{
    await assert.rejects(requestPilot('login'),{code:'rate'})
    await assert.rejects(requestPilot('register',undefined,'Flight 5'),{code:'unavailable'})
  }finally{
    if(hadCredentials)Object.defineProperty(globalThis,'navigator',hadCredentials)
    else delete globalThis.navigator
    if(hadPK===undefined)delete globalThis.PublicKeyCredential
    else globalThis.PublicKeyCredential=hadPK
  }
  await assert.rejects(requestPilot('logout'),{code:'unavailable'})
  assert.deepEqual(calls.slice(5).map(c=>[c.path,c.method,JSON.parse(c.body)]),[
    ['/auth/login/options','POST',{}],['/auth/register/options','POST',{name:'Flight 5'}],
    ['/auth/logout','POST',{}]
  ])
})

test('requestPilot fails fast with NotSupportedError before fetching options when WebAuthn is unavailable',async t=>{
  const calls=stubFetch(t,[])
  await assert.rejects(requestPilot('login'),err=>err.name==='NotSupportedError')
  await assert.rejects(requestPilot('register',undefined,'Flight 5'),err=>err.name==='NotSupportedError')
  assert.equal(calls.length,0)
})

test('unwrapAuthError unwraps passthrough WebAuthnError and ignores legacy DOMException numeric codes',()=>{
  const safeRe=/^[A-Za-z0-9._:-]{1,80}$/

  const notAllowed=new DOMException('User cancelled','NotAllowedError')
  const wrapped={name:'WebAuthnError',code:PASSTHROUGH_ERROR_CODE,cause:notAllowed}
  const u1=unwrapAuthError(wrapped)
  assert.equal(u1.isPassthrough,true)
  assert.equal(u1.name,'NotAllowedError')
  assert.equal(u1.reason,'NotAllowedError')
  assert.match(u1.reason,safeRe)

  const passthroughCode=unwrapAuthError({
    name:'WebAuthnError',
    code:PASSTHROUGH_ERROR_CODE,
    cause:{code:'CUSTOM_AUTH_FAIL'}
  })
  assert.equal(passthroughCode.reason,'CUSTOM_AUTH_FAIL')
  assert.match(passthroughCode.reason,safeRe)

  const passthroughNoCause=unwrapAuthError({name:'WebAuthnError',code:PASSTHROUGH_ERROR_CODE})
  assert.equal(passthroughNoCause.reason,PASSTHROUGH_ERROR_CODE)

  const notSupported=new DOMException('Passkeys unavailable','NotSupportedError')
  assert.equal(typeof notSupported.code,'number')
  const u2=unwrapAuthError(notSupported)
  assert.equal(u2.name,'NotSupportedError')
  assert.equal(u2.reason,'NotSupportedError')
  assert.match(u2.reason,safeRe)

  const registered={
    name:'WebAuthnError',
    code:'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
    cause:new DOMException('Already registered','InvalidStateError')
  }
  const u3=unwrapAuthError(registered)
  assert.equal(u3.name,'InvalidStateError')
  assert.equal(u3.code,'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
  assert.equal(u3.reason,'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')

  const nestedPassthrough={
    name:'WebAuthnError',
    code:PASSTHROUGH_ERROR_CODE,
    cause:new Error('Wrapped',{cause:new DOMException('Blocked by webview','NotAllowedError')})
  }
  const u4=unwrapAuthError(nestedPassthrough)
  assert.equal(u4.name,'NotAllowedError')
  assert.equal(u4.reason,'NotAllowedError')

  for(const bad of [null,undefined,0,'',{}, {code:'   '}, {name:'bad reason!'}]){
    const res=unwrapAuthError(bad)
    assert.ok(res.reason&&res.reason.length>0)
    assert.match(res.reason,safeRe)
  }
  assert.equal(sanitizeAnalyticsReason('weird error / message'),'weird_error_message')
  assert.equal(sanitizeAnalyticsReason(9),'unknown')
})

test('analytics client always emits non-null SAFE_STR_RE reason on auth_failed',async()=>{
  const sent=[]
  const client=createAnalyticsClient({
    endpoint:'/api/analytics',
    enabled:()=>true,
    fetchFn:async(_url,init)=>{sent.push(JSON.parse(init.body));return new Response(null,{status:204})}
  })
  client.track('auth_failed',{provider:'passkey',action:'register',reason:null})
  client.track('auth_failed',{provider:'passkey',action:'login',reason:9})
  client.track('auth_failed',{provider:'google',reason:'bad value with spaces!'})
  client.flush()
  assert.equal(sent.length,1)
  const reasons=sent[0].events.map(e=>e.properties.reason)
  assert.deepEqual(reasons,['unknown','unknown','bad_value_with_spaces'])
})

test('isInAppBrowser and inAppPlatform detect social WebViews without flagging Safari or Chrome',()=>{
  const inAppUAs=[
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 330.0.0.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Threads',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBDV/iPhone15,2]',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.49',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.5.0',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 FB_IAB/FB4A;FBAV/460.0.0.0'
  ]
  for(const ua of inAppUAs)assert.equal(isInAppBrowser(ua),true,ua)

  const normalUAs=[
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  ]
  for(const ua of normalUAs)assert.equal(isInAppBrowser(ua),false,ua)

  assert.equal(inAppPlatform(inAppUAs[0]),'ios')
  assert.equal(inAppPlatform(inAppUAs[4]),'android')
  assert.equal(inAppPlatform(normalUAs[2]),'other')

  const loc={protocol:'https:',origin:'https://sd-gundam-studio.tomtang3.ai'}
  const intent=androidChromeIntentUrl('https://sd-gundam-studio.tomtang3.ai/play#room=abc',loc)
  assert.match(intent,/^intent:\/\/sd-gundam-studio\.tomtang3\.ai\/play#room=abc#Intent;scheme=https;package=com\.android\.chrome;/)
  assert.equal(androidChromeIntentUrl('https://evil.example/phish',loc),null)
  assert.equal(androidChromeIntentUrl('javascript:alert(1)',loc),null)
})

test('authErrorMessage unwraps passthrough and WebAuthnError causes instead of falling back to server unreachable',async()=>{
  const prevDoc=globalThis.document
  const prevMatchMedia=globalThis.matchMedia
  const prevAddListener=globalThis.addEventListener
  globalThis.document={documentElement:{lang:'en'}}
  globalThis.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}})
  globalThis.addEventListener=()=>{}
  try{
    const {authErrorMessage}=await import('./auth-ui.mjs')
    const wrappedCancel={
      name:'WebAuthnError',
      code:PASSTHROUGH_ERROR_CODE,
      cause:new DOMException('User cancelled','NotAllowedError')
    }
    const msgNormal=authErrorMessage(wrappedCancel,'login',false)
    assert.match(msgNormal,/No passkey selected/i)
    assert.doesNotMatch(msgNormal,/Cannot reach the server/i)

    const msgInApp=authErrorMessage(wrappedCancel,'register',true)
    assert.match(msgInApp,/in-app browser/i)
    assert.match(msgInApp,/Safari \/ Chrome/i)

    const msgAlready={
      name:'WebAuthnError',
      code:'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
      cause:new DOMException('Already registered','InvalidStateError')
    }
    assert.match(authErrorMessage(msgAlready,'register',false),/already has a passkey/i)

    const msgNotSupported=new DOMException('Passkeys unavailable','NotSupportedError')
    assert.match(authErrorMessage(msgNotSupported,'register',true),/restricted inside this in-app browser/i)

    const msgConstraint={
      name:'WebAuthnError',
      code:'ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT',
      cause:new DOMException('No discoverable','ConstraintError')
    }
    assert.match(authErrorMessage(msgConstraint,'register',false),/passkey provider/i)

    globalThis.document.documentElement.lang='zh-HK'
    assert.match(authErrorMessage(msgNotSupported,'register',true),/內置瀏覽器限制/)
    assert.match(authErrorMessage(wrappedCancel,'login',false),/未選取通行密鑰/)
  }finally{
    if(prevDoc===undefined)delete globalThis.document
    else globalThis.document=prevDoc
    if(prevMatchMedia===undefined)delete globalThis.matchMedia
    else globalThis.matchMedia=prevMatchMedia
    if(prevAddListener===undefined)delete globalThis.addEventListener
    else globalThis.addEventListener=prevAddListener
  }
})

test('inAppGuideCopy formats all four Google/Solo combos cleanly in EN and zh-HK',()=>{
  const en=(a)=>a
  const zh=(_a,b)=>b

  // {hasGoogle: false, hasSolo: false}
  const ff=inAppGuideCopy(en,'ios',{passkeysOk:false,hasGoogle:false,hasSolo:false})
  assert.doesNotMatch(ff,/Google/i)
  assert.doesNotMatch(ff,/solo/i)
  assert.match(ff,/Open in Safari or copy the link below\.$/)
  const ffOther=inAppGuideCopy(en,'other',{passkeysOk:true,hasGoogle:false,hasSolo:false})
  assert.match(ffOther,/Open in Safari \/ Chrome or copy the link below\.$/)
  const ffZh=inAppGuideCopy(zh,'ios',{passkeysOk:false,hasGoogle:false,hasSolo:false})
  assert.doesNotMatch(ffZh,/Google/i)
  assert.doesNotMatch(ffZh,/單人/)
  assert.match(ffZh,/，或複製下面連結。$/)

  // {hasGoogle: false, hasSolo: true}
  const ft=inAppGuideCopy(en,'android',{passkeysOk:false,hasGoogle:false,hasSolo:true})
  assert.doesNotMatch(ft,/Google/i)
  assert.match(ft,/Tap Open in Chrome \(or ⋮ → Open in Chrome\), copy the link below, or fly solo\.$/)
  const ftZh=inAppGuideCopy(zh,'android',{passkeysOk:false,hasGoogle:false,hasSolo:true})
  assert.doesNotMatch(ftZh,/Google/i)
  assert.match(ftZh,/、複製下面連結，或單人飛行。$/)

  // {hasGoogle: true, hasSolo: false}
  const tf=inAppGuideCopy(en,'ios',{passkeysOk:false,hasGoogle:true,hasSolo:false})
  assert.match(tf,/Try Google above, tap ••• or Share → Open in Safari, or copy the link below\.$/)
  assert.doesNotMatch(tf,/Google below/i)
  assert.doesNotMatch(tf,/solo/i)
  const tfZh=inAppGuideCopy(zh,'ios',{passkeysOk:false,hasGoogle:true,hasSolo:false})
  assert.match(tfZh,/用上面 Google 登入、/)
  assert.match(tfZh,/，或複製下面連結。$/)
  assert.doesNotMatch(tfZh,/單人/)

  // {hasGoogle: true, hasSolo: true}
  const tt=inAppGuideCopy(en,'android',{passkeysOk:false,hasGoogle:true,hasSolo:true})
  assert.match(tt,/Try Google above, tap Open in Chrome \(or ⋮ → Open in Chrome\), copy the link below, or fly solo\.$/)
  assert.doesNotMatch(tt,/Google below/i)
  const ttZh=inAppGuideCopy(zh,'android',{passkeysOk:false,hasGoogle:true,hasSolo:true})
  assert.match(ttZh,/用上面 Google 登入、/)
  assert.match(ttZh,/、複製下面連結，或單人飛行。$/)
})

test('mountLogin places Google above the in-app banner with zero duplicate CTAs',async()=>{
  function makeNode(tag){
    const node={
      tagName:tag.toUpperCase(),
      id:'',
      className:'',
      textContent:'',
      hidden:false,
      disabled:false,
      attributes:{},
      children:[],
      style:{},
      append(...kids){this.children.push(...kids)},
      prepend(...kids){this.children.unshift(...kids)},
      replaceChildren(...kids){this.children=[...kids]},
      setAttribute(k,v){this.attributes[k]=String(v)},
      removeAttribute(k){delete this.attributes[k]},
      focus(){},
      querySelectorAll(){return []}
    }
    return node
  }
  const prevDoc=globalThis.document
  const prevNav=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  const prevLoc=globalThis.location
  globalThis.document={createElement:makeNode,createElementNS:(_ns,tag)=>makeNode(tag)}
  globalThis.location={protocol:'https:',origin:'https://sd-gundam-studio.tomtang3.ai',hash:''}

  const collectIds=node=>{
    const ids=[]
    if(node?.id)ids.push(node.id)
    for(const child of node?.children||[])ids.push(...collectIds(child))
    return ids
  }
  const collectText=node=>(node?.textContent||'')+(node?.children||[]).map(collectText).join(' ')
  const en=a=>a

  try{
    // Instagram iOS In-App Browser with Google + Solo enabled
    Object.defineProperty(globalThis,'navigator',{
      configurable:true,
      value:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 330.0.0.0'}
    })
    const body=makeNode('div')
    body.parentElement=makeNode('div')
    mountLogin(body,en,{
      heading(){},reason:'Sign in to play',name:'',passkeysSupported:false,
      googleEnabled:true,onGoogle(){},onSolo(){},onToast(){},run:async()=>''
    })
    const ids=collectIds(body)
    const gIdx=ids.indexOf('googleSignIn')
    const bIdx=ids.indexOf('inAppAuthBanner')
    const sIdx=ids.indexOf('signIn')
    assert.ok(gIdx>-1&&bIdx>-1&&sIdx>-1)
    assert.ok(gIdx<bIdx,'Google button must render above in-app banner')
    assert.ok(bIdx<sIdx,'In-app banner must render before Passkey sign-in')
    assert.equal(ids.filter(id=>id==='googleSignIn').length,1)
    assert.equal(ids.filter(id=>id==='inAppCopyLink').length,1)
    assert.equal(ids.filter(id=>id==='flySoloNow').length,1)
    const dIdx=ids.indexOf('inAppPasskeyFallback')
    const soloIdx=ids.indexOf('flySoloNow')
    assert.ok(bIdx<soloIdx&&soloIdx<dIdx&&dIdx<sIdx,'IAB layout must place Solo above collapsed Passkey fallback')
    const bannerNode=body.children.find(n=>n.id==='inAppAuthBanner')
    assert.match(collectText(bannerNode),/Google above/i)
    assert.match(collectText(bannerNode),/Copy link for Safari/i)
    const googleNode=body.children.find(n=>n.id==='googleSignIn')
    const soloNode=body.children.find(n=>n.id==='flySoloNow')
    assert.match(googleNode.style.cssText,/min-height:48px/)
    assert.match(soloNode.style.cssText,/#49e1ff88/)

    // In-App Browser without Google or Solo (e.g. Profile/Account modal) STILL collapses Passkey
    const bodyNoGoogle=makeNode('div')
    bodyNoGoogle.parentElement=makeNode('div')
    mountLogin(bodyNoGoogle,en,{
      heading(){},reason:'Sign in to play',name:'',passkeysSupported:false,
      googleEnabled:false,onSolo:undefined,onToast(){},run:async()=>''
    })
    const ngIds=collectIds(bodyNoGoogle)
    assert.equal(ngIds.indexOf('googleSignIn'),-1)
    assert.equal(ngIds.indexOf('flySoloNow'),-1)
    assert.equal(ngIds.filter(id=>id==='inAppAuthBanner').length,1)
    const ngDetails=bodyNoGoogle.children.find(n=>n.id==='inAppPasskeyFallback')
    assert.ok(ngDetails,'inApp without Google/Solo must still collapse Passkey into #inAppPasskeyFallback')
    assert.ok(!ngDetails.open,'#inAppPasskeyFallback must stay collapsed by default')
    const ngDetailsIds=collectIds(ngDetails)
    assert.ok(ngDetailsIds.includes('signIn')&&ngDetailsIds.includes('registerPilot'))
    assert.match(collectText(ngDetails),/Passkey · Unavailable in this in-app browser/)
    const ngBanner=bodyNoGoogle.children.find(n=>n.id==='inAppAuthBanner')
    assert.match(collectText(ngBanner),/Open in Safari or copy the link below\./)
    assert.doesNotMatch(collectText(ngBanner),/Google/i)

    // In-App Browser with passkeysSupported:true and lastMethod:'passkey' still collapses and demotes both buttons
    const findById=(node,id)=>{
      if(node?.id===id)return node
      for(const child of node?.children||[]){
        const hit=findById(child,id)
        if(hit)return hit
      }
      return null
    }
    const bodyIabPk=makeNode('div')
    bodyIabPk.parentElement=makeNode('div')
    mountLogin(bodyIabPk,en,{
      heading(){},reason:'Sign in to play',name:'Ace',passkeysSupported:true,lastMethod:'passkey',
      googleEnabled:false,onSolo:undefined,onToast(){},run:async()=>''
    })
    const iabPkDetails=bodyIabPk.children.find(n=>n.id==='inAppPasskeyFallback')
    assert.ok(iabPkDetails,'inApp with passkeysSupported:true must still collapse Passkey')
    assert.ok(!iabPkDetails.open)
    assert.match(collectText(iabPkDetails),/Passkey · Blocked in most in-app browsers/)
    const iabPkIds=collectIds(iabPkDetails)
    assert.ok(iabPkIds.indexOf('registerPilot')<iabPkIds.indexOf('signIn'),'inApp must not prioritize passkey sign-in over collapsed signup form')
    assert.equal(findById(iabPkDetails,'signIn').className,'ghost','inApp #signIn must remain demoted')
    assert.equal(findById(iabPkDetails,'registerPilot').className,'ghost','inApp #registerPilot must remain demoted')

    // When passkeys are unavailable, Passkey controls stay disabled so IAB users cannot dead-click NotSupportedError
    let runCalls=0
    const focused=[]
    const bodyNoPk=makeNode('div')
    bodyNoPk.parentElement=makeNode('div')
    const origCreate=globalThis.document.createElement
    globalThis.document.createElement=tag=>{
      const n=origCreate(tag)
      n.focus=()=>{focused.push(n.id||n.tagName)}
      n.querySelector=sel=>{
        if(sel==='a,button'){
          for(const child of n.children||[]){
            if(child.tagName==='A'||child.tagName==='BUTTON')return child
          }
        }
        return null
      }
      return n
    }
    try{
      mountLogin(bodyNoPk,en,{
        heading(){},reason:'Sign in to play',name:'Pilot',passkeysSupported:false,
        googleEnabled:false,onSolo(){},onToast(){},run:async()=>{runCalls++;return ''}
      })
      const signNode=findById(bodyNoPk,'signIn')
      const inputNode=findById(bodyNoPk,'playerName')
      const regNode=findById(bodyNoPk,'registerPilot')
      assert.equal(signNode.disabled,true)
      assert.equal(signNode.attributes['aria-disabled'],'true')
      assert.equal(inputNode.disabled,true)
      assert.equal(regNode.disabled,true)
      assert.equal(regNode.attributes['aria-disabled'],'true')
      await signNode.onclick?.()
      assert.equal(runCalls,0,'disabled passkey button must not invoke run')
      assert.equal(focused.at(-1),'inAppCopyLink','focus must skip disabled passkey button when Google is off')
    }finally{
      globalThis.document.createElement=origCreate
    }

    // Normal Safari browser keeps Google first, omits in-app banner, puts Sign Up before Sign In for first-time users,
    // and locks passkey controls after a runtime NotSupportedError
    Object.defineProperty(globalThis,'navigator',{
      configurable:true,
      value:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1'}
    })
    const bodySafari=makeNode('div')
    bodySafari.parentElement=makeNode('div')
    mountLogin(bodySafari,en,{
      heading(){},reason:'Sign in to play',name:'',passkeysSupported:true,
      googleEnabled:true,onGoogle(){},onSolo(){},onToast(){},run:async()=>''
    })
    const sfIds=collectIds(bodySafari)
    assert.equal(sfIds.indexOf('inAppAuthBanner'),-1)
    assert.equal(sfIds.indexOf('inAppPasskeyFallback'),-1,'standard browser must keep Passkey expanded')
    assert.ok(sfIds.indexOf('googleSignIn')<sfIds.indexOf('registerPilot'))
    assert.ok(sfIds.indexOf('registerPilot')<sfIds.indexOf('signIn'),'first-time visitor sees Sign up before Sign in')
    assert.equal(findById(bodySafari,'registerPilot').className,'primary')

    // Returning passkey user keeps Sign In first
    const bodyReturning=makeNode('div')
    bodyReturning.parentElement=makeNode('div')
    mountLogin(bodyReturning,en,{
      heading(){},reason:'Sign in to play',name:'Ace',passkeysSupported:true,lastMethod:'passkey',
      googleEnabled:true,onGoogle(){},onSolo(){},onToast(){},run:async()=>''
    })
    const retIds=collectIds(bodyReturning)
    assert.equal(retIds.indexOf('inAppPasskeyFallback'),-1,'standard browser must keep Passkey expanded')
    assert.ok(retIds.indexOf('signIn')<retIds.indexOf('registerPilot'),'returning passkey pilot sees Sign in first')
    assert.equal(findById(bodyReturning,'signIn').className,'primary')

    // Runtime NotSupportedError locks out passkey controls so user cannot dead-click repeatedly
    let attemptCount=0
    const bodyLock=makeNode('div')
    bodyLock.parentElement=makeNode('div')
    const prevCreate2=globalThis.document.createElement
    globalThis.document.createElement=tag=>{
      const n=prevCreate2(tag)
      n.isConnected=true
      n.querySelector=()=>null
      return n
    }
    try{
      mountLogin(bodyLock,en,{
        heading(){},reason:'Sign in to play',name:'Ace',passkeysSupported:true,
        googleEnabled:true,onGoogle(){},onSolo(){},onToast(){},
        run:async()=>{
          attemptCount++
          return {message:'Passkeys restricted',error:{name:'NotSupportedError',code:''}}
        }
      })
      const signBtn=findById(bodyLock,'signIn')
      const regBtn=findById(bodyLock,'registerPilot')
      await signBtn.onclick()
      assert.equal(attemptCount,1)
      assert.equal(signBtn.disabled,true)
      assert.equal(regBtn.disabled,true)
      await signBtn.onclick()
      assert.equal(attemptCount,1,'locked passkey button must not re-invoke run after NotSupportedError')
    }finally{
      globalThis.document.createElement=prevCreate2
      resetPasskeySessionBlocked()
    }
  }finally{
    if(prevDoc===undefined)delete globalThis.document
    else globalThis.document=prevDoc
    if(prevNav)Object.defineProperty(globalThis,'navigator',prevNav)
    else delete globalThis.navigator
    if(prevLoc===undefined)delete globalThis.location
    else globalThis.location=prevLoc
  }
})

test('copyTextWithFallback stays honest when clipboard and execCommand both fail',async()=>{

  const prevNav=globalThis.navigator
  const prevDoc=globalThis.document
  let toasted=''
  const removed=[]
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{throw new Error('blocked')}}}})
  globalThis.document={
    activeElement:null,
    execCommand:()=>false,
    createElement:()=>({
      value:'',
      style:{},
      setAttribute(){},
      select(){},
      setSelectionRange(){},
      remove(){removed.push(true)}
    }),
    body:{append(){}}
  }
  try{
    const ok=await copyTextWithFallback(null,'https://sd-gundam-studio.tomtang3.ai/play',null,m=>{toasted=m},(a)=>a)
    assert.equal(ok,false)
    assert.equal(removed.length,1)
    assert.match(toasted,/Could not copy/i)
    assert.doesNotMatch(toasted,/Link selected/i)
  }finally{
    if(prevNav)Object.defineProperty(globalThis,'navigator',prevNav)
    else delete globalThis.navigator
    if(prevDoc===undefined)delete globalThis.document
    else globalThis.document=prevDoc
  }
})

test('A late refresh cannot replace a passkey login or resume the previous join',async()=>{
  const account=valid()
  const check=Promise.withResolvers()
  const actions=[]
  const gate=sessionGate(async action=>{
    actions.push(action)
    return action==='session'?check.promise:account
  },()=>{})
  const signal=new AbortController().signal
  const start=gate.refresh(),verify=gate.verify(signal)
  assert.deepEqual(await gate.perform('login',signal),account.pilot)
  check.resolve(guest)
  await assert.rejects(start,{name:'AbortError'})
  await assert.rejects(verify,{name:'AbortError'})
  assert.deepEqual(gate.current(),account.pilot)
  assert.deepEqual(actions,['session','login'])
})

test('Closing the dialog cancels the login and never turns it into a launch',async()=>{
  const login=Promise.withResolvers(),view=new AbortController()
  const gate=sessionGate(()=>login.promise,()=>{})
  const out=gate.perform('login',view.signal)
  await assert.rejects(gate.verify(view.signal),{name:'AbortError'})
  view.abort()
  login.resolve(valid())
  await assert.rejects(out,{name:'AbortError'})
  assert.equal(gate.current(),null)
})

test('An expired pilot clears the menu even when no further requests are made',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const account=valid(),states=[]
  const gate=sessionGate(async()=>account,()=>states.push(gate.current()))
  assert.deepEqual(await gate.refresh(),account.pilot)
  t.mock.timers.tick(60000)
  assert.equal(gate.current(),null)
  assert.deepEqual(states,[account.pilot,null])
  await assert.rejects(gate.perform('login'),{code:'expired'})
})

const boundAccount=()=>({pilot:{name:'Flight 5',binding:'b'.repeat(32)},expiresAt:Date.now()+60000})

test('host continuation returns same pilot once and rejects second use or clone', async t => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)

  const gate = sessionGate(async action => action === 'logout' ? guest : boundAccount(), () => {})
  const pilot = await gate.verify(new AbortController().signal)
  const take = gate.issueHostContinuation(pilot)
  const cloneTake = gate.issueHostContinuation({ ...pilot })

  assert.equal(cloneTake(), undefined)
  assert.equal(take(), pilot)
  assert.equal(take(), undefined)
})

test('host continuation becomes stale after 5 seconds or backwards clock', async t => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)

  const gate = sessionGate(async action => action === 'logout' ? guest : boundAccount(), () => {})
  const pilot = await gate.verify(new AbortController().signal)

  const expiredTake = gate.issueHostContinuation(pilot)
  time = 6001
  assert.equal(expiredTake(), undefined)

  const backwardsTake = gate.issueHostContinuation(pilot)
  time = 6000
  assert.equal(backwardsTake(), undefined)
})

test('host continuation becomes stale on signout, refresh with same name, and pending refresh start', async t => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)

  let pending = null
  const gate = sessionGate(async action => {
    if (action === 'logout') return guest
    if (pending) return pending.promise
    return boundAccount()
  }, () => {})

  let pilot = await gate.verify(new AbortController().signal)
  const takeBeforeLogout = gate.issueHostContinuation(pilot)
  assert.equal(await gate.perform('logout', new AbortController().signal), null)
  assert.equal(takeBeforeLogout(), undefined)

  pilot = await gate.verify(new AbortController().signal)
  const takeBeforeRefresh = gate.issueHostContinuation(pilot)
  const refreshed = await gate.refresh()
  assert.equal(refreshed.name, pilot.name)
  assert.equal(takeBeforeRefresh(), undefined)

  const takeBeforePending = gate.issueHostContinuation(refreshed)
  pending = Promise.withResolvers()
  const inflight = gate.refresh()
  assert.equal(takeBeforePending(), undefined)

  pending.resolve(boundAccount())
  const settled = await inflight
  assert.equal(settled.name, refreshed.name)
})

test('requestPilot and sessionGate handle ephemeral guest issuance, upgrade transitions, and deny host continuation for guests', async t => {
  const expiresAt = Date.now() + 7200_000
  const binding = 'c'.repeat(32)
  const calls = stubFetch(t, [
    Response.json({pilot: {name: 'Guest 1234', guest: true}, expiresAt, region: 'apac', binding, google: true}),
    Response.json({error: 'maintenance'}, {status: 503}),
    Response.json({error: 'paused'}, {status: 503})
  ])
  const parsed = await requestPilot('guest')
  assert.deepEqual(parsed.pilot, {name: 'Guest 1234', guest: true, region: 'apac', binding})
  assert.equal(calls[0].path, '/auth/guest')
  assert.equal(calls[0].method, 'POST')
  await assert.rejects(requestPilot('guest'), {code: 'maintenance'})
  await assert.rejects(requestPilot('guest'), {code: 'paused'})

  const updates = []
  const guestAcc = {pilot: {name: 'Guest 1234', guest: true, binding}, expiresAt}
  const authedAcc = {pilot: {name: 'Guest 1234', binding}, expiresAt}
  const gate = sessionGate(async action => action === 'guest' ? guestAcc : authedAcc, () => updates.push(gate.current()))
  const gPilot = await gate.perform('guest', new AbortController().signal)
  assert.equal(gPilot.guest, true)
  assert.equal(updates.length, 1)
  // Guest MUST NOT receive a host continuation
  assert.equal(gate.issueHostContinuation(gPilot)(), undefined)
  // Upgrading from guest -> signed-in (even with identical name/binding) triggers update()
  const aPilot = await gate.perform('login', new AbortController().signal)
  assert.equal(aPilot.guest, undefined)
  assert.equal(updates.length, 2)
})
