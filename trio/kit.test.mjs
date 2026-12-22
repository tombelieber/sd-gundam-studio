import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {kit} from './kit.js'
import {kitGroups,kitRoute,kitShot,kitModes,pairedPlate,letters,searchParts,triangleCount} from './kit-catalog.js'

const hook=registerHooks({
  resolve(key,context,next){
    if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
    return next(key==='./stage/effects'?'./stage/effects.js':key,context)
  }
})
const {library}=await import('./library.js').finally(()=>hook.deregister())
const en=text=>text
const route=(unit,query)=>kitRoute(unit,new URLSearchParams(query),library[unit].actions)
for(const [unit,{actions}] of Object.entries(library)){
  test(unit+' displays all source plates once, with a reachable default and finite lens',()=>{
    const groups=kitGroups(unit,en).map(([,group])=>group).join('')
    assert.equal([...groups].sort().join(''),letters)
    for(const plate of letters){
      const shot=kitShot(unit,plate)
      assert.ok(shot.plates.includes(plate))
      assert.ok(Math.abs(shot.yaw)<=Math.PI&&Math.abs(shot.pitch)<Math.PI/2)
      assert.equal(shot.scale,1)
      assert.deepEqual(route(unit,{plate}),{plate,side:shot.side,id:shot.id,fallback:false})
      assert.deepEqual(route(unit,{plate,mode:'unavailable'}),{plate,side:shot.side,id:shot.id,fallback:true})
      const sides=pairedPlate(unit,plate)?['L','R','']:[shot.side]
      for(const side of sides){
        const list=kitModes(unit,plate,side,actions)
        assert.ok(list.some(c=>c.id==='idle'))
        assert.ok(list.every(c=>c.type!=='emote'))
      }
    }
  })
  test(unit+' accepts each non-emote action on its actual mount, including mixed case links',()=>{
    for(const clip of actions){
      const target=route(unit,{plate:clip.plate||'',mode:clip.id})
      assert.equal(target.fallback,clip.type==='emote',clip.id)
      assert.equal(target.id,clip.type==='emote'?'idle':clip.id)
    }
  })
}

test('weapon and shield links distinguish asymmetric hardpoints from symmetric loadouts',()=>{
  assert.deepEqual(route('destiny','plate=M&mode=sword'),{plate:'M',side:'',id:'sword',fallback:false})
  assert.deepEqual(route('destiny','plate=M&mode=vulcan'),{plate:'M',side:'',id:'sword',fallback:true})
  assert.equal(route('destiny','plate=L&clip=rifle').side,'R')
  assert.equal(route('destiny','plate=L&mode=cannon').side,'L')
  assert.equal(route('destiny','plate=N&mode=dualSolidus').side,'')
  assert.equal(route('destiny','plate=N&side=R&mode=shieldLong').id,'dualSolidus')
  assert.deepEqual(route('legend','plate=N&side=R&mode=aegis'),{plate:'N',side:'R',id:'idle',fallback:true})
  assert.deepEqual(route('infinite-justice','plate=N&side=R'),{plate:'N',side:'L',id:'guard',fallback:true})
  assert.equal(route('infinite-justice','plate=L&side=R&mode=grapple').fallback,true)
  assert.equal(route('infinite-justice','plate=L&side=L&mode=grapple').fallback,false)
  assert.equal(route('legend','plate=JO&mode=hello').fallback,true)
  assert.equal(route('legend','plate=JO&mode=hello').plate,'')
})

test('only the two large pods carry beam spikes',()=>{
  assert.deepEqual(kitShot('legend','O').kitJoints,['Pod0','Pod1'])
  for(const [unit,plate] of [['legend','J'],['legend','I'],['destiny','O'],['infinite-justice','O']]){
    assert.equal(kitShot(unit,plate).kitJoints,null)
  }
})

