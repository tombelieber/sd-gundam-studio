import test from 'node:test'
import assert from 'node:assert/strict'
import {requestPilot} from './auth-ui-api.mjs'
import {sessionGate} from './auth-ui-session.mjs'

const valid=()=>({pilot:{name:'Flight 5'},expiresAt:Date.now()+60000})
const guest={pilot:null}

function stubFetch(t,responses){
  const calls=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push({path,...options})
    return responses.shift()
  })
  return calls
}

test('Pilot endpoints keep cookies on this origin and leave invitations out of referrers',async t=>{
  const pilot=valid()
  const calls=stubFetch(t,[pilot,guest,guest].map(data=>Response.json(data)))
  assert.deepEqual(await requestPilot('session'),pilot)
  assert.deepEqual(await requestPilot('session'),guest)
  assert.deepEqual(await requestPilot('logout'),guest)
  assert.deepEqual(calls.map(c=>[c.path,c.method??'GET']),[
    ['/auth/session','GET'],['/auth/session','GET'],['/auth/logout','POST']
  ])
  for(const c of calls){
    assert.equal(c.credentials,'same-origin')
    assert.equal(c.cache,'no-store')
    assert.equal(c.redirect,'error')
    assert.equal(c.referrerPolicy,'no-referrer')
  }
  assert.equal(calls[2].headers['Content-Type'],'application/json')
  assert.deepEqual(JSON.parse(calls[2].body),{})
})

test('Reject abandoned operations, malformed accounts and denial before opening a match',async t=>{
  const redirect=Response.json(valid())
  Object.defineProperty(redirect,'redirected',{value:true})
  const calls=stubFetch(t,[
    redirect,new Response('{'),Response.json({...valid(),expiresAt:'ms'}),
    Response.json({...valid(),pilot:{name:'<bad>'}}),Response.json({...valid(),expiresAt:Date.now()-1}),
    Response.json({error:'rate'},{status:429}),Response.json(guest),Response.json(valid())
  ])
  for(const action of ['../admin','__proto__','delete',''])await assert.rejects(requestPilot(action),{code:'invalid'})
  await assert.rejects(requestPilot('register',undefined,'<>'),{code:'invalid'})
  await assert.rejects(requestPilot('session',AbortSignal.abort()),{name:'AbortError'})
  assert.equal(calls.length,0)
  for(const code of ['unavailable','unavailable','unavailable','unavailable','expired'])
    await assert.rejects(requestPilot('session'),{code})
  await assert.rejects(requestPilot('login'),{code:'rate'})
  await assert.rejects(requestPilot('register',undefined,'Flight 5'),{code:'unavailable'})
  await assert.rejects(requestPilot('logout'),{code:'unavailable'})
  assert.deepEqual(calls.slice(5).map(c=>[c.path,c.method,JSON.parse(c.body)]),[
    ['/auth/login/options','POST',{}],['/auth/register/options','POST',{name:'Flight 5'}],
    ['/auth/logout','POST',{}]
  ])
})

test('A late refresh cannot replace a passkey login or resume the previous join',async()=>{
  const account=valid()
  const check=Promise.withResolvers()
  const actions=[]
  const gate=sessionGate(async action=>{
    actions.push(action)
    return action==='session'?check.promise:account
  },()=>{})
  const signal=new AbortController().signal
  const start=gate.refresh(),verify=gate.verify(signal)
  assert.deepEqual(await gate.perform('login',signal),account.pilot)
  check.resolve(guest)
  await assert.rejects(start,{name:'AbortError'})
  await assert.rejects(verify,{name:'AbortError'})
  assert.deepEqual(gate.current(),account.pilot)
  assert.deepEqual(actions,['session','login'])
})

test('Closing the dialog cancels the login and never turns it into a launch',async()=>{
  const login=Promise.withResolvers(),view=new AbortController()
  const gate=sessionGate(()=>login.promise,()=>{})
  const out=gate.perform('login',view.signal)
  await assert.rejects(gate.verify(view.signal),{name:'AbortError'})
  view.abort()
  login.resolve(valid())
  await assert.rejects(out,{name:'AbortError'})
  assert.equal(gate.current(),null)
})

test('An expired pilot clears the menu even when no further requests are made',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const account=valid(),states=[]
  const gate=sessionGate(async()=>account,()=>states.push(gate.current()))
  assert.deepEqual(await gate.refresh(),account.pilot)
  t.mock.timers.tick(60000)
  assert.equal(gate.current(),null)
  assert.deepEqual(states,[account.pilot,null])
  await assert.rejects(gate.perform('login'),{code:'expired'})
})

const boundAccount=()=>({pilot:{name:'Flight 5',binding:'b'.repeat(32)},expiresAt:Date.now()+60000})

test('host continuation returns same pilot once and rejects second use or clone', async t => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)

  const gate = sessionGate(async action => action === 'logout' ? guest : boundAccount(), () => {})
  const pilot = await gate.verify(new AbortController().signal)
  const take = gate.issueHostContinuation(pilot)
  const cloneTake = gate.issueHostContinuation({ ...pilot })

  assert.equal(cloneTake(), undefined)
  assert.equal(take(), pilot)
  assert.equal(take(), undefined)
})

test('host continuation becomes stale after 5 seconds or backwards clock', async t => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)

  const gate = sessionGate(async action => action === 'logout' ? guest : boundAccount(), () => {})
  const pilot = await gate.verify(new AbortController().signal)

  const expiredTake = gate.issueHostContinuation(pilot)
  time = 6001
  assert.equal(expiredTake(), undefined)

  const backwardsTake = gate.issueHostContinuation(pilot)
  time = 6000
  assert.equal(backwardsTake(), undefined)
})

test('host continuation becomes stale on signout, refresh with same name, and pending refresh start', async t => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)

  let pending = null
  const gate = sessionGate(async action => {
    if (action === 'logout') return guest
    if (pending) return pending.promise
    return boundAccount()
  }, () => {})

  let pilot = await gate.verify(new AbortController().signal)
  const takeBeforeLogout = gate.issueHostContinuation(pilot)
  assert.equal(await gate.perform('logout', new AbortController().signal), null)
  assert.equal(takeBeforeLogout(), undefined)

  pilot = await gate.verify(new AbortController().signal)
  const takeBeforeRefresh = gate.issueHostContinuation(pilot)
  const refreshed = await gate.refresh()
  assert.equal(refreshed.name, pilot.name)
  assert.equal(takeBeforeRefresh(), undefined)

  const takeBeforePending = gate.issueHostContinuation(refreshed)
  pending = Promise.withResolvers()
  const inflight = gate.refresh()
  assert.equal(takeBeforePending(), undefined)

  pending.resolve(boundAccount())
  const settled = await inflight
  assert.equal(settled.name, refreshed.name)
})
