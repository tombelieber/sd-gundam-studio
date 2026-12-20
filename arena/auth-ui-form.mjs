import {isInAppBrowser,inAppPlatform,isGoogleWebViewBlocked} from './analytics-client.mjs'
import {canUsePasskeys,isPasskeySessionBlocked,markPasskeySessionBlocked} from './auth-ui-key.mjs'

function element(tag,props,text,...children){
  const node=Object.assign(document.createElement(tag),props)
  if(text)node.textContent=text
  node.append(...children)
  return node
}
const button=(id,className,text,onclick,type='button')=>element('button',{id,type,className,onclick},text)

export function playShareUrl(loc=globalThis.location){
  if(!loc)return '/play'
  const hash=typeof loc.hash==='string'&&loc.hash.includes('room=')?loc.hash:''
  let search=''
  try{
    const qp=new URLSearchParams(loc.search||'')
    const keep=new URLSearchParams()
    if(qp.get('utm_source')==='room_invite')keep.set('utm_source','room_invite')
    if(qp.get('mode'))keep.set('mode',qp.get('mode'))
    const qs=keep.toString()
    if(qs)search='?'+qs
  }catch{}
  return `${loc.origin}/play${search}${hash}`
}

export function androidChromeIntentUrl(url,loc=globalThis.location){
  if(!loc||loc.protocol!=='https:'||typeof url!=='string'||!url.startsWith('https://'))return null
  try{
    const parsed=new URL(url)
    if(parsed.protocol!=='https:'||parsed.origin!==loc.origin)return null
    const pathAndHash=parsed.pathname+parsed.search+parsed.hash
    return `intent://${parsed.host}${pathAndHash}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(parsed.href)};end`
  }catch{
    return null
  }
}

export async function copyTextWithFallback(btn,text,selectNode,onCopy,t){
  btn?.setAttribute('aria-busy','true')
  try{
    await navigator.clipboard.writeText(text)
    onCopy?.(t('Link copied — open in Safari or Chrome','已複製連結 — 可喺 Safari 或 Chrome 開啟'))
    return true
  }catch{
    let ok=false
    let selected=false
    if(selectNode){
      try{
        const range=document.createRange(),sel=getSelection()
        range.selectNodeContents(selectNode)
        sel.removeAllRanges()
        sel.addRange(range)
        selected=true
        ok=document.execCommand?.('copy')||false
      }catch{}
    }
    if(!ok&&typeof document!=='undefined'&&document.body){
      const prevFocus=document.activeElement
      const ta=document.createElement('textarea')
      ta.value=text
      ta.setAttribute('readonly','')
      ta.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none'
      document.body.append(ta)
      try{
        ta.select()
        ta.setSelectionRange?.(0,text.length)
        ok=document.execCommand?.('copy')||false
      }catch{}finally{
        ta.remove()
        prevFocus?.focus?.({preventScroll:true})
      }
    }
    onCopy?.(ok
      ?t('Link copied — open in Safari or Chrome','已複製連結 — 可喺 Safari 或 Chrome 開啟')
      :selected
        ?t('Link selected. Copy it manually.','已選取連結，請手動複製。')
        :t('Could not copy — please copy the address bar link.','未能自動複製，請複製網址列連結。'))
    return ok
  }finally{
    btn?.removeAttribute('aria-busy')
  }
}

function googleIcon(){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  for(const [fill,d] of [
    ['#4285f4','M22.6 12.2c0-.7-.1-1.4-.2-2.1H12v4h6a5 5 0 0 1-2.2 3.2v2.6h3.4a10 10 0 0 0 3.4-7.7Z'],
    ['#34a853','M12 23c3 0 5.5-1 7.3-2.7L16 17.7a6.5 6.5 0 0 1-9.6-3.5H3v2.7A11 11 0 0 0 12 23Z'],
    ['#fbbc05','M6.4 14.2a6.6 6.6 0 0 1 0-4.4V7.1H3a11 11 0 0 0 0 9.8z'],
    ['#ea4335','M12 5.4c1.6 0 3 .5 4.1 1.6l3-3A10.6 10.6 0 0 0 3 7.1l3.4 2.7A6.5 6.5 0 0 1 12 5.4Z']
  ]){
    const path=document.createElementNS(ns,'path')
    path.setAttribute('fill',fill)
    path.setAttribute('d',d)
    svg.append(path)
  }
  return svg
}

