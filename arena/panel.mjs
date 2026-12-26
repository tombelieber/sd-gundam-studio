import {installSettings,openInstallSheet} from './install-sheet.mjs'
import {openChart} from './chart-controller.mjs'
import {networkPanel} from './network-panel.mjs'
import {hitchPanel} from './hitch-panel.mjs'
import {roomMode,modeName,modeBadge,preferredMode,openWorldModes,battleModes,selectMode,offlineMode} from './battle-modes.mjs'
import {mountLobbyPanel} from './lobby-ui.mjs'
import {isFollow,isPvp,isFlight,isPublicRoom} from './network-admission.mjs'
import {routeLabels} from './network-location.mjs'
import {guide} from './pilot-guide.mjs'
import {credits} from './credits.mjs'
import {markLatestReleaseSeen,mountWhatsNewPanel} from './whats-new.mjs'
import {resolveReleaseButtonCopy} from './release-notes-meta.mjs'
import {mountFeedbackForm,resolveFeedbackCopy} from './feedback-ui.mjs'
import {mountReplayBrowser} from './replay-ui.mjs'
import {cleanName} from './options.mjs'
import {buildInviteUrl,canNativeShare,resolveShareTarget,shareOrCopyInvite} from './invite.mjs'
import {normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'

export const el=id=>document.getElementById(id)
export const lang=()=>normalizeLocale(document.documentElement.lang)||'en'
export const t=(en,zh)=>translate(en,zh,lang())
let toastTimer
export function toast(text,ms=2600){
  const n=el('notice')
  el('panel').open?el('panel').append(n):document.body.append(n)
  n.textContent=text
  n.className='visible'
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>{n.className=''},ms)
}
const button=(id,text,primary=false)=>'<button class="'+(primary?'primary':'ghost')+'" id="'+id+'">'+text+'</button>'

// The pause control opens this dialog on pointerdown. Its later click may
// land on the newly exposed backdrop without ever having pressed it.
function onBackdrop(dialog,dismiss,signal){
  let pressed,released
  const reset=()=>{pressed=released=undefined}
  function outside(e){
    if(!dialog.open||e.target!==dialog||e.button!==0)return false
    const {top,left,right,bottom}=dialog.getBoundingClientRect()
    return e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom
  }
  dialog.addEventListener('pointerdown',e=>{
    reset()
    if(e.isPrimary&&outside(e))pressed=e.pointerId
  },{signal})
  dialog.addEventListener('pointerup',e=>{
    released=e.pointerId===pressed&&outside(e)?pressed:undefined
    pressed=undefined
  },{signal})
  dialog.addEventListener('pointercancel',reset,{signal})
  dialog.addEventListener('click',e=>{
    const id=released
    reset()
    // Some engines still deliver click as a MouseEvent.
    if(id!==undefined&&(e.pointerId==null||e.pointerId===id)&&outside(e))dismiss()
  },{signal})
}

