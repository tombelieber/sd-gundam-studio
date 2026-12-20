import {localize,offline,SUPPORTED_LOCALES,LOCALE_META,detectLocaleWithSource,hkToTw,hkToCn} from './install.js'
const worker=offline().catch(()=>{})
const frame=document.querySelector('iframe')
const links=[...document.querySelectorAll('[target=stage]')]
const toggle=document.querySelector('#locale')
const play=document.getElementById('play')
const dictionary=await fetch('en.json').then(r=>r.json())
const keys=Object.keys(dictionary).sort((a,b)=>b.length-a.length)
const pattern=new RegExp(keys.join('|'),'gu')
const originals=new WeakMap()

const SHELL_COPY={
 en:{views:['Viewer','Parts','Wings'],notesTitle:'Image notes',notes:'Notes',updatesTitle:"What's New",updates:'Updates',playLabel:'Play SD Gundam Browser',play:'Play',reelLabel:'Play the 16-second 4K reel',reel:'Reel'},
 'zh-HK':{views:['全機','零件','光翼'],notesTitle:'圖像筆記',notes:'筆記',updatesTitle:'最新更新',updates:'更新',playLabel:'對戰 · SD Gundam Browser',play:'對戰',reelLabel:'播放 16 秒 4K 示範',reel:'示範'},
 'zh-TW':{views:['全機','零件','光翼'],notesTitle:'圖像筆記',notes:'筆記',updatesTitle:'最新更新',updates:'更新',playLabel:'對戰 · SD Gundam Browser',play:'對戰',reelLabel:'播放 16 秒 4K 示範',reel:'示範'},
 'zh-CN':{views:['全机','零件','光翼'],notesTitle:'图像笔记',notes:'笔记',updatesTitle:'最新更新',updates:'更新',playLabel:'对战 · SD Gundam Browser',play:'对战',reelLabel:'播放 16 秒 4K 演示',reel:'演示'},
 ja:{views:['全体','パーツ','光の翼'],notesTitle:'画像メモ',notes:'メモ',updatesTitle:'アップデート',updates:'更新',playLabel:'出撃 · SD Gundam Browser',play:'出撃',reelLabel:'16秒 4K 映像を再生',reel:'映像'},
 ko:{views:['전체','파츠','빛의 날개'],notesTitle:'이미지 메모',notes:'메모',updatesTitle:'새 소식',updates:'업데이트',playLabel:'출격 · SD Gundam Browser',play:'플레이',reelLabel:'16초 4K 영상 재생',reel:'영상'},
 th:{views:['เต็มตัว','ชิ้นส่วน','ปีกแสง'],notesTitle:'โน้ตรูปภาพ',notes:'โน้ต',updatesTitle:'มีอะไรใหม่',updates:'อัปเดต',playLabel:'เล่น · SD Gundam Browser',play:'เล่น',reelLabel:'เล่นวิดีโอ 4K 16 วินาที',reel:'วิดีโอ'}
}

