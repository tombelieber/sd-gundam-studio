import { matchLimits, southLimit } from './flight-limits.mjs'
import { radarCourse } from './waypoint.mjs'
import { relayAt } from './relay.mjs'
import { landmarks } from './landmarks.mjs'
import { boxes, DECK_X, DECK_Z, blocked } from './map.mjs'
import { columns, gridOf } from './chunk-layout.mjs'
import { chunkDamage, damagedGrid } from './destruction.mjs'
import { roadLines } from './roads-data.mjs'
import { coast } from './shore-data.mjs'
import { center, range } from './sim-aim.mjs'
import { SNIPER_STEALTH_TAG_RANGE, isStealthSniping } from './sniper-scope.mjs'

const tau = 2 * Math.PI
const ally = '#54ebff', threat = '#ff695c', gold = '#ffd081'
const ink = '#061528', pearl = '#f6fbff'

// Static surfaces use one texel per world unit. Deck and contact symbols
// stay vector-sharp at the much larger zoom used for close combat.
function chart(halfW,halfH) {
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(2 * halfW, 2 * halfH)
    : document.createElement('canvas')
  canvas.width = halfW * 2
  canvas.height = halfH * 2
  const g = canvas.getContext('2d')
  g.translate(halfW, halfH)
  g.beginPath()
  for (const line of coast) {
    g.moveTo(line[0] / 10, line[1] / 10)
    for (let i = 2; i < line.length; i += 2) g.lineTo(line[i] / 10, line[i+1] / 10)
    g.closePath()
  }
  g.fillStyle = '#3c566a'
  g.fill('evenodd')
  g.lineWidth = 2.3
  g.strokeStyle = '#a2cad5'
  g.stroke()
  g.clip('evenodd')
  for (const road of roadLines) {
    if (road.lanes < 2 && !road.elevated) continue
    g.strokeStyle = road.elevated ? '#769bad' : '#243f51'
    g.lineWidth = Math.max(1.8, road.width)
    g.beginPath()
    for (const [x,z] of road.points) g.lineTo(x,z)
    g.stroke()
  }
  return canvas
}

function circle(g,x,y,r,fill,stroke,w=1) {
  g.beginPath()
  g.arc(x,y,r,0,tau)
  if (fill) { g.fillStyle = fill; g.fill() }
  if (stroke) { g.lineWidth = w; g.strokeStyle = stroke; g.stroke() }
}

function field(g,map,me,r,scale,damageChunks,limits) {
  const halfW=map.width/2,halfH=map.height/2
  // Everything here rotates with the harbour, except contact symbols.
  g.save()
  g.scale(scale,scale)
  g.translate(-me.x,-me.z)
  const reach = r / scale
  g.drawImage(map, me.x+halfW-reach,me.z+halfH-reach,2*reach,2*reach,
    me.x-reach,me.z-reach,2*reach,2*reach)
  g.strokeStyle = '#ffc288bb'
  g.lineWidth = 1.5 / scale
  g.setLineDash([4/scale,2/scale])
  if(limits.south&&me.z+reach>=limits.z){
    g.beginPath()
    g.moveTo(-limits.x,-limits.z)
    g.lineTo(-limits.x,limits.z)
    for(let x=-limits.x+8;x<limits.x;x+=8)g.lineTo(x,southLimit(x,limits))
    g.lineTo(limits.x,limits.z)
    g.lineTo(limits.x,-limits.z)
    g.closePath()
    g.stroke()
  }else{
    const west=limits.west??-limits.x,north=limits.north??-limits.z
    g.strokeRect(west,north,limits.x-west,limits.z-north)
  }
  g.setLineDash([])
  for (const m of landmarks) {
    if (Math.abs(m.x-me.x)>reach || Math.abs(m.z-me.z)>reach) continue
    const size = Math.max(2.3, Math.min(4.5, m.h * .061)) / scale
    g.fillStyle = '#bfddec'
    g.fillRect(m.x-size/2,m.z-size/2,size,size)
    g.lineWidth = .65/scale
    g.strokeStyle = '#0f2b40'
    g.strokeRect(m.x-size/2,m.z-size/2,size,size)
  }
  g.lineWidth = 1/scale
  g.strokeStyle = '#80aaba'
  g.fillStyle = '#233d52'
  g.fillRect(-DECK_X,-DECK_Z,2*DECK_X,2*DECK_Z)
  g.strokeRect(-DECK_X,-DECK_Z,2*DECK_X,2*DECK_Z)
  if (reach < 210) {
    for (const b of boxes) {
      g.fillStyle = b.h > 5 ? '#7190a6' : '#4e6a80'
      const grid = damageChunks?.length && gridOf(b)
      if (!grid || !damagedGrid(damageChunks,grid)) {
        g.fillRect(b.x-b.w/2,b.z-b.d/2,b.w,b.d)
        continue
      }
      // Preserve standing cover beside a breach. Slice at the sight line,
      // clamped to the uppermost layer when flying above the deck.
      const layer = Math.min(grid.ny-1, Math.max(0, Math.floor((me.y+1.6-grid.ground)/grid.ch)))
      const start = grid.base + layer*grid.stride
      for (const cell of columns(b)) {
        if (chunkDamage(damageChunks,start+cell.offset) >= grid.hp) continue
        g.fillRect(cell.x-cell.w/2,cell.z-cell.d/2,cell.w,cell.d)
      }
    }
  }
  g.restore()
}

