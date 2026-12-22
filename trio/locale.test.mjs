import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {SUPPORTED_LOCALES as languages} from '../arena/locale.mjs'
import {studioRoster,units} from '../publish/roster.mjs'
import {actionTitle,partName,suitName,translate} from './locale.js'
import {jointLabel} from './locale-joints.js'
import {clips} from './locale-clips.js'
import {phrases} from './locale-ui.js'
import {poseCatalog} from './pose-catalog.js'
import {searchParts} from './kit-catalog.js'

// Load the actual browser scores, including the shared radiator dependency.
const hook=registerHooks({
  resolve(key,context,next){
    if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
    return next(key==='./stage/effects'?'./stage/effects.js':key,context)
  }
})
const {library}=await import('./library.js').finally(()=>hook.deregister())

function checkScript(lang,text,label){
  assert.equal(typeof text,'string',label)
  const script=lang==='ja'?/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u
    :lang==='ko'?/\p{Script=Hangul}/u:lang==='th'?/\p{Script=Thai}/u
    :lang==='en'?/[a-zA-Z]/:/\p{Script=Han}/u
  assert.match(text,script,lang+' · '+label+' → '+text)
  if(lang==='zh-CN')assert.doesNotMatch(text,/[體頭裝備碼風舉劍槍閃擊聯動組關啟轉試鳴鏡鏢飛幀]/u)
  if(lang==='zh-TW')assert.doesNotMatch(text,/[体头装备码风举剑枪闪击联动组关启转试鸣镜镖飞帧嘅搵唔]/u)
}

test('model names stay identical to the shell picker for all seven languages',t=>{
  assert.deepEqual(languages,['en','zh-HK','zh-TW','zh-CN','ja','ko','th'])
  assert.deepEqual(Object.keys(library),units.slice(1))
  const picker={options:[],add(option){this.options.push(option)},closest(){return {}},setAttribute(){}}
  const env={
    window:{addEventListener(){}},
    document:{getElementById:id=>id==='unit'?picker:{}},
    Option:class{}
  }
  for(const [key,value] of Object.entries(env)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]})
  }
  const roster=studioRoster({},[],{hasAttribute:()=>true})
  for(const lang of languages){
    roster.localize(lang)
    for(const unit of Object.keys(library)){
      const name=picker.options[units.indexOf(unit)].textContent.split(' · ')[0]
      assert.equal(suitName(lang,unit),name)
      assert.equal(translate(lang,library[unit].name,suitName('zh-HK',unit)),name)
    }
  }
})

for(const [unit,entry] of Object.entries(library)){
  test(unit+' · every scored action has seven complete labels without mutating the score',()=>{
    assert.deepEqual(Object.keys(clips[unit]).sort(),entry.actions.map(a=>a.id).sort())
    const original=structuredClone(entry.actions)
    for(const clip of entry.actions){
      assert.deepEqual(clips[unit][clip.id].slice(0,2),[clip.en,clip.zh])
      for(const lang of languages){
        const title=actionTitle(lang,unit,clip)
        checkScript(lang,title,unit+' '+clip.id)
        assert.equal(title,actionTitle(lang,unit,clip.id))
        assert.equal(title,translate(lang,clip.en,clip.zh))
        if(clip.id==='vulcan')assert.equal(title.includes('Studio'),unit!=='infinite-justice')
      }
    }
    assert.deepEqual(entry.actions,original)
  })

  test(unit+' · every Kit plate and pose joint is searchable in each locale',()=>{
    for(const lang of languages){
      const names=new Set()
      for(const plate of 'ABCDEFGHIJKLMNO'){
        const title=partName(lang,unit,plate)
        checkScript(lang,title,unit+' '+plate)
        names.add(title)
      }
      assert.equal(names.size,15)
      for(const group of poseCatalog(unit)){
        for(const {name,right} of group.rows){
          const left=jointLabel(lang,unit,name)
          checkScript(lang,left,name)
          if(!right)continue
          const other=jointLabel(lang,unit,right)
          checkScript(lang,other,right)
          assert.notEqual(left,other)
        }
      }
    }
  })
}

