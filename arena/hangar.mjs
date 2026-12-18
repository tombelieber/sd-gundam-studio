import {roomMode,modeHint,modeName,modeIndex,publicMode,offlineMode,preferredMode} from './battle-modes.mjs'
import {isFollow,isPvp,isFlight,isPublicRoom} from './network-admission.mjs'
import {createRoom} from './net.mjs'
import {probeRegions} from './region-probe.mjs'
import {getInvitation} from './options.mjs'
import {onlinePilot} from './auth-ui.mjs'
import {gameUpdates} from './game-updates.mjs'
import {el,t,lang,panel,toast} from './panel.mjs'

export function hangar(options,paths,actions){
  const ui=panel(options,actions,paths)
  const codes=[]
  const account=onlinePilot(options,ui,()=>{
    codes.length=0
    update()
  })
  const join=room=>account.require(roomMode(room),isPublicRoom(room)?'queue':'join',
    pilot=>actions.launch('online',room,pilot))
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
    el('pilotName').textContent=pilot?.name??t('Sign in','登入')
    el('pilot').classList.toggle('signed-in',!!pilot)
    el('pilot').ariaLabel=pilot?t('Pilot account, ','機師帳戶，')+pilot.name:t('Sign in or edit offline name','登入或更改離線機師名稱')
    const muted=options.muted||!options.volume
    el('audio').classList.toggle('silent',muted)
    el('audio').ariaLabel=muted?t('Enable sound','開啟聲音'):t('Mute sound','靜音')
    el('audio').setAttribute('aria-pressed',String(!muted))
    el('launchLabel').textContent=isFollow(invite)?t('Join friend’s world','加入朋友世界'):invite?t('Join room','加入房間'):t('Quick match','快速對戰')
    document.querySelector('#quick .format').textContent=isPvp(invite)?'PVP':isFlight(invite)?'CO-OP':'5V5'
    el('rules').disabled=!!invite
    el('modeName').textContent=modeName(battle(),t)
    el('rules').ariaLabel=t('Change mode, ','更改模式，現時係')+el('modeName').textContent
    el('matchHint').textContent=modeHint(battle(),t)
    if(invite){
      el('invite').querySelector('span').textContent=t('Leave invite','取消邀請')
      if(isFollow(invite))el('matchHint').textContent=t('Public world invite　·　Joins your friend’s world','公開世界跟隨連結　·　加入朋友所在世界')
      else if(!isFlight(invite))el('matchHint').textContent=t('Friend room　·　AI fills open seats','朋友房　·　AI 自動補位')
    }
  }
  function language(){
    for(const [node,en] of nodes)node.textContent=t(en,node.dataset.zh)
    el('language').textContent=t('繁中','EN')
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
  el('quick').onclick=()=>join(invite||publicMode(battle()))
  el('drill').onclick=()=>actions.launch(offlineMode(isFlight(invite)?preferredMode(options):battle()))
  el('explore').onclick=()=>actions.launch('flight')
  el('flyTogether').onclick=()=>ui.flights(
    join,
    mode=>account.require(mode,'host',(pilot,take)=>ui.invite(createRoom(mode,pilot.region),take)),
    probeRegions
  )
  el('circuit').onclick=()=>actions.launch('circuit')
  el('rules').onclick=ui.modes
  el('invite').onclick=()=>{
    if(!invite){
      const choice=battle()
      return account.require(choice,'host',(pilot,take)=>
        ui.invite(codes[modeIndex(choice)]??=createRoom(choice,pilot.region),take))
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
  return {ui,update,join,recheck:account.refresh,ready(){
    for(const node of document.querySelectorAll('[data-play]'))node.disabled=false
    update()
    el('hangar').inert=false
    account.refresh()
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
