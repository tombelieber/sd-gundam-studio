import test from 'node:test'
import assert from 'node:assert/strict'
import {connect} from './net.mjs'
import {inviteRegion, hintForKey, roomShard} from './network-regions.mjs'
import {routeLabels} from './network-location.mjs'
import {guidance} from './network-panel.mjs'

const en = a => a
const zh = (_, b) => b
const code = 'ab'.repeat(16)

test('only marked friend rooms expose a preference matching the actual routing pool', async () => {
  for (const prefix of ['', 'air-']) {
    for (const [i, region] of ['apac','wnam','enam','weur'].entries()) {
      const room = prefix+'r'+i+'-'+code
      assert.equal(inviteRegion(room), region)
      assert.equal(inviteRegion(room), hintForKey(await roomShard(room)))
    }
  }
  for (const name of ['quick','relay',code,'air-'+code,'r0'+code,'r0-'+code+'/',
    'r1-'+code.toUpperCase(),'r4-'+code,'r0-'+code.slice(1),null,{},0]) {
    assert.equal(inviteRegion(name), '')
  }
})

test('trusted ingress is separate from the friend room preference and from physical placement', () => {
  assert.deepEqual(routeLabels(en, {edge:'HKG',region:'apac'}), {entry:'Hong Kong · HKG', region:'Asia-Pacific'})
  assert.deepEqual(routeLabels(zh, {edge:'LAX',region:'apac'}), {entry:'洛杉磯 · LAX', region:'亞太區'})
  assert.deepEqual(routeLabels(en, {edge:'AMS'}), {entry:'AMS', region:''})
  assert.deepEqual(routeLabels(zh, {region:'weur'}), {entry:'',region:'西歐'})
  for (const item of [null, {}, {edge:'<x>',region:'__proto__'}, {edge:['HKG'], region:['apac']},
    {edge:'hkg', region:'APAC'}, {edge:'HKG\n',region:'constructor'}]) {
    assert.deepEqual(routeLabels(en, item), {entry:'',region:''})
  }
})

test('confirmed counts replace the rifle tip while urgent conditions keep priority', () => {
  const state = {lastFrameAgeMs:4, inputAckMs:{n:10,p50:30}, cueMs:{n:0}, shotMs:{n:0}}
  assert.match(guidance(en,state),/Tap the rifle/)
  state.shotMs.n = 1
  assert.equal(guidance(en,state),'1 shot confirmed.')
  state.shotMs.n = 5
  assert.equal(guidance(en,state),'5 shots confirmed.')
  assert.match(guidance(zh,state),/確認 5/)
  state.inputAckMs.p50 = 250
  assert.match(guidance(en,state),/Compare with a friend/)
  assert.match(guidance(zh,state,'亞太區'),/開房/)
  state.bufferedBytes = 9000
  assert.match(guidance(en,state,'Asia-Pacific'),/send queue/)
})

test('route details require enabled diagnostics after ready and never leak to numeric export', async t => {
  let socket
  const originals = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  t.after(() => Object.assign(globalThis,originals))
  globalThis.location = new URL('https://example.invalid/play?colo=LAX&region=weur')
  globalThis.WebSocket = class {
    constructor(){socket=this}
    readyState=1
    bufferedAmount=0
    close(){this.readyState=3}
    send(){}
  }
  for (const [room,reply,expected] of [
    ['r0-'+code,['ready',0,'HKG'],{edge:'HKG',region:'apac'}],
    ['quick',['ready',0,'LAX'],{edge:'LAX',region:''}],
    ['relay',['ready',0],{edge:'',region:''}],
    ['air-'+code,['ready',0,'BAD-HKG'],{edge:'',region:''}]
  ]) {
    const pending=connect({room,onFrame(){}})
    socket.onopen()
    socket.onmessage({data:JSON.stringify(reply)})
    const link=await pending
    try {
      assert.equal(link.routeInfo(),null)
      link.diagnostics(true)
      assert.deepEqual(link.routeInfo(),expected)
      assert.doesNotMatch(JSON.stringify(link.report()), /HKG|LAX|apac|room|region|edge|city|token|binding|rcode|abab/i)
      link.diagnostics(false)
      assert.equal(link.routeInfo(),null)
      link.diagnostics(true)
    } finally {link.close()}
    assert.equal(link.routeInfo(),null)
  }
})