const VIEWER_OVERRIDES={
 ja:{'操控':'操作','主力':'メイン','左右手':'左右','切換武裝組':'武装切替','武裝快捷鍵':'武装キー','合體':'連結','雙劍':'サーベル','右槍':'右銃','左槍':'左銃','浮游炮':'ドラグーン','腰炮':'レール砲','胸炮':'胸砲','齊射':'一斉射撃','即時操控':'リアルタイム操作','拖動移動':'ドラッグ移動','選擇武器':'武装選択','雙光束槍':'二丁ライフル','合體長槍':'ロングライフル','雙光劍':'ツインサーベル','八翼浮游炮':'ドラグーン8基','腰部雙炮':'レールガン','胸口光束':'胸部ビーム','全火力':'フルバースト','收納':'収納','飛行':'飛行','開火':'発射','就緒':'準備完了','攻擊中':'攻撃中','演出中':'エモート中','動作表情':'エモート','打招呼':'挨拶','敬禮動作':'敬礼','多謝':'ありがとう','收到':'了解','集合':'集合','需要治療':'回復要請','大絕進度':'アルティメット','打得好':'GG','光盾位置':'シールド','左盾':'左盾','右盾':'右盾','雙盾':'両盾','重設':'リセット','返回':'戻る','展開':'展開','關閉':'閉じる'},
 ko:{'操控':'조작','主力':'메인','左右手':'양손','切換武裝組':'무장 전환','合體':'연결','雙劍':'사벨','右槍':'우측 총','左槍':'좌측 총','浮游炮':'드라군','腰炮':'레일건','胸炮':'흉부 포','齊射':'일제사격','選擇武器':'무장 선택','雙光束槍':'트윈 라이플','合體長槍':'롱 라이플','雙光劍':'트윈 사벨','八翼浮游炮':'드라군 8기','腰部雙炮':'레일건','胸口光束':'흉부 빔','全火力':'풀 버스트','收納':'수납','飛行':'비행','開火':'발사','就緒':'준비 완료','演出中':'모션 중','動作表情':'감정표현','打招呼':'인사','敬禮動作':'경례','多謝':'감사','收到':'알겠음','集合':'집결','需要治療':'치유 필요','大絕進度':'궁극기','打得好':'GG','左盾':'좌 실드','右盾':'우 실드','雙盾':'양 실드','重設':'초기화','返回':'뒤로','關閉':'닫기'},
 th:{'操控':'ควบคุม','主力':'หลัก','左右手':'สองมือ','雙劍':'เซเบอร์','浮游炮':'ดรากูน','腰炮':'เรลกัน','胸炮':'ปืนอก','齊射':'ยิงชุด','選擇武器':'เลือกอาวุธ','全火力':'ฟูลเบิร์สต์','收納':'เก็บอาวุธ','飛行':'บิน','開火':'ยิง','就緒':'พร้อม','演出中':'แสดงท่าทาง','動作表情':'ท่าทาง','打招呼':'ทักทาย','敬禮動作':'วันทยหัตถ์','多謝':'ขอบคุณ','收到':'รับทราบ','集合':'รวมกลุ่ม','需要治療':'ขอฮีล','大絕進度':'อัลติเมท','打得好':'GG','重設':'รีเซ็ต','返回':'กลับ','關閉':'ปิด'}
}

let currentLocale=(()=>{
 try{
  return detectLocaleWithSource({
   search:location.search,
   stored:localStorage.getItem('language'),
   languages:navigator.languages,
   language:navigator.language
  }).locale
 }catch{}
 return 'en'
})()

