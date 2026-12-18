import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three'

// Hull coordinates: +Z forward, Y=0 at the painted waterline. Build each
// class once so all four ferries can share even the railings and life rings.
const cream = 0xfff4d9, coal = 0x1b2228, iron = 0x344653, rubber = 0x11151b
const jade = 0x197451, brass = 0xc68d44, timber = 0x744329
const glass = 0x315366, lamp = 0xffc478
const sides = [-1, 1]
const up = new Vector3(0, 1, 0)

export function buildHull(type) {
  const vertices = [], colours = [], lighting = []
  const tint = new Color()
  function quad(a, b, c, d, colour, light = 0) {
    tint.setHex(colour)
    vertices.push(...a, ...b, ...d, ...b, ...c, ...d)
    for (let i = 0; i < 6; i++) {
      colours.push(tint.r, tint.g, tint.b)
      lighting.push(light)
    }
  }
  function sideWall(bottom, top, colour, light = 0) {
    for (let i = 0; i < top.length; i++) {
      const j = (i+1) % top.length
      quad(bottom[i], top[i], top[j], bottom[j], colour, light)
    }
  }
  function box(x, y, z, width, height, depth, colour, light = 0) {
    const frame = h => [[x-width/2,h,z-depth/2], [x+width/2,h,z-depth/2],
      [x+width/2,h,z+depth/2], [x-width/2,h,z+depth/2]]
    const top = frame(y+height/2), base = frame(y-height/2)
    sideWall(base, top, colour, light)
    quad(...base, colour, light)
    quad(...top.reverse(), colour, light)
  }
  function spar(a, b, width, colour) {
    const axis = new Vector3(...b).sub(new Vector3(...a)).normalize()
    const cross = Math.abs(axis.y) > .99 ? new Vector3(1,0,0) : new Vector3().crossVectors(axis, up).normalize()
    const normal = new Vector3().crossVectors(axis, cross)
    const frame = p => [cross, normal, cross.clone().negate(), normal.clone().negate()].map(v =>
      new Vector3(...p).addScaledVector(v, width * .65).toArray())
    sideWall(frame(a), frame(b), colour)
  }
  function rail(a,b,n,h,colour) {
    const [x,y,z]=a, [u,v,w]=b
    for(let i=0;i<=n;i++) {
      const k=i/n
      spar([x+(u-x)*k,y+(v-y)*k,z+(w-z)*k],[x+(u-x)*k,y+(v-y)*k+h,z+(w-z)*k],.018,colour)
    }
    spar([x,y+h,z],[u,v+h,w],.028,colour)
    spar([x,y+h*.48,z],[u,v+h*.48,w],.014,colour)
  }
  function ring(x, y, z, r, colour) {
    const point = (i, k) => [x, y+k*r*Math.cos(i*Math.PI/5), z+k*r*Math.sin(i*Math.PI/5)]
    for (let i = 0; i < 10; i++) quad(point(i,1), point(i,.58), point(i+1,.58), point(i+1,1), colour)
  }
  function plating(stations, layers, paint) {
    // Each station describes keel distance, half beam and rise towards each end.
    for (let i = 1; i < stations.length; i++) {
      const [z0,w0,r0=0] = stations[i-1], [z1,w1,r1=0] = stations[i]
      for (const s of sides) {
        const a = (h,w) => [s*w*w0,h+r0,z0], b = (h,w) => [s*w*w1,h+r1,z1]
        for (let j = 1; j < layers.length; j++) {
          quad(a(...layers[j-1]), b(...layers[j-1]), b(...layers[j]), a(...layers[j]), layers[j][2])
        }
      }
      const [h,w] = layers.at(-1)
      quad([-w*w0,h+r0,z0],[-w*w1,h+r1,z1],[w*w1,h+r1,z1],[w*w0,h+r0,z0],paint)
    }
    for (const [z,width,r=0] of [stations[0], stations.at(-1)]) {
      for (let j=1; j<layers.length; j++) {
        const [a,x] = layers[j-1], [b,u,c] = layers[j]
        quad([-x*width,a+r,z],[x*width,a+r,z],[u*width,b+r,z],[-u*width,b+r,z],c)
      }
    }
  }
  function signal(y,z,width) {
    box(0,y,z,.075,.075,.075,cream,4)
    for (const s of sides) box(s*width,y-.62,z,.075,.075,.075,s===1?0xff2820:0x12ff8e,4)
  }
  const tools = {box, spar, signal, plating, quad, ring, rail}
  const models = {ferry, junk, tug, barge}
  models[type](tools)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(vertices,3))
  g.setAttribute('color', new Float32BufferAttribute(colours,3))
  g.setAttribute('lamp', new Float32BufferAttribute(lighting,1))
  g.computeVertexNormals()
  return g
}

