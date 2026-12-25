import {DataTexture, LinearFilter, Vector3} from 'three'
import {isLand} from './shore.mjs'
import {seaLevel} from './water-height.mjs'

// Near-field shallow-water height equation, centred on the player. The
// long-period wind swell remains independent so it can span the whole harbour.
const side = 128, cells = side * side, pitch = .25, span = side * pitch
const dt = 1/45, waveSpeed = 4.8
// Courant number .427 is below 1/sqrt(2) for the five-point Laplacian.
const courant2 = (waveSpeed * dt / pitch) ** 2
const strength = {shot:.028, land:.038, missile:.067, slash:.04, burst:.085, kill:.095, towerImpact:.14, mechSplash:.11, heavyBlast:.10}
const encode = x => Math.max(0,Math.min(255,128+x))

// Integer translations keep disturbances fixed in world space while the
// camera moves. Clear newly exposed strips before advancing the simulation.
function shift(a, dx, dz) {
  if (!dx && !dz) return
  if (Math.abs(dx)>=side || Math.abs(dz)>=side) {
    a.fill(0)
    return
  }
  const offset = dz*side + dx
  if (offset>=0) a.copyWithin(0,offset)
  else a.copyWithin(-offset,0,cells+offset)
  if (dz>0) a.fill(0,cells-dz*side)
  if (dz<0) a.fill(0,0,-dz*side)
  if (dx) for (let i=0; i<cells; i+=side) {
    if (dx>0) a.fill(0,i+side-dx,i+side)
    else a.fill(0,i,i-dx)
  }
  a.fill(0,0,side)
  a.fill(0,cells-side)
  for (let i=0; i<cells; i+=side) a[i]=a[i+side-1]=0
}

function project(a,x,z,amount) {
  const ix = Math.floor(x), iz = Math.floor(z)
  // A depressed centre and raised rim approximately cancel the displaced
  // volume. Avoid a permanent change of level under a hovering jet.
  for(let j=Math.max(iz-4,1); j<=Math.min(iz+5,side-2); j++) {
    for(let i=Math.max(ix-4,1); i<=Math.min(ix+5,side-2); i++) {
      const r2 = ((i-x)**2 + (j-z)**2)*.32
      a[j*side+i] += amount * (r2-1) * Math.exp(-r2)
    }
  }
}

function advance(h,previous,loss) {
  for(let z=1; z<side-1; z++) {
    for(let i=z*side+1; i<(z+1)*side-1; i++) {
      const displacement = h[i]
      const lap = h[i-1]+h[i+1]+h[i-side]+h[i+side]-4*displacement
      previous[i] = displacement + (displacement-previous[i])*loss[i] + courant2*lap
    }
  }
}

export function rippleField() {
  let h = new Float32Array(cells), previous = new Float32Array(cells)
  const loss = new Float32Array(cells)
  const pixels = new Uint8ClampedArray(cells*4)
  const texture = new DataTexture(new Uint8Array(pixels.buffer),side,side)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  const region = new Vector3()
  const queued = []
  let originX=0, originZ=0, moving=false, life=0, accumulator=0
  for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
    const d=Math.min(x,y,side-1-x,side-1-y)
    // Sponge boundary attenuates outgoing energy as it leaves the patch.
    loss[y*side+x]=.965-.65*Math.max(0,1-d/11)**2
  }
  function impacts(events) {
    for (const e of events) {
      if (queued.length>=24) break
      if (Object.hasOwn(strength,e.type) && Number.isFinite(e.x) && Number.isFinite(e.z) &&
          Math.abs(e.y-seaLevel)<(e.type==='kill'||e.type==='towerImpact'||e.type==='mechSplash'?3.6:.56)) queued.push(e)
    }
  }

  function waveImpulse(x, z, type = 'towerImpact') {
    if (queued.length < 24 && Number.isFinite(x) && Number.isFinite(z) && Object.hasOwn(strength, type)) {
      queued.push({ type, x, y: seaLevel, z })
    }
  }

  function clear() {
    if (moving) { h.fill(0); previous.fill(0) }
    life=accumulator=region.z=queued.length=0
    moving=false
  }

  function inject(p,t,offset) {
    if (!p || p.vacant || p.distant || !(p.hp>0) || p.y>=0 || p.y<seaLevel-.2) return
    const rx=p.x/pitch-originX, rz=p.z/pitch-originZ
    if (rx<-4 || rz<-4 || rx>side+4 || rz>side+4) return
    if (isLand(p.x,p.z)) return
    const x=(p.x-p.vx*offset)/pitch-originX
    const z=(p.z-p.vz*offset)/pitch-originZ
    if (!(x>2 && z>2 && x<side-3 && z<side-3)) return
    const speed=Math.hypot(p.vx,p.vz)
    const taps=Math.max(1,Math.min(5,Math.ceil(speed*dt/(2*pitch))))
    const power=(.004+.003*Math.sin(t*13+(p.id??0))+.014*Math.min(1,speed/40)) *
      Math.min(1, (1-p.y)/3.6)**2 / Math.sqrt(taps)
    for(let i=0;i<taps;i++) {
      const back = i*dt/(pitch*taps)
      project(h,x-p.vx*back,z-p.vz*back,power)
    }
    life=2.2
  }

  function upload() {
    for(let i=side+1; i<cells-side-1; i++) {
      const dx=(h[i+1]-h[i-1])/(pitch*2), dz=(h[i+side]-h[i-side])/(pitch*2)
      pixels[i*4]=encode(dx*492)
      pixels[i*4+1]=encode(dz*492)
      pixels[i*4+2]=Math.min(255,Math.abs(h[i])*3600)
      pixels[i*4+3]=encode(h[i]*1850)
    }
    texture.needsUpdate=true
    region.set((originX-.5)*pitch,(originZ-.5)*pitch,1/span)
  }

  function update(t,delta,state,me,camera,auxBusy=false,crowdHeavy=false) {
    if (!me || camera.position.y>21 || delta>.24) { clear(); return }
    accumulator+=Math.min(delta,.1)
    if (accumulator<dt) return
    if (auxBusy && accumulator<dt*2.2) return
    const x=Math.round(me.x/pitch)-side/2, z=Math.round(me.z/pitch)-side/2
    if (moving) {
      shift(h,x-originX,z-originZ)
      shift(previous,x-originX,z-originZ)
    }
    originX=x
    originZ=z
    for (const e of queued) {
      const u=e.x/pitch-originX, v=e.z/pitch-originZ
      if (u>=0 && u<side && v>=0 && v<side) {
        project(h,u,v,strength[e.type])
        life=2.2
      }
    }
    queued.length=0
    while (accumulator>=dt) {
      accumulator-=dt
      inject(me,t-accumulator,accumulator)
      if (state) for (const p of state.players) if (p.id!==me.id) inject(p,t-accumulator,accumulator)
      if (life<=0) {
        if (moving) clear()
        if (crowdHeavy && accumulator>dt) accumulator=0
        continue
      }
      advance(h,previous,loss)
      const swap=h
      h=previous
      previous=swap
      life-=dt
      moving=true
      if (crowdHeavy && accumulator>dt) accumulator=0
    }
    if (moving) upload()
  }

  return {texture,region,update,clear,impacts,waveImpulse,dispose(){ texture.dispose() }}
}
