import {roomMode,modeHint,modeName,modeShortName,modeIndex,publicMode,offlineMode,preferredMode,isOpenWorldMode} from './battle-modes.mjs'
import {isFollow,isPvp,isFlight,isPublicRoom} from './network-admission.mjs'
import {createRoom} from './net.mjs'
import {getInvitation} from './options.mjs'
import {onlinePilot,rememberAuthMethod,takeAuthIntent} from './auth-ui.mjs'
import {gameUpdates} from './game-updates.mjs'
import {el,t,lang,panel,toast} from './panel.mjs'

export function hangar(options,paths,actions,analytics){
  const ui=panel(options,actions,paths)
  const codes=[]
  const account=onlinePilot(options,ui,()=>{
    codes.length=0
    update()
  },{onSolo:()=>actions.launch('flight'),analytics})
  const join=room=>account.require(roomMode(room),isPublicRoom(room)?'queue':'join',
    pilot=>actions.launch('online',room,pilot),{room})
  let invite=getInvitation(location.href)
  const battle=()=>invite?roomMode(invite):preferredMode(options)
  const nodes=[...document.querySelectorAll('[data-zh]')].map(n=>[n,n.textContent])
  const buttons=[...el('roles').querySelectorAll('button')]
  function update(){
    const role=options.role
    const model=paths.rigs[role]?role:0
    for(const [i,b] of buttons.entries())b.setAttribute('aria-pressed',String(role===i))
    el('serial').textContent=['ZGMF-X20A','BRK-01','KTE-02'][model]
    el('unit').textContent=t(['Strike Freedom','Breaker','Kite'],['突擊自由高達','Breaker','Kite'])[model]
    const skills=t(['Tracking missiles','Barrier field','Repair pulse'],['追蹤彈齊射','範圍護盾','修復脈衝'])
    const hints=t(['Chase targets','Protect allies','Heal allies'],['追擊敵機','保護隊友','修復隊友'])
    el('kit').innerHTML='<strong>'+[420,560,390][role]+' HP</strong><span>'+skills[role]+'　·　'+hints[role]+'</span>'
    const pilot=account.current()
    el('pilotName').textContent=pilot?.name??t('Sign in / Sign up','登入 / 註冊')
    el('pilot').classList.toggle('signed-in',!!pilot)
    el('pilot').ariaLabel=pilot?t('Pilot account, ','機師帳戶，')+pilot.name:t('Sign in or sign up','登入或註冊')
    const muted=options.muted||!options.volume
    el('audio').classList.toggle('silent',muted)
    el('audio').ariaLabel=muted?t('Enable sound','開啟聲音'):t('Mute sound','靜音')
    el('audio').setAttribute('aria-pressed',String(!muted))
    const choice=battle()
    const openWorld=isOpenWorldMode(choice)
    el('launchLabel').textContent=isFollow(invite)?t('Join friend’s world','加入朋友世界'):invite?t('Join room','加入房間'):openWorld?t('Free flight','自由飛行'):t('Quick match','快速對戰')
    document.querySelector('#quick .format').textContent=isPvp(invite)||choice==='pvp'?'PVP':isFlight(invite)||choice==='flight'?(invite&&!isFollow(invite)?'CO-OP':t('OPEN','真人')):'5V5'
    el('rules').disabled=!!invite
    el('modeName').textContent=modeShortName(choice,t)
    el('rules').ariaLabel=t('Change mode, ','更改模式，現時係')+el('modeName').textContent
    el('matchHint').textContent=!pilot&&!invite&&openWorld
      ?t('Open world · Real pilots (sign in / sign up) · Solo needs no login','公開世界全真人（登入 / 註冊） · 單人飛行免登入即玩')
      :modeHint(choice,t)
    el('invite').querySelector('span').textContent=invite?t('Leave invite','取消邀請'):t('Friend room','朋友房')
    if(invite){
      if(isFollow(invite))el('matchHint').textContent=t('Public world invite　·　Real pilots only · No AI','公開世界跟隨連結　·　全真人無 AI')
      else if(isFlight(invite))el('matchHint').textContent=isPvp(invite)?t('Friend room PvP　·　Real pilots only · No AI','自由混戰朋友房　·　全真人無 AI'):t('Friend room　·　Real pilots only · No AI','自由飛行朋友房　·　全真人無 AI')
      else el('matchHint').textContent=t('Friend room 5v5　·　AI fills open seats','5v5 朋友房　·　AI 自動補位')
    }
  }
  function language(){
    for(const [node,en] of nodes)node.textContent=t(en,node.dataset.zh)
    const activeLang=lang()==='zh-HK'?'zh-HK':'en'
    const langBtn=el('language')
    langBtn.dataset.active=activeLang
    for(const opt of langBtn.querySelectorAll('.lang-opt'))opt.dataset.active=String(opt.dataset.lang===activeLang)
    langBtn.ariaLabel=activeLang==='zh-HK'?'語言：繁體中文 — 切換至 English':'Language: English — switch to 繁體中文'
    el('roles').ariaLabel=t('Roles','定位')
    el('config').ariaLabel=t('Settings','設定')
    el('space').ariaLabel=t('Victoria Harbour in 3D','維港 3D 地圖')
    update()
  }
  el('language').onclick=()=>{
    document.documentElement.lang=t('zh-HK','en')
    try{localStorage.language=lang()}catch{}
    language()
  }
  for(const [i,b] of buttons.entries())b.onclick=()=>{
    options.role=i
    actions.edit('role')
    update()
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
  el('quick').onclick=()=>{
    analytics?.track('online_cta_clicked',{mode:battle(),invite:!!invite})
    return join(invite||publicMode(battle()))
  }
  el('drill').onclick=()=>{
    const active=isFlight(invite)?preferredMode(options):battle()
    analytics?.track('solo_started',{source:'hangar_drill',mode:active})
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
  el('rules').onclick=ui.modes
  el('invite').onclick=()=>{
    if(!invite){
      const choice=battle()
      return account.require(choice,'host',(pilot,take)=>{
        const codeFor=m=>(codes[modeIndex(m)]??=createRoom(m,pilot.region))
        ui.invite(codeFor(choice),take,isOpenWorldMode(choice)?codeFor:null)
      })
    }
    invite=null
    const url=new URL(location.href)
    url.searchParams.delete('room')
    if(new URLSearchParams(url.hash.slice(1)).has('room'))url.hash=''
    history.replaceState(history.state,'',url)
    language()
  }
  addEventListener('hashchange',()=>{
    invite=getInvitation(location.href)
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
      takeAuthIntent()
      analytics?.track('auth_failed',{provider:'google',reason:err.slice(0,32)})
      account.showError(err)
      return true
    }
    const saved=takeAuthIntent()
    await account.refresh()
    const pilot=account.current()
    if(!pilot){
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
    analytics?.track('hangar_viewed',{invite:!!invite,mode:battle()})
    if(invite)analytics?.track('invite_landed',{mode:battle(),invite_kind:isFollow(invite)?'follow':'friend'})
    handleOAuthReturn().then(handled=>{if(!handled&&!bootRefresh)account.refresh()}).catch(()=>{if(!bootRefresh)account.refresh()})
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
