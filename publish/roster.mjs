// The order also defines the picker and the exact set of public runtime models.
export const units=['freedom','destiny','infinite-justice','legend']
const codes=['X20A','X42S','X19A','X666S']
const names=['Strike Freedom','Destiny','Infinite Justice','Legend']
const short=['S. Freedom','Destiny','I. Justice','Legend']
const labels={
 en:['Mobile suit','Pack',...names],
 'zh-HK':['機體','背包','突擊自由','命運','無限正義','傳說'],
 'zh-TW':['機體','背包','攻擊自由','命運','無限正義','傳說'],
 'zh-CN':['机体','背包','强袭自由','命运','无限正义','传说'],
 ja:['機体','装備','ストライクフリーダム','デスティニー','インフィニットジャスティス','レジェンド'],
 ko:['기체','백팩','스트라이크 프리덤','데스티니','인피니트 저스티스','레전드'],
 th:['โมบิลสูท','แบ็กแพ็ก',...names]
}
const views=['Freedom','Kit','Wings','Pilot']

export function unitRoute(params){
 const unit=params.get('unit')
 const view=params.get('view')
 return {unit:units.includes(unit)?unit:'freedom',view:views.includes(view)?view:'Freedom'}
}

export function stageUrl(params,defaults,reduced){
 const {unit,view}=unitRoute(params)
 const scene=new URL(defaults[view==='Kit'?1:view==='Wings'?2:0])
 const mode=params.get('mode')||''
 const plate=params.get('plate')||''
 const clip=params.get('clip')||''
 const emote=params.get('emote')||''
 const isPlate=/^[A-O]$/.test(plate)
 if(unit!=='freedom'){
  const trio=new URL('Trio.html',scene)
  trio.search=new URLSearchParams({unit,view})
  if(view==='Kit'&&isPlate){
   trio.searchParams.set('plate',plate)
   if(/^[LR]$/.test(params.get('side')))trio.searchParams.set('side',params.get('side'))
  }
  if(/^[a-z][a-z0-9-]{0,39}$/i.test(clip))trio.searchParams.set('clip',clip)
  if(/^[a-z][a-z0-9-]{0,39}$/i.test(mode))trio.searchParams.set('mode',mode)
  if(view==='Pilot'&&/^[a-z]{2,12}$/.test(emote))trio.searchParams.set('emote',emote)
  return trio
 }
 const previews={Corona:2.555,Crosslight:1.28,Aurora:3.17}
 if(view==='Pilot'){
  scene.search='?pilot'
  if(/^[a-z]{2,12}$/.test(emote))scene.searchParams.set('emote',emote)
 }else if(view==='Kit'&&isPlate){
  scene.searchParams.set('plate',plate)
  if(/^[a-z-]{1,24}$/.test(mode))scene.searchParams.set('mode',mode)
 }else if(view==='Wings'&&/^[a-zA-Z]{1,24}$/.test(mode)){
  scene.searchParams.set('mode',mode)
 }else if(params.get('view')==='Freedom'&&Object.hasOwn(previews,clip)){
  scene.searchParams.set('clip',clip)
  if(reduced)scene.searchParams.set('t',previews[clip])
  else{
   scene.searchParams.delete('t')
   scene.searchParams.set('play','')
  }
 }
 return scene
}

export function studioRoster(frame,links,nav){
 const defaults=links.map(a=>a.href)
 const picker=document.getElementById('unit')
 const enabled=nav.hasAttribute('data-trio')
 let selected='freedom',view='Freedom',locale='en'
 function localize(lang){
  locale=lang
  if(!enabled)return
  const [label,pack,...titles]=labels[locale]||labels.en
  const i=units.indexOf(selected)
  picker.setAttribute('aria-label',label)
  for(const [j,option] of Array.from(picker.options).entries()){
   option.textContent=titles[j]+' · '+codes[j]
  }
  picker.value=selected
  picker.title=frame.title=titles[i]
  document.title='SD Gundam Studio · '+titles[i]+' · Tom Tang'
  document.getElementById('unit-name').textContent=titles[i]
  const compact=locale.startsWith('zh')?titles[i]:locale==='ja'||locale==='ko'?codes[i]:short[i]
  document.getElementById('unit-code').textContent=compact
  if(selected!=='freedom')links[2].textContent=pack
  const film=document.getElementById('reel')
  if(film){
   film.href=selected==='freedom'?'/spectrum':'/spectrum?'+new URLSearchParams({unit:selected,lang:locale})
  }
 }
 function open(){
  const params=new URLSearchParams(location.search)
  if(!enabled)params.delete('unit')
  const route=unitRoute(params)
  selected=route.unit
  view=route.view
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  const scene=stageUrl(params,defaults,reduced)
  if(enabled){
   for(const [i,a] of links.entries()){
    const q=new URLSearchParams({unit:selected,view:views[i]})
    a.href=stageUrl(q,defaults,reduced).href
   }
   localize(locale)
  }
  nav.setAttribute('aria-busy','true')
  if(enabled)frame.contentWindow.location.replace(scene.href)
  else frame.src=scene.href
 }
 function go(unit,tab){
  const url=new URL(location.href)
  for(const key of ['clip','plate','side','mode','emote','t','play','unit'])url.searchParams.delete(key)
  if(unit!=='freedom')url.searchParams.set('unit',unit)
  url.searchParams.set('view',tab)
  history.pushState(null,'',url)
  open()
 }
 function ready(){
  const current=new URL(frame.contentWindow.location.href)
  const page=current.pathname.replace(/\.html$/,'')
  for(const [i,a] of links.entries()){
   const active=page.endsWith('/Trio')
    ? (current.searchParams.get('view')==='Pilot'?0:views.indexOf(current.searchParams.get('view')))===i
    : page===new URL(a.href).pathname.replace(/\.html$/,'')
   if(active)a.setAttribute('aria-current','page')
   else a.removeAttribute('aria-current')
  }
 }
 if(enabled){
  for(const slug of units)picker.add(new Option('',slug))
  picker.closest('label').hidden=false
  picker.onchange=()=>go(picker.value,view)
  links.forEach((a,i)=>a.addEventListener('click',e=>{
   if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return
   e.preventDefault()
   go(selected,views[i])
  }))
  window.addEventListener('popstate',open)
 }
 return {open,localize,ready,get trio(){return selected!=='freedom'}}
}
