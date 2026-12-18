import { boarding } from './shore-boarding.mjs'
import { fabrication, iron, steel, enamel, porcelain, lamp, shutter, window, grille, teak } from './shore-builder.mjs'

const chalk=0xe0dbce, jade=0x2d5957, verdigris=0x75968b, cast=0x293737
const pi=Math.PI

// White ceramic collars gather the cast columns at each deck. At a
// berth the two upper galleries run behind the open loading gates.
function galleries(b, {at,w,d,heritage,levels,eaves,bay}) {
  for (const side of [-1,1]) {
    const x=side*(w*.5-.114)
    const outside=(y,z) => at(x+side*.042,y,z)
    const lintel=(y,r,c,offset=0) => b.beam(at(x+side*offset,y,-d*.5),at(x+side*offset,y,d*.5),r,r,c,steel)
    lintel(eaves-.107,.054,0x568073,.17)
    lintel(eaves-.082,.035,0x283733,.204)
    for (let level=0;level<levels;level++){
      const y=-.92+level*bay
      const panel=(a,c)=>b.quad(outside(y,a),outside(y,c),outside(y+.18,c),outside(y+.18,a),jade,grille,.58)
      if(heritage&&level===0){
        const opening=(d-.48)*.15
        panel(.2-d*.5,opening-.397)
        panel(opening+.397,d*.5-.2)
      } else panel(.2-d*.5,d*.5-.2)
      lintel(y+.007,.045,jade,.036)
      lintel(y-.108,.019,0x515953,.083)
      // Black edges on the underside of each slab shade the landings.
      b.quad(at(x,y+bay-.122,-d*.49),at(x,y+bay-.122,d*.49),
        at(.38*x,y+bay-.122,d*.49),at(.38*x,y+bay-.122,-d*.49),0x444845,steel,.77)
      for (let j=0;j<10;j++) {
        const z=(d-.48)*(j-4.5)/10
        const hood=y+bay-.134
        b.beam(at(.716*x,hood,z-.377),at(.716*x,hood,z+.377),.028,.026,
          j%7===0 ? 0x857258 : 0xffc890,j%7===0 ? steel : lamp,false)
        if (j%2) {
          b.beam(at(.49*x,y+.051,z),at(x-side*.08,y+.051,z),.032,.112,0x365049,steel)
        }
      }
    }
    for (let j=-5;j<=5;j++) {
      const z=(d-.48)*j/10
      const pillar=y=>at(x,y,z)
      if (heritage) {
        b.tube(pillar(-.929),pillar(eaves-.062),.082,chalk,porcelain,8,.081,.61)
        for (let level=0;level<levels;level++) {
          const y=-.918+level*bay
          b.tube(pillar(y),pillar(y+.178),.124,verdigris,enamel,8,.106,.58)
          b.tube(pillar(y+.177),pillar(y+.207),.12,chalk,porcelain,8,.074)
          b.tube(pillar(y+bay-.175),pillar(y+bay-.091),.081,chalk,porcelain,8,.124,.65)
        }
      }
      b.beam(at(x,-1.26,z-.037),at(.604*x,-2.31,z-.037),.08,.097,cast,iron)
      if (j%3===0) {
        const rx=x-side*.236
        b.tube(at(rx,-.917,z),at(rx,eaves-.12,z),.025,0x9aada8,steel,6)
        b.tube(at(rx,-.917,z),at(x,-1.29,z),.029,0x667977,steel,6)
      }
    }
  }
}

// Vertical black greenheart fenders are wettest at the waterline.
// Tie rods, sloping braces and worn yellow bands sit proud of the tidal wall.
function berthing(b, {at,w,d,heritage}) {
  const deep = 0x252c2c
  const front = -d*.5-.115
  const face = (u,y) => at(u,y,front)
  const rail = (y,z,r) => b.beam(at(-.507*w,y,z),at(.507*w,y,z),r,r,deep,iron)
  for (const y of [-1.12,-1.52,-2.51]) rail(y,front+.013,.106)
  for (let j=-9;j<=9;j++) {
    const x=j*w*.052
    const height=-1.004+Math.cos(j*3.8)*.037
    b.beam(face(x,-3.27),face(x,height),.117,.134, j%3===1?0x283337:0x303536,teak)
    if (j%4===0) {
      b.beam(face(x,-1.341),face(x,-1.24),.125,.145,0xb78643,enamel)
      b.beam(face(x,-1.206),face(x,-1.174),.125,.145,0xbd955e,enamel)
    }
  }
  for (const sign of [-1,1]) {
    const x=sign*(w*.5+.035)
    for (const y of [-1.121,-1.88,-2.771]) {
      b.beam(at(x,y,front),at(x,y,d*.5),.088,.066,deep,iron)
    }
    for (let i=0;i<50;i++) {
      const z=(d-.48)*(i/50-.5)
      if (i%5===0) continue
      const top = -.99+Math.sin(i*1.92)*.033
      b.beam(at(x,-3.191,z),at(x,top,z),.113,.1, i%3===2?0x312e29:deep,teak)
    }
    for (const k of [-1,1]) {
      const u=sign*(w*.5+.112), z=k*d*.372
      for (const a of [-.091,.091]) {
        b.tube(at(u,-2.81,z+a),at(u,-.881,z+a),.021,0xa99476,iron,6)
      }
      for (let i=0;i<=15;i++) {
        const y=-1.018-i*.112
        b.tube(at(u,y,z-.09),at(u,y,z+.09),.015,i<3?0xc49642:0x897567,iron,5)
      }
    }
    const v=front+.3
    for (const end of [-1,1]) {
      const u=sign*(w*.5-.424),z=-v*end
      b.tube(at(u,-.93,z),at(u,-.832,z),.055,0x131f22,iron,8)
      b.tube(at(u,-.84,z-.108),at(u,-.84,z+.108),.047,0x292929,iron,8)
    }
  }
  if (heritage) rail(-.99,front,.048)
}

