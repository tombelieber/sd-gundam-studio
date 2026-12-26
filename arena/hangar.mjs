import {roomMode,modeHint,modeName,modeShortName,modeIndex,publicMode,offlineMode,preferredMode,selectMode,isOpenWorldMode} from './battle-modes.mjs'
import {isFollow,isPvp,isFlight,isPublicRoom} from './network-admission.mjs'
import {createRoom} from './net.mjs'
import {onlinePilot,rememberAuthMethod,takeAuthIntent} from './auth-ui.mjs'
import {playShareUrl,androidChromeIntentUrl,copyTextWithFallback} from './auth-ui-form.mjs'
import {isInAppBrowser,inAppPlatform,sanitizeAnalyticsReason} from './analytics-client.mjs'
import {parseInviteLanding,trackInviteLandedOnce} from './invite.mjs'
import {shortRoomCode} from './room-roster.mjs'
import {gameUpdates} from './game-updates.mjs'
import {fetchLobbyRooms,renderLobbyStrip} from './lobby-ui.mjs'
import {mountLocalePicker} from './locale-picker.mjs'
import {isLocaleLoaded,loadLocale} from './locale-loader.mjs'
import {syncWhatsNewButton} from './whats-new.mjs'
import {syncFeedbackButton} from './feedback-ui.mjs'
import {el,t,lang,panel,toast} from './panel.mjs'
import {installed,canNativeInstall,onInstallChange,resolveInstallState} from './install-sheet.mjs'
import {isValidPlayableUnit,listPlayableUnits,resolveUnitChassis,resolveUnitLocaleName} from './unit-kit-resolver.mjs'