function objective(g,state,me,scale,r) {
  const color = state.contested ? gold : state.owner === -1 ? pearl : state.owner === me.team ? ally : threat
  const point=state.relay?relayAt(state.time).zone:{x:0,z:0,r:11}
  const dx=point.x-me.x, dz=point.z-me.z
  const d = Math.hypot(dx,dz)*scale
  const radius = Math.max(4,point.r*scale)
  g.save()
  if (d >= r-3) {
    // Guide the pilot home if the pad is outside the visible range.
    g.rotate(Math.atan2(dx,-dz))
    g.fillStyle = color
    g.beginPath()
    g.moveTo(0,7-r)
    g.lineTo(3.6,13-r)
    g.lineTo(-3.6,13-r)
    g.fill()
  } else {
    g.translate(dx*scale,dz*scale)
    circle(g,0,0,radius,color+'28',color,1.4)
    if (!state.flight && Math.abs(state.capture) > .01 && Math.abs(state.capture) < 1) {
      g.beginPath()
      g.arc(0,0,radius+2,-tau/4,tau*(Math.abs(state.capture)-.25))
      g.strokeStyle = Number(state.capture>0) === me.team ? ally : threat
      g.lineWidth = 1.5
      g.stroke()
    }
  }
  g.restore()
}

// The cockpit scope and map share visibility. Teammates transmit their
// position. Enemy contacts require a clear sight line at the pilot's height.
export function visibleContact(state,me,p,eye=center(me)) {
  if (!p || p.vacant || p.distant || p.id===me.id || p.hp<=0) return false
  if (p.team===me.team) return true
  const limit = isStealthSniping(p, state.time) ? SNIPER_STEALTH_TAG_RANGE : 120
  return range(me,p)<=limit && !blocked(eye,center(p),0,state.damageChunks, state.airspace)
}

function contacts(g,state,me,r,scale,yaw) {
  const eye = center(me)
  const s = Math.min(2.65, r*.056)
  const limit2 = (r-s)**2
  const nearby = []
  for (const p of state.players) {
    if (!p || p.vacant || p.distant || p.id===me.id || p.hp<=0) continue
    const x = (p.x-me.x)*scale, y = (p.z-me.z)*scale
    const d2 = x*x+y*y
    if (d2 > limit2) continue
    const locked = p.id === me.target
    nearby.push({p, x, y, friend: p.team === me.team, locked, rank: locked ? -1 : d2})
  }
  if (nearby.length > 48) {
    nearby.sort((a, b) => a.rank - b.rank)
    nearby.length = 48
  }
  let enemyChecks = 0
  for (const item of nearby) {
    const {p, x, y, friend, locked} = item
    if (!friend) {
      if (!locked && enemyChecks >= 24) continue
      enemyChecks++
    }
    if (!visibleContact(state,me,p,eye)) continue
    if (friend) circle(g,x,y,s*.83,ally,ink,1)
    else {
      g.save()
      g.translate(x,y)
      g.rotate(Math.PI/4+yaw)
      g.fillStyle = threat
      g.fillRect(-s,-s,s*2,s*2)
      g.strokeStyle = ink
      g.lineWidth = 1
      g.strokeRect(-s,-s,s*2,s*2)
      g.restore()
    }
    if (locked) circle(g,x,y,s+2.8,null,pearl,1.2)
  }
}