// Source IDs and triangle counts include paired wrists with different
// topology. Never infer the count of one side by dividing the total by two.
const solids=[
  ['FWristL','F','L','HandL',196,'Wrist L'],
  ['FWristR','F','R','HandR',320,'Wrist R'],
  ['MArondight','M','R','Sword',332,'Arondight'],
  ['MArondight___Dorsal_return','M','R','Sword',112,'Arondight · Dorsal return']
].map(([id,plate,side,joint,tris,label])=>({id,plate,side,joint,tris,label}))

test('search accepts source IDs, readable names, group letters and translated mounts',()=>{
  const find=query=>searchParts(solids,query,p=>p==='F'?'手掌':'斬艦刀',j=>j==='HandR'?'右手':j)
  assert.deepEqual(find('ＭＡＲＯＮＤＩＧＨＴ___Dorsal_return'),[solids[3]])
  assert.deepEqual(find('dorsal Arondight'),[solids[3]])
  assert.deepEqual(find('F'),solids.slice(0,2))
  assert.deepEqual(find('手掌 右手'),[solids[1]])
  assert.equal(triangleCount(find('Wrist')),516)
  assert.equal(triangleCount(find('斬艦刀')),444)
})

function fixture(query=''){
  const {actions}=library.destiny
  const stage={getBoundingClientRect:()=>({left:11,top:25,width:412,height:280})}
  const parts={
    solids,
    list:(plates,arm,side)=>solids.filter(row=>plates.includes(row.plate)&&(!side||row.side===side)),
    pick(camera,x,y){assert.equal(x,.5);assert.equal(y,-.5);return solids[1]}
  }
  const o={explode:0},ctx={
    o,unit:'destiny',params:new URLSearchParams(query),tr:en,actions,ui:{stage},
    app:{parts,pose(){},view(){},reframe(){}},
    plateName:p=>p,actionLabel:a=>a.en,
    read:()=>({clip,t:at,tab:''}),
    play(id){clip=actions.find(a=>a.id===id);at=clip.hero},
    refresh(){},redraw(){},pause(){}
  }
  let clip=actions.find(a=>a.id==='idle'),at=.28
  const inspector=kit(ctx)
  inspector.init()
  return {inspector,o,ctx}
}

test('canvas drill-down respects the hit side, frame and separation across both back steps',()=>{
  const {inspector,o,ctx}=fixture()
  const event={clientX:320,clientY:235}
  o.explode=.71
  const before=ctx.read()
  assert.equal(inspector.pick({clientX:0,clientY:0}),false)
  assert.equal(inspector.pick(event),true)
  assert.equal(inspector.currentPlate(),'F')
  assert.equal(inspector.currentSide(),'R')
  assert.equal(o.solid,null)
  o.explode=.33
  assert.ok(inspector.pick(event))
  assert.equal(o.solid,'FWristR')
  assert.equal(o.explode,0)
  assert.match(inspector.label().sequence,/320/)
  assert.equal(inspector.pick(event),false)
  assert.ok(inspector.back())
  assert.equal(o.solid,null)
  assert.equal(o.side,'R')
  assert.equal(o.explode,.33)
  assert.ok(inspector.back())
  assert.equal(o.plates,null)
  assert.equal(o.explode,.71)
  assert.equal(inspector.back(),false)
  assert.deepEqual(ctx.read(),before)
})

test('replace an incoming Kit link without carrying stale masks, side or warnings',()=>{
  const {inspector,o,ctx}=fixture('plate=M&mode=guard')
  assert.equal(ctx.read().clip.id,'sword')
  assert.match(inspector.label().sequence,/Default/)
  ctx.params=new URLSearchParams('plate=F&side=R&mode=rifle')
  inspector.init()
  assert.equal(ctx.read().clip.id,'rifle')
  assert.equal(o.side,'R')
  assert.equal(o.plates,'F')
  assert.doesNotMatch(inspector.label().sequence,/Default/)
  inspector.clear()
  assert.equal(o.plates,null)
  assert.equal(o.kitJoints,null)
  assert.equal(inspector.back(),false)
})
