import test from 'node:test'
import assert from 'node:assert/strict'
import {stageUrl,unitRoute,units} from './roster.mjs'
const defaults=['Freedom.html?clip=Aurora&t=3.17','Kit.html?plate=A','Wings.html?mode=ignite'].map(s=>'https://example.com/'+s)
const open=(q,reduced=false)=>stageUrl(new URLSearchParams(q),defaults,reduced)
test('default view, SF parts, motion and reduced-motion links stay compatible',()=>{
 assert.equal(open('').href,defaults[0])
 assert.equal(open('unit=unknown&view=Wings').href,defaults[2])
 assert.equal(open('unit=freedom&view=Freedom&clip=Corona').search,'?clip=Corona&play=')
 assert.equal(open('view=Freedom&clip=Crosslight',true).search,'?clip=Crosslight&t=1.28')
 assert.equal(open('view=Kit&plate=K&mode=load').search,'?plate=K&mode=load')
 assert.equal(open('view=Pilot&emote=wave').search,'?pilot=&emote=wave')
})
test('every viewer route for each new unit is same-origin and isolated from unrelated parameters',()=>{
 for(const unit of units.slice(1))for(const view of ['Freedom','Kit','Wings','Pilot']){
  const target=open({unit,view,clip:'legendEx',plate:'A',mode:'stowed',emote:'wave',room:'secret'})
  assert.equal(target.origin,'https://example.com')
  assert.equal(target.pathname,'/Trio.html')
  assert.deepEqual(unitRoute(target.searchParams),{unit,view})
  assert.equal(target.searchParams.get('mode'),'stowed')
  assert.equal(target.searchParams.get('clip'),'legendEx')
  assert.equal(target.searchParams.get('plate'),view==='Kit'?'A':null)
  assert.equal(target.searchParams.get('emote'),view==='Pilot'?'wave':null)
  assert.equal(target.searchParams.has('room'),false)
 }
})
test('unknown units, unsafe values, and invalid plates never control the iframe',()=>{
 assert.equal(open('unit=//outside.example&view=//outside.example').href,defaults[0])
 assert.equal(open('unit=legend&view=Kit&plate=P&mode=../../oops&clip=https://other.example').search,'?unit=legend&view=Kit')
 assert.equal(open('unit=destiny&view=__proto__').search,'?unit=destiny&view=Freedom')
})

test('picker, tabs, locale and Back keep exactly one active view and change just the iframe',async t=>{
 const {studioRoster}=await import('./roster.mjs')
 const attrs=()=>({
  setAttribute(k,v){this[k]=v},
  removeAttribute(k){delete this[k]},
  addEventListener(k,f){this[k]=f}
 })
 const label={hidden:true}
 const picker={...attrs(),options:[],add(option){this.options.push(option)},closest(){return label}}
 const elements={unit:picker,'unit-name':{},'unit-code':{}}
 const location=new URL('https://example.com/?lang=zh-HK&view=Kit&unit=destiny&plate=J')
 const stack=[]
 const env={
  document:{getElementById:id=>elements[id]},
  window:attrs(),location,matchMedia:()=>({matches:false}),
  history:{pushState(_,__,url){stack.push(location.href);location.href=url.href}},
  Option:class{constructor(text,value){Object.assign(this,{text,value})}}
 }
 for(const [key,value] of Object.entries(env)){
  const previous=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]})
 }
 const frame={contentWindow:{location:{replace(url){this.href=url}}}}
 const links=defaults.map(href=>({...attrs(),href}))
 const roster=studioRoster(frame,links,{...attrs(),hasAttribute:()=>true})
 roster.localize('zh-HK')
 roster.open()
 roster.ready()
 assert.equal(label.hidden,false)
 assert.equal(picker.value,'destiny')
 assert.equal(frame.title,'命運')
 assert.equal(links[1]['aria-current'],'page')
 assert.equal(links[2].textContent,'背包')
 links[2].click({preventDefault(){}})
 roster.ready()
 assert.equal(links[1]['aria-current'],undefined)
 assert.equal(links[2]['aria-current'],'page')
 assert.equal(location.searchParams.get('view'),'Wings')
 picker.value='legend'
 picker.onchange()
 roster.ready()
 roster.localize('en')
 assert.equal(links[2].textContent,'Pack')
 assert.equal(frame.title,'Legend')
 assert.equal(location.searchParams.get('lang'),'zh-HK')
 assert.equal(location.searchParams.has('plate'),false)
 location.href=stack.pop()
 env.window.popstate()
 roster.ready()
 assert.equal(picker.value,'destiny')
 assert.equal(frame.title,'Destiny')
 picker.value='freedom'
 picker.onchange()
 roster.ready()
 assert.equal(roster.trio,false)
 assert.equal(frame.contentWindow.location.href,defaults[2])
 assert.equal(location.searchParams.has('unit'),false)
})