function copyIcon(){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  const use=document.createElementNS(ns,'use')
  use.setAttribute('href','#copy')
  svg.append(use)
  return svg
}

function flightIcon(){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  const use=document.createElementNS(ns,'use')
  use.setAttribute('href','#flight')
  svg.append(use)
  return svg
}

function guestIcon(){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  const path=document.createElementNS(ns,'path')
  path.setAttribute('fill','currentColor')
  path.setAttribute('d','M13 2 4 14h6l-1 8 9-12h-6l1-8Z')
  svg.append(path)
  return svg
}

export function inAppGuideCopy(t,platform,{passkeysOk=true,hasGoogle=false,hasSolo=false,hasGuest=false,googleBlocked=false}={}){
  if(hasGuest){
    const openStep=platform==='ios'
      ?t('tap ••• or Share → Open in Safari','點右上「•••」或分享掣 → 用 Safari 開啟')
      :platform==='android'
        ?t('tap Open in Chrome (or ⋮ → Open in Chrome)','撳「用 Chrome 開啟」（或點右上「⋮」→ 用 Chrome 開啟）')
        :t('open in Safari / Chrome','用 Safari / Chrome 開啟')
    const reason=googleBlocked
      ?t('In-app browsers block Passkeys and may block Google login.','內置瀏覽器會阻擋 Passkey，亦可能阻擋 Google 登入。')
      :t('In-app browsers often block Passkeys.','內置瀏覽器經常阻擋 Passkey。')
    return reason+' '+t(
      `Tap Guest above to fly open world PvP now, or ${openStep} / copy the link below to sign in.`,
      `直接撳上面「一鍵訪客」即可連線打維港百人混戰 PvP；如需自訂代號或開私人房，${openStep}或複製下面連結。`
    )
  }
  const passkeyNote=passkeysOk
    ?t('Passkeys often fail inside in-app browsers.','內置瀏覽器好易阻擋 Passkey。')
    :t('Passkeys are unavailable in this in-app browser.','呢個內置瀏覽器唔支援 Passkey。')
  const openStep=platform==='ios'
    ?t('tap ••• or Share → Open in Safari','點右上「•••」或分享掣 → 用 Safari 開啟')
    :platform==='android'
      ?t('tap Open in Chrome (or ⋮ → Open in Chrome)','撳「用 Chrome 開啟」（或點右上「⋮」→ 用 Chrome 開啟）')
      :t('open in Safari / Chrome','用 Safari / Chrome 開啟')
  const enSteps=[]
  const zhSteps=[]
  if(hasGoogle){enSteps.push('try Google above');zhSteps.push('用上面 Google 登入')}
  enSteps.push(openStep,'copy the link below')
  zhSteps.push(openStep,'複製下面連結')
  if(hasSolo){enSteps.push('fly solo');zhSteps.push('單人飛行')}
  const joinEn=enSteps.length>2
    ?enSteps.slice(0,-1).join(', ')+', or '+enSteps.at(-1)
    :enSteps.join(' or ')
  const capEn=joinEn[0].toUpperCase()+joinEn.slice(1)+'.'
  const capZh=zhSteps.length>1
    ?zhSteps.slice(0,-1).join('、')+'，或'+zhSteps.at(-1)+'。'
    :zhSteps[0]+'。'
  return passkeyNote+' '+t(capEn,capZh)
}