function ferry({box, plating, spar, signal, ring, rail}) {
  plating([[-3.6,.12,.1],[-3.33,.64,.06],[-2.8,.93],[-2.15,1],
    [2.15,1],[2.8,.93],[3.33,.64,.06],[3.6,.12,.1]],
    [[-.52,.62],[-.12,.91,0x7c3b26],[.13,.99,coal],[.25,1.03,jade],
      [.33,1.05,rubber],[.39,1.02,jade]], timber)
  box(0,.83,0,1.89,.095,6.54,jade)
  box(0,1.015,0,1.85,.28,6.45,cream)
  box(0,1.27,0,1.7,.3,6.24,glass,.58)
  box(0,1.44,0,1.86,.084,6.48,cream)
  box(0,.6,0,.84,.42,3.9,coal)
  box(0,1.49,0,.075,.03,5.91,0xb5c1b3)
  box(0,1.27,0,1.84,.371,1.01,cream)
  for (const s of sides) {
    box(.95*s,.50,0,.05,.25,5.2,jade)
    box(.76*s,.73,0,.05,.038,5.8,lamp,.78)
    box(.928*s,1.17,0,.032,.038,6.47,timber)
    box(.955*s,.92,0,.065,.036,6.49,0xb1b9a2)
    box(.929*s,1.2,0,.018,.384,.4,timber)
    box(.941*s,1.24,0,.02,.232,.31,glass,.28)
    rail([.97*s,.62,-2.52],[.97*s,.62,2.52],12,.12,brass)
    box(0,.64,2.92*s,1.09,.31,.095,jade)
    box(0,1.17,3.237*s,1.79,.038,.035,brass)
    for (const side of sides) {
      rail([.94*s,.38,2.61*side],[.56*s,.465,3.32*side],2,.198,jade)
      rail([.56*s,.465,3.32*side],[0,.49,3.54*side],1,.198,jade)
      spar([.52*s,.43,3.17*side],[.793*s,.79,3.16*side],.036,jade)
      box(.401*s,1.629,1.28*side,.065,.05,1.02,coal)
      for(let i=0;i<4;i++) box(.293*s,1.574,side*(.94+.218*i),.557,.032,.038,0xb4c0ba)
    }
    for(let i=-9;i<=9;i++) {
      const z = i*.326
      box(.865*s,1.27,z,.07,.31,.04,cream)
      if(i%2===0) box(s*.883,.62,z,.034,.45,.034,iron)
      if(Math.abs(i)>1) ring(s*.954,1.014,z,.112,i%7===0?0xc8461e:0xd79c5c)
    }
    for (const z of [-2.24,-1.88,1.88,2.24]) ring(s*1.02,.43,z,.14,rubber)
    for (const v of sides) box(v*.66,1.27,s*3.14,.34,.33,.13,cream)
    box(0,1.51,s*1.28,.73,.11,1,cream)
    box(0,1.99,s*2.37,.037,1.08,.037,cream)
    spar([0,2.4,s*2.37],[0,1.5,s*.78],.011,coal)
    spar([0,2.4,s*2.37],[0,1.49,s*3.23],.012,coal)
    signal(2.55,s*2.37,.024)
  }
  box(0,1.57,0,.49,.25,.47,cream)
  box(0,1.765,0,.5,.14,.49,coal)
}

