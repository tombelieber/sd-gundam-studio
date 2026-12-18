// Bundled into both entry points. Each page owns one deferred browser prompt.
const standalone=matchMedia('(display-mode: standalone)')
let offer,confirmed=false,pending=false
const changes=new EventTarget()
const refresh=()=>changes.dispatchEvent(new Event('change'))
export const installed=()=>confirmed||standalone.matches||navigator.standalone===true
standalone.addEventListener('change',refresh)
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

function detect(){
  const ua=navigator.userAgent
  if(/FBAN|FBAV|Instagram|Threads|LinkedInApp|MicroMessenger|Line\/|; wv\)/i.test(ua))return 4
  if(/Android/.test(ua))return 3
  if(/iPhone|iPad|iPod/.test(ua)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)return 0
  return /Mac/.test(ua)&&!/Chrome|Edg|Firefox/.test(ua)?1:2
}
const platforms=['iPhone / iPad · Safari','macOS · Safari','Desktop · Chrome / Edge','Android · Chrome','In-app browser']
const paths={
  external:'M14 3h7v7M21 3 11 13M9 5H4v15h15v-5',
  share:'M8 6l4-4 4 4M12 2v12M7 9H4v12h16V9h-3',
  plus:'M3 3h18v18H3zM7 12h10M12 7v10',
  menu:'M12 5v.6M12 12v.6M12 19v.6',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  check:'M4 12l5 5L20 6',
  copy:'M8 8h13v13H8zM15 5V3H3v12h2'
}
function icon(key){
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key==='menu'?3.5:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
}
function instructions(i,t){
  const open=['external',t('Open in','用以下瀏覽器開啟'),i<2?'Safari':i===2?'Chrome / Edge':'Chrome']
  const share=['share',t(i?'Click':'Tap','選擇'),t('Share','分享')]
  const menu=['menu',t('Open the','打開'),t('Menu','選單')]
  const home=['plus',t('Choose','選擇'),t('Add to Home Screen','加入主畫面')]
  return [
    [open,share,home],
    [open,share,['plus',t('Choose','選擇'),t('Add to Dock','加入 Dock')]],
    [open,['download',t('In the address bar, click','喺網址列按'),t('Install','安裝')],['check',t('Confirm with','確認'),t('Install','安裝')]],
    [open,menu,home],
    [menu,['external',t('Choose','選擇'),t('Open in browser','用瀏覽器開啟')],['check',t('Select your device in','選擇裝置所在嘅'),t('Platform','平台選單')]]
  ][i].map(([key,verb,action],index)=>
    `<li><b aria-hidden="true">${index+1}</b><span>${verb} <mark>${action}</mark></span>${icon(key)}</li>`).join('')
}

export function bindGuide(root,t,url,notify,signal){
  const find=id=>root.querySelector('#'+id)
  const platform=find('platform'),native=find('native'),copy=root.querySelector(".copy-line")
  platform.replaceChildren(...platforms.map((label,i)=>new Option(label,String(i))))
  platform.selectedIndex=detect()
  find('share').hidden=!navigator.share
  find('share').onclick=()=>navigator.share({title:'SD Gundam Studio',url}).catch(()=>{})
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
  function render(){
    const i=platform.selectedIndex,ready=installed()
    find('subtitle').textContent=platforms[i]
    find('installed').hidden=!ready
    find('installed').textContent=t('Installed','已安裝')
    native.hidden=ready||(!pending&&!offer)
    native.disabled=pending
    native.setAttribute('aria-busy',String(pending))
    native.textContent=t('Install app','安裝應用程式')
    platform.ariaLabel=t('Platform','平台')
    platform.hidden=find('steps').hidden=ready
    find('steps').innerHTML=instructions(i,t)
    find('pointer').hidden=ready||i!==0
    find('pointer').textContent=t('Look for Share in Safari’s toolbar ↓','喺 Safari 工具列搵「分享」↓')
    find('share').textContent=t('Share','分享')
    copy.ariaLabel=t('Copy link','複製連結')+' '+url
  }
  platform.onchange=render
  changes.addEventListener('change',render,{signal})
  render()
  return render
}

export function installSettings({show,el,t,toast,back,signal}){
  const row=el('installApp')
  function status(){
    row.querySelector('small').textContent=platforms[detect()]
    row.querySelector('em').textContent=installed()?t('Installed','已安裝'):'›'
    row.querySelector('em').classList.toggle('installed',installed())
  }
  changes.addEventListener('change',status,{signal})
  status()
  row.onclick=()=>{
    const view=show('install',t('Install app','安裝應用程式'),`
      <div class="app-info"><img width="48" height="48" src="/icon-192.png" alt="">
      <div>SD Gundam Studio<small id="subtitle"></small></div><em class="installed" id="installed" hidden></em></div>
      <button id="native" class="primary" hidden></button>
      <select id="platform"></select><ol id="steps"></ol><div id="pointer"></div>
      <button id="installCopy" class="copy-line"></button><button id="share" class="ghost" hidden></button>`,back)
    bindGuide(el('body'),t,location.origin+'/play',toast,view)
  }
}