function inAppCard(t,onCopy,{platform=inAppPlatform(),passkeysOk=true,hasGoogle=false,hasSolo=false,hasGuest=false,googleBlocked=false}={}){
  const url=playShareUrl()
  const intentUrl=platform==='android'?androidChromeIntentUrl(url):null
  const copyBadgeText=platform==='ios'
    ?t('Copy link for Safari','複製連結去 Safari 開啟')
    :platform==='android'
      ?t('Copy link for Chrome','複製連結去 Chrome 開啟')
      :t('Copy link for Safari / Chrome','複製連結去 Safari / Chrome 開啟')
  const copyBadge=element('span',{
    style:'display:inline-flex;align-items:center;font-size:11px;font-weight:800;letter-spacing:.03em;text-transform:uppercase;color:var(--text);color:light-dark(#7a4200,#ffcf80)'
  },copyBadgeText)
  const label=element('span',{style:'min-width:0;overflow-wrap:anywhere;word-break:break-word;font-size:12px;font-weight:600'},url)
  const copyContent=element('span',{
    style:'display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0;flex:1'
  },'',copyBadge,label)
  const copyBtn=element('button',{type:'button',id:'inAppCopyLink',className:'copy-line',
    style:'box-sizing:border-box;width:100%;max-width:100%;min-width:0;gap:10px;border-color:#ffbe5c88;background:rgba(255,190,92,.14)',
    ariaLabel:t('Copy link','複製連結')+' '+url},'',copyContent,copyIcon())
  copyBtn.onclick=()=>copyTextWithFallback(copyBtn,url,label,onCopy,t)
  const parts=[element('p',{style:'margin:0 0 8px;overflow-wrap:anywhere'},inAppGuideCopy(t,platform,{passkeysOk,hasGoogle,hasSolo,hasGuest,googleBlocked}))]
  if(intentUrl){
    const openBtn=element('a',{
      id:'inAppOpenChrome',
      href:intentUrl,
      className:'primary',
      style:'box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:100%;max-width:100%;min-height:42px;margin:0 0 8px;padding:8px 10px;font-size:14px;font-weight:800;text-decoration:none;border-radius:8px;white-space:normal;text-align:center'
    },t('Open in Chrome','用 Chrome 開啟'))
    parts.push(openBtn)
  }
  parts.push(copyBtn)
  return element('div',{id:'inAppAuthBanner',className:'auth-inapp',role:'region',
    ariaLabel:t('Browser sign-in tip','瀏覽器登入提示'),
    style:'box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:10px 0 12px'},'',...parts)
}