function junk({plating, box, spar, quad, signal, rail}) {
  plating([[-2.7,.55,.45],[-2.28,.65,.27],[-1.7,.68,.13],[-1,.67,.065],
    [1,.62],[2.15,.45,.12],[2.8,.045,.38]], [[-.75,.52],[-.09,.84,0xa03723],
    [.03,.93,cream],[.29,1,0x643521],[.34,1.02,brass],[.47,1.04,timber]],0x9f6942)
  box(0,.83,-1.83,1.27,.4,1.46,0x331f16)
  box(0,1.06,-1.83,1.44,.098,1.51,timber)
  for(const side of sides) for(let i=0;i<6;i++) box(.64*side,.88,-2.43+i*.216,.019,.19,.137,lamp,.84)
  for (const s of sides) {
    const a=[s*.64,.506,-.94], b=[s*.6,.467,.97], c=[s*.443,.59,2.14]
    rail(a,b,6,.214,brass)
    rail(b,c,4,.214,brass)
    rail(c,[s*.05,.844,2.8],2,.157,brass)
    rail([s*.628,1.118,-2.5],[s*.627,1.118,-1.15],5,.21,timber)
    spar([s*.716,1.095,-2.59],[s*.716,1.095,-1.075],.044,brass)
    for(const z of [-1.17,-1.74,-2.48]) {
      box(s*.684,1.065,z,.074,.12,.073,0xe04d23,1.4)
      box(s*.681,1.139,z,.099,.025,.083,brass)
    }
    box(s*.414,.601,.29,.188,.12,.907,0x935329)
    spar([s*.615,.69,-1.09],[0,3.95,-.04],.008,timber)
    spar([s*.609,.67,.91],[0,3.32,1.57],.008,timber)
  }
  spar([0,.783,2.014],[0,1.12,3.08],.066,timber)
  // Scalloped crimson sails with curved panels constrained by timber battens.
  for(const [mast,h,w,base] of [[-1.94,2.71,.92,1.48],[-.04,4.25,1.9,1.35],[1.57,3.53,1.44,1.2]]) {
    spar([0,.48,mast],[0,h,mast],.048,timber)
    const p = (u,v) => {
      const drape = Math.sin(Math.PI*v)
      const along = w * (.34 - u + v * (.47*u-.21) + drape * (.14-.22*u))
      return [along*.21+w*.13*Math.sin(Math.PI*u),base+v*(h-base)*(.7+.24*u),mast+along]
    }
    for(let j=0;j<7;j++) {
      for(let i=0;i<5;i++) {
        const l=i/5,r=(i+1)/5,b=j/7,top=(j+1)/7
        const hem = top-.011
        quad(p(l,b),p(r,b),p(r,hem),p(l,hem),j%2?0xcc2c1f:0xc21b11,-1)
        quad(p(l,hem),p(r,hem),p(r,top),p(l,top),0x5c2617,-2)
      }
    }
    const peak = p(1,1)
    spar(peak,[0,h,mast],.018,brass)
  }
  spar([0,.73,2.73],[0,3.52,1.57],.015,brass)
  spar([0,4.23,-.04],[0,2.71,-1.94],.017,brass)
  signal(4.26,-.04,.02)
}

