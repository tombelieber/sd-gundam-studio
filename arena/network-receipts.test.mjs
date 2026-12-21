import {test} from 'node:test'
import assert from 'node:assert/strict'
import {connect} from './net.mjs'
import {edgeCode, shotClock, shotReceipts} from './network-receipts.mjs'
import {buttons, controls, encodeFrame, parseCommand, protocol, tick} from './network-wire.mjs'
import {smoother} from './network-smoothing.mjs'
import {createMatch, join, step} from './sim.mjs'

const packet = (seq, value = {}) => [seq, 0, 0, value.yaw ?? 0, 0, buttons(value), value.weapon ?? 2]
const fire = {fire:true, weapon:2}
const effect = (weapon=2, type='shot', id=0) => ({id, type, weapon, target:-1})
const data = (events=[], hp=100) => ({events, players:[{hp, deaths:0}]})

function pilot() {
  const state = createMatch('flight'), player = state.players[0]
  const queue = controls(player), server = shotReceipts(), client = shotClock()
  let sequence = 0, ack = 0, time = 0
  return {
    send(value, at=time) {
      const wire = packet(++sequence,value)
      client.send(wire, at)
      const input = parseCommand(wire)
      server.note(input)
      assert(queue.receive(input,at))
    },
    advance(n=1, delay=0) {
      state.events.length = 0
      for (let i=0; i<n; i++) {
        time += tick*1000
        const input = queue.sample(time)
        const start = state.events.length
        step(state,[input],tick)
        server.sample(input,state,0,start)
        ack = input.seq
      }
      const marks = JSON.parse('[0'+server.tail()+']')[1]
      assert.equal(server.tail(),'')
      const duration = client.frame(state,0,ack,marks,time+delay)
      return {ack,duration,marks,events:state.events.slice()}
    }
  }
}

test('rapid aim coalescing with a release ACK measures the original fire edge on a real miss', () => {
  const link = pilot()
  link.send(fire,1)
  link.send({...fire,yaw:1},5)
  link.send({},6)
  const frame = link.advance(2,253)
  assert.equal(frame.ack,3)
  assert.deepEqual(frame.marks,[1])
  assert.equal(frame.duration,319)
  assert.equal(frame.events[0].type,'shot')
  assert.equal(frame.events[0].target,-1)
  assert.equal(frame.events[0].fireSeq,1)
  link.send(fire,90)
  assert.deepEqual(link.advance().marks,undefined)
})

test('every committed windup retains its trigger after a swap while cancelled weapons stay silent', () => {
  for (const [weapon,ticks,type] of [[1,3,'slash'],[5,6,'shot'],[6,3,'dragoon'],[7,3,'shot'],[8,9,'shot']]) {
    const link=pilot()
    link.send({weapon,fire:true})
    link.send({weapon:10},1)
    const start=link.advance()
    assert.equal(start.events[0].type,'prime')
    assert.equal(start.events[0].fireSeq,1)
    assert.equal(start.duration,null)
    const discharge=link.advance(ticks,80)
    const event=discharge.events.find(e=>e.type===type)
    assert.equal(event.weapon,weapon)
    assert.equal(event.fireSeq,1)
    assert.equal(discharge.duration,type==='shot'?Math.round((ticks+1)*1000*tick+80):null)
  }
  const cancelled=pilot()
  cancelled.send({weapon:8,fire:true})
  cancelled.advance()
  cancelled.send({guard:3})
  const result=cancelled.advance(10)
  assert(!result.events.some(e=>e.type==='shot'))
  assert.equal(result.duration,null)
})

test('single-arm counter shots associate with the actual hand, held repeat has no new trigger', () => {
  for (const guard of [1,2,3]) {
    const link=pilot()
    link.send({...fire,guard})
    const frame=link.advance()
    if (guard===3) assert.equal(frame.duration,null)
    else {
      assert.equal(frame.events.find(e=>e.type==='shot').weapon,8+guard)
      assert.equal(frame.duration,33)
    }
  }
  const link=pilot()
  link.send(fire)
  link.advance()
  link.send(fire,110)
  const repeated=link.advance(10)
  assert(repeated.events.some(e=>e.type==='shot'))
  assert.equal(repeated.marks,undefined)
  assert.equal(repeated.duration,33)
})

