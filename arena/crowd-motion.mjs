import {Color, Euler, Matrix4, MathUtils} from 'three'
import {bone, dye} from './crowd-tailor.mjs'

export const width = bone.count * 3 + dye.count
const {sin,cos,atan2,sqrt,PI} = Math
const {smoothstep, lerp} = MathUtils
const tau = 2 * PI

// Palette entries are linear colours. The bright red canopies are occasional
// accents amongst slate, olive, indigo and pearl umbrellas.
const palette = [
  [0x364353,0x8d593a,0xe7e5d7,0x214157,0xc0a890,0xa97f7e,0x236364,0x1f292d,0x7e2534,
    0xf7f6f2,0x748198,0xb3a269,0x4f6558,0x302d2e,0x2f3245],
  [0x262c37,0x435b73,0x67625b,0x302733,0x28282f,0x233247,0x887963],
  [0x322826,0x202326,0x853e31,0xc4b99d,0x3e4b5c],
  [0xd79768,0xe4ad85,0xc68961,0xe3ba9e,0xae755b,0x91614a,0xe7bb98],
  [0x211e22,0x2b1c15,0x45312a,0x101417,0x27211d,0x151b1b,0x635956],
  [0x15283d,0x212930,0x5a536e,0x17534e,0xc3bda2,0x304d59,0x454553,0x681930,0xe01c28,
    0xf89d24,0x7a8089,0x50858c,0x133660,0x252330,0x30373e,0x55403b],
  [0xb19980,0x514952,0xd2c5b4,0xadbabd,0x844d3b],
  [0xdab679,0x252d38,0xb7a88d,0x71353c,0x31343f,0x3e564b],
  [0x111417],[0xe7e4dc],[0x5c6c74],[0x6d9dba]
].map(colors => colors.map(c => new Color(c)))

export function wardrobe(id,style=0) {
  const colors = new Float32Array(dye.count * 4)
  for (const [i, swatches] of palette.entries()) {
    const k = Math.floor(Math.abs(Math.sin(id*61.1+i*8.47)) * 8241) % swatches.length
    swatches[k].toArray(colors,4*i)
  }
  const copy = (key,base) => colors.copyWithin(4*key,4*base,4*base+3)
  copy(dye.sleeve, style===2 ? dye.skin : dye.cloth)
  copy(dye.collar, style===1 ? dye.linen : dye.cloth)
  colors[3]=style
  return colors
}

// The foot travels back at ground speed through support. A cubic forward
// sweep during recovery preserves velocity across both contact events.
// Solve the knee forwards of the straight hip-ankle line, even on a slope
// of the ankle during toe lift.
export function stride(phase,length,hip,moving,out) {
  const u = phase - Math.floor(phase)
  const recovery = Math.max(0,(u-.55)/.45)
  const lift = sin(PI * recovery)
  const pitch = moving ? .4 * sin(tau * recovery) : 0
  const z = moving ? length * (.275 - u + smoothstep(recovery,0,1)) : .01
  const roll = sin(pitch)
  const ankle = .079 + .081 * lift * lift * moving + Math.max(.179 * roll,-.095 * roll)
  const drop = hip - ankle
  const d2 = drop * drop + z * z
  const flex = sqrt(Math.max(.001,.43*.43-d2*.25)/d2)
  out.z = z
  out.ankle = ankle
  out.knee = (hip + ankle) * .5 + flex * z
  out.bend = z * .5 + flex * drop
  out.pitch = pitch
  return out
}