export function panel(options,actions,paths,analytics){
  const dialog=el('panel'),body=el('body')
  let page='',exit,prevFocus,view
  function clear(){
    if(!dialog.open)return
    view?.abort()
    page=''
    body.removeAttribute('aria-busy')
    dialog.close()
    delete dialog.dataset.page
    el('notice').className=''
    prevFocus?.focus({preventScroll:true})
    prevFocus=null
  }
  function dismiss(){
    if(!dialog.open)return
    if(exit)return exit()
    clear()
    actions.dismiss()
  }
  function show(kind,title,html,done){
    // Outstanding work belongs to exactly one screen. Closing or replacing
    // a credential prompt must also cancel the pending launch.
    view?.abort()
    view=new AbortController()
    onBackdrop(dialog,dismiss,view.signal)
    const fresh=!dialog.open
    page=kind
    dialog.dataset.page=kind
    exit=done
    body.scrollTop=0
    body.removeAttribute('aria-busy')
    body.innerHTML=html
    el('heading').textContent=title
    el('close').ariaLabel=t('Close','關閉')
    if(fresh){
      prevFocus=document.activeElement
      actions.open()
      dialog.showModal()
    }
    el('close').focus({preventScroll:true})
    return view.signal
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()})
  el('close').onclick=dismiss
  function about(done){
    show('credits',t('Map & credits','地圖及鳴謝'),credits(lang()),done)
  }
  function help(done){
    show('guide',t('Controls','操作指南'),guide(t)+button('mapCredits',t('Map & credits','地圖及鳴謝')),done)
    el('mapCredits').onclick=()=>about(()=>help(done))
  }
  function feedback(done,contextGetter){
    const copy=resolveFeedbackCopy(lang())
    const signal=show('feedback',copy.modalTitle,'',done)
    mountFeedbackForm({container:body,locale:lang(),surface:'hangar',toast,getContext:contextGetter})
    return signal
  }
  function replays({onWatchCode,onWatchFile,done}={}){
    const signal=show('replays',t('Replays · Share Codes','重播中心 · 分享碼'),'',done)
    mountReplayBrowser({
      container:body,
      t,
      toast,
      onWatchCode:code=>{clear();onWatchCode?.(code)},
      onWatchFile:(bytes,name)=>{clear();onWatchFile?.(bytes,name)}
    })
    return signal
  }
  function whatsNew(done,contextGetter){
    markLatestReleaseSeen()
    const {ui:btnUi}=resolveReleaseButtonCopy(lang())
    const signal=show('whats-new',btnUi.buttonTitle,'<div class="wn-wrap"><p class="wn-lead">'+btnUi.loadingLabel+'</p></div>',done)
    mountWhatsNewPanel({
      body,
      locale:lang(),
      toast,
      signal,
      onOpenFeedback:()=>feedback(done,contextGetter)
    }).then(title=>{
      if(!signal.aborted&&title)el('heading').textContent=title
    }).catch(()=>{
      if(!signal.aborted){
        body.removeAttribute('aria-busy')
        body.innerHTML='<div class="wn-wrap"><p class="wn-lead">'+btnUi.loadErrorLabel+'</p></div>'
      }
    })
    return signal
  }
  function callSign(){
    show('name',t('Offline pilot','離線機師名稱'),
      '<form><label for="identity">'+t('Name for practice and free flight · Up to 16 characters','AI 練習及自由飛行使用嘅名稱，最多 16 個字')+
      '</label><input id="identity" maxlength="32" type="text" autocomplete="off" spellcheck="false" enterkeyhint="done">'+
      button('saveName',t('Save','儲存'),true)+'</form>')
    const field=el('identity')
    field.value=options.name
    if(matchMedia('(pointer:fine)').matches){
      field.focus()
      field.select()
    }
    field.form.onsubmit=e=>{
      e.preventDefault()
      options.name=cleanName(field.value)
      actions.edit('name')
      dismiss()
    }
  }
  function settings(done){
    const select=(id,title,values,labels)=>'<label>'+title+'<select id="'+id+'">'+values.map((k,i)=>
      '<option value="'+k+'">'+labels[i]+'</option>').join('')+'</select></label>'
    const range=(key,title,min,max,step)=>'<label>'+title+'<input id="'+key+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'"></label>'
    const toggle=(key,title)=>'<label>'+title+'<input id="'+key+'" type="checkbox"></label>'
    const statusInfo=actions.status?.()||{}
    const online=statusInfo.online&&actions.networkReport
    const hasHitches=!!actions.frameReport
    const ios60CapHint=Boolean(statusInfo.isIos&&(statusInfo.screenHz||60)<=65)
      ?'<p class="ios-hz-tip">'+
        t(
          'iPhone Safari caps Web rAF at 60Hz by default. To unlock 120Hz: Settings → Apps → Safari → Advanced → Feature Flags → turn OFF "Prefer Page Rendering Updates near 60fps", then open in Safari.',
          'iPhone Safari 預設將網頁鎖定於 60Hz。如要解鎖真 120Hz：設定 → App → Safari → 進階 → Feature Flags → 關閉「Prefer Page Rendering Updates near 60fps」，並用 Safari 開啟。'
        )+'</p>'
      :''
    const locale=t(['Dynamic','Clear','Thunderstorm','Sunset','Night'],['動態','晴朗','雷雨','黃昏','夜景'])
    const signal=show('settings',t('Settings','設定'),'<div id="prefs">'+
      select('quality',t('Graphics','畫質'),['auto','2','1','0'],t(['Adaptive','High','Balanced','Performance'],['自動調節','高','平衡','效能優先']))+
      select('fpsCap',t('Max frame rate','最高影格率'),['auto','60','120'],t(['Auto (Max Hz)','60 FPS','120 FPS'],['自動（最高更新率）','60 FPS','120 FPS']))+
      ios60CapHint+
      select('weather',t('Weather','天氣'),['auto','sun','storm','sunset','night'],locale)+
      range('sensitivity',t('Aim sensitivity','瞄準靈敏度'),.2,4,.05)+
      toggle('autoLock',t('Hold RMB soft auto-aim (L)','按住右鍵輔助自瞄（L）'))+
      range('volume',t('Volume','音量'),0,1,.02)+
      toggle('reduced',t('Reduce camera motion','減少鏡頭晃動'))+
      toggle('markers',t('Landmark names in flight','飛行時顯示地標'))+
      toggle('hints',t('Control hints','操作提示'))+
      toggle('diagnostics',t('Frame rate and latency','幀率及延遲'))+
      (online?button('networkDetails',t('Connection report','連線報告')):'')+
      (hasHitches?button('hitchDetails',t('Lag & freeze report','卡頓及凍結報告')):'')+
      '<div class="themes" role="group" aria-label="'+t('Menu appearance','選單外觀')+'">'+
      ['auto','light','dark'].map((mode,i)=>'<button data-theme-mode="'+mode+'">'+t(['Auto','Light','Dark'],['自動','淺色','深色'])[i]+'</button>').join('')+
      '</div><button id="installApp" class="app-info"><img width="32" height="32" src="/icon-192.png" alt=""><span>'+
      t('Install App','安裝應用程式')+'<small></small></span><em></em></button>'+
      '</div><div class="panel-row">'+button('mapCredits',t('Map & credits','地圖及鳴謝'))+button('done',t('Done','完成'),true)+'</div>',done)
    installSettings({show,el,t,toast,signal,statusInfo,back(){
      settings(done)
      el('installApp').focus()
    }})
    const themes=el('prefs').querySelectorAll('[data-theme-mode]')
    function mark(mode){
      for(const item of themes)item.setAttribute('aria-pressed',String(item.dataset.themeMode===mode))
    }
    mark(document.documentElement.dataset.theme||'auto')
    for(const item of themes)item.onclick=()=>{
      const mode=item.dataset.themeMode
      document.documentElement.dataset.theme=mode
      try{localStorage.studioTheme=mode}catch{}
      mark(mode)
    }
    for(const field of el('prefs').querySelectorAll('input,select')){
      const key=field.id
      if(field.type==='checkbox')field.checked=options[key]
      else field.value=key==='volume'&&options.muted?0:options[key]
      field.oninput=()=>{
        if(key==='volume')options.muted=false
        options[key]=field.type==='checkbox'?field.checked:field.type==='range'?+field.value:field.value
        actions.edit(key)
        if(online&&key==='diagnostics')el('networkDetails').hidden=!options.diagnostics
      }
    }
    if(online){
      const link=el('networkDetails')
      link.hidden=!options.diagnostics
      link.onclick=()=>networkPanel({
        show,t,button,el,read:actions.networkReport,route:actions.networkRoute,dismiss,
        back(){settings(done);el('networkDetails')?.focus()}
      })
    }
    if(hasHitches){
      el('hitchDetails').onclick=()=>hitchPanel({
        show,t,button,el,read:actions.frameReport,reset:actions.resetFrameReport,sync:actions.telemetryStatus,toast,
        back(){settings(done);el('hitchDetails')?.focus()}
      })
    }
    el('done').onclick=dismiss
    el('mapCredits').onclick=()=>about(()=>settings(done))
  }
  function copyLink(shareInput,source='lobby'){
    const params=typeof shareInput==='string'?{room:shareInput}:(shareInput||{})
    const href=buildInviteUrl(params)
    const copy=el('shareRoom')
    const nativeShare=el('shareRoomNative')
    if(copy){
      copy.querySelector('span').textContent=href
      copy.ariaLabel=t('Copy invitation link','複製邀請連結')
      copy.onclick=async ()=>{
        copy.setAttribute('aria-busy','true')
        try{await shareOrCopyInvite({...params,source,button:copy,selectNode:copy.querySelector('span'),onToast:toast,t,analytics})}
        finally{copy.removeAttribute('aria-busy')}
      }
    }
    if(nativeShare){
      nativeShare.hidden=!canNativeShare()
      nativeShare.onclick=async ()=>{
        nativeShare.setAttribute('aria-busy','true')
        try{await shareOrCopyInvite({...params,source,useNativeShare:true,button:nativeShare,onToast:toast,t,analytics})}
        finally{nativeShare.removeAttribute('aria-busy')}
      }
    }
  }
  const linkMarkup=()=>
    '<div class="share-invite-box">'+
      '<div class="share-actions">'+
        '<button type="button" class="copy-line" id="shareRoom" style="flex:1 1 auto;margin:0"><span></span><svg aria-hidden="true"><use href="#copy"/></svg></button>'+
        '<button type="button" class="ghost share-native-btn" id="shareRoomNative" hidden aria-label="'+t('Share invite link','分享邀請連結')+'"><svg aria-hidden="true"><use href="#share"/></svg></button>'+
      '</div>'+
    '</div>'
  function modes() {
    const active = preferredMode(options)
    const sceneRe = /^\/sortie\/[0-9a-f]{16}\.webp$/i
    const checkSvg = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>'
    const goSvg = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3.5 10.5 8 5 12.5"/></svg>'
    const artFor = (idx, pos = '50% 50%') => {
      const raw = paths?.scenes?.[idx]
      return typeof raw === 'string' && sceneRe.test(raw) ? `<img class="mode-art" style="object-position:${pos}" alt="" src="${raw}">` : ''
    }
    const card = ({ id, family, tone, title, tags, desc, artIdx, artPos, selected = false, launch = '', badge = '' }) =>
      `<button type="button" id="${id}" class="mode-option mode-card-v2" data-family="${family}" data-mode-tone="${tone}" aria-pressed="${selected}">` +
      artFor(artIdx, artPos) +
      `<span class="mode-copy">` +
        `<em class="mode-pill" data-tone="${tone}">${badge}</em>` +
        `<b>${title}</b>` +
        `<span class="mode-tags">${tags.map(x => `<i>${x}</i>`).join('')}</span>` +
        `<span class="mode-desc">${desc}</span>` +
      `</span>` +
      (launch
        ? `<span class="mode-go" aria-hidden="true">${goSvg}</span>`
        : `<span class="mode-check" aria-hidden="true">${selected ? checkSvg : ''}</span>`) +
      `</button>`

    const allCards = [
      {
        id: 'world0', family: 'world', tone: 'pvp', mode: 'pvp', artIdx: 2, artPos: '50% 42%', selected: active === 'pvp',
        badge: t('Open World · PvP', '百人開放世界 · 互攻'),
        title: modeName('pvp', t),
        tags: [t('100 Pilots', '100 人'), t('Combat ON', '可互攻'), t('No Login', '免登入')],
        desc: t('Victoria Harbour free-for-all combat. 3.5s instant respawn, shared city destruction.', '維港百人大圖自由混戰，全真人無 AI，擊破 3.5 秒即時重生。')
      },
      {
        id: 'world1', family: 'world', tone: 'flight', mode: 'flight', artIdx: 1, artPos: '50% 35%', selected: active === 'flight',
        badge: t('Open World · Peaceful', '百人開放世界 · 純和平'),
        title: modeName('flight', t),
        tags: [t('100 Pilots', '100 人'), t('No PvP', '不可互攻'), t('No Login', '免登入')],
        desc: t('Chill sightseeing across Hong Kong landmarks & shared building destruction with zero PvP.', '純飛越維港地標、影相打卡與共享拆樓，玩家互不傷害。')
      },
      {
        id: 'type2', family: 'match', tone: 'match', mode: 'clash', artIdx: 2, artPos: '20% 65%', selected: active === 'clash',
        badge: t('5v5 Team Match', '5v5 團隊對戰'),
        title: modeName('clash', t),
        tags: [t('5v5 · 3 min', '5v5 · 3 分鐘'), t('Kowloon / Kai Tak', '九龍 / 啟德'), t('AI Fill', 'AI 補位')],
        desc: t('Fast 5v5 team knockout battle across Tsim Sha Tsui or Kai Tak Sports Park.', '3 分鐘快節奏 5v5 擊破戰，支援尖沙咀與啟德體育園雙戰場。')
      },
      {
        id: 'type1', family: 'match', tone: 'match', mode: true, artIdx: 1, artPos: '80% 55%', selected: active === true,
        badge: t('5v5 Team Match', '5v5 團隊對戰'),
        title: modeName(true, t),
        tags: [t('5v5 · 3 Zones', '5v5 · 3 空中據點'), t('Team Capture', '團隊佔領'), t('AI Fill', 'AI 補位')],
        desc: t('Control three aerial relay zones above Victoria Harbour to score first.', '爭奪維港上空三個空中接力據點，靠機動與陣型得分。')
      },
      {
        id: 'type0', family: 'match', tone: 'match', mode: false, artIdx: 0, artPos: '50% 50%', selected: active === false,
        badge: t('5v5 Team Match', '5v5 團隊對戰'),
        title: modeName(false, t),
        tags: [t('5v5 · 1 Point', '5v5 · 單點攻防'), t('3 min', '3 分鐘'), t('AI Fill', 'AI 補位')],
        desc: t('Concentrated 5v5 king-of-the-hill brawl over Point A.', '高強度 5v5 中央 A 點攻防戰，瞬間開團。')
      },
      {
        id: 'soloFlight', family: 'solo', tone: 'solo', launch: 'flight', artIdx: 1, artPos: '20% 25%',
        badge: t('Solo · Instant', '單人 · 即時開飛'),
        title: t('Solo Free Flight', '單人自由飛行'),
        tags: [t('1 Pilot', '單人離線'), t('No Login', '免登入'), t('Photo Cruise', '自由影相')],
        desc: t('Private Hong Kong airspace — fly, test weapons & switch time/weather freely.', '專屬全港空域，免登入自由試招、拆樓及拍照漫遊。')
      },
      {
        id: 'soloDrill', family: 'solo', tone: 'solo', launch: 'practice', artIdx: 0, artPos: '80% 30%',
        badge: t('Solo · Training', '單人 · 實戰訓練'),
        title: t('Practice vs AI', 'AI 實戰練習'),
        tags: [t('1P + AI', '單人打 AI'), t('No Login', '免登入'), t('Aim & Combos', '練連招狙擊')],
        desc: t('Warm up weapons, Dragoon pods, and sniper shots against AI mobile suits.', '免排隊即刻開打 AI 靶機，熟習連招、龍騎兵與狙擊。')
      },
      {
        id: 'soloCircuit', family: 'solo', tone: 'solo', launch: 'circuit', artIdx: 2, artPos: '80% 25%',
        badge: t('Solo · Time Trial', '單人 · 競速計時'),
        title: t('Harbour Circuit', '環港計時賽'),
        tags: [t('1 Pilot', '單人競速'), t('Checkpoints', '穿環計時'), t('Personal Best', '刷新紀錄')],
        desc: t('High-speed checkpoint time trial weaving through Victoria Harbour skyscrapers.', '高速穿梭維港摩天大樓檢查點，挑戰個人最快圈速。')
      }
    ]

    const tabsHtml = `<div class="mode-tabs" role="tablist" aria-label="${t('Mode categories', '模式分類')}">` +
      `<button type="button" class="mode-tab" data-filter="all" aria-pressed="true">${t('All (8)', '全部 (8)')}</button>` +
      `<button type="button" class="mode-tab" data-filter="world" aria-pressed="false">${t('World (2)', '百人 (2)')}</button>` +
      `<button type="button" class="mode-tab" data-filter="match" aria-pressed="false">${t('5v5 (3)', '5v5 (3)')}</button>` +
      `<button type="button" class="mode-tab" data-filter="solo" aria-pressed="false">${t('Solo (3)', '單人 (3)')}</button>` +
      `</div>`

    show('modes', t('Select Mode · 8 Ways to Play', '選擇模式 · 8 種玩法'),
      tabsHtml +
      `<div class="mode-grid-v2">${allCards.map(card).join('')}</div>`)

    for (const tab of body.querySelectorAll('.mode-tab')) {
      tab.onclick = () => {
        const f = tab.dataset.filter
        for (const tBtn of body.querySelectorAll('.mode-tab')) tBtn.setAttribute('aria-pressed', String(tBtn === tab))
        for (const c of body.querySelectorAll('.mode-card-v2')) {
          c.hidden = f !== 'all' && c.dataset.family !== f
        }
      }
    }
    for (const item of allCards) {
      const btn = el(item.id)
      if (!btn) continue
      btn.onclick = () => {
        if (item.launch) {
          clear()
          actions.launch(item.launch)
          return
        }
        selectMode(options, item.mode)
        actions.edit('mode')
        dismiss()
      }
    }
  }
  function lobby({initialData,onData,onJoinRoom,onQuickJoin,onCreateOwn,done}={}){
    const signal=show('lobby',t('Game Lobby · Live Rooms','遊戲大廳 · 實時房間'),'',done)
    mountLobbyPanel({
      body,
      signal,
      t,
      initialData,
      onData,
      onJoinRoom:r=>{
        onJoinRoom?.(r)
      },
      onQuickJoin:mode=>{
        onQuickJoin?.(mode)
      },
      onCreateOwn:mode=>{
        onCreateOwn?.(mode)
      }
    })
  }
  function flights(online,host,probe){
    const signal=show('flights',t('Fly together','多人自由飛行'),
      '<p>'+t('Explore Hong Kong, try weapons, and destroy shared buildings together. No timer. Shared damage persists and gradually repairs over time.',
        '一齊飛越香港、試武器、拆樓。不限時，建築破壞會保留並隨時間逐步修復。')+'</p>'+
      '<div class="panel-row">'+
        button('peaceful',t('Peaceful','和平飛行'))+button('pvp',t('PvP','自由混戰'))+'</div>'+
      '<p id="flightRules" aria-live="polite"></p>'+
      '<p id="flightRegion" aria-live="polite"></p>'+
      button('flyOnline',t('Join open world','加入公開世界'),true)+
      button('flyFriends',t('Create a friend room','開私人朋友房')))
    let choice
    function choose(mode){
      choice=mode
      const pvp=mode==='pvp'
      el('peaceful').setAttribute('aria-pressed',String(!pvp))
      el('pvp').setAttribute('aria-pressed',String(pvp))
      el('flightRules').textContent=pvp?t('Anyone can attack you. Respawn after 3.5 seconds.',
        '所有人都可以互相攻擊，擊破後 3.5 秒重生。'):t('Weapons cannot hurt other pilots.','武器唔會傷害其他機師。')
    }
    choose('flight')
    const regionNote=el('flightRegion')
    if(probe&&regionNote){
      regionNote.textContent=t('Checking regional latency…','正在量度各區延遲…')
      probe().then(res=>{
        if(signal.aborted||!regionNote.isConnected)return
        if(res?.best){
          const label=routeLabels(t,{region:res.best}).region||res.best
          const ms=res.rttMs!=null?' (~'+res.rttMs+' ms)':''
          regionNote.textContent=t('Nearest region hint · ','最近區域偏好 · ')+label+ms
        }else{
          regionNote.textContent=t('Automatic regional routing.','自動選擇最近區域。')
        }
      }).catch(()=>{
        if(!signal.aborted&&regionNote.isConnected)regionNote.textContent=t('Automatic regional routing.','自動選擇最近區域。')
      })
    }
    el('peaceful').onclick=()=>choose('flight')
    el('pvp').onclick=()=>choose('pvp')
    el('flyOnline').onclick=()=>online(choice)
    el('flyFriends').onclick=()=>host(choice)
  }
  function invite(room,take,codeFor){
    let current=room
    const copyFor=r=>isPvp(r)
      ?t('Share the link with friends. Real pilots only · No AI. Every pilot is a target with 3.5s respawn.',
        '分享連結畀朋友。全真人私人房，冇 AI。所有機師都可以互相攻擊，擊破後 3.5 秒重生。')
      :isFlight(r)
        ?t('Copy the link for friends. Real pilots only · No AI. Fly together without a timer or player damage.',
          '複製連結畀朋友。全真人私人房，冇 AI。不限時，一齊自由飛行同共享拆樓，玩家互不傷害。')
        :t('Tap to copy your room link. Send it to up to nine friends. The first pilot to join starts the 5v5 match with AI teammates and rivals.',
          '點擊連結就可以複製，分享畀最多九位朋友。首位機師入場即開 5v5 對戰，AI 會補齊兩隊。')
    const switcher=codeFor
      ?'<div class="panel-row">'+button('invitePvp',t('⚔ Free Flight PvP','⚔ 自由混戰 PvP'))+button('invitePeaceful',t('🕊 Peaceful Only','🕊 純遊覽飛行'))+'</div>'
      :''
    const signal=show('invite',t('Friend room','朋友房')+'　/　'+modeName(roomMode(current),t),
      switcher+'<p id="inviteDesc">'+copyFor(current)+'</p>'+
      linkMarkup()+button('enter',t('Join room','加入房間'),true))
    function sync(target){
      current=target
      el('heading').textContent=t('Friend room','朋友房')+'　/　'+modeName(roomMode(current),t)
      el('inviteDesc').textContent=copyFor(current)
      if(codeFor){
        const pvp=isPvp(current)
        el('invitePeaceful').setAttribute('aria-pressed',String(!pvp))
        el('invitePvp').setAttribute('aria-pressed',String(pvp))
      }
      copyLink({room:current},'lobby')
    }
    sync(current)
    if(codeFor){
      el('invitePeaceful').onclick=()=>sync(codeFor('flight'))
      el('invitePvp').onclick=()=>sync(codeFor('pvp'))
    }
    el('enter').onclick=()=>{
      if(!signal.aborted)actions.launch('online',current,take?.())
    }
  }
  function chart(back=actions.resume){
    const flight=actions.status().chart
    if(!flight)return
    const signal=show('chart',t('Flight map','飛行地圖'),'',back)
    openChart(body,signal,flight,lang(),actions.resume)
  }
  function pause(){
    const {online,flight,pvp,room,pilots,worldCap=10,worldSlot,followCode,chart:canNavigate}=actions.status()
    const shareInfo=online?resolveShareTarget({room,followCode}):null
    const canShare=!!shareInfo
    const again=()=>pause()
    const shared=online&&flight
    const modeTone=shared?(pvp?'pvp':'flight'):online?'match':'flight'
    const modePillHtml=shared
      ?'<div class="pause-mode-banner" data-tone="'+modeTone+'"><strong>'+
        (pvp?t('⚔ FREE FLIGHT PVP · COMBAT ON','⚔ 自由混戰 PVP · 可互相攻擊'):t('🕊 PEACEFUL SIGHTSEEING · NO PVP','🕊 遊覽飛行模式 · 純和平不可互攻'))+
        '</strong><span>'+
        (worldSlot?t(`Public Room #${worldSlot} · `,`公開房 #${worldSlot} · `):'')+
        t('Pilots ','機師 ')+pilots+'/'+worldCap+'</span></div>'
      :''
    show('pause',shared?modeName(roomMode(room),t):online?t('In battle','對戰中'):t('Paused','已暫停'),
      modePillHtml+
      (shared?'<p>'+t('Flight continues while this menu is open.','開啟選單期間世界會繼續運作。')+'</p>':
        online?'<p>'+t('The match is still running. Leaving gives your seat to an AI pilot.','對戰繼續進行中。離場後由 AI 接替。')+'</p>':'')+
      (canShare?(shareInfo.kind==='follow'?'<p>'+t('Invite a friend to this exact open world (real pilots only, no AI):','邀請朋友加入同一個公開世界（全真人無 AI）：')+'</p>':shareInfo.kind==='friend'?'<p>'+t('Invite friends to this private room (real pilots only, no AI):','邀請朋友加入呢個私人房（全真人無 AI）：')+'</p>':'<p>'+t('Challenge a friend to join this battle mode:','邀請朋友加入此對戰模式：')+'</p>')+linkMarkup():'')+
      button('resume',t('Resume','繼續'),true)+
      (actions.openLobby?button('pauseLobby',t('Game Lobby · Switch room','遊戲大廳 · 切換房間')):'')+
      (online&&actions.saveClip?button('saveClip',t('Save Replay Clip (Share Code)','儲存重播片段（拎分享碼）')):'')+
      (canNavigate?button('flightMap',t('Flight map','飛行地圖')+'　M'):'')+
      '<div class="panel-row">'+button('controlHelp',t('Controls','操作指南'))+button('tune',t('Settings','設定'))+'</div>'+
      (actions.frameReport?button('pauseHitches',t('Lag & freeze report','卡頓及凍結報告')):'')+
      (flight?'<div class="panel-row">'+button('clearView',t('Toggle HUD','切換儀表'))+(shared?'':button('lap',t('Restart circuit','重開計時賽')))+'</div>':'')+
      button('leave',flight?t('Back to hangar','返回機庫'):t('Leave match','離開對戰')),
      actions.resume)
    el('resume').onclick=actions.resume
    if(actions.openLobby&&el('pauseLobby'))el('pauseLobby').onclick=()=>actions.openLobby(again)
    if(online&&actions.saveClip&&el('saveClip')){
      el('saveClip').onclick=()=>{
        const btn=el('saveClip')
        btn.disabled=true
        btn.setAttribute('aria-busy','true')
        btn.textContent=t('Saving replay clip…','正在儲存重播片段…')
        actions.saveClip()
        setTimeout(()=>{
          if(btn.isConnected){
            btn.disabled=false
            btn.removeAttribute('aria-busy')
            btn.textContent=t('Save Replay Clip (Share Code)','儲存重播片段（拎分享碼）')
          }
        },2500)
      }
    }
    if(canNavigate)el('flightMap').onclick=()=>chart(again)
    el('controlHelp').onclick=()=>help(again)
    el('tune').onclick=()=>settings(again)
    if(actions.frameReport){
      el('pauseHitches').onclick=()=>hitchPanel({
        show,t,button,el,read:actions.frameReport,reset:actions.resetFrameReport,sync:actions.telemetryStatus,toast,
        back(){pause();el('pauseHitches')?.focus()}
      })
    }
    el('leave').onclick=actions.leave
    if(flight){
      if(!shared)el('lap').onclick=()=>actions.launch('circuit')
      el('clearView').onclick=()=>{actions.toggle();actions.resume()}
    }
    if(canShare)copyLink({room,followCode},'pause')
    el('resume').focus()
  }
  function connecting(room){
    show('connecting',t('Connecting','連線中'),'<div class="busy" aria-busy="true">'+
      (isFlight(room)?t('Joining free flight…','正在加入自由飛行…'):t('Joining the battle…','正在加入對戰…'))+'</div>'+button('cancel',t('Cancel','取消')),actions.leave)
    el('cancel').onclick=actions.leave
  }
  function disconnected(why,room){
    const reasons={
      'Already playing':['This pilot is already in that match. Leave the other tab before joining again.','呢個帳戶已加入同一場對戰。請先喺另一個分頁離場。'],
      'Sign in again':['Your session ended. Sign in again to return to battle.','登入已過期，請重新登入再加入對戰。'],
      'Room full':['All ten seats are taken.','十個座位已滿。'],
      'World invite expired':['That friend join link expired. Ask your friend for a fresh link.','好友跟隨連結已過期，請向朋友拎新連結。'],
      'Friend rooms are busy. Try again.':['Friend rooms are busy. Try again.','朋友房暫時繁忙，請再試。'],
      'Match nearly over. Try again.':['That battle is ending. Try the next one.','呢場對戰即將完結，請加入下一場。'],
      'All matches are busy':['All public matches are full.','所有公開對戰已滿。'],
      'Connection timed out':['The server took too long to respond.','伺服器未有回應。'],
      'Invalid pilot or outdated client':['Reload this page for the latest version.','請重新載入最新版本。'],
      'Incompatible arena version':['Reload this page for the latest version.','請重新載入最新版本。'],
      'Input limit exceeded':['Connection unstable (packet burst). Try again.','網絡波動導致封包異常，請再試一次。'],
      'Network too slow':['Your network fell behind the server. Try again.','網絡速度過慢，請檢查連線後再試。'],
      'Server maintenance':['Server is undergoing brief maintenance. Try again shortly.','伺服器正在短暫維護，請稍後再試。'],
      'Removed by GM':['You were removed from the room.','你已被移出房間。'],
      'Server busy. Try again.':['Server is busy right now. Try again in a moment.','伺服器暫時繁忙，請稍後再試。'],
      'Server temporarily unavailable. Try again.':['Server is busy right now. Try again in a moment.','伺服器暫時繁忙，請稍後再試。']
    }
    if(isFlight(room)){
      reasons['Room full']=['This world is full.','呢個世界已滿。']
      reasons['All matches are busy']=['Nearby worlds are full. Try again or create a friend room.','同區世界已滿。請再試或開私人朋友房。']
      reasons['Already playing']=['Already flying here. Leave the other tab first.','已經喺呢個世界飛行。請先喺另一個分頁離場。']
      reasons['Sign in again']=['Sign in again to return to free flight.','請重新登入再加入自由飛行。']
    }
    const expiredFollow=why==='World invite expired'&&isFollow(room)
    const outdated=why==='Incompatible arena version'||why==='Invalid pilot or outdated client'
    async function reloadLatest(){
      try{
        const sw=globalThis.navigator?.serviceWorker
        const reg=await sw?.getRegistration?.('/')
        await reg?.update?.().catch(()=>{})
        if(reg?.waiting&&sw?.addEventListener){
          await new Promise(resolve=>{
            let done=false
            const finish=()=>{
              if(done)return
              done=true
              clearTimeout(timer)
              sw.removeEventListener?.('controllerchange',finish)
              resolve()
            }
            const timer=setTimeout(finish,2500)
            sw.addEventListener('controllerchange',finish,{once:true})
            try{reg.waiting.postMessage('activate')}catch{finish()}
          })
        }
      }catch{}
      globalThis.location?.reload?.()
    }
    const primaryLabel=outdated
      ?t('Reload latest version','重新載入最新版本')
      :expiredFollow
        ?t('Join open world','加入公開世界')
        :t('Try again','再試一次')
    show('lost',t('Disconnected','連線中斷'),'<p>'+t(...(reasons[why]||[
      'No connection to the arena. You can still practise or fly offline.','未能連線到對戰伺服器。你仍然可以離線練習或自由飛行。'
    ]))+'</p>'+button('rejoin',primaryLabel,true)+
      '<div class="panel-row">'+button('offline',isFlight(room)?t('Fly solo','單人飛行'):t('Practice vs AI','AI 練習'))+button('quit',t('Hangar','機庫'))+'</div>',actions.leave)
    el('rejoin').onclick=()=>{
      if(outdated){
        const btn=el('rejoin')
        if(btn){
          btn.disabled=true
          btn.setAttribute('aria-busy','true')
        }
        return (actions.reload||reloadLatest)()
      }
      return actions.launch('online',expiredFollow?(isPvp(room)?'pvp':'flight'):room)
    }
    el('offline').onclick=()=>actions.launch(offlineMode(roomMode(room)))
    el('quit').onclick=actions.leave
  }
  function install(done,opts={}){
    return openInstallSheet({
      show,el,t,toast,back:done,
      statusInfo:actions.status?.()||{},
      shareUrl:opts?.shareUrl||null,
      focus120Hz:Boolean(opts?.focus120Hz)
    })
  }
  return {show,clear,dismiss,flights,modes,lobby,invite,pause,chart,connecting,disconnected,settings,install,callSign,help,whatsNew,feedback,replays,get page(){return page}}
}
