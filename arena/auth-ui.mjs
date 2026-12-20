import {modeName,isOpenWorldMode} from './battle-modes.mjs'
import {el,t,toast} from './panel.mjs'
import {cleanName} from './options.mjs'
import {requestPilot} from './auth-ui-api.mjs'
import {unwrapAuthError} from './auth-ui-key.mjs'
import {sessionGate} from './auth-ui-session.mjs'
import {mountLogin} from './auth-ui-form.mjs'
import {onSessionChanges} from './auth-ui-events.mjs'
import {isInAppBrowser} from './analytics-client.mjs'

const AUTH_INTENT_KEY='pilotAuthIntent'
const AUTH_METHOD_KEY='pilotAuthMethod'

export function rememberAuthMethod(method){
  if(method!=='google'&&method!=='passkey')return
  try{localStorage.setItem(AUTH_METHOD_KEY,method)}catch{}
}
export function readAuthMethod(){
  try{
    const value=localStorage.getItem(AUTH_METHOD_KEY)
    return value==='google'||value==='passkey'?value:null
  }catch{return null}
}

export function authErrorMessage(error,action,inApp=isInAppBrowser()){
  const {name,code}=unwrapAuthError(error)
  if(name==='NotAllowedError'||name==='AbortError'||code==='ERROR_CEREMONY_ABORTED'){
    if(inApp)return t(
      'This in-app browser blocked or cancelled the passkey prompt. Open in Safari / Chrome using the link below, or fly solo now.',
      '內置瀏覽器阻擋或取消咗 Passkey 驗證。請複製連結用 Safari / Chrome 開啟，或直接單人飛行。')
    return action==='login'
      ?t('No passkey selected. Try again, or tap Sign up with Passkey below.','未選取通行密鑰。請再試，或撳下面「Passkey 一鍵註冊」。')
      :t('Setup stopped before the passkey was saved. Try again or pick another option below.','未完成設定通行密鑰，請再試或揀下面嘅替代方法。')
  }
  if(name==='ConstraintError'||
    code==='ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT'||
    code==='ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT'||
    code==='ERROR_AUTO_REGISTER_USER_VERIFICATION_FAILURE'){
    return inApp
      ?t('This in-app browser cannot verify your device for passkeys. Copy the link to open in Safari / Chrome, or fly solo.',
        '呢個內置瀏覽器唔支援裝置 Passkey 驗證。請複製連結用 Safari / Chrome 開啟，或直接單人飛行。')
      :t('Choose a passkey provider that supports device verification, or pick another option below.',
        '請選擇支援裝置身份驗證嘅通行密鑰供應商，或改用下面嘅替代方法。')
  }
  if(name==='InvalidStateError'||code==='ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
    return t('This device already has a passkey. Tap Sign in with Passkey above.','呢部裝置已有通行密鑰，請撳上面「Passkey 直接登入」。')
  if(name==='SecurityError'||name==='NotSupportedError'||
    code==='ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG'||
    code==='ERROR_MALFORMED_PUBKEYCREDPARAMS'||
    code==='ERROR_INVALID_DOMAIN'||
    code==='ERROR_INVALID_RP_ID'){
    return inApp
      ?t('Passkeys are restricted inside this in-app browser. Copy the link to open in Safari / Chrome, or fly solo.',
        '呢個內置瀏覽器限制咗 Passkey。請複製連結去 Safari / Chrome 開啟，或直接單人飛行。')
      :t('This browser cannot run passkeys here. Open in an up-to-date Safari / Chrome, or pick another option below.',
        '呢個瀏覽器暫時唔支援 Passkey。請用最新版 Safari / Chrome 開啟，或改用下面嘅替代方法。')
  }
  if(name==='UnknownError'||code==='ERROR_AUTHENTICATOR_GENERAL_ERROR')
    return t('Your device could not complete the passkey check. Try again or use another option below.',
      '裝置未能完成 Passkey 驗證，請再試或改用下面嘅替代方法。')
  if(code==='rate')return t('Too many attempts. Wait a moment and try again.','嘗試次數過多，請稍後再試。')
  if(code==='maintenance')return t('Servers are undergoing maintenance. Try again shortly or fly solo.','伺服器維護中，請稍後再試或直接單人飛行。')
  if(code==='paused')return t('Public matchmaking is temporarily paused. Try again shortly or fly solo.','公開配對暫時暫停，請稍後再試或直接單人飛行。')
  if(code==='expired')return t('Your session expired. Sign in again to continue.','登入已過期，請重新登入。')
  if(code==='google_unavailable')return t('Google sign-in is not enabled yet. Use a 1-tap passkey or fly solo.','Google 登入暫未啟用，可用一鍵 Passkey 或直接單人飛行。')
  if(code==='google_cancelled')return t('Google sign-in was cancelled. Try again or use a passkey.','已取消 Google 登入。可再試或改用通行密鑰。')
  if(code==='invalid'||code==='unverified')return t('Verification failed. Try again.','未能驗證身份，請再試一次。')
  return t('Cannot reach the server. Check your connection and try again.','未能連線到伺服器，請檢查網絡再試。')
}
const message=authErrorMessage

function intent(battle,mode){
  if(mode==='profile')return t('Pilot account','機師帳戶')
  const name=modeName(battle,t)
  if((battle==='flight'||battle==='pvp')&&mode==='queue')return name
  const kind=mode==='queue'?t('Quick match','快速對戰'):t('Friend room','朋友房')
  return kind+'　/　'+name
}
const offlineButton=()=>'<button id="editOffline" class="auth-secondary">'+t('Edit offline pilot name','更改離線機師名稱')+'</button>'

export function saveAuthIntent(data){
  try{
    sessionStorage.setItem(AUTH_INTENT_KEY,JSON.stringify({ts:Date.now(),...data}))
  }catch{}
}
export function takeAuthIntent(){
  try{
    const raw=sessionStorage.getItem(AUTH_INTENT_KEY)
    sessionStorage.removeItem(AUTH_INTENT_KEY)
    if(!raw)return null
    const parsed=JSON.parse(raw)
    if(!parsed||typeof parsed.ts!=='number'||Date.now()-parsed.ts>600_000)return null
    return parsed
  }catch{return null}
}

export function onlinePilot(options,ui,update,{onSolo,onGuestFlight,analytics}={}){
  const gate=sessionGate(requestPilot,update)
  const refresh=()=>gate.refresh().catch(()=>{})
  const events=onSessionChanges(refresh)
  const profile=()=>open(false,'profile')
  const current=()=>gate.current()
  const isSignedIn=p=>Boolean(p)&&!p.guest

  function signedIn(pilot){
    const signal=ui.show('profile',t('Pilot account','機師帳戶'),
      '<div class="pilot-card"><svg aria-hidden="true"><use href="#people"/></svg><b id="activePilot" dir="auto"></b></div>'+
      '<form id="renameForm" class="auth-rename">'+
        '<label for="renameInput">'+t('Online pilot callsign','線上機師名稱')+'</label>'+
        '<input id="renameInput" type="text" maxlength="32" required dir="auto" spellcheck="false" autocomplete="off" enterkeyhint="done">'+
        '<button type="submit" id="saveCallsign" class="ghost">'+t('Save','儲存')+'</button>'+
      '</form>'+
      '<p id="authError" role="alert"></p><button class="ghost" id="logout">'+t('Sign out','登出')+'</button>'+offlineButton())
    el('activePilot').textContent=pilot.name
    const renameInput=el('renameInput')
    renameInput.value=pilot.name
    const saveBtn=el('saveCallsign')
    const button=el('logout')
    el('editOffline').onclick=ui.callSign
    el('renameForm').onsubmit=async e=>{
      e.preventDefault()
      const nextName=renameInput.value.normalize('NFKC').trim()
      if(!nextName||nextName!==cleanName(nextName)){
        el('authError').textContent=t(
          'Use up to 16 letters, numbers, spaces, dots, dashes or underscores.',
          '最多 16 個字，可用中文、英文字母、數字、空格、句點、短橫線或底線。')
        return
      }
      el('authError').textContent=''
      saveBtn.disabled=button.disabled=true
      saveBtn.setAttribute('aria-busy','true')
      try{
        const updated=await gate.perform('rename',signal,nextName)
        if(signal.aborted)return
        el('activePilot').textContent=updated.name
        renameInput.value=updated.name
        events.changed()
        toast(t('Callsign updated','已更新機師名稱'))
      }catch(error){
        if(!signal.aborted)el('authError').textContent=message(error,'rename')
      }finally{
        if(saveBtn.isConnected){
          saveBtn.removeAttribute('aria-busy')
          saveBtn.disabled=button.disabled=false
        }
      }
    }
    button.onclick=async()=>{
      button.disabled=saveBtn.disabled=el('editOffline').disabled=true
      button.setAttribute('aria-busy','true')
      try{
        await gate.perform('logout',signal)
        if(signal.aborted)return
        events.changed()
        ui.dismiss()
        toast(t('Signed out','已登出'))
      }catch(error){
        if(signal.aborted)return
        button.removeAttribute('aria-busy')
        button.disabled=saveBtn.disabled=el('editOffline').disabled=false
        el('authError').textContent=message(error,'logout')
      }
    }
  }

  async function enterGuest(resume, mode = 'pvp'){
    const existing=current()
    if(existing)return resume(existing)
    const signal=ui.show('auth',t('Connecting','連線中'),
      '<div class="busy" role="status" aria-busy="true">'+
      (mode==='pvp'?t('Joining open world PvP…','正在加入百人自由混戰…'):t('Joining peaceful free flight…','正在加入純和平遊覽飛行…'))+
      '</div>')
    try{
      if(!gate.isHydrated()){
        const verified=await gate.verify(signal)
        if(signal.aborted)return
        if(verified)return resume(verified)
      }
      const pilot=await gate.perform('guest',signal)
      if(signal.aborted)return
      events.changed()
      return resume(pilot)
    }catch(error){
      if(signal.aborted)return
      const msg=message(error,'guest')
      toast(msg)
      return open(mode==='pvp'?'pvp':'flight','queue',resume,{warning:msg})
    }
  }

  async function open(battle,mode,resume,{warning='',errorCode='',room=null}={}){
    const guest=!isSignedIn(current())
    const next=pilot=>resume
      ?resume(pilot,mode==='host'?gate.issueHostContinuation(pilot):undefined)
      :signedIn(pilot)
    if(mode==='profile'&&guest&&gate.isHydrated()&&!warning)return prompt('')
    if(warning)return prompt(warning)
    const signal=ui.show('auth',t('Connecting','連線中'),
      '<div class="busy" role="status" aria-busy="true">'+t('Checking your account…','正在核對帳戶…')+'</div>')
    try{
      const pilot=await gate.verify(signal)
      if(signal.aborted)return
      if(isSignedIn(pilot))return next(pilot)
      prompt(guest?'':message({code:'expired'}))
    }catch(error){
      if(!signal.aborted)prompt(message(error))
    }
    function prompt(initialWarning=''){
      const modal=ui.show('auth',t('Sign in / Sign up','登入 / 註冊'),
        '<p class="auth-context"><svg aria-hidden="true"><use href="#people"/></svg>'+intent(battle,mode)+'</p>'+
        '<div id="credentials"></div>'+(mode==='profile'?offlineButton():''))
      if(mode==='profile')el('editOffline').onclick=ui.callSign
      const openWorld=isOpenWorldMode(battle)
      const modeLabel=battle===true?'relay':battle===false?mode:String(battle||mode)
      analytics?.track('auth_shown',{mode:modeLabel,action:mode})
      const reason={
        host:openWorld
          ?t('Sign in or sign up once to host a real-pilot friend room (no AI). You stay signed in automatically.','登入或註冊一次即可開全真人朋友房（無 AI），瀏覽器會自動保持登入。')
          :t('Sign in or sign up once to host a 5v5 friend room. You stay signed in automatically.','登入或註冊一次即可開 5v5 朋友房，瀏覽器會自動保持登入。'),
        join:t('Sign in or sign up once to join. Your invitation stays open and you stay signed in automatically.','登入或註冊一次即刻入房，瀏覽器會自動保持登入。'),
        queue:openWorld
          ?t('Sign in or sign up once to fly with real pilots (no AI). You stay signed in automatically.','登入或註冊一次即可同真人連機飛維港（無 AI），之後會自動保持登入。')
          :t('Sign in or sign up once for online matches. You stay signed in automatically.','登入或註冊一次即可參與線上對戰，之後會自動保持登入。'),
        profile:t('Sign in or sign up with Google or a passkey. Your browser stays signed in automatically.','用 Google 或 Passkey 一次完成登入或註冊，瀏覽器會自動記住登入狀態。')
      }[mode]
      const soloAction=mode!=='profile'&&onSolo?()=>{
        analytics?.track('solo_started',{source:'auth_modal'})
        ui.dismiss()
        onSolo()
      }:null
      const guestAction=mode!=='profile'&&onGuestFlight?async()=>{
        if(modal.aborted)return
        analytics?.track('auth_started',{provider:'guest',action:mode})
        try{
          const existing=current()
          const pilot=existing||await gate.perform('guest',modal)
          if(modal.aborted)return
          analytics?.track('auth_completed',{provider:'guest',action:mode})
          events.changed()
          onGuestFlight(pilot)
        }catch(error){
          const info=unwrapAuthError(error)
          analytics?.track('auth_failed',{provider:'guest',action:mode,reason:info.reason})
          if(!modal.aborted)return {message:message(error,'guest'),error:info,action:'guest'}
        }
      }:null
      const activeGuest=current()?.guest?current().name:''
      mountLogin(el('credentials'),t,{
        name:options.name,reason,warning:initialWarning,
        initialError:errorCode?unwrapAuthError({code:errorCode}):null,
        googleEnabled:gate.googleEnabled(),
        lastMethod:readAuthMethod(),
        guestName:activeGuest,
        onToast:toast,
        onSolo:soloAction,
        onGuest:guestAction,
        onGoogle(){
          analytics?.track('auth_started',{provider:'google',action:mode})
          saveAuthIntent({action:mode,mode:battle||null,room})
          location.assign('/auth/google/start')
        },
        heading(text){
          el('heading').textContent=text
          el('body').scrollTop=0
        },
        async run(action,name){
          if(action==='register'&&(!name||name!==cleanName(name)))return t(
            'Use up to 16 letters, numbers, spaces, dots, dashes or underscores.',
            '最多 16 個字，可用中文、英文字母、數字、空格、句點、短橫線或底線。')
          if(modal.aborted)return
          analytics?.track('auth_started',{provider:'passkey',action})
          try{
            const pilot=await gate.perform(action,modal,name)
            if(modal.aborted)return
            rememberAuthMethod('passkey')
            analytics?.track('auth_completed',{provider:'passkey',action})
            events.changed()
            next(pilot)
          }catch(error){
            const info=unwrapAuthError(error)
            analytics?.track('auth_failed',{provider:'passkey',action,reason:info.reason})
            if(!modal.aborted)return {message:message(error,action),error:info,action}
          }
        }
      })
    }
  }
  return {require:open,enterGuest,current,profile,refresh,showError:(code)=>open(false,'profile',undefined,{warning:message({code}),errorCode:code})}
}