export function animator(data) {
  const rot = new Euler(), m = new Matrix4(), foot = {}
  let start, scale, yaw, place
  // One pose row holds the three columns of each basis; W carries translation.
  // World positions are supplied once per joint, not once per vertex.
  function part(id,x,y,z,pitch=0,turn=0,roll=0,w=1,h=1,d=1) {
    let k = start + 12 * id
    if (!w) {
      data.fill(0,k,k+12)
      return
    }
    m.makeRotationFromEuler(rot.set(pitch,yaw+turn,roll,'YXZ'))
    const a = m.elements
    const xw = w*scale, yw = h*scale, zw = d*scale
    data[k++] = a[0]*xw; data[k++] = a[1]*xw; data[k++] = a[2]*xw
    data[k++] = place.x + scale*(x*place.fz+z*place.fx)
    data[k++] = a[4]*yw; data[k++] = a[5]*yw; data[k++] = a[6]*yw
    data[k++] = place.y + scale*y
    data[k++] = a[8]*zw; data[k++] = a[9]*zw; data[k++] = a[10]*zw
    data[k] = place.z + scale*(z*place.fz-x*place.fx)
  }
  function segment(id,x,y,z,ey,ez,length,width,ex=x) {
    const down = y-ey, back = z-ez
    const proj = Math.hypot(down,back)
    part(id,x,y,z,atan2(back,down),0,atan2(ex-x,proj),width,Math.hypot(proj,ex-x)/length,width)
  }
  return function dress(row,p,at,t,weather,shelter) {
    start = row * width * 4
    place = at
    scale = .2 * p.scale
    yaw = atan2(place.fx,place.fz)
    const f = place.phase, k = p.seed, w = p.breadth
    const moving = !p.still
    const sway = moving ? sin(tau*(f-.036)) : sin(.77*t+k)*.42
    const drift = .023 * sway
    const hip = moving ? .908 - .017*cos(2*tau*(f-.022)) : .933
    const threshold = p.rain * .83
    const raise = shelter ? 0 : smoothstep(weather.rain, threshold, threshold+.066)
    const open = shelter ? 0 : smoothstep(weather.rain, threshold+.061, threshold+.164)
    const photo = p.photo ? smoothstep(sin(t*.51+k),-.32,.35)*(1-raise) : 0
    const head = hip + .703 + .006 * sin(2.27*t+k)
    const lean = (moving ? .075 : .022) + .071*weather.rain
    const torso = .146 * sway
    const shoulder = hip + .455
    const glance = -p.pair * .39 * smoothstep(sin(t*.69+p.step),-.31,.41)
    const nod = (.082 + .053*sin(t*.77+k)) * (1-photo)
    const turn = (.15*sin(t*1.06+k) + glance) * (1-photo)
    const z = .52 * lean
    const adult = .981+.074*p.focus
    const lower = .85+.11*w
    part(bone.coat,drift,hip,0,lean,torso,.014*sway,w,1,.48+.55*w)
    part(bone.hood,drift,hip,0,lean,torso,.014*sway,p.style===3 ? w : 0)
    part(bone.hem,drift,hip,0,.013,torso*.29,.02*sway,p.jacket ? w : 0,.82+.22*p.focus,.97)
    part(bone.head,drift,head,z,nod,turn,-.024*sway,adult)
    part(bone.glasses,drift,head,z,nod,turn,-.024*sway,p.focus<.24 ? adult : 0)
    part(bone.hair,drift,head,z,nod-.135,turn,-.026*sway,p.hair ? adult : 0,.79+.46*p.focus)
    part(bone.cap,drift,head,z,nod,turn,-.026*sway,p.cap ? adult*1.07 : 0,1.13,1.08)
    part(bone.pack,drift,hip,0,lean,torso,.021*sway,p.accessory==='pack' ? w:0)
    // Carry two thigh slopes in the unused palette alpha channels so
    // loose fabric follows the knees independently on the GPU.
    const colors = start + bone.count * 12
    data.set(p.colors, colors)
    for(let i=0;i<2;i++){
      const side = i ? 1 : -1
      const limb = bone.leg + i * 3
      const x = side*.088*w+drift*.27
      stride(f+i*.5,p.stride,hip,moving,foot)
      data[colors+(dye.trousers+i)*4+3] = foot.bend / (hip - foot.knee)
      segment(limb,x,hip,0,foot.knee,foot.bend,.447,lower)
      segment(limb+1,x,foot.knee,foot.bend,foot.ankle,foot.z,.45,lower)
      part(limb+2,x,foot.ankle,foot.z,foot.pitch,side*.079)

      const arm = bone.arm + i*3
      const hand = i ? raise : 0
      const ax = side * (.152*w+.009) + drift
      const ex = side * (.156*w+.047) + drift*.75
      const wx = side * lerp(.156*w+.072,.067,photo) + drift*.62
      const az = z - side*.191 * sin(torso)
      const carry = p.accessory==='tote' && !i
      const swing = moving ? (carry ? -.32 : -.67) * foot.z : .021 * sin(t*1.2 + k)
      const wrist = lerp(lerp(shoulder-.524 + swing*swing*1.21,1.34,hand),head-.165,photo)
      const reach = lerp(lerp(.066+swing,.18,hand),.345,photo)
      const down=shoulder-wrist, forward=reach-az
      const len2=down*down+forward*forward
      const elbow=sqrt(Math.max(.001,.277*.277-len2*.25)/Math.max(.001,len2))
      const ey=(shoulder+wrist)*.5-elbow*forward, ez=(az+reach)*.5-elbow*down
      segment(arm,ax,shoulder,az,ey,ez,.32,w,ex)
      segment(arm+1,ex,ey,ez,wrist,reach,.257,wrist>shoulder?.93:w,wx)
      part(arm+2,wx,wrist,reach,lerp(.2*swing,-1.44,Math.max(photo,hand)))
      if (i) {
        const tilt = p.pair ? -.183 : .118
        const cross = (weather.windX*at.fz - weather.windZ*at.fx)*.009
        const forward = (weather.windX*at.fx+weather.windZ*at.fz)*.009
        const span = open * (p.pair ? 1.24 : .91 + p.focus*.19)
        part(bone.canopy,wx,wrist,reach+.05,-.13-forward,0,tilt+cross+.029*sway,span,1,span)
        part(bone.phone,wx-.066,wrist+.041,reach+.055,-.16,0,0,photo,photo,photo)
      } else {
        part(bone.tote,wx-.021,wrist-.057,reach,.51*swing,.15,0,carry ? 1-photo:0,1-photo,1-photo)
      }
    }
    return open
  }
}
