// Bundled into both entry points. Each page owns one deferred browser prompt.
import {androidChromeIntentUrl} from './auth-ui-form.mjs'

const standalone=typeof matchMedia==='function'?matchMedia('(display-mode: standalone)'):{matches:false,addEventListener(){}}
let offer=null,confirmed=false,pending=false
const changes=typeof EventTarget==='function'?new EventTarget():null
const refresh=()=>changes?.dispatchEvent(new Event('change'))
export const installed=()=>confirmed||Boolean(standalone?.matches)||globalThis.navigator?.standalone===true
export const canNativeInstall=()=>Boolean(offer&&!installed())
export function onInstallChange(fn,signal){
  if(!changes||typeof fn!=='function')return()=>{}
  changes.addEventListener('change',fn,signal?{signal}:undefined)
  return()=>changes.removeEventListener('change',fn)
}
standalone?.addEventListener?.('change',refresh)
if(typeof addEventListener==='function'){
  addEventListener('beforeinstallprompt',event=>{
    event.preventDefault()
    offer=event
    refresh()
  })
  addEventListener('appinstalled',()=>{
    confirmed=true
    offer=null
    refresh()
  })
}

export function detectInstallPlatform(uaInput,platformInput,maxTouchPointsInput){
  const ua=String(uaInput??globalThis.navigator?.userAgent??'')
  const plat=String(platformInput??globalThis.navigator?.platform??'')
  const mtp=Number(maxTouchPointsInput??globalThis.navigator?.maxTouchPoints??0)
  if(/FBAN|FBAV|Instagram|Threads|LinkedInApp|MicroMessenger|Line\/|; wv\)/i.test(ua))return 4
  if(/Android/i.test(ua))return 3
  if(/iPhone|iPad|iPod/i.test(ua)||(plat==='MacIntel'&&mtp>1))return 0
  return /Mac/i.test(ua)&&!/Chrome|Edg|Firefox/i.test(ua)?1:2
}

export function detectInAppOs(uaInput,platformInput,maxTouchPointsInput){
  const ua=String(uaInput??globalThis.navigator?.userAgent??'')
  const plat=String(platformInput??globalThis.navigator?.platform??'')
  const mtp=Number(maxTouchPointsInput??globalThis.navigator?.maxTouchPoints??0)
  if(/Android/i.test(ua))return 'android'
  if(/iPhone|iPad|iPod/i.test(ua)||(plat==='MacIntel'&&mtp>1))return 'ios'
  return 'other'
}

export function resolveInstallState({
  inApp=false,
  platformIndex,
  inAppOs,
  isInstalled=false,
  isWebGPU=false,
  isIos=false,
  screenHz=0,
  canNativePrompt=false
}={}){
  const platIdx=Number.isInteger(platformIndex)?platformIndex:detectInstallPlatform()
  const resolvedInApp=Boolean(inApp||platIdx===4)
  const resolvedInAppOs=inAppOs||detectInAppOs()
  const resolvedIos=Boolean(isIos||platIdx===0||(resolvedInApp&&resolvedInAppOs==='ios'))
  const hz=Number(screenHz)||0
  const highHz=hz>65
  const iosCapped60=Boolean(resolvedIos&&hz>0&&hz<=65)
  const webgpuStatus=isWebGPU?'active':(resolvedInApp?'unlock_in_browser':'compat')
  const hzStatus=highHz?'high':(resolvedIos?'ios_capped':'standard')
  let pillMode='ready'
  if(resolvedInApp)pillMode='inapp'
  else if(!isInstalled){
    if(canNativePrompt)pillMode='native'
    else if(resolvedIos)pillMode='ios_install'
    else pillMode='install'
  }else if(iosCapped60){
    pillMode='ios_120hz'
  }
  return {
    platformIndex:platIdx,
    inApp:resolvedInApp,
    inAppOs:resolvedInAppOs,
    isIos:resolvedIos,
    isInstalled:Boolean(isInstalled),
    isWebGPU:Boolean(isWebGPU),
    screenHz:hz,
    webgpuStatus,
    hzStatus,
    iosCapped60,
    pillMode,
    showIos120Guide:Boolean(resolvedIos),
    needsPrompt:pillMode!=='ready'
  }
}

