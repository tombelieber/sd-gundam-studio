import {modeName,isOpenWorldMode} from './battle-modes.mjs'
import {el,t,toast} from './panel.mjs'
import {cleanName} from './options.mjs'
import {requestPilot} from './auth-ui-api.mjs'
import {sessionGate} from './auth-ui-session.mjs'
import {mountLogin} from './auth-ui-form.mjs'
import {onSessionChanges} from './auth-ui-events.mjs'

function message(error,action){
  if(error?.name==='NotAllowedError'||error?.name==='AbortError'){
    return action==='login'
      ?t('No passkey selected. Try again or create a pilot.','未選取通行密鑰。請再試，或者建立機師帳戶。')
      :t('Setup stopped before the passkey was saved. Please try again.','未完成設定通行密鑰，請再試。')
  }
  if(error?.name==='ConstraintError')return t(
    'Choose a passkey provider that supports device verification.','請選擇支援裝置身份驗證嘅通行密鑰供應商。')
  if(error?.name==='InvalidStateError')return t('This device already has a passkey. Try signing in.','呢部裝置已有通行密鑰，請嘗試登入。')
  if(error?.name==='SecurityError'||error?.name==='NotSupportedError')return t(
    'Open this page in an up-to-date browser that supports passkeys.','請用支援通行密鑰嘅最新版瀏覽器開啟呢一頁。')
  if(error?.code==='rate')return t('Too many attempts. Wait a moment and try again.','嘗試次數過多，請稍後再試。')
  if(error?.code==='expired')return t('Your session expired. Sign in again to continue.','登入已過期，請重新登入。')
  if(error?.code==='invalid'||error?.code==='unverified')return t('Verification failed. Try your passkey again.','未能驗證身份，請再試一次。')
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

export function onlinePilot(options,ui,update){
  const gate=sessionGate(requestPilot,update)
  const refresh=()=>gate.refresh().catch(()=>{})
  const events=onSessionChanges(refresh)
  const profile=()=>open(false,'profile')
  const current=()=>gate.current()

  function signedIn(pilot){
    const signal=ui.show('profile',t('Pilot account','機師帳戶'),
      '<div class="pilot-card"><svg aria-hidden="true"><use href="#people"/></svg><b id="activePilot" dir="auto"></b></div>'+
      '<p id="authError" role="alert"></p><button class="ghost" id="logout">'+t('Sign out','登出')+'</button>'+offlineButton())
    el('activePilot').textContent=pilot.name
    const button=el('logout')
    el('editOffline').onclick=ui.callSign
    button.onclick=async()=>{
      button.disabled=el('editOffline').disabled=true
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
        button.disabled=el('editOffline').disabled=false
        el('authError').textContent=message(error,'logout')
      }
    }
  }

  async function open(battle,mode,resume){
    const guest=!current()
    const next=pilot=>resume
      ?resume(pilot,mode==='host'?gate.issueHostContinuation(pilot):undefined)
      :signedIn(pilot)
    if(mode==='profile'&&guest)return prompt()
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
    function prompt(warning=''){
      const modal=ui.show('auth',t('Sign in','登入'),
        '<p class="auth-context"><svg aria-hidden="true"><use href="#people"/></svg>'+intent(battle,mode)+'</p>'+
        '<div id="credentials"></div>'+(mode==='profile'?offlineButton():''))
      if(mode==='profile')el('editOffline').onclick=ui.callSign
      const openWorld=isOpenWorldMode(battle)
      const reason={
        host:openWorld
          ?t('Sign in to create a private room for friends (real pilots only, no AI).','登入後可以開全真人朋友房（無 AI）。')
          :t('Sign in to create a 5v5 room for up to nine friends. AI fills open seats.','登入後可以開 5v5 朋友房，邀請最多九位朋友，空位由 AI 補齊。'),
        join:t('Sign in to join. Your invitation will stay open.','登入後會直接加入朋友嘅房間。'),
        queue:openWorld
          ?t('Sign in to join the open world with real pilots (no AI). Solo flight is always available offline.','登入後即可加入全真人公開世界（無 AI）。單人飛行隨時可以離線玩。')
          :t('Sign in to play online. Practice and free flight are always available offline.','網上對戰需要登入。AI 練習同自由飛行可以離線玩。'),
        profile:t('Use a passkey to play online with other pilots.','使用通行密鑰登入，同其他機師一齊玩。')
      }[mode]
      mountLogin(el('credentials'),t,{
        name:options.name,reason,warning,
        heading(text){
          el('heading').textContent=text
          el('body').scrollTop=0
        },
        async run(action,name){
          if(action==='register'&&(!name||name!==cleanName(name)))return t(
            'Use up to 16 letters, numbers, spaces, dots, dashes or underscores.',
            '最多 16 個字，可用中文、英文字母、數字、空格、句點、短橫線或底線。')
          if(modal.aborted)return
          try{
            const pilot=await gate.perform(action,modal,name)
            if(modal.aborted)return
            events.changed()
            next(pilot)
          }catch(error){
            if(!modal.aborted)return message(error,action)
          }
        }
      })
    }
  }
  return {require:open,current,profile,refresh}
}