function tug({plating, box, ring, spar, signal, rail}) {
  plating([[-2.7,.6],[-2.35,.89],[-1.8,.94],[1.24,.94,.085],
    [2.14,.82,.23],[2.71,.19,.35]], [[-.65,.71],[-.03,.93,0x8c3826],
    [.27,1,coal],[.41,1.06,rubber],[.49,1.035,0xd95d22]], 0x486356)
  box(0,.89,.56,1.34,.72,2.45,0xe1902e)
  box(0,1.36,.8,1.05,.26,1.08,cream)
  box(0,1.68,.8,1.24,.38,1.19,glass,.82)
  box(0,1.91,.8,1.37,.11,1.32,cream)
  box(0,2.25,.5,.045,.69,.055,iron)
  box(0,2.46,.5,.62,.057,.06,cream)
  box(0,.67,-1.4,.89,.37,.57,iron)
  box(0,.859,-1.4,.62,.129,.49,timber)
  box(0,1.263,.56,1.51,.1,2.51,iron)
  box(0,1.528,.8,1.295,.042,1.251,0xedab50)
  for(const s of sides) {
    box(s*.46,1.53,-.37,.21,.62,.25,coal)
    box(s*.46,1.67,-.37,.22,.18,.26,0xdd4a20)
    rail([s*.85,.51,-2.24],[s*.85,.55,.38],7,.21,cream)
    rail([s*.713,1.279,-.54],[s*.713,1.279,1.694],6,.185,cream)
    for(let j=0;j<4;j++) {
      box(s*.621,1.717,.249+j*.356,.04,.307,.047,cream)
      box(j*.37-.555,1.717,.8+s*.589,.037,.337,.038,cream)
      box(s*.68,1.023,.11+j*.347,.027,.159,.212,glass,.78)
    }
    box(s*.691,.93,-.271,.051,.488,.289,cream)
    ring(s*.722,.92,-.271,.16,0xda4123)
    box(s*.26,.69,-2.12,.082,.347,.103,coal)
    box(s*.26,.873,-2.12,.16,.05,.128,iron)
    box(s*.27,.794,-1.4,.062,.21,.514,iron)
    for(let j=0;j<8;j++) ring(s, .31+j*.016, j*.5-1.86,.22,rubber)
  }
  signal(2.6,.5,.61)
}

function barge({plating, box, signal, spar}) {
  plating([[-8.5,1.57],[-7.8,1.95],[6.5,1.95],[7.9,1.28,.17],[8.5,.14,.25]],
    [[-.8,.87],[-.05,.97,0x9b321f],[.36,1,0x1f3946],[.44,1.015,0xde823b]],0x585f62)
  box(0,1.25,-6.98,2.38,1.62,1.78,cream)
  box(0,2.15,-6.98,3.22,.38,1.52,glass,.72)
  box(0,2.4,-6.98,3.54,.14,1.71,cream)
  box(0,2.86,-7.14,.065,.9,.065,coal)
  signal(3.29,-7.14,.047)
  for(let j=0;j<3;j++)box(0,.817+.42*j,-6.98,2.612,.058,1.95,iron)
  for(let j=0;j<9;j++)box(j*.381-1.524,2.15,-6.98,.032,.361,1.59,cream)
  for (const s of sides) {
    spar([s*1.85,.6,-7.21],[s*1.85,.6,6.57],.037,cream)
    for(let j=0;j<4;j++) box(s*1.615,2.15,-7.6+.422*j,.04,.377,.045,cream)
    for(let j=0;j<6;j++) box(s*1.2,.721+.42*(j%3),-7.43+.821*Math.floor(j/3),.04,.138,.36,glass,.81)
    for(let j=0;j<10;j++) box(s*1.85,.5,1.52*j-7.2,.028,.23,.028,cream)
  }
  const paint = [0xbd5c40,0x48798a,0xb86132,0xe8dcc3,0x305669,0x307765,0x87332a]
  for (let i=0;i<5;i++) for (let j=0;j<6;j++) {
    const tiers = 1+(i*5+j*3)%4
    for(let k=0;k<tiers;k++) {
      const x=(j-2.5)*.551,y=.711+k*.542,z=-4.76+i*2.52
      box(x,y,z,.526,.519,2.43,paint[(i*2+j*3+k*4)%paint.length],-3)

    }
  }
}