function renderRecovery(box,info,tools,t,inApp,platform,{inAppBanner=null,guestBtn=null,guestHint=null,googleBtn=null,googleDivider=null,soloBtn=null,onCreatePasskey=null,onGuestClick=null}={}){
  const actions=[]
  const url=playShareUrl()
  const hasRecoverGuest=!!tools.onGuest
  const hasRecoverGoogle=!!tools.googleEnabled
  const hasRecoverSolo=!!tools.onSolo
  if(hasRecoverGuest){
    const guestRec=element('button',{
      type:'button',id:'recoverGuest',className:'primary',
      style:'box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:8px;width:100%;max-width:100%;min-height:46px;margin:0;padding:8px 12px;font-size:15px;font-weight:800;border-radius:8px;white-space:normal'
    },'',guestIcon(),element('span',{},t('Fly online free flight as Guest · 1-Tap','一鍵訪客免登入連線飛維港')))
    guestRec.onclick=()=>onGuestClick?.(guestRec)
    actions.push(guestRec)
  }
  if(onCreatePasskey){
    const regBtn=element('button',{
      type:'button',
      id:'recoverPasskeyRegister',
      className:hasRecoverGuest?'ghost':'primary',
      style:'box-sizing:border-box;width:100%;max-width:100%;min-height:44px;margin:0;padding:8px 12px;font-size:15px;font-weight:800;border-radius:8px;white-space:normal',
      onclick:onCreatePasskey
    },t('New here? Create a Passkey','未註冊？改用 Passkey 一鍵註冊'))
    actions.push(regBtn)
  }
  if(hasRecoverGoogle){
    const gBtn=element('button',{
      type:'button',
      id:'recoverGoogle',
      className:'ghost',
      style:'box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;max-width:100%;min-height:48px;margin:0;padding:8px 12px;font-size:15px;font-weight:750;background:#131314;color:#f1f3f4;border:1px solid #8e918f;border-radius:8px;box-shadow:none;white-space:normal'
    },'',googleIcon(),element('span',{},t('Continue with Google instead','改用 Google 登入 / 註冊')))
    gBtn.onclick=()=>{
      gBtn.disabled=true
      gBtn.setAttribute('aria-busy','true')
      tools.onGoogle?.()
    }
    actions.push(gBtn)
  }
  if(inApp){
    const intentUrl=platform==='android'?androidChromeIntentUrl(url):null
    if(intentUrl){
      actions.push(element('a',{
        id:'recoverOpenChrome',
        href:intentUrl,
        className:hasRecoverGoogle?'ghost':'primary',
        style:'box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:100%;max-width:100%;min-height:42px;margin:0;padding:8px 10px;font-size:14px;font-weight:800;text-decoration:none;border-radius:8px;white-space:normal'
      },t('Open in Chrome','用 Chrome 開啟')))
    }
    const copyBtn=element('button',{
      type:'button',
      id:'recoverCopyLink',
      className:'ghost',
      style:'box-sizing:border-box;width:100%;max-width:100%;min-height:42px;margin:0;padding:8px 10px;font-size:14px;font-weight:750;border-radius:8px;white-space:normal;overflow-wrap:anywhere'
    },t('Copy link for Safari / Chrome','複製連結去 Safari / Chrome 開啟'))
    copyBtn.onclick=()=>copyTextWithFallback(copyBtn,url,null,tools.onToast,t)
    actions.push(copyBtn)
  }
  if(hasRecoverSolo){
    const sBtn=element('button',{
      type:'button',
      id:'recoverSolo',
      className:'ghost',
      style:'box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:6px;width:100%;max-width:100%;min-height:42px;margin:0;padding:8px 10px;font-size:14px;font-weight:750;border-radius:8px;white-space:normal',
      onclick:tools.onSolo
    },'',flightIcon(),element('span',{},t('Fly solo now · No sign-in','免登入 · 直接單人飛行')))
    actions.push(sBtn)
  }
  if(!actions.length){
    box.hidden=true
    box.replaceChildren()
    if(inAppBanner)inAppBanner.hidden=false
    if(guestBtn)guestBtn.hidden=false
    if(guestHint)guestHint.hidden=false
    if(googleBtn)googleBtn.hidden=false
    if(googleDivider)googleDivider.hidden=false
    if(soloBtn)soloBtn.hidden=false
    return
  }
  const heading=element('p',{
    style:'margin:0 0 8px;font-size:12px;font-weight:700;opacity:.9'
  },inApp
    ?t('Quick options to continue:','最快解決方法：')
    :(info?.name==='NotSupportedError'||info?.name==='SecurityError'||info?.name==='ConstraintError'
      ?t('Try another way to sign in or play:','改用其他方法登入或即玩：')
      :t('Or continue another way:','或改用其他方法：')))
  const stack=element('div',{style:'display:flex;flex-direction:column;gap:8px;width:100%;min-width:0'},'',...actions)
  box.hidden=false
  box.replaceChildren(heading,stack)
  // Avoid duplicating visible CTAs across the banner, recovery panel, and form.
  if(inAppBanner)inAppBanner.hidden=true
  if(guestBtn)guestBtn.hidden=hasRecoverGuest
  if(guestHint)guestHint.hidden=hasRecoverGuest
  if(googleBtn)googleBtn.hidden=hasRecoverGoogle
  if(googleDivider)googleDivider.hidden=hasRecoverGoogle
  if(soloBtn)soloBtn.hidden=hasRecoverSolo
}