const platforms=['iPhone / iPad · Safari','macOS · Safari','Desktop · Chrome / Edge','Android · Chrome','In-app browser']
const paths={
  external:'M14 3h7v7M21 3 11 13M9 5H4v15h15v-5',
  share:'M8 6l4-4 4 4M12 2v12M7 9H4v12h16V9h-3',
  plus:'M3 3h18v18H3zM7 12h10M12 7v10',
  menu:'M12 5v.6M12 12v.6M12 19v.6',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  check:'M4 12l5 5L20 6',
  copy:'M8 8h13v13H8zM15 5V3H3v12h2',
  bolt:'M13 2 4 14h7l-1 8 9-12h-7l1-8Z'
}
function icon(key){
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key==='menu'?3.5:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
}
function instructions(i,t,inAppOs='ios'){
  const open=['external',t('Open in','用以下瀏覽器開啟'),i<2?'Safari':i===2?'Chrome / Edge':'Chrome']
  const share=['share',t(i?'Click':'Tap','點按'),t('Share','分享')]
  const menu=['menu',t('Open the','打開'),t('Menu','選單')]
  const home=['plus',t('Choose','選擇'),t('Add to Home Screen','加入主畫面')]
  const launchPwa=['bolt',t('Launch from','從主畫面開啟'),t('Home Screen — Fullscreen WebGPU','免再開 Safari · 全螢幕 WebGPU')]
  const inAppSteps=inAppOs==='android'
    ?[
      ['external',t('Tap below or ••• →','按下方按鈕或右上選單 →'),t('Open in Chrome','用 Chrome 開啟')],
      menu,
      ['plus',t('Tap','選擇'),t('Install app / Add to Home screen','安裝應用程式 / 加入主畫面')],
      launchPwa
    ]
    :[
      ['external',t('Tap ••• →','點按右上「•••」→'),t('Open in Safari','用 Safari 開啟（解鎖 WebGPU）')],
      ['share',t('In Safari, tap','喺 Safari 點按'),t('Share → Add to Home Screen','分享 → 加入主畫面（只需一次）')],
      launchPwa
    ]
  const rows=[
    [share,home,launchPwa],
    [open,share,['plus',t('Choose','選擇'),t('Add to Dock','加入 Dock')]],
    [open,['download',t('In the address bar, click','喺網址列按'),t('Install','安裝')],['check',t('Confirm with','確認'),t('Install','安裝')]],
    [open,menu,home],
    inAppSteps
  ][i]
  return rows.map(([key,verb,action],index)=>
    `<li><b aria-hidden="true">${index+1}</b><span>${verb} <mark>${action}</mark></span>${icon(key)}</li>`).join('')
}

function renderBadges(container,state,t){
  if(!container)return
  const gpuChip=state.webgpuStatus==='active'
    ?`<span class="install-badge is-good">✓ WebGPU</span>`
    :state.webgpuStatus==='unlock_in_browser'
      ?`<span class="install-badge is-warn">⚡ ${t('Unlock WebGPU','解鎖滿血 WebGPU')}</span>`
      :`<span class="install-badge">WebGL2</span>`
  const appChip=state.isInstalled
    ?`<span class="install-badge is-good">✓ ${t('Fullscreen App','全螢幕 App')}</span>`
    :`<span class="install-badge is-accent">⛶ ${t('Fullscreen · No Safari Bar','全螢幕 · 無網址列')}</span>`
  const hzChip=state.hzStatus==='high'
    ?`<span class="install-badge is-good">✓ ${state.screenHz}Hz</span>`
    :state.showIos120Guide
      ?`<span class="install-badge is-accent">⚡ ${t('Unlock 120Hz','解鎖 120Hz')}</span>`
      :''
  container.innerHTML=gpuChip+appChip+hzChip
}