let observer
const attributes=['aria-label','title','alt','placeholder']
function translatePhrase(source){
 if(currentLocale==='zh-HK')return source
 if(currentLocale==='zh-TW')return hkToTw(source)
 if(currentLocale==='zh-CN')return hkToCn(source)
 const extra=VIEWER_OVERRIDES[currentLocale]
 if(extra&&Object.hasOwn(extra,source))return extra[source]
 return dictionary[source]??source.replace(pattern,k=>(extra&&Object.hasOwn(extra,k)?extra[k]:dictionary[k])).replace(/^1 parts\b/,'1 part').replaceAll('，',', ').replaceAll('。','. ')
}
function update(node,key,value){
 if(!value)return
 let record=originals.get(node)
 if(!record&&!/\p{Script=Han}/u.test(value))return
 if(!record){record=new Map();originals.set(node,record)}
 const last=record.get(key)
 const source=last?.out===value?last.source:value
 const out=translatePhrase(source)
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

const langMenu=document.createElement('div')
langMenu.className='lang-menu'
langMenu.setAttribute('role','menu')
langMenu.setAttribute('aria-label','Language')
langMenu.hidden=true
const menuItems=new Map()
for(const code of SUPPORTED_LOCALES){
 const meta=LOCALE_META[code]
 const item=document.createElement('button')
 item.type='button'
 item.className='lang-menu-item'
 item.setAttribute('role','menuitemradio')
 item.dataset.lang=code
 item.innerHTML=`<span>${meta.native}</span><span class="lang-code">${meta.short}</span>`
 item.onclick=e=>{
  e.stopPropagation()
  closeLangMenu()
  currentLocale=code
  try{localStorage.setItem('language',code)}catch{}
  language()
  toggle.focus({preventScroll:true})
 }
 langMenu.append(item)
 menuItems.set(code,item)
}
document.body.append(langMenu)
toggle.setAttribute('aria-haspopup','menu')
toggle.setAttribute('aria-expanded','false')
function positionLangMenu(){
 const rect=toggle.getBoundingClientRect()
 const vw=window.innerWidth||390
 const w=Math.min(220,vw-16)
 langMenu.style.width=w+'px'
 langMenu.style.left=Math.max(8,Math.min(rect.right-w,vw-w-8))+'px'
 langMenu.style.top=Math.max(8,Math.min((window.innerHeight||700)-280,rect.bottom+6))+'px'
}
function closeLangMenu(){
 if(langMenu.hidden)return
 langMenu.hidden=true
 toggle.setAttribute('aria-expanded','false')
}
toggle.onclick=e=>{
 e.stopPropagation()
 if(langMenu.hidden){
  langMenu.hidden=false
  positionLangMenu()
  toggle.setAttribute('aria-expanded','true')
  menuItems.get(currentLocale)?.focus({preventScroll:true})
 }else closeLangMenu()
}
document.addEventListener('pointerdown',e=>{
 if(!langMenu.hidden&&!langMenu.contains(e.target)&&!toggle.contains(e.target))closeLangMenu()
})
document.addEventListener('keydown',e=>{
 if(!langMenu.hidden&&e.key==='Escape'){e.preventDefault();closeLangMenu();toggle.focus({preventScroll:true})}
})
window.addEventListener('resize',()=>{if(!langMenu.hidden)positionLangMenu()})

function language(){
 localize(currentLocale)
 const meta=LOCALE_META[currentLocale]||LOCALE_META.en
 const copy=SHELL_COPY[currentLocale]||SHELL_COPY.en
 document.documentElement.lang=meta.htmlLang
 toggle.dataset.active=currentLocale
 toggle.ariaLabel=`Language: ${meta.native}`
 const cur=toggle.querySelector('.lang-current')
 if(cur)cur.textContent=meta.short
 for(const [code,item] of menuItems){
  const active=code===currentLocale
  item.setAttribute('aria-checked',String(active))
  item.dataset.active=String(active)
 }
 const notes=document.getElementById('image-notes')
 if(notes){
  notes.title=copy.notesTitle
  notes.setAttribute('aria-label',copy.notesTitle)
  notes.querySelector('span').textContent=copy.notes
 }
 const updates=document.getElementById('updates')
 if(updates){
  updates.title=copy.updatesTitle
  updates.setAttribute('aria-label',copy.updatesTitle)
  updates.querySelector('span').textContent=copy.updates
 }
 if(play){
  play.setAttribute('aria-label',copy.playLabel)
  play.querySelector('b').textContent=copy.play
 }
 const film=document.getElementById('reel')
 if(film){
  film.setAttribute('aria-label',copy.reelLabel)
  film.querySelector('b').textContent=copy.reel
 }
 document.querySelector('#journal span').textContent='SD GUNDAM STUDIO · '
 links.forEach((a,i)=>a.textContent=copy.views[i])
 const doc=frame.contentDocument
 if(doc){
  doc.documentElement.lang=meta.htmlLang
  translate(doc.documentElement)
 }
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
 const emote=query.get('emote')||''
 if(/^[a-z]{2,12}$/.test(emote))scene.searchParams.set('emote',emote)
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