export function mountLogin(body,t,tools){
  let busy=false
  const inApp=isInAppBrowser()
  const googleBlocked=isGoogleWebViewBlocked()
  const platform=inAppPlatform()
  let passkeysOk=typeof tools.passkeysSupported==='boolean'
    ?tools.passkeysSupported
    :(canUsePasskeys()&&!isPasskeySessionBlocked())
  const error=element('p',{id:'authError',role:'alert'})
  const recovery=element('div',{
    id:'authRecovery',
    className:'auth-inapp',
    hidden:true,
    style:'box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0 0 12px'
  })
  let inAppBanner=null,guestBtn=null,guestHint=null,googleBtn=null,googleDivider=null,soloBtn=null,sign=null,input=null,submit=null,signupForm=null
  async function invokeGuest(active){
    if(busy||!tools.onGuest)return
    busy=true
    error.textContent=''
    const controls=body.parentElement.querySelectorAll('button,input')
    for(const control of controls)control.disabled=true
    active.setAttribute('aria-busy','true')
    try{
      const result=await tools.onGuest()
      const msg=typeof result==='string'?result:(result?.message||'')
      if(msg)error.textContent=msg
    }finally{
      busy=false
      if(active.isConnected){
        for(const control of controls)control.disabled=false
        if(!passkeysOk)disablePasskeyControls()
        active.removeAttribute('aria-busy')
      }
    }
  }
  const refs=extra=>({inAppBanner,guestBtn,guestHint,googleBtn,googleDivider,soloBtn,onGuestClick:invokeGuest,...extra})
  function disablePasskeyControls(){
    passkeysOk=false
    if(sign){
      sign.disabled=true
      sign.setAttribute('aria-disabled','true')
      sign.style.cssText='opacity:.52;cursor:not-allowed'
    }
    if(input)input.disabled=true
    if(submit){
      submit.disabled=true
      submit.setAttribute('aria-disabled','true')
      submit.style.cssText='background:var(--action);color:var(--text);border:1px solid var(--rule);box-shadow:none;opacity:.52;cursor:not-allowed'
    }
    if(signupForm)signupForm.style.opacity='.78'
  }
  async function invoke(active,action,name){
    if(busy||!passkeysOk)return
    busy=true
    error.textContent=''
    recovery.hidden=true
    if(inAppBanner)inAppBanner.hidden=false
    if(guestBtn)guestBtn.hidden=false
    if(guestHint)guestHint.hidden=false
    if(googleBtn)googleBtn.hidden=false
    if(googleDivider)googleDivider.hidden=false
    if(soloBtn)soloBtn.hidden=false
    const label=active.textContent
    const controls=body.parentElement.querySelectorAll('button,input')
    for(const control of controls)control.disabled=true
    active.setAttribute('aria-busy','true')
    active.textContent=t('Confirm on your device','請喺裝置確認')
    let result=null
    let blockedNow=false
    try{
      result=await tools.run(action,name)
      const msg=typeof result==='string'?result:(result?.message||'')
      error.textContent=msg
      const errName=result?.error?.name
      const errCode=result?.error?.code
      blockedNow=errName==='NotSupportedError'||errName==='SecurityError'||
        errCode==='ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG'
      if(blockedNow){
        if(typeof tools.passkeysSupported!=='boolean')markPasskeySessionBlocked()
        passkeysOk=false
      }
      const offerCreate=!inApp&&passkeysOk&&action==='login'&&
        (errName==='NotAllowedError'||errName==='AbortError'||errCode==='ERROR_CEREMONY_ABORTED')
      if(msg)renderRecovery(recovery,result?.error||null,tools,t,inApp,platform,refs({
        onCreatePasskey:offerCreate?()=>{
          recovery.hidden=true
          error.textContent=''
          if(guestBtn)guestBtn.hidden=false
          if(guestHint)guestHint.hidden=false
          if(googleBtn)googleBtn.hidden=false
          if(googleDivider)googleDivider.hidden=false
          if(soloBtn)soloBtn.hidden=false
          input?.focus?.({preventScroll:true})
        }:null
      }))
    }finally{
      busy=false
      if(active.isConnected){
        for(const control of controls)control.disabled=false
        if(blockedNow||!passkeysOk)disablePasskeyControls()
        active.removeAttribute('aria-busy')
        active.textContent=label
        const code=result?.error?.code
        const errName=result?.error?.name
        if(errName==='InvalidStateError'||code==='ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'){
          sign.focus({preventScroll:true})
        }else if(result?.message){
          const firstAction=recovery.querySelector('a,button')
          if(firstAction)firstAction.focus({preventScroll:true})
          else if(!active.disabled)active.focus({preventScroll:true})
        }else if(!active.disabled){
          active.focus({preventScroll:true})
        }
      }
    }
  }
  tools.heading(tools.onGuest?t('Join online','連線遊玩'):t('Sign in / Sign up','登入 / 註冊'))
  const nodes=[]
  if(tools.guestName){
    nodes.push(element('div',{id:'guestClaimBanner',className:'auth-claim-card'},'',
      element('div',{className:'auth-claim-head'},'',
        element('b',{},t('Flying as '+tools.guestName,'現正使用訪客身分：'+tools.guestName)),
        element('p',{},t('Sign in with Google or Passkey to claim a permanent callsign, host private friend rooms & join 5v5 matches.',
          '用 Google 或 Passkey 登入即可綁定永久代號、開私人朋友房及參與 5v5 對戰。')))))
  }
  nodes.push(element('p',{className:'auth-lead'},tools.reason),error,recovery)

  const guestHero=!!tools.onGuest&&(inApp||(!passkeysOk&&!tools.googleEnabled))
  const googleFirstNoPasskey=!inApp&&!passkeysOk&&!!tools.googleEnabled
  if(tools.onGuest){
    const labelText=guestHero
      ?t('Fly open world now as Guest','免登入 · 一鍵訪客連線飛維港')
      :t('Quick fly open world as Guest · No login','一鍵訪客連線飛維港 · 免登入')
    const badge=guestHero?element('em',{className:'guest-pill'},t('1-TAP','一鍵')):null
    guestBtn=element('button',{id:'guestPlay',type:'button',className:guestHero?'primary':'ghost auth-guest-btn'},'',
      guestIcon(),element('span',{},labelText),...(badge?[badge]:[]))
    guestBtn.onclick=()=>invokeGuest(guestBtn)
    if(guestHero){
      guestHint=element('p',{id:'guestHint',className:'auth-guest-note'},
        t('Instant 100-pilot open world PvP over Victoria Harbour · Sign in anytime to claim your callsign or host private rooms.',
          '即刻連線玩維港百人混戰 PvP · 隨時可用 Google 或 Passkey 綁定永久代號或開私人朋友房。'))
    }
  }
  if(tools.googleEnabled){
    const recBadge=googleFirstNoPasskey?element('em',{className:'google-rec-pill'},t('1-TAP','推薦')):null
    googleBtn=element('button',{id:'googleSignIn',type:'button',className:googleFirstNoPasskey?'ghost auth-google-primary':'ghost'},'',
      googleIcon(),element('span',{},t('Continue with Google','以 Google 登入 / 註冊')),...(recBadge?[recBadge]:[]))
    if(inApp){
      googleBtn.style.cssText='box-sizing:border-box;width:100%;max-width:100%;min-height:48px;font-weight:800;background:#131314;color:#f1f3f4;border:1px solid #8e918f;box-shadow:none'
    }
    googleBtn.onclick=()=>{
      if(busy)return
      busy=true
      googleBtn.disabled=true
      googleBtn.setAttribute('aria-busy','true')
      tools.onGoogle?.()
    }
    if(passkeysOk){
      googleDivider=element('div',{className:'auth-divider'},t('or Passkey · Face ID / Touch ID','或免密碼 Passkey（Face ID / 指紋）'))
    }
  }
  if(inApp){
    inAppBanner=inAppCard(t,tools.onToast,{
      platform,passkeysOk,hasGoogle:!!tools.googleEnabled,hasSolo:!!tools.onSolo,hasGuest:!!tools.onGuest,googleBlocked
    })
  }
  if(tools.onSolo){
    soloBtn=element('button',{id:'flySoloNow',type:'button',className:'ghost'},'',
      flightIcon(),element('span',{},t('Fly solo in Hong Kong now · No sign-in','免登入 · 直接單人飛維港')))
    if(inApp){
      soloBtn.style.cssText='box-sizing:border-box;border-color:#49e1ff88;background:rgba(73,225,255,.14);color:#e6fbff;color:light-dark(#005b78,#e6fbff)'
    }
    soloBtn.onclick=()=>{
      if(busy)return
      tools.onSolo()
    }
  }
  if(inApp){
    if(guestBtn)nodes.push(guestBtn)
    if(guestHint)nodes.push(guestHint)
    if(googleBtn)nodes.push(googleBtn)
    if(inAppBanner)nodes.push(inAppBanner)
    if(soloBtn)nodes.push(soloBtn)
  }else if(!passkeysOk){
    if(googleBtn)nodes.push(googleBtn)
    if(guestBtn)nodes.push(guestBtn)
    if(guestHint)nodes.push(guestHint)
    if(soloBtn)nodes.push(soloBtn)
  }else{
    if(googleBtn)nodes.push(googleBtn)
    if(guestBtn)nodes.push(guestBtn)
    if(googleDivider)nodes.push(googleDivider)
  }

  const preferPasskeySignIn=passkeysOk&&!inApp&&tools.lastMethod==='passkey'
  sign=button(
    'signIn',
    preferPasskeySignIn?'primary':'ghost',
    preferPasskeySignIn
      ?t('Sign in with Passkey','Passkey 直接登入')
      :t('Already have a Passkey? Sign in','已有 Passkey？直接登入'),
    ()=>invoke(sign,'login')
  )
  input=element('input',{
    id:'playerName',type:'text',maxLength:32,required:true,dir:'auto',spellcheck:false,
    autocomplete:'off',enterKeyHint:'done',value:tools.name
  })
  input.setAttribute('aria-label',t('Pilot callsign (can rename anytime)','機師代號（隨時可改）'))
  const nameRow=element('div',{className:'auth-name-row'},'',
    element('label',{htmlFor:'playerName'},t('Callsign','機師代號')),input)
  const demotePasskey=!passkeysOk||inApp
  submit=button('registerPilot',demotePasskey?'ghost':'primary',t('Sign up with Passkey','Passkey 一鍵註冊'),null,'submit')
  if(demotePasskey){
    submit.style.cssText='background:var(--action);color:var(--text);border:1px solid var(--rule);box-shadow:none'
  }
  signupForm=element('form',{className:'auth-signup-card'},'',nameRow,submit)
  if(!passkeysOk){
    disablePasskeyControls()
    const note=tools.googleEnabled
      ?(inApp
        ?t('Passkeys are blocked in this in-app browser — use Google above or open in Safari / Chrome.',
          '呢個內置瀏覽器唔支援 Passkey — 建議用上面 Google 登入或用 Safari / Chrome 開啟。')
        :t('Passkeys are not supported in this browser — use Google above or open in Safari / Chrome.',
          '呢個瀏覽器唔支援 Passkey — 建議用上面 Google 登入或用最新版 Safari / Chrome 開啟。'))
      :(inApp
        ?t('Passkeys are blocked in this in-app browser — open in Safari / Chrome to sign in.',
          '呢個內置瀏覽器唔支援 Passkey — 請用 Safari / Chrome 開啟登入。')
        :t('Passkeys are not supported in this browser — open in an up-to-date Safari / Chrome to sign in.',
          '呢個瀏覽器唔支援 Passkey — 請用最新版 Safari / Chrome 開啟登入。'))
    signupForm.prepend(element('p',{
      className:'auth-lead',
      style:'margin:0;font-size:12px'
    },note))
  }
  signupForm.onsubmit=e=>{
    e.preventDefault()
    invoke(submit,'register',input.value.normalize('NFKC').trim())
  }
  const passkeyItems=preferPasskeySignIn?[sign,signupForm]:[signupForm,sign]
  if(inApp){
    const summaryText=passkeysOk
      ?t('Passkey · Blocked in most in-app browsers','Passkey（大部分內置瀏覽器會阻擋）')
      :t('Passkey · Unavailable in this in-app browser','Passkey（此內置瀏覽器唔支援）')
    const passkeyDetails=element('details',{
      id:'inAppPasskeyFallback',
      className:'auth-passkey-details'
    },'',element('summary',{},summaryText),element('div',{className:'auth-passkey-inner'},'',...passkeyItems))
    nodes.push(passkeyDetails)
  }else if(!passkeysOk){
    const passkeyDetails=element('details',{
      id:'unsupportedPasskeyDetails',
      className:'auth-passkey-details'
    },'',element('summary',{},t('Passkey · Not supported in this browser','Passkey（此瀏覽器暫唔支援）')),
      element('div',{className:'auth-passkey-inner'},'',...passkeyItems))
    nodes.push(passkeyDetails)
  }else{
    nodes.push(...passkeyItems)
    if(soloBtn)nodes.push(soloBtn)
  }

  body.replaceChildren(...nodes)
  error.textContent=tools.warning||''
  if(tools.warning)renderRecovery(recovery,tools.initialError||null,tools,t,inApp,platform,refs())
  const inAppFocus=inAppBanner?.querySelector?.('a,button')||null
  const focusTarget=guestHero
    ?guestBtn
    :(googleFirstNoPasskey
      ?googleBtn
      :(preferPasskeySignIn&&!inApp
        ?sign
        :(googleBtn||(inApp?(inAppFocus||soloBtn||sign):(passkeysOk?submit:(guestBtn||soloBtn||sign))))))
  focusTarget?.focus?.({preventScroll:true})
}