export function hangar(options,paths,actions,analytics){
  let lobbyData=null
  let lobbyPoll=null
  const ui=panel(options,{...actions,openLobby:back=>openLobby(back)},paths,analytics)
  const codes=[]
  const account=onlinePilot(options,ui,()=>{
    codes.length=0
    update()
  },{onSolo:()=>actions.launch('flight'),onGuestFlight:pilot=>actions.launch('online','pvp',pilot),analytics})
  const join=(room,target)=>{
    if(room==='flight'||room==='pvp'){
      const cur=account.current()
      if(cur)return actions.launch('online',room,cur,target)
      return account.enterGuest(pilot=>actions.launch('online',room,pilot,target),room)
    }
    return account.require(roomMode(room),isPublicRoom(room)?'queue':'join',
      pilot=>actions.launch('online',room,pilot,target),{room})
  }
  function hostOwnRoom(modeChoice){
    const choice=modeChoice||battle()
    return account.require(choice,'host',(pilot,take)=>{
      const codeFor=m=>(codes[modeIndex(m)]??=createRoom(m,pilot.region))
      ui.invite(codeFor(choice),take,isOpenWorldMode(choice)?codeFor:null)
    })
  }
  function openLobby(back){
    analytics?.track('lobby_opened',{source:back?'pause':'hangar'})
    ui.lobby({
      initialData:lobbyData,
      onData(fresh){
        lobbyData=fresh
        renderLobbyStrip(el('openLobby'),lobbyData,t)
      },
      onJoinRoom(r){
        analytics?.track('online_cta_clicked',{mode:r.mode,source:'lobby_room',region:r.region,room_players:r.players})
        if(r.mode==='pvp'||r.mode==='flight'){
          selectMode(options,r.mode)
          actions.edit('mode')
          return join(r.room,{region:r.region,slotIndex:r.slotIndex})
        }
        return join(r.room)
      },
      onQuickJoin(mode){
        analytics?.track('online_cta_clicked',{mode,source:'lobby_quick'})
        selectMode(options,mode)
        actions.edit('mode')
        return join(publicMode(mode))
      },
      onCreateOwn(mode){
        return hostOwnRoom(mode)
      },
      done:back
    })
  }
  async function refreshLobbyStrip(){
    if(document.hidden||el('hangar')?.hidden)return
    const fresh=await fetchLobbyRooms()
    if(fresh.ok||!lobbyData){
      lobbyData=fresh
      renderLobbyStrip(el('openLobby'),lobbyData,t)
    }
  }
  let inviteLanding=parseInviteLanding(location.href)
  let invite=inviteLanding.room
  if(!invite&&inviteLanding.modeParam)selectMode(options,inviteLanding.modeParam)
  const battle=()=>invite?roomMode(invite):preferredMode(options)
  const nodes=[...document.querySelectorAll('[data-zh]')].map(n=>[n,n.textContent])
  const unitButtons=[...(el('units')?.querySelectorAll('button[data-unit]')||[])]
  const buttons=[...el('roles').querySelectorAll('button')]
  let pendingPreviewUnit=null
  const inAppBanner=isInAppBrowser()?(()=>{
    const platform=inAppPlatform()
    const shareUrl=playShareUrl()
    const intentUrl=platform==='android'?androidChromeIntentUrl(shareUrl):null
    const wrap=document.createElement('div')
    wrap.id='inAppBanner'
    wrap.setAttribute('role','region')
    wrap.style.cssText='box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:6px 0 0;padding:8px 10px;border-radius:10px;border:1px solid #ffbe5c88;background:rgba(6,24,38,.86);backdrop-filter:blur(14px);color:#f3f8fc;display:flex;flex-direction:column;gap:6px;pointer-events:auto;font-size:12px;line-height:1.35;overflow:hidden'
    const top=document.createElement('div')
    top.style.cssText='display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0'
    const copy=document.createElement('span')
    copy.id='inAppBannerText'
    copy.style.cssText='min-width:0;overflow-wrap:anywhere;flex:1'
    const dismiss=document.createElement('button')
    dismiss.type='button'
    dismiss.id='inAppBannerClose'
    dismiss.textContent='×'
    dismiss.style.cssText='flex:none;width:24px;height:24px;min-height:24px;padding:0;margin:0;border-radius:999px;border:1px solid #c6d8e055;background:rgba(255,255,255,.08);color:#d7e7f2;font-size:15px;line-height:1;display:grid;place-items:center'
    dismiss.onclick=()=>{wrap.remove()}
    top.append(copy,dismiss)
    const row=document.createElement('div')
    row.style.cssText='display:flex;flex-wrap:wrap;gap:6px;width:100%;min-width:0'
    const btnStyle='box-sizing:border-box;flex:1 1 auto;min-width:0;min-height:32px;padding:4px 9px;border-radius:7px;font-size:12px;font-weight:750;line-height:1.2;white-space:normal;text-align:center;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;border:1px solid #ffbe5c88;background:rgba(255,190,92,.16);color:#ffe4b5'
    let openEl=null
    if(intentUrl){
      openEl=document.createElement('a')
      openEl.id='inAppBannerOpen'
      openEl.href=intentUrl
      openEl.style.cssText=btnStyle+';background:linear-gradient(115deg,#e73c27,#ff6346);border-color:#ffb492;color:#fff'
      row.append(openEl)
    }
    const copyBtn=document.createElement('button')
    copyBtn.type='button'
    copyBtn.id='inAppBannerCopy'
    copyBtn.style.cssText=btnStyle
    copyBtn.onclick=()=>copyTextWithFallback(copyBtn,playShareUrl(),null,toast,t)
    const guideBtn=document.createElement('button')
    guideBtn.type='button'
    guideBtn.id='inAppBannerGuide'
    guideBtn.setAttribute('aria-haspopup','dialog')
    guideBtn.style.cssText=btnStyle+';border-color:#49e1ff88;background:rgba(73,225,255,.14);color:#b8f4ff'
    guideBtn.onclick=()=>{
      ui.install(()=>{ui.clear();actions.dismiss()},{shareUrl:playShareUrl()})
    }
    row.append(copyBtn,guideBtn)
    wrap.append(top,row)
    const links=el('links')
    if(links?.parentElement)links.parentElement.append(wrap)
    else el('hangar').append(wrap)
    return {
      sync(){
        if(!wrap.isConnected)return
        wrap.setAttribute('aria-label',t('Full WebGPU experience tip','滿血 WebGPU 體驗提示'))
        dismiss.ariaLabel=t('Dismiss','關閉')
        copy.textContent=platform==='ios'
          ?t('⚡ Unlock full WebGPU + 120Hz & Fullscreen App: tap ••• → Open in Safari, then Add to Home Screen.',
            '⚡ 解鎖滿血 WebGPU + 120Hz 全螢幕 App：點右上「•••」→ 用 Safari 開啟，再加入主畫面即免再開瀏覽器。')
          :platform==='android'
            ?t('⚡ Unlock full WebGPU & Fullscreen App: open in Chrome, then tap Install App.',
              '⚡ 解鎖滿血 WebGPU 全螢幕 App：用 Chrome 開啟再按「安裝應用程式」，以後桌面一撳直入。')
            :t('⚡ Unlock full WebGPU & Fullscreen App: open in Safari or Chrome and install to Home Screen.',
              '⚡ 解鎖滿血 WebGPU 全螢幕 App：用 Safari 或 Chrome 開啟並加入主畫面。')
        if(openEl)openEl.textContent=t('Open in Chrome','用 Chrome 開啟')
        copyBtn.textContent=t('Copy link','複製連結')
        guideBtn.textContent=platform==='ios'
          ?t('Install & 120Hz','安裝 + 120Hz 教學')
          :t('Install App','安裝 App 教學')
      }
    }
  })():null
  const INSTALL_PILL_DISMISS_KEY='sdgundam.installPillDismissed'
  let installPillDismissed=false
  try{installPillDismissed=sessionStorage.getItem(INSTALL_PILL_DISMISS_KEY)==='1'}catch{}
  function syncInstallPill(){
    const wrap=el('installPill')
    if(!wrap)return
    if(inAppBanner||installPillDismissed){wrap.hidden=true;return}
    const statusInfo=actions.status?.()||{}
    const state=resolveInstallState({
      inApp:false,
      isInstalled:installed(),
      isWebGPU:Boolean(statusInfo.isWebGPU),
      isIos:Boolean(statusInfo.isIos),
      screenHz:Number(statusInfo.screenHz)||0,
      canNativePrompt:canNativeInstall()
    })
    if(!state.needsPrompt){wrap.hidden=true;return}
    wrap.hidden=false
    wrap.dataset.mode=state.pillMode
    wrap.setAttribute('aria-label',t('Install app for full immersion','安裝全螢幕滿血體驗'))
    const dismissBtn=el('installPillDismiss')
    if(dismissBtn)dismissBtn.ariaLabel=t('Dismiss','關閉')
    const copyEl=el('installPillCopy')
    if(copyEl){
      if(state.pillMode==='ios_120hz'){
        copyEl.textContent=t('Unlock iPhone 120Hz ProMotion','解鎖 iPhone 真 120Hz 流暢模式')
      }else if(state.pillMode==='ios_install'){
        copyEl.textContent=t('Install App · Fullscreen WebGPU + 120Hz','安裝 App · 全螢幕 WebGPU + 120Hz')
      }else if(state.pillMode==='native'){
        copyEl.textContent=t('Install App · Fullscreen WebGPU','一鍵安裝全螢幕 WebGPU App')
      }else{
        copyEl.textContent=t('Install App · Fullscreen','安裝 App · 全螢幕直入')
      }
    }
  }
  const installPillOpen=el('installPillOpen')
  if(installPillOpen){
    installPillOpen.onclick=()=>{
      const mode=el('installPill')?.dataset?.mode
      ui.install(()=>{ui.clear();actions.dismiss()},{
        shareUrl:playShareUrl(),
        focus120Hz:mode==='ios_120hz'
      })
    }
  }
  const installPillDismiss=el('installPillDismiss')
  if(installPillDismiss){
    installPillDismiss.onclick=()=>{
      installPillDismissed=true
      try{sessionStorage.setItem(INSTALL_PILL_DISMISS_KEY,'1')}catch{}
      syncInstallPill()
    }
  }
  onInstallChange(syncInstallPill)
  function update(){
    const role=options.role
    const unit=isValidPlayableUnit(options.unit)?options.unit:0
    options.unit=unit
    const model=paths.rigs[role]?role:0
    const roleNames=t(['Duelist','Vanguard','Strategist'],['強襲','重裝','支援'])
    for(const b of unitButtons){
      const uid=Number(b.dataset.unit)
      b.setAttribute('aria-pressed',String(uid===unit))
      b.setAttribute('aria-busy',String(pendingPreviewUnit===uid))
    }
    for(const [i,b] of buttons.entries()){
      b.setAttribute('aria-pressed',String(role===i))
      const span=b.querySelector('span')
      if(span)span.textContent=roleNames[i]
    }
    const chassis=resolveUnitChassis(unit)||listPlayableUnits()[0]
    el('serial').textContent=chassis?.code||'ZGMF-X20A'
    el('unit').textContent=resolveUnitLocaleName(unit,lang())
    const skills=t(['SEED Overdrive','Barrier field','Repair pulse'],['SEED 覺醒','範圍護盾','修復脈衝'])
    const hints=t(['2× boost · 1.25× ROF (5s)','Protect allies','Heal HP + 50% Shield'],['推進 2× · 射速 1.25× (5s)','保護隊友','修復 HP + 50% 護盾'])
    el('kit').innerHTML='<strong>'+[450,550,400][role]+' HP · '+[180,260,150][role]+' SHD</strong><span>'+skills[role]+' · '+hints[role]+'</span>'
    const pilot=account.current()
    const signedIn=Boolean(pilot&&!pilot.guest)
    el('pilotName').textContent=pilot
      ?(pilot.guest?t(pilot.name+' · Sign in',pilot.name+' · 登入'):pilot.name)
      :t('Sign in / Sign up','登入 / 註冊')
    el('pilot').classList.toggle('signed-in',signedIn)
    el('pilot').classList.toggle('is-guest',Boolean(pilot?.guest))
    el('pilot').ariaLabel=pilot
      ?(pilot.guest?t('Guest pilot, '+pilot.name+'. Sign in or sign up','訪客機師，'+pilot.name+'。登入或註冊'):t('Pilot account, ','機師帳戶，')+pilot.name)
      :t('Sign in or sign up','登入或註冊')
    const muted=options.muted||!options.volume
    el('audio').classList.toggle('silent',muted)
    el('audio').ariaLabel=muted?t('Enable sound','開啟聲音'):t('Mute sound','靜音')
    el('audio').setAttribute('aria-pressed',String(!muted))
    const choice=battle()
    const openWorld=isOpenWorldMode(choice)
    const isPvpSelected=isPvp(invite)||(!invite&&choice==='pvp')
    const isPeaceSelected=(isFlight(invite)&&!isPvp(invite))||(!invite&&choice==='flight')
    const modeTone=isPvpSelected?'pvp':isPeaceSelected?'flight':'match'
    el('quick').dataset.modeTone=modeTone
    el('rules').dataset.modeTone=modeTone
    el('launchLabel').textContent=isFollow(invite)
      ?t('Join world','加入世界')
      :invite
        ?t('Join room','加入房間')
        :t('Play','出擊')
    const fmtEl=document.querySelector('#quick .format')
    if(fmtEl)fmtEl.textContent=isPvpSelected
      ?'PVP · 100'
      :isPeaceSelected
        ?(invite&&!isFollow(invite)?'CO-OP':t('NO PVP','純和平'))
        :'5V5'
    const switchEl=el('worldModeSwitch')
    if(switchEl){
      switchEl.hidden=!!invite
      for(const btn of switchEl.querySelectorAll('button[data-world-mode]')){
        const active=btn.dataset.worldMode===choice
        btn.setAttribute('aria-pressed',String(active))
      }
    }
    el('rules').disabled=!!invite
    el('modeName').textContent=modeShortName(choice,t)
    const diffEl=el('modeDiff')
    if(diffEl){
      diffEl.textContent=choice==='pvp'
        ?t('100 Pilots · Combat ON · No Login','100 人 · 自由互攻 · 免登入')
        :choice==='flight'
          ?t('100 Pilots · Peaceful · No Login','100 人 · 純和平無 PvP · 免登入')
          :choice==='clash'
            ?t('5v5 · 3 min · Kowloon / Kai Tak','5v5 · 3 分鐘 · 九龍 / 啟德')
            :choice===true
              ?t('5v5 · 3 Aerial Zones · AI Fill','5v5 · 3 空中據點 · AI 補位')
              :t('5v5 · Single Point A · AI Fill','5v5 · 中央 A 點攻防 · AI 補位')
    }
    el('rules').ariaLabel=t('Change mode, ','更改模式，現時係')+el('modeName').textContent
    renderLobbyStrip(el('openLobby'),lobbyData,t)
    el('matchHint').textContent=!invite&&choice==='pvp'&&!signedIn
      ?t('⚔ 100-Pilot Victoria Harbour PvP · Real players instant join (no AI) · Switch to Peaceful anytime',
        '⚔ 維港百人混戰 PvP · 全真人免登入即時開打（無 AI）· 隨時可切換純和平遊覽')
      :!invite&&choice==='flight'&&!signedIn
        ?t('🕊 Peaceful Sightseeing Only (No PvP) · Real pilots instant join · Shared destruction',
          '🕊 純遊覽飛行模式（不可互攻）· 全真人免登入即時起飛 · 共享拆樓')
        :modeHint(choice,t)
    el('invite').querySelector('span').textContent=invite?t('Leave invite','取消邀請'):t('Friend room','朋友房')
    const banner=el('inviteBanner')
    if(banner){
      const showInvite=!!invite||inviteLanding.hasUtm
      banner.hidden=!showInvite
      if(showInvite){
        const codeTag=invite?shortRoomCode(invite):''
        const kindLabel=isFollow(invite)
          ?t('Friend’s world invite','朋友世界邀請')
          :invite
            ?t('Friend room invite','朋友房邀請')
            :t('Friend challenge invite','朋友挑戰邀請')
        const subText=signedIn
          ?t('Room locked in · Tap Join below to enter immediately.','已鎖定朋友房間 · 撳下面即刻入場。')
          :invite
            ?t('Room locked in · Sign in with Google/Passkey, or jump into open world as Guest.','已鎖定房間 · 可用 Google / Passkey 入房，或免登入訪客直飛維港。')
            :t('Instant Guest free flight ready · Tap below to fly over Victoria Harbour!','免登入訪客自由飛行已就緒 · 撳下面即刻飛維港！')
        banner.innerHTML=
          '<span class="invite-beacon" aria-hidden="true"></span>'+
          '<div class="invite-banner-copy"><strong>'+kindLabel+(codeTag?' <em>'+codeTag+'</em>':'')+'</strong><span>'+subText+'</span></div>'
      }
    }
    if(invite){
      if(isFollow(invite))el('matchHint').textContent=t('Public world invite　·　Real pilots only · No AI','公開世界跟隨連結　·　全真人無 AI')
      else if(isFlight(invite))el('matchHint').textContent=isPvp(invite)?t('Friend room PvP　·　Real pilots only · No AI','自由混戰朋友房　·　全真人無 AI'):t('Friend room　·　Real pilots only · No AI','自由飛行朋友房　·　全真人無 AI')
      else el('matchHint').textContent=t('Friend room 5v5　·　AI fills open seats','5v5 朋友房　·　AI 自動補位')
    }
    syncInstallPill()
  }
  let localePicker=null
  function language(){
    for(const [node,en] of nodes)node.textContent=t(en,node.dataset.zh)
    localePicker?.sync()
    syncWhatsNewButton(el('whatsNew'),lang())
    syncFeedbackButton(el('feedbackBtn'),lang())
    el('roles').ariaLabel=t('Roles','定位')
    if(el('units'))el('units').ariaLabel=t('Mobile suits','機體選擇')
    el('config').ariaLabel=t('Settings','設定')
    el('space').ariaLabel=t('Victoria Harbour in 3D','維港 3D 地圖')
    const disc=el('demoDisclaimer')
    if(disc){
      const cur=lang()
      disc.href=cur==='en'?'/privacy#disclaimer':`/privacy?lang=${encodeURIComponent(cur)}#disclaimer`
    }
    inAppBanner?.sync()
    syncInstallPill()
    update()
  }
  localePicker=mountLocalePicker({
    button:el('language'),
    getLocale:()=>lang(),
    onSelect(code){
      const prev=lang()
      document.documentElement.lang=code
      document.documentElement.dataset.localeSource='manual'
      try{localStorage.language=code}catch{}
      if(prev!==code)analytics?.track('locale_changed',{from_locale:prev,locale:code})
      localePicker?.sync()
      if(isLocaleLoaded(code)){
        language()
      }else{
        loadLocale(code).then(()=>{
          if(lang()===code)language()
        }).catch(()=>{
          if(lang()===code)language()
        })
      }
    }
  })
  for(const b of unitButtons)b.onclick=()=>{
    const uid=Number(b.dataset.unit)
    if(!isValidPlayableUnit(uid))return
    options.unit=uid
    actions.edit('unit')
    if(typeof actions.ensureUnit==='function'){
      pendingPreviewUnit=uid
      update()
      Promise.resolve(actions.ensureUnit(uid)).finally(()=>{
        if(pendingPreviewUnit===uid)pendingPreviewUnit=null
        update()
      })
    }else{
      update()
    }
  }
  for(const [i,b] of buttons.entries())b.onclick=()=>{
    options.role=i
    actions.edit('role')
    update()
  }
  const feedbackContext=()=>({
    pilotName:(el('pilotName')?.textContent||options.name||'').trim().slice(0,24),
    revision:document.documentElement.dataset.gameRevision||'',
    viewport:`${window.innerWidth}x${window.innerHeight}`
  })
  el('whatsNew').onclick=()=>{
    ui.whatsNew(()=>{
      ui.clear()
      actions.dismiss()
      syncWhatsNewButton(el('whatsNew'),lang())
    },feedbackContext)
    syncWhatsNewButton(el('whatsNew'),lang())
  }
  el('feedbackBtn').onclick=()=>{
    ui.feedback(()=>{
      ui.clear()
      actions.dismiss()
    },feedbackContext)
  }
  el('guide').onclick=()=>ui.help()
  el('config').onclick=()=>ui.settings()
  el('pilot').onclick=account.profile
  el('audio').onclick=()=>{
    if(!options.volume){options.volume=.6;options.muted=false}
    else options.muted=!options.muted
    actions.edit('volume')
    toast(options.muted?t('Sound off','已靜音'):t('Sound on','聲音已開啟'))
  }
  const analyticsMode=m=>m===true?'relay':m===false?'deck':String(m||'unknown')
  el('quick').onclick=()=>{
    analytics?.track('online_cta_clicked',{mode:analyticsMode(battle()),invite:!!invite})
    return join(invite||publicMode(battle()))
  }
  el('drill').onclick=()=>{
    const active=isFlight(invite)?preferredMode(options):battle()
    analytics?.track('solo_started',{source:'hangar_drill',mode:analyticsMode(active)})
    actions.launch(isOpenWorldMode(active)?'practice':offlineMode(active))
  }
  el('explore').onclick=()=>{
    analytics?.track('solo_started',{source:'hangar_solo'})
    actions.launch('flight')
  }
  el('circuit').onclick=()=>{
    analytics?.track('solo_started',{source:'hangar_circuit'})
    actions.launch('circuit')
  }
  if(el('replaysBtn')){
    el('replaysBtn').onclick=()=>{
      ui.replays({
        onWatchCode:code=>actions.openReplay?.(code),
        onWatchFile:(bytes,name)=>actions.openReplayBytes?.(bytes,name),
        done:()=>{ui.clear();actions.dismiss()}
      })
    }
  }
  el('rules').onclick=ui.modes
  el('openLobby').onclick=()=>openLobby()
  for(const btn of (el('worldModeSwitch')?.querySelectorAll('button[data-world-mode]')||[])){
    btn.onclick=()=>{
      selectMode(options,btn.dataset.worldMode)
      actions.edit('mode')
      update()
    }
  }
  el('invite').onclick=()=>{
    if(!invite)return hostOwnRoom(battle())
    invite=null
    inviteLanding=parseInviteLanding(location.origin+'/play')
    const url=new URL(location.href)
    url.searchParams.delete('room')
    url.searchParams.delete('utm_source')
    url.searchParams.delete('mode')
    if(new URLSearchParams(url.hash.slice(1)).has('room'))url.hash=''
    history.replaceState(history.state,'',url)
    language()
  }
  addEventListener('hashchange',()=>{
    inviteLanding=parseInviteLanding(location.href)
    invite=inviteLanding.room
    if(inviteLanding.isInvite)trackInviteLandedOnce(inviteLanding,analytics,analyticsMode(battle()))
    language()
  })
  language()
  el('hangar').inert=true
  async function handleOAuthReturn(){
    const params=new URLSearchParams(location.hash.slice(1))
    const ok=params.get('auth_ok')
    const err=params.get('auth_error')
    if(!ok&&!err)return false
    params.delete('auth_ok')
    params.delete('auth_error')
    const nextHash=params.toString()
    const cleanUrl=location.pathname+location.search+(nextHash?'#'+nextHash:'')
    history.replaceState(history.state,'',cleanUrl)
    if(err){
      const saved=takeAuthIntent()
      if(saved?.room&&!invite){
        invite=saved.room
        inviteLanding=parseInviteLanding(location.origin+'/play?utm_source=room_invite#room='+encodeURIComponent(saved.room))
        update()
      }
      analytics?.track('auth_failed',{provider:'google',reason:sanitizeAnalyticsReason(err)})
      account.showError(err)
      return true
    }
    const saved=takeAuthIntent()
    await account.refresh()
    const pilot=account.current()
    if(!pilot||pilot.guest){
      account.showError('expired')
      return true
    }
    rememberAuthMethod('google')
    analytics?.track('auth_completed',{provider:'google',action:saved?.action||'profile'})
    toast(t('Signed in as '+pilot.name,'已登入：'+pilot.name))
    if(!saved||saved.action==='profile')return true
    if(saved.action==='host'){
      const choice=saved.mode||battle()
      account.require(choice,'host',(p,take)=>{
        const codeFor=m=>(codes[modeIndex(m)]??=createRoom(m,p.region))
        ui.invite(codeFor(choice),take,isOpenWorldMode(choice)?codeFor:null)
      })
      return true
    }
    const target=saved.room||invite||publicMode(saved.mode||battle())
    join(target)
    return true
  }
  const hasOAuthReturn=/auth_(?:ok|error)=/.test(location.hash)
  const bootRefresh=hasOAuthReturn?null:account.refresh()
  return {ui,update,join,recheck:account.refresh,ready(){
    for(const node of document.querySelectorAll('[data-play]'))node.disabled=false
    update()
    el('hangar').inert=false
    analytics?.startSession()
    analytics?.track('hangar_viewed',{invite:!!invite||inviteLanding.hasUtm,mode:analyticsMode(battle())})
    if(inviteLanding.isInvite)trackInviteLandedOnce(inviteLanding,analytics,analyticsMode(battle()))
    handleOAuthReturn().then(handled=>{if(!handled&&!bootRefresh)account.refresh()}).catch(()=>{if(!bootRefresh)account.refresh()})
    refreshLobbyStrip()
    if(!lobbyPoll)lobbyPoll=setInterval(refreshLobbyStrip,15_000)
    const qp=new URLSearchParams(location.search)
    const hp=new URLSearchParams(location.hash.slice(1))
    const kcPayload=qp.get('kc')||hp.get('kc')
    const replayCode=qp.get('replay')||hp.get('replay')
    if(kcPayload){
      actions.openKillCam?.(kcPayload)
    }else if(replayCode){
      const startAt=Number(qp.get('t')||hp.get('t')||0)||0
      const clean=(qp.get('clean')||hp.get('clean'))==='1'
      actions.openReplay?.(replayCode,{startAt,clean})
    }else if(location.hash==='#lobby')openLobby()
    gameUpdates(el('hangar'),el('reloadPlay')).catch(()=>{})
  }}
}

export function turntable(game,isMenu){
  let down=null
  const c=el('space')
  c.addEventListener('pointerdown',e=>{
    if(!isMenu()||e.button!==0)return
    c.setPointerCapture(e.pointerId)
    down=e.clientX
  })
  c.addEventListener('pointermove',e=>{
    if(down===null||!isMenu())return
    game.angles.yaw-=(e.clientX-down)*.009
    down=e.clientX
  })
  c.addEventListener('lostpointercapture',()=>{down=null})
  c.addEventListener('wheel',e=>{
    if(!isMenu()||e.ctrlKey)return
    game.angles.zoom=Math.min(1.3,Math.max(.75,game.angles.zoom+e.deltaY*.00065))
    e.preventDefault()
  },{passive:false})
}
