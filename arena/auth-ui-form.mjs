import {isInAppBrowser} from './analytics-client.mjs'

function element(tag,props,text,...children){
  const node=Object.assign(document.createElement(tag),props)
  if(text)node.textContent=text
  node.append(...children)
  return node
}
const button=(id,className,text,onclick,type='button')=>element('button',{id,type,className,onclick},text)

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

function inAppCard(t,onCopy){
  const url=location.origin+'/play'+(location.hash.includes('room=')?location.hash:'')
  const label=element('span',{},url)
  const copyBtn=element('button',{type:'button',className:'copy-line',
    ariaLabel:t('Copy link','複製連結')+' '+url},'',label,copyIcon())
  copyBtn.onclick=async()=>{
    copyBtn.setAttribute('aria-busy','true')
    try{
      await navigator.clipboard.writeText(url)
      onCopy?.(t('Link copied — open in Safari or Chrome','已複製連結 — 可喺 Safari 或 Chrome 開啟'))
    }catch{
      const range=document.createRange(),sel=getSelection()
      range.selectNodeContents(label)
      sel.removeAllRanges()
      sel.addRange(range)
      onCopy?.(t('Link selected. Copy it manually.','已選取連結，請手動複製。'))
    }finally{
      copyBtn.removeAttribute('aria-busy')
    }
  }
  return element('div',{className:'auth-inapp'},'',
    element('p',{},t(
      'In-app browsers may block passkeys or Google sign-in. Copy this link to open in Safari / Chrome, or fly solo below.',
      'Threads / IG 內置瀏覽器可能阻擋 Passkey 或 Google 登入 — 可複製連結去 Safari / Chrome 開啟，或直接撳下面單人飛行。'
    )),
    copyBtn
  )
}

export function mountLogin(body,t,tools){
  let busy=false
  const error=element('p',{id:'authError',role:'alert'})
  const login=t('Existing passkey sign in','已有通行密鑰登入')
  const setup=t('New pilot · 1-tap Passkey','建立新機師（免密碼 Passkey）')
  async function invoke(active,action,name){
    if(busy)return
    busy=true
    error.textContent=''
    const label=active.textContent
    const controls=body.parentElement.querySelectorAll('button,input')
    for(const control of controls)control.disabled=true
    active.setAttribute('aria-busy','true')
    active.textContent=t('Confirm on your device','請喺裝置確認')
    try{
      error.textContent=await tools.run(action,name)||''
    }finally{
      busy=false
      if(active.isConnected){
        for(const control of controls)control.disabled=false
        active.removeAttribute('aria-busy')
        active.textContent=label
        active.focus({preventScroll:true})
      }
    }
  }
  function showGuest(){
    tools.heading(t('Sign in','登入'))
    error.textContent=''
    const nodes=[
      element('p',{className:'auth-lead'},tools.reason),
      element('p',{className:'auth-help'},t(
        'No email or password needed — use Face ID / Touch ID (Passkey) in 1 tap.',
        '免電郵、免密碼：用裝置 Face ID / 指紋（通行密鑰）一鍵完成。'
      ))
    ]
    if(isInAppBrowser())nodes.push(inAppCard(t,tools.onToast))
    nodes.push(error)
    const create=button('createPilot','primary',setup,showRegister)
    const sign=button('signIn','ghost',login,()=>invoke(sign,'login'))
    nodes.push(create,sign)
    if(tools.googleEnabled){
      const googleBtn=element('button',{id:'googleSignIn',type:'button',className:'ghost'},'',
        googleIcon(),element('span',{},t('Continue with Google (optional)','用 Google 帳戶登入（選用）')))
      googleBtn.onclick=()=>{
        if(busy)return
        busy=true
        googleBtn.disabled=true
        googleBtn.setAttribute('aria-busy','true')
        tools.onGoogle?.()
      }
      nodes.push(element('div',{className:'auth-divider'},t('or','或者')),googleBtn)
    }
    if(tools.onSolo){
      const solo=element('button',{id:'flySoloNow',type:'button',className:'ghost'},'',
        flightIcon(),element('span',{},t('Fly solo in Hong Kong now · No sign-in','暫唔登入 · 直接單人飛維港')))
      solo.onclick=()=>{
        if(busy)return
        tools.onSolo()
      }
      nodes.push(solo)
    }
    body.replaceChildren(...nodes)
    create.focus({preventScroll:true})
  }
  function showRegister(event){
    tools.heading(t('Create a pilot','建立機師帳戶'))
    error.textContent=''
    const info=t(
      'Save a passkey on your device — zero email or password. Keep the callsign or customize it anytime.',
      '通行密鑰只儲存喺你部裝置，免電郵免密碼。可以直接用預設代號即刻起飛，之後隨時改名。'
    )
    const input=element('input',{
      id:'playerName',type:'text',maxLength:32,required:true,dir:'auto',spellcheck:false,
      autocomplete:'off',enterKeyHint:'done',value:tools.name
    })
    input.setAttribute('aria-describedby','nameHelp')
    const submit=button('registerPilot','primary',t('Create passkey','建立通行密鑰'),null,'submit')
    const form=element('form',{},'',
      element('label',{htmlFor:'playerName'},t('Pilot name','機師名稱')),input,
      element('p',{id:'nameHelp',className:'auth-help'},t('Up to 16 characters · You can rename anytime','最多 16 個字 · 隨時可以更改')),submit)
    form.onsubmit=e=>{
      e.preventDefault()
      invoke(submit,'register',input.value.normalize('NFKC').trim())
    }
    const items=[element('p',{},info),error,form,
      button('loginInstead','ghost',t('Back to sign in','返回登入'),showGuest)]
    if(tools.onSolo){
      const solo=element('button',{id:'flySoloNow',type:'button',className:'ghost'},'',
        flightIcon(),element('span',{},t('Fly solo in Hong Kong now · No sign-in','暫唔登入 · 直接單人飛維港')))
      solo.onclick=()=>{if(!busy)tools.onSolo()}
      items.push(solo)
    }
    body.replaceChildren(...items)
    if(event?.pointerType!=='touch'&&matchMedia('(pointer:fine)').matches){input.focus();input.select()}
    else submit.focus({preventScroll:true})
  }
  showGuest()
  error.textContent=tools.warning
}
