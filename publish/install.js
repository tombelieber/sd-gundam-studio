export {studioRoster} from './roster.mjs'
import {bindGuide} from '../arena/install-sheet.mjs'
import {SUPPORTED_LOCALES,LOCALE_META,normalizeLocale,detectLocaleWithSource} from '../arena/locale.mjs'
import {translate} from '../arena/locale-translate.mjs'
import {hkToTw,hkToCn} from '../arena/locale-dict-zh.mjs'

export {SUPPORTED_LOCALES,LOCALE_META,normalizeLocale,detectLocaleWithSource,translate,hkToTw,hkToCn}

const $=id=>document.getElementById(id)
let currentLocale='en',waiting,timer
const text=(en,zh)=>translate(en,zh,currentLocale)
for(const type of ['gesturestart','gesturechange']){
 document.addEventListener(type,e=>e.preventDefault(),{passive:false})
}
function toast(message){
 clearTimeout(timer)
 $('feedback').textContent=message
 timer=setTimeout(()=>$('feedback').textContent='',2300)
}
const guide=bindGuide($('sheet'),text,location.origin+'/',toast)
const modes=document.querySelectorAll('[data-theme-mode]')
function render(){
 guide()
 $('settings').ariaLabel=text('Install and settings','安裝及設定')
 $('close').ariaLabel=text('Close','關閉')
 $('update').hidden=!waiting
 $('update').textContent=text('Update & Reload','更新並重新載入')
 $('themes').ariaLabel=text('Theme','外觀')
 modes.forEach((item,i)=>item.textContent=text(['Auto','Light','Dark'],['自動','淺色','深色'])[i])
 $('notice').textContent=text('Unofficial, strictly non-commercial & non-profit technical and AI model capability demo. Zero monetization; fan assets removed immediately upon rights-holder request. Open a view online to cache it on this device.','非官方、純非商業及非牟利技術與 AI 模型能力示範。零商業變現，如版權持有人要求會即時下架相關同人素材。連線開啟過嘅畫面會快取喺呢部裝置。')
}
$('settings').onclick=()=>{render();$('sheet').showModal()}
$('close').onclick=()=>$('sheet').close()
$('update').onclick=()=>{
 $('update').setAttribute('aria-busy','true')
 navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true})
 waiting.postMessage('activate')
}
export function localize(lang){currentLocale=typeof lang==='boolean'?(lang?'en':'zh-HK'):(normalizeLocale(lang)||'en');render()}
export function theme(){
 const mode=localStorage.studioTheme||'auto'
 const light=mode==='auto'?matchMedia('(prefers-color-scheme: light)').matches:mode==='light'
 for(const item of modes)item.setAttribute('aria-pressed',String(item.dataset.themeMode===mode))
 document.documentElement.dataset.mode=document.documentElement.style.colorScheme=light?'light':'dark'
 document.querySelector('meta[name=theme-color]').content=light?'#edf3fa':'#07101d'
 localStorage.platePaper=light?'1':'0'
 localStorage.atelierColor=light?'paper':'space'
 const doc=document.querySelector('iframe').contentDocument
 if(doc)doc.documentElement.dataset.mode=light?'light':'dark'
 const button=doc?.getElementById('theme')
 if(!doc?.getElementById('pilotToggle')&&button?.onclick&&button.getAttribute('aria-pressed')!==String(light))button.click()
}
for(const item of modes)item.onclick=()=>{localStorage.studioTheme=item.dataset.themeMode;theme()}
document.querySelector('iframe').addEventListener('load',theme)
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