test('Kit search finds the translated joint and plate independently of the source ID',()=>{
  const left={id:'sourceA',plate:'J',joint:'Pod0'}
  const right={id:'sourceB',plate:'J',joint:'Pod1'}
  const bay={id:'sourceC',plate:'G',joint:'BayL'}
  for(const lang of languages){
    const joint=key=>jointLabel(lang,'legend',key)
    const plate=key=>partName(lang,'legend',key)
    const search=query=>searchParts([left,right,bay],query,plate,joint)
    assert.deepEqual(search(joint('Pod1')),[right])
    assert.deepEqual(search(plate('J')),[left,right])
    assert.deepEqual(search('sourceC'),[bay])
  }
})

test('all control copy, including label tables, resolves without English fallback',()=>{
  const dir=new URL('./',import.meta.url)
  const pair=/(['"])([^'"\n]*[a-zA-Z][^'"\n]*)\1\s*,\s*(['"])([^'"\n]*\p{Script=Han}[^'"\n]*)\3/gu
  for(const file of readdirSync(dir)){
    if(!file.endsWith('.js')||file.startsWith('locale')||file.includes('.test.'))continue
    const source=readFileSync(new URL(file,dir),'utf8')
    for(const [,,en,,zh] of source.matchAll(pair)){
      for(const lang of languages)checkScript(lang,translate(lang,en,zh),file+' '+en)
    }
  }
  for(const [en,values] of Object.entries(phrases)){
    assert.equal(values.length,languages.length-2,en)
    for(const [i,value] of values.entries())checkScript(languages[i+2],value,en)
  }
  for(const key of ['Pause','Play','Exit','Pilot',' part',' parts']){
    assert.ok(Object.hasOwn(phrases,key),key)
  }
})

test('language and unit changes preserve the intended meaning of a shared ID or phrase',()=>{
  assert.equal(actionTitle('zh','infinite-justice','staff'),'連結迴斬')
  assert.equal(actionTitle('zh_Hant_TW','legend','staff'),'雙頭光束劍')
  assert.equal(actionTitle('zh-Hans-SG','legend','staff'),'双头光束剑')
  assert.equal(actionTitle('ja-JP','destiny','light'),'光の翼')
  assert.equal(translate('ko-KR','Stow rifle','收槍'),'라이플 수납')
  assert.equal(translate('ko-KR','Stow rifle','步槍掛腰'),'허리에 라이플 수납')
  assert.equal(translate('ja','Beam shield','光盾'),'ビームシールド')
  assert.equal(translate('ja','Beam shield','光盾防禦'),'ビームシールド防御')
  assert.equal(jointLabel('zh-HK','legend','Pod9'),'X5 · 腰側 · 右')
  assert.equal(jointLabel('ko','legend','Pod9'),'X5 · 허리 · 오른쪽')
})

test('unknown names are preserved without exposing an internal ID or object key',()=>{
  const custom=Object.freeze({id:'custom_clip',en:'Pilot 12 · Smile',zh:'我嘅動作',ja:'マイポーズ'})
  assert.equal(translate('th','Pilot 12 · Smile','我嘅動作'),custom.en)
  assert.equal(actionTitle('ja','legend',custom),custom.ja)
  assert.equal(actionTitle('zh-HK','legend',custom),custom.zh)
  assert.equal(actionTitle('th','legend',{...custom,id:'rifle'}),custom.en)
  assert.equal(actionTitle('ja','legend',{id:'rifle',name:'Custom name'}),'Custom name')
  assert.equal(actionTitle('fr','destiny','light'),'Wings of Light')
  assert.equal(partName(null,'legend','A'),'Helmet')
  assert.equal(suitName('fr','legend'),'Legend')
  for(const id of ['__proto__','constructor','toString','internal_key']){
    assert.equal(actionTitle('ja','legend',id),'')
    assert.equal(partName('ko','legend',id),'')
    assert.equal(suitName('zh-HK',id),'')
    assert.equal(jointLabel('th','destiny',id),'')
    assert.equal(translate('ja',id,'自訂'),id)
  }
})