function renderIos120Card(container,visible,state,t){
  if(!container)return
  container.hidden=!visible
  if(!visible)return
  const active=state.screenHz>65
  const statusPill=active
    ?`<span class="ios120-pill is-good">✓ ${state.screenHz}Hz</span>`
    :`<span class="ios120-pill">${state.screenHz>0?`${state.screenHz}Hz`:'60Hz'} → 120Hz</span>`
  container.innerHTML=
    `<div class="ios120-head"><strong>⚡ ${t('Unlock iPhone 120Hz ProMotion','解鎖 iPhone 真 120Hz 流暢模式')}</strong>${statusPill}</div>`+
    `<div class="ios120-path" aria-label="${t('iOS Settings path','iPhone 設定路徑')}">`+
      `<span>${t('Settings','設定')}</span><em>›</em>`+
      `<span>${t('Apps','App')}</span><em>›</em>`+
      `<span>Safari</span><em>›</em>`+
      `<span>${t('Advanced','進階')}</span><em>›</em>`+
      `<span>Feature Flags</span>`+
    `</div>`+
    `<div class="ios120-switch-row">`+
      `<span class="ios120-flag">Prefer Page Rendering Updates near 60fps</span>`+
      `<span class="ios120-toggle-off" aria-label="${t('Turn OFF','關閉')}"><i aria-hidden="true"></i>${t('OFF','關閉')}</span>`+
    `</div>`+
    `<p class="ios120-note">${t(
      'Applies to both Safari and your Home Screen App. Fully close & re-open the app after switching OFF.',
      '同時套用於 Safari 同主畫面 App；關閉後重新開啟 App 即享真 120Hz。'
    )}</p>`
}

export function bindGuide(root,t,url,notify,signal,statusInfo=null){
  const find=id=>root.querySelector('#'+id)
  const platform=find('platform'),native=find('native'),copy=root.querySelector('.copy-line')
  const badgesEl=find('installBadges'),ios120El=find('ios120Card'),openExt=find('openExternal')
  const inAppOs=detectInAppOs()
  platform.replaceChildren(...platforms.map((label,i)=>new Option(label,String(i))))
  platform.selectedIndex=detectInstallPlatform()
  const shareBtn=find('share')
  if(shareBtn){
    shareBtn.hidden=!globalThis.navigator?.share
    shareBtn.onclick=()=>globalThis.navigator?.share?.({title:'SD Gundam Studio',url}).catch(()=>{})
  }
  if(copy){
    copy.innerHTML='<span></span>'+icon('copy')
    const label=copy.querySelector('span')
    label.textContent=url
    copy.onclick=async()=>{
      copy.setAttribute('aria-busy','true')
      try{
        await navigator.clipboard.writeText(url)
        if(!signal?.aborted)notify(t('Link copied','已複製連結'))
      }catch{
        if(signal?.aborted)return
        const range=document.createRange(),selection=getSelection()
        range.selectNodeContents(label)
        selection.removeAllRanges()
        selection.addRange(range)
        notify(t('Link selected. Copy it manually.','已選取連結，請手動複製。'))
      }finally{copy.removeAttribute('aria-busy')}
    }
  }
  if(native){
    native.onclick=async()=>{
      if(!offer||pending)return
      const prompt=offer
      offer=null
      pending=true
      refresh()
      try{
        await prompt.prompt()
        await prompt.userChoice
      }catch{
        if(!signal?.aborted)notify(t('Follow the steps below','請跟以下步驟安裝'))
      }finally{pending=false;refresh()}
    }
  }
  function render(){
    const i=platform.selectedIndex,ready=installed()
    const state=resolveInstallState({
      inApp:i===4,
      platformIndex:i,
      inAppOs,
      isInstalled:ready,
      isWebGPU:Boolean(statusInfo?.isWebGPU),
      isIos:Boolean(statusInfo?.isIos||i===0||(i===4&&inAppOs==='ios')),
      screenHz:Number(statusInfo?.screenHz)||0,
      canNativePrompt:Boolean(offer)
    })
    const subEl=find('subtitle')
    if(subEl)subEl.textContent=platforms[i]
    const instEl=find('installed')
    if(instEl){
      instEl.hidden=!ready
      instEl.textContent=t('Installed','已安裝')
    }
    if(native){
      native.hidden=ready||(!pending&&!offer)
      native.disabled=pending
      native.setAttribute('aria-busy',String(pending))
      native.textContent=t('Install App · Fullscreen','一鍵安裝全螢幕 App')
    }
    if(openExt){
      const intentUrl=i===4&&inAppOs==='android'?androidChromeIntentUrl(url):null
      openExt.hidden=!intentUrl
      if(intentUrl){
        openExt.href=intentUrl
        openExt.textContent=t('Open in Chrome (WebGPU)','用 Chrome 開啟（解鎖 WebGPU）')
      }
    }
    platform.ariaLabel=t('Platform','平台')
    platform.hidden=find('steps').hidden=ready
    find('steps').innerHTML=instructions(i,t,inAppOs)
    const ptrEl=find('pointer')
    if(ptrEl){
      ptrEl.hidden=ready||i!==0
      ptrEl.textContent=t('Look for Share in Safari’s toolbar ↓','喺 Safari 工具列搵「分享」↓')
    }
    if(shareBtn)shareBtn.textContent=t('Share','分享')
    if(copy)copy.ariaLabel=t('Copy link','複製連結')+' '+url
    renderBadges(badgesEl,state,t)
    const show120=i===0||(i===4&&inAppOs==='ios')||Boolean(statusInfo?.isIos)
    renderIos120Card(ios120El,show120,state,t)
  }
  platform.onchange=render
  changes?.addEventListener('change',render,signal?{signal}:undefined)
  render()
  return render
}

