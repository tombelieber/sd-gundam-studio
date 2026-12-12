const $=id=>document.getElementById(id)
const installed=()=>navigator.standalone||matchMedia('(display-mode: standalone)').matches
let offer,english=true,waiting
const text=(en,zh)=>english?en:zh
const platforms=['iOS','Mac','Desktop','Android','In-app']
const agent=navigator.userAgent
let platform=/FBAN|Instagram|Threads|LinkedInApp/.test(agent)?4:/Android/.test(agent)?3:/iPhone|iPad/.test(agent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1?0:/Mac/.test(agent)?1:2
function render(){
 $('settings').ariaLabel=text('Install and settings','安裝及設定')
 $('close').ariaLabel=text('Close','關閉')
 $('status').textContent=installed()?text('Installed','已安裝'):text('Install Studio','安裝工作室')
 $('native').hidden=installed()||!offer
 $('native').textContent=text('Install app','安裝應用程式')
 $('update').hidden=!waiting
 $('update').textContent=text('Update and reload','更新並重新載入')
 $('share').hidden=!navigator.share
 $('share').textContent=text('Share','分享')
 $('themeMode').ariaLabel=text('Theme','外觀')
 $('themeMode').replaceChildren(...(english?['Auto','Light','Dark']:['自動','淺色','深色']).map((label,i)=>new Option(label,['auto','light','dark'][i])))
 $('themeMode').value=localStorage.studioTheme||'auto'
 $('platform').replaceChildren(...platforms.map((label,i)=>new Option(english?label:['iOS','Mac','電腦','Android','App 內'][i],i)))
 $('platform').value=platform
 $('platform').ariaLabel=text('Platform','平台')
 const steps=[
 ['Open in Safari','Tap Share ↑','Add to Home Screen ⊞'],
 ['Open in Safari','Click Share ↑','Add to Dock ⊞'],
 ['Open in Chrome or Edge','Click Install in the address bar ↓','Confirm Install'],
 ['Open in Chrome','Tap the menu ⋮','Add to Home screen ⊞'],
 ['Open the menu ⋯','Open in your browser ↗','Select your device above']
 ]
 const zh=[
 ['用 Safari 開啟','撳分享 ↑','加入主畫面 ⊞'],
 ['用 Safari 開啟','按分享 ↑','加入 Dock ⊞'],
 ['用 Chrome 或 Edge 開啟','按網址列嘅安裝圖示 ↓','確認安裝'],
 ['用 Chrome 開啟','撳選單 ⋮','加入主畫面 ⊞'],
 ['撳選單 ⋯','用瀏覽器開啟 ↗','喺上面選擇裝置']
 ]
 $('steps').replaceChildren(...(english?steps:zh)[platform].map(label=>Object.assign(document.createElement('li'),{textContent:label})))
 $('platform').hidden=$('steps').hidden=installed()
 $('notice').textContent=text('Unofficial fan project · WIP. No copyright infringement intended. Open a view online to cache it on this device.','非官方同人作品，製作中，無意侵犯版權。連線開啟過嘅畫面會快取喺呢部裝置。')
}
$('settings').onclick=()=>{render();$('sheet').showModal()}
$('close').onclick=()=>$('sheet').close()
$('platform').onchange=e=>{platform=+e.target.value;render()}
$('native').onclick=async()=>{await offer?.prompt();offer=null;render()}
$('update').onclick=()=>{navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});waiting.postMessage('activate')}
const link=location.origin+'/'
$('copy').textContent=link+'  ⧉'
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(link);$('feedback').textContent=text('Copied','已複製')}
 catch{$('feedback').textContent=link}
 setTimeout(()=>$('feedback').textContent='',2300)
}
$('share').onclick=()=>navigator.share({title:'SD Gundam Studio',url:link}).catch(()=>{})
addEventListener('beforeinstallprompt',e=>{e.preventDefault();offer=e;render()})
addEventListener('appinstalled',()=>{offer=null;render()})
export function localize(en){english=en;render()}
export function theme(){
 const mode=localStorage.studioTheme||'auto'
 const light=mode==='auto'?matchMedia('(prefers-color-scheme: light)').matches:mode==='light'
 document.documentElement.dataset.mode=light?'light':'dark'
 document.querySelector('meta[name=theme-color]').content=light?'#edf3fa':'#080f19'
 localStorage.platePaper=light?'1':'0'
 localStorage.atelierColor=light?'paper':'space'
 const button=document.querySelector('iframe').contentDocument?.getElementById('theme')
 if(button?.onclick&&button.getAttribute('aria-pressed')!==String(light))button.click()
}
$('themeMode').onchange=e=>{localStorage.studioTheme=e.target.value;theme()}
matchMedia('(prefers-color-scheme: light)').addEventListener('change',theme)
theme()
export async function offline(){
 if(!navigator.serviceWorker)return
 const reg=await navigator.serviceWorker.register('/sw.js')
 function ready(){
  if(reg.waiting&&navigator.serviceWorker.controller){waiting=reg.waiting;$('settings').textContent='↻';render()}
 }
 ready()
 reg.onupdatefound=()=>reg.installing?.addEventListener('statechange',ready)
 if(!navigator.serviceWorker.controller)await navigator.serviceWorker.ready
}