function fanlight(b, at, y, width) {
  const radius = width*.46
  b.quad(at(-radius,y),at(radius,y),at(radius,y+.1),at(-radius,y+.1),0x173a45,window)
  for (let j=0;j<15;j++) {
    const a=pi*j/15, z=pi*(j+1)/15
    const arc=t=>at(Math.cos(t)*radius,y+.1+Math.sin(t)*radius*.86)
    b.quad(at(radius*Math.cos(a),y),arc(a),arc(z),at(radius*Math.cos(z),y),0x23474d,window)
    b.tube(arc(a),arc(z),.018,0x475e57,steel,6)
  }
  b.beam(at(-radius,y+.086),at(radius,y+.086),.026,.025,jade,enamel)
  for (const k of [-.5,0,.5]) {
    b.beam(at(radius*k,y),at(radius*k,y+.085+radius*Math.sqrt(1-k*k)*.86),.014,.014,jade,steel)
  }
}

function clockBays(b,{at,w,d,h,eaves,bay}) {
  for (const sign of [-1,1]) {
    // The shallow projecting gable breaks the long face of each gallery.
    const edge=sign*(w*.5+.157)
    const bayAt=(z,y,s=.012) => at(edge+sign*s,y,z)
    const bottom=eaves-bay*.85
    b.quad(bayAt(-.787,bottom),bayAt(.787,bottom),bayAt(.787,eaves),bayAt(-.787,eaves),chalk,porcelain,.61)
    b.quad(bayAt(-.793,eaves-.014),bayAt(.793,eaves-.014),bayAt(.025,eaves+.532),bayAt(-.025,eaves+.532),chalk,porcelain)
    for (const k of [-1,1]) {
      b.beam(bayAt(k*.807,bottom,.03),bayAt(k*.807,eaves,.03),.057,.059,verdigris,enamel)
      b.beam(bayAt(k*.86,eaves-.026,.02),bayAt(0,eaves+.56,.02),.06,.064,jade,enamel)
      b.beam(bayAt(k*.86,eaves+.06),bayAt(0,eaves+.635),.123,.081,chalk,porcelain)
    }
    fanlight(b,(z,y)=>bayAt(z,y,.026),eaves-.214,.98)
    b.quad(bayAt(-.462,bottom+.057,.031),bayAt(.462,bottom+.057,.031),
      bayAt(.462,eaves-.258,.031),bayAt(-.462,eaves-.258,.031),0x517369,enamel)
    // Timber shades along the monitor ventilator.
    const u=sign*(w*.165+.004)
    b.quad(at(u,h-.168,-d*.45),at(u,h-.168,d*.45),at(u,h-.008,d*.45),at(u,h-.008,-d*.45),0x536a6c,shutter)
    for(let i=-9;i<=9;i++){
      const z=i*d/20
      b.beam(at(u,h-.151,z),at(u,h-.002,z),.05,.063,chalk,porcelain,false)
    }
    const fascia=(x,y) => at(x,y,sign*(d*.5+.075))
    fanlight(b,fascia,eaves+.055,.739)
    for(const i of [-1,1]) {
      b.beam(fascia(i*.196*w,eaves+.035),fascia(i*.196*w,eaves-.1),.055,.05,0x776958,iron)
      b.beam(fascia(i*(w*.5+.12),eaves),fascia(0,h+.078),.069,.053,jade,enamel)
    }
  }
}

function fronts(b,{at,w,d,eaves,levels,bay}) {
  for (const sign of [-1,1]) {
    const end=sign*(d*.5-.1)
    const point=(x,y,shift=0)=>at(x,y,end+shift*sign)
    for(let j=0;j<levels;j++){
      const y=-.91+j*bay
      b.quad(point(-w*.48,y),point(w*.48,y),point(w*.48,y+.18),point(-w*.48,y+.18),jade,grille)
      b.beam(point(-w*.49,y+.195),point(w*.49,y+.195),.022,.025,jade,enamel)
      b.beam(point(-w*.5,y-.119,.088),point(w*.5,y-.119,.088),.051,.053,0x415048,steel)
      for(let i=-3;i<=3;i++) {
        const x=i*w*.142
        b.tube(point(x,y),point(x,y+bay-.068),.042,chalk,porcelain,8,.039,.62)
        b.tube(point(x,y),point(x,y+.112),.063,verdigris,porcelain,8,.055)
      }
    }
    for(const k of [-1,1]){
      const x=k*w*.315
      b.quad(point(x-.292,eaves-.7*bay,.017),point(x+.292,eaves-.7*bay,.017),
        point(x+.292,eaves-.29*bay,.017),point(x-.292,eaves-.29*bay,.017),0x557478,shutter)
      const y=eaves-.181
      b.beam(point(x,y,.069),point(x,y,.235),.027,.024,0x334647,steel)
      b.beam(point(x-.086,y-.026,.235),point(x+.086,y-.026,.235),.029,.034,0xffc381,lamp)
    }
  }
}

export function shipwright(fittings,site) {
  const b=fabrication()
  galleries(b,site)
  berthing(b,site)
  fronts(b,site)
  if(site.heritage) {
    clockBays(b,site)
    boarding(b,site)
  }
  fittings.mount('Central Pier '+site.gate+' • boarding galleries', b, site.heritage ? 65 : 47, true, site.gate)
}