function bezel(g,r,yaw,lang) {
  circle(g,0,0,r,null,'#bce6fa9b')
  circle(g,0,0,r-5,null,'#cbeafa4d',.7)
  g.save()
  g.rotate(-yaw)
  for (let i=0; i<36; i++) {
    if (i!==0) {
      g.fillStyle = i%9===0 ? pearl : '#cae5f28f'
      g.fillRect(-.5,1-r,1,i%9===0 ? 4 : 1.8)
    }
    g.rotate(tau/36)
  }
  g.restore()
  const nx = -(r-5)*Math.sin(yaw), ny = -(r-5)*Math.cos(yaw)
  circle(g,nx,ny,6.5,ink)
  g.fillStyle = pearl
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = '700 10px system-ui,sans-serif'
  g.fillText(lang==='zh-HK' ? '北' : 'N',nx,ny)
}

export function radar() {
  let map
  function draw(ctx, state, me, x, y, r, yaw = me.yaw, lang = 'en', stop = null) {
    if (r<20) return
    const limits=state.airspace??matchLimits
    const halfW=Math.max(limits.x,-(limits.west??0))+360
    const halfH=Math.max(limits.south??limits.z,-(limits.north??0))+360
    if(!map||map.width<2*halfW||map.height<2*halfH) {
      dispose()
      map=chart(halfW,halfH)
    }
    const edge = Math.max(0,Math.abs(me.x)-DECK_X,Math.abs(me.z)-DECK_Z)
    // Keep contacts separated near the point. The objective stays in range
    // on the spawn lanes while high flight reveals both shores.
    const base = state.flight ? 198 : state.clash ? 85 : 42 + Math.min(38, Math.hypot(me.x,me.z)*.78)
    const zone=state.relay?relayAt(state.time).zone:null
    const reach = zone?Math.min(345,Math.max(66,Math.hypot(me.x-zone.x,me.z-zone.z)+23)):Math.min(345,base + Math.max(0,me.y-9)*1.35 + edge*.92)
    const scale = (r-5)/reach
    ctx.save()
    ctx.translate(x,y)
    ctx.lineJoin = 'round'
    ctx.setLineDash([])
    ctx.shadowColor = 'transparent'
    circle(ctx,0,0,r+1,'#041528dc','#07122172',2)
    ctx.save()
    circle(ctx,0,0,r-4)
    ctx.clip()
    ctx.save()
    ctx.rotate(-yaw)
    field(ctx,map,me,r,scale,state.damageChunks,limits)
    if (stop) radarCourse(ctx, stop, me, scale, r - 5)
    else if(!state.clash) objective(ctx, state, me, scale, r - 5)
    ctx.restore()
    circle(ctx,0,0,(r-5)/2,null,'#cfecff44',.7)
    ctx.beginPath()
    ctx.moveTo(0,0)
    ctx.arc(0,0,r-5,-tau/3,-tau/6)
    ctx.closePath()
    ctx.fillStyle = '#96e9ff20'
    ctx.fill()
    ctx.strokeStyle = '#aee4fa66'
    ctx.lineWidth = .7
    ctx.stroke()
    ctx.rotate(-yaw)
    contacts(ctx,state,me,r-4,scale,yaw)
    ctx.restore()
    bezel(ctx,r,yaw,lang)
    const arrow = Math.min(1,r/52)
    ctx.scale(arrow,arrow)
    ctx.beginPath()
    ctx.moveTo(0,-7)
    ctx.lineTo(5,5)
    ctx.lineTo(0,3)
    ctx.lineTo(-5,5)
    ctx.closePath()
    ctx.strokeStyle = ink
    ctx.lineWidth = 2.8
    ctx.stroke()
    ctx.fillStyle = pearl
    ctx.fill()
    ctx.restore()
  }
  function dispose() {
    if (map) map.width = map.height = 0
    map = null
  }
  return {draw,dispose}
}
