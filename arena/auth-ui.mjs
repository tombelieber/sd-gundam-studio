import {modeName,isOpenWorldMode} from './battle-modes.mjs'
import {el,t,toast} from './panel.mjs'
import {cleanName} from './options.mjs'
import {requestPilot} from './auth-ui-api.mjs'
import {sessionGate} from './auth-ui-session.mjs'
import {mountLogin} from './auth-ui-form.mjs'
import {onSessionChanges} from './auth-ui-events.mjs'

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

function message(error,action){
  if(error?.name==='NotAllowedError'||error?.name==='AbortError'){
    return action==='login'
      ?t('No passkey selected. Try again, or tap Sign up with Passkey below.','未選取通行密鑰。請再試，或撳下面「Passkey 一鍵註冊」。')
      :t('Setup stopped before the passkey was saved. Please try again.','未完成設定通行密鑰，請再試。')
  }
  if(error?.name==='ConstraintError')return t(
    'Choose a passkey provider that supports device verification.','請選擇支援裝置身份驗證嘅通行密鑰供應商。')
  if(error?.name==='InvalidStateError')return t('This device already has a passkey. Tap Sign in with Passkey above.','呢部裝置已有通行密鑰，請撳上面「Passkey 直接登入」。')
  if(error?.name==='SecurityError'||error?.name==='NotSupportedError')return t(
    'Open this page in an up-to-date browser that supports passkeys.','請用支援通行密鑰嘅最新版瀏覽器開啟呢一頁。')
  if(error?.code==='rate')return t('Too many attempts. Wait a moment and try again.','嘗試次數過多，請稍後再試。')
  if(error?.code==='expired')return t('Your session expired. Sign in again to continue.','登入已過期，請重新登入。')
  if(error?.code==='google_unavailable')return t('Google sign-in is not enabled yet. Use a 1-tap passkey or fly solo.','Google 登入暫未啟用，可用一鍵 Passkey 或直接單人飛行。')
  if(error?.code==='google_cancelled')return t('Google sign-in was cancelled. Try again or use a passkey.','已取消 Google 登入。可再試或改用通行密鑰。')
  if(error?.code==='invalid'||error?.code==='unverified')return t('Verification failed. Try again.','未能驗證身份，請再試一次。')
  return t('Cannot reach the server. Check your connection and try again.','未能連線到伺服器，請檢查網絡再試。')
}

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

export function onlinePilot(options,ui,update,{onSolo,analytics}={}){
  const gate=sessionGate(requestPilot,update)
  const refresh=()=>gate.refresh().catch(()=>{})
  const events=onSessionChanges(refresh)
  const profile=()=>open(false,'profile')
  const current=()=>gate.current()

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

  async function open(battle,mode,resume,{warning='',room=null}={}){
    const guest=!current()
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
      if(pilot)return next(pilot)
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
      analytics?.track('auth_shown',{mode:battle||mode,action:mode})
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
      mountLogin(el('credentials'),t,{
        name:options.name,reason,warning:initialWarning,
        googleEnabled:gate.googleEnabled(),
        lastMethod:readAuthMethod(),
        onToast:toast,
        onSolo:soloAction,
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
            analytics?.track('auth_failed',{provider:'passkey',action,reason:error?.code||error?.name||'unknown'})
            if(!modal.aborted)return message(error,action)
          }
        }
      })
    }
  }
  return {require:open,current,profile,refresh,showError:(code)=>open(false,'profile',undefined,{warning:message({code})})}
}