test('foreign, unproven, malformed, stale and ambiguous shot feedback never creates a reading', () => {
  for (const [events,marks,now,ack] of [
    [[effect(2,'shot',1)],[1],10,1], [[effect()],undefined,10,1], [[effect()],[1],1600,1],
    [[effect()],[1],10,0], [[effect()],[1],-1,1], [[effect(9)],[1],10,1],
    [[effect(),effect()],[1,1],10,1], [[effect(2,'hit')],[1],10,1], [[effect()],['1'],10,1]
  ]) {
    const clock=shotClock()
    clock.send(packet(1,fire),0)
    assert.equal(clock.frame(data(events),0,ack,marks,now),null)
    assert(events.every(e=>!e.fireSeq))
  }
  const c=shotClock()
  c.send(packet(1,fire),0)
  const own=effect(),other=effect(2,'shot',1)
  assert.equal(c.frame(data([other,own]),0,1,[1],310),310)
  assert.equal(own.fireSeq,1)
  assert.equal(other.fireSeq,undefined)
  assert.equal(c.frame(data(),0,1,undefined,5311),null)
  c.send(packet(2),5400)
  c.send(packet(3,fire),5500)
  assert.equal(c.frame(data([],0),0,3,undefined,5510),null)
  assert.equal(c.frame(data([effect()]),0,3,[3],5520),null)
})

test('browser socket fixture shares only protocol and role and reports optional receipt + ingress', async t => {
  let now=100, socket
  const original={WebSocket:globalThis.WebSocket,location:globalThis.location}
  t.mock.method(performance,'now',()=>now)
  globalThis.location=new URL('https://example.org/play/')
  globalThis.WebSocket=class {
    constructor(url){this.url=url;socket=this}
    readyState=1
    bufferedAmount=0
    close(){this.readyState=3}
    send(){}
    receive(value){this.onmessage({data:JSON.stringify(value)})}
  }
  t.after(()=>{for(const [key,value] of Object.entries(original)){
    if(value===undefined)delete globalThis[key]
    else globalThis[key]=value
  }})
  for(const value of [null,{},['HKG'],'SeA','LAX\n','HKG1',''])assert.equal(edgeCode(value),'')
  for(const modern of [true,false]){
    const frames=[]
    const pending=connect({room:'quick',role:1,onFrame:(f,ack)=>frames.push({f,ack})})
    assert.equal(socket.url.href,'wss://example.org/battle/quick?v='+protocol+'&role=1')
    socket.onopen()
    socket.receive(modern?['ready',0,'HKG']:['ready',0])
    const link=await pending
    try{
      assert.equal(link.send(fire),1)
      assert.equal(link.send(fire),undefined)
      now+=6
      assert.equal(link.send({}),2)
      const state=createMatch()
      join(state,0,1,'Pilot')
      state.events.push(effect(),effect(2,'shot',1))
      now+=300
      const response=[2,JSON.parse(encodeFrame(state))]
      if(modern)response.push([1])
      socket.receive(response)
      const {f,ack}=frames[0]
      assert.equal(ack,2)
      assert.equal(f.rtt,300)
      assert.equal(f.edgeColo,modern?'HKG':'')
      assert.equal(f.shotMs,modern?306:null)
      assert.equal(f.events[0].fireSeq,modern?1:undefined)
      assert.equal(f.events[1].fireSeq,undefined)
      const smooth=smoother()
      smooth.push(f)
      assert.equal(smooth.sample(.016,{},0).shotMs,f.shotMs)
      assert.equal(smooth.sample(.32,{},0).shotMs,null)
    }finally{link.close()}
  }
})

test('an ignored stow request during a held windup cannot erase the accepted shot', () => {
  const link=pilot()
  link.send({weapon:5,fire:true})
  link.advance()
  link.send({weapon:5,fire:true,stow:true})
  const frame=link.advance(6)
  assert.equal(frame.events.find(e=>e.type==='shot')?.fireSeq,1)
  assert.equal(frame.duration,233)
})

test('an ambiguous response cannot be reused to assign a later discharge', () => {
  const clock=shotClock()
  clock.send(packet(1,fire),0)
  assert.equal(clock.frame(data([effect(9)]),0,1,[1],50),null)
  assert.equal(clock.frame(data([effect()]),0,1,[1],100),null)
})
