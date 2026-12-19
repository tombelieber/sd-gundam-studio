import {localize,offline} from './install.js'
const worker=offline().catch(()=>{})
const frame=document.querySelector('iframe')
const links=[...document.querySelectorAll('[target=stage]')]
const toggle=document.querySelector('#locale')
const play=document.getElementById('play')
const dictionary=await fetch('en.json').then(r=>r.json())
const keys=Object.keys(dictionary).sort((a,b)=>b.length-a.length)
const pattern=new RegExp(keys.join('|'),'gu')
const originals=new WeakMap()
let english=(()=>{
 try{
  const qp=new URLSearchParams(location.search).get('lang')
  if(qp){if(/^zh/i.test(qp))return false;if(/^en/i.test(qp))return true}
  const saved=localStorage.getItem('language')
  if(saved){if(/^zh/i.test(saved))return false;if(/^en/i.test(saved))return true}
  const primary=(navigator.languages&&navigator.languages.length)?navigator.languages[0]:(navigator.language||'en')
  return !/^zh\b/i.test(primary)
 }catch{}
 return true
})()
let observer
const attributes=['aria-label','title','alt','placeholder']
function update(node,key,value){
 if(!value)return
 let record=originals.get(node)
 if(!record&&!/\p{Script=Han}/u.test(value))return
 if(!record){record=new Map();originals.set(node,record)}
 const last=record.get(key)
 const source=last?.out===value?last.source:value
 const out=english?(dictionary[source]??source.replace(pattern,k=>dictionary[k]).replace(/^1 parts\b/,'1 part').replaceAll('，',', ').replaceAll('。','. ')):source
 record.set(key,{source,out})
 if(out!==value){
  if(key)node.setAttribute(key,out)
  else node.data=out
 }
}
function translate(node){
 if(node.nodeType===3)return update(node,'',node.data)
 if(node.nodeType!==1||['SCRIPT','STYLE','SVG','PATH'].includes(node.tagName))return
 for(const key of attributes)update(node,key,node.getAttribute(key))
 for(const child of node.childNodes)translate(child)
}
function language(){
 localize(english)
 const lang=english?'en-US':'zh-HK'
 document.documentElement.lang=lang
 toggle.dataset.active=english?'en':'zh-HK'
 for(const opt of toggle.querySelectorAll('.lang-opt'))opt.dataset.active=String(opt.dataset.lang===toggle.dataset.active)
 toggle.ariaLabel=english?'Language: English — switch to 繁體中文':'語言：繁體中文 — 切換至 English'
 const notes=document.getElementById('image-notes')
 if(notes){
  notes.title=english?'Image notes':'圖像筆記'
  notes.setAttribute('aria-label',notes.title)
  notes.querySelector('span').textContent=english?'Notes':'筆記'
 }
 if(play){
  play.setAttribute('aria-label',english?'Play SD Gundam Browser':'對戰 · SD Gundam Browser')
  play.querySelector('b').textContent=english?'Play':'對戰'
 }
 const film=document.getElementById('reel')
 if(film){
  film.setAttribute('aria-label',english?'Play the 16-second 4K reel':'播放 16 秒 4K 示範')
  film.querySelector('b').textContent=english?'Reel':'示範'
 }
 document.querySelector('#journal span').textContent=english?'SD GUNDAM STUDIO · ':'SD GUNDAM STUDIO · '
 links.forEach((a,i)=>a.textContent=(english?['Viewer','Parts','Wings']:['全機','零件','光翼'])[i])
 const doc=frame.contentDocument
 doc.documentElement.lang=lang
 translate(doc.documentElement)
}
toggle.onclick=()=>{
 english=!english
 language()
 localStorage.setItem('language',english?'en':'zh-HK')
}
const nav=document.querySelector('nav')
for(const link of [...links,play])link?.addEventListener('click',event=>{
 if(!event.defaultPrevented&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey)nav.setAttribute('aria-busy','true')
})
addEventListener('pageshow',event=>{
 if(event.persisted)nav.setAttribute('aria-busy','false')
})
frame.onload=()=>{
 nav.setAttribute('aria-busy','false')
 observer?.disconnect()
 language()
 for(const a of links){
  if(frame.contentWindow.location.pathname.replace(/\.html$/,'')===new URL(a.href).pathname.replace(/\.html$/,''))a.setAttribute('aria-current','page')
  else a.removeAttribute('aria-current')
 }
 observer=new MutationObserver(records=>{
  for(const change of records){
   if(change.type==='childList')change.addedNodes.forEach(translate)
   else if(change.type==='attributes')update(change.target,change.attributeName,change.target.getAttribute(change.attributeName))
   else translate(change.target)
  }
 })
 observer.observe(frame.contentDocument,{childList:true,subtree:true,characterData:true,attributeFilter:attributes})
}
language()
await Promise.race([worker,new Promise(resolve=>setTimeout(resolve,2500))])
// Open an effect in the normal translated, offline-capable shell. Only pass
// scene parameters consumed by the selected view, never arbitrary iframe URLs.
const query=new URLSearchParams(location.search)
const view=query.get('view')
const scene=new URL(links[view==='Kit'?1:view==='Wings'?2:0].href)
const mode=query.get('mode')||''
const plate=query.get('plate')||''
const clip=query.get('clip')||''
const previews={Corona:2.555,Crosslight:1.28,Aurora:3.17}
if(view==='Pilot'){
 scene.search='?pilot'
}else if(view==='Kit'&&/^[A-O]$/.test(plate)){
 scene.searchParams.set('plate',plate)
 if(/^[a-z-]{1,24}$/.test(mode))scene.searchParams.set('mode',mode)
}else if(view==='Wings'&&/^[a-zA-Z]{1,24}$/.test(mode)){
 scene.searchParams.set('mode',mode)
}else if(view==='Freedom'&&Object.hasOwn(previews,clip)){
 scene.searchParams.set('clip',clip)
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)scene.searchParams.set('t',previews[clip])
 else{
  scene.searchParams.delete('t')
  scene.searchParams.set('play','')
 }
}
frame.src=scene.href
