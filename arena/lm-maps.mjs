import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping,
} from 'three'
import { sites } from './skyline-sites.mjs'
import { landmarks } from './landmarks.mjs'

function randomStream(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function surfaceTexture(data, size, name) {
  const texture = new DataTexture(data, size, size)
  texture.name = name
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.generateMipmaps = true
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.anisotropy = 2
  texture.needsUpdate = true
  return texture
}

// Tileable aggregate, rain runoff and tangent-space normal channels.
// Keep the grain in a mipmapped map so it resolves to its mean in flight.
export function weatheringMap() {
  const n = 256
  const rng = randomStream(284304)
  const data = new Uint8ClampedArray(n*n*4)
  const samples = Uint8Array.from({length:n*n}, () => rng()*256)
  const at = (x,y) => samples[(x&255)+((y&255)<<8)]
  function noise(x,y) {
    const i = x|0, j = y|0, dx = x-i, dy = y-j
    const u = dx*dx*(3-2*dx), v = dy*dy*(3-2*dy)
    return (1-v)*((1-u)*at(i,j)+u*at(i+1,j))+v*((1-u)*at(i,j+1)+u*at(i+1,j+1))
  }
  for (let y=0; y<n; ++y) for (let x=0; x<n; ++x) {
    const i = (x+y*n)*4
    const grain = .60*at(x,y)+.17*noise(x/4,y/4)+.23*noise(x/16,y/16)
    const washes = .43*noise(x/2,y/32)+.34*noise(x/8,y/64)+.23*noise(x/32,y/32)
    data[i] = grain
    data[i+1] = washes
    data[i+2] = 128 + .44*(at(x-1,y)-at(x+1,y))
    data[i+3] = 128 + .44*(at(x,y-1)-at(x,y+1))
  }
  return surfaceTexture(new Uint8Array(data.buffer),n,'Stone grain and runoff')
}

// Each tenant has a far wall and a second transparent layer for the furniture.
// The room shader traces the viewing ray into both planes independently.
export function tenantMap() {
  const size = 512, n = 128
  const rng = randomStream(5984)
  const data = new Uint8ClampedArray(size*size*4)
  for (let tenant=0; tenant<16; ++tenant) {
    const x0 = (tenant%4)*n, y0 = (tenant>>2)*n
    const wall = 148+85*rng()
    const timber = 50+48*rng()
    const light = [255,241,198], frame = [18,20,25]
    let layer = 0
    function rect(x,y,w,h,rgb) {
      const ex = Math.min(n,Math.ceil(x+w)), ey = Math.min(n/2,Math.ceil(y+h))
      for (let j=Math.max(0,y|0); j<ey; ++j) for (let i=Math.max(0,x|0); i<ex; ++i) {
        const k = ((y0+layer+j)*size + x0+i)*4
        data[k]=rgb[0]
        data[k+1]=rgb[1]
        data[k+2]=rgb[2]
        data[k+3]=255
      }
    }
    for (let y=0; y<64; ++y) {
      const c = wall*(.42+.51*y/64)
      rect(0,y,n,1,[c,c,c*.93])
    }
    rect(0,0,n,4,frame)
    rect(0,57,n,2,[78,75,66])
    const door = rng()>.5 ? 5 : 96
    rect(door,0,27,48,frame)
    rect(door+2,0,23,46,[timber*1.4,timber*1.07,timber*.8])
    rect(door+4,23,8,21,[48,63,68])
    rect(door+18,17,4,1,light)
    if (tenant%3 === 0) {
      for (let i=0; i<4; ++i) {
        const x = 38+i*13
        rect(x,4,11,41,[48,46,45])
        rect(x+1,5,9,36,[105,118,132])
        for (let y=8; y<40; y+=9) rect(x+1,y,9,1,frame)
      }
    } else {
      rect(42,19,42,23,frame)
      rect(44,21,38,19,tenant%2 ? [69,106,128] : [217,207,194])
      for (let x=47; x<80; x+=5) rect(x,24,3,3+rng()*12,[53,80,99])
    }
    if (tenant%4 !== 1) {
      rect(0,2,n,1,frame)
      for (let x=0; x<n; x+=32) rect(x,0,1,64,[38,46,49])
    }
    layer = 64
    const top = 15+Math.floor(rng()*4)
    const edge = tenant%3===1 ? 27 : 0
    rect(edge,top,n-edge,2,[125,108,85])
    rect(edge,top-1,n-edge,1,frame)
    for (let x=6+edge; x<n; x+=31) {
      rect(x,0,2,top,frame)
      const seat = x+7*rng()
      rect(seat,9,14,5,[23,27,31])
      rect(seat+6,0,2,10,frame)
      rect(seat-1,1,16,1,frame)
      if (rng()<.2) continue
      rect(x+6,top,2,6,frame)
      rect(x,top+5,16,10,frame)
      if (rng()>.42) rect(x+1,top+6,14,8,[58,103,137])
      rect(seat+8,top-2,10,8,[32,34,30])
    }
    const pot = tenant%2 ? 101 : 10
    rect(pot,0,10,9,[85,61,46])
    rect(pot+4,8,2,24,[36,42,32])
    for (let leaf=0; leaf<38; ++leaf) {
      rect(pot-6+rng()*15,14+rng()*23,1+5*rng(),2+5*rng(),[30,40+50*rng(),36])
    }
  }
  return surfaceTexture(new Uint8Array(data.buffer),size,'Office walls and furniture')
}

// Rasterize three ranges of neighbouring buildings at each landmark. A roof
// close to the camera can occlude the foot of a more distant tower, while
// the upper storeys of both stay visible. Stored in azimuth order, one RGBA
// texel per direction = height, distance, horizontal facade position, seed.
export function neighbourMap() {
  const width = 1024, rows = landmarks.length*3
  const data = new Uint8Array(width*rows*4)
  const slopes = new Float32Array(width*rows)
  const factor = width/(Math.PI*2)
  function paint(x,z,h,radius) {
    const seed = (Math.floor(x*93)^Math.floor(z*389))&255
    for (let i=0; i<landmarks.length; ++i) {
      const site = landmarks[i]
      const dx = x-site.x, dz = z-site.z, d2 = dx*dx+dz*dz
      if (d2<36 || d2>480*480) continue
      const d = Math.sqrt(d2), score = h/(d+7)
      const row = i*3+(d<52 ? 0 : d<142 ? 1 : 2)
      const center = Math.atan2(dz,dx)*factor+width*.5
      const half = factor*radius/d
      for (let j=Math.ceil(center-half); j<center+half; ++j) {
        const pixel = row*width+(j&(width-1))
        if (score<=slopes[pixel]) continue
        slopes[pixel]=score
        data[4*pixel]=Math.min(255,Math.round(h*2))
        data[4*pixel+1]=Math.round(d*.5)
        data[4*pixel+2]=Math.round(127.5*(1+(j-center)/half))
        data[4*pixel+3]=seed
      }
    }
  }
  for (const {x,z,h,lot} of sites) {
    if (h<4) continue
    let span=0
    for (let i=5; i<lot.length; ++i) span=Math.max(span,Math.abs(lot[i]))
    paint(x,z,h,Math.min(12,span/10))
  }
  for (const {x,z,h,w,d} of landmarks) paint(x,z,h,(w+d)*.25)
  const texture = new DataTexture(data,width,rows)
  texture.name = 'Landmark reflections'
  texture.wrapS = RepeatWrapping
  texture.magFilter = texture.minFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}