export function openInstallSheet({show,el,t,toast,back,statusInfo=null,shareUrl=null,focus120Hz=false}){
  const targetUrl=shareUrl||(globalThis.location?.origin?globalThis.location.origin+'/play':'https://sd-gundam-studio.tomtang3.ai/play')
  const view=show('install',t('Install App & Full Immersion','安裝 App · 滿血體驗'),`
      <div class="app-info"><img width="48" height="48" src="/icon-192.png" alt="">
      <div>SD Gundam Studio<small id="subtitle"></small></div><em class="installed" id="installed" hidden></em></div>
      <div id="installBadges" class="install-badges" aria-label="${t('Device capabilities','裝置狀態')}"></div>
      <a id="openExternal" class="primary install-ext-cta" hidden></a>
      <button id="native" class="primary" hidden></button>
      <select id="platform"></select><ol id="steps"></ol><div id="pointer"></div>
      <section id="ios120Card" class="ios120-card" hidden></section>
      <button id="installCopy" class="copy-line"></button><button id="share" class="ghost" hidden></button>`,back)
  bindGuide(el('body'),t,targetUrl,toast,view,statusInfo)
  if(focus120Hz){
    const card=el('body')?.querySelector?.('#ios120Card')
    if(card&&!card.hidden)card.scrollIntoView?.({behavior:'smooth',block:'nearest'})
  }
  return view
}

export function installSettings({show,el,t,toast,back,signal,statusInfo=null,shareUrl=null}){
  const row=el('installApp')
  if(!row)return
  function status(){
    row.querySelector('small').textContent=platforms[detectInstallPlatform()]
    row.querySelector('em').textContent=installed()?t('Installed','已安裝'):'›'
    row.querySelector('em').classList.toggle('installed',installed())
  }
  changes?.addEventListener('change',status,signal?{signal}:undefined)
  status()
  row.onclick=()=>openInstallSheet({show,el,t,toast,back,statusInfo,shareUrl})
}
