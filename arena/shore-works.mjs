/*! Site boundaries derived from © OpenStreetMap contributors | ODbL 1.0.
 * https://www.openstreetmap.org/copyright
 */
// Central Yards is a construction site between Man Yiu Street and the
// wheel. Use open formwork and two low podium decks across the street.
function podium(parcel, w, d, facing) {
  const { part, screen, tile } = parcel
  const steel = 0x525f64, edge = 0xc0bcb1, mesh = 0x487867
  const bays = Math.ceil(w / 2.54), dx = (w - .5) / bays
  tile(-.43,.62,w + 1.1,d + 1.3,-.978,0x585951)
  part(0,-.9,0,w,.16,d,0xaca697)
  part(0,-.13,0,w,.14,d,edge)
  part(0,-.014,0,w - .76,.14,d - .76,0x999693)
  // Open structural bays with safety netting and bright perimeter strips.
  for (const sign of [-1,1]) {
    const v = sign * (d / 2 - .19)
    part(0,-.52,v,w - .32,.59,.11,steel)
    part(0,.138,v,w,.29,.067,mesh)
    part(0,.293,v,w,.032,.068,0xe0bb77)
    for (let i=0;i<=bays;i++) {
      const u = (i - bays / 2) * dx
      part(u,-.36,v + sign * .137,.138,1.18,.15,edge)
      if (i < bays && i%2 === 0) {
        part(u + dx * .5,-.27,v + sign * .068,dx - .25,.047,.035,0xffdb94,true)
      }
    }
    const side = sign * (.5 * w - .15)
    part(side,-.43,0,.17,.88,d - .35,mesh)
    part(side,.065,0,.07,.29,d - .27,steel)
  }
  for (let i=-1;i<=1;i++) {
    const v = i * d * .226
    tile(0,v,w-.94,.138,.063,0x687475)
    for (let k=-1;k<=1;k++) {
      part(k*w*.295,.21,v,.3,.33,.3,0xb0a99e)
      part(k*w*.295,.44,v,.123,.24,.14,0x793e23)
    }
  }
  const core = -facing * w * .245
  part(core,.57,0,w * .21,1.02,d * .34,0x65736e)
  part(core,1.08,0,w * .215,.11,d * .347,edge)
  for (let k=-1;k<=1;k++) screen(core + .047 * k,d*.175,w*.199,.48+k*.23,.55+k*.23,0x384144)
  for (let i=-2;i<=2;i++) {
    part(facing*w*.25,.149 + Math.abs(i)*.036,i*.295,w*.24,.198,.244,i%2 ? 0x995e42 : 0xbf8652)
  }
  workingDeck(parcel, w, d)
  // The perimeter hoarding steps down toward the pavement.
  for (let i=0;i<bays;i++) {
    const u = (i + .5 - bays / 2) * dx
    screen(u,-d/2-.55,dx,-.983,-.375,i%3===0 ? 0x298d98 : 0xd5cebd)
    screen(u,-d/2-.56,dx,-.49,-.41,0x5e9796)
  }
}

function workingDeck({ part, tile, screen }, w, d) {
  // Stack boards, ventilation housings and steel beams on the working deck.
  const color = 0x6a777a
  for (let i=0;i<4;i++) {
    tile(0,(i-1.5)*d*.222,w-.95,.033,.066,0xdad3c3)
    tile((i-1.5)*w*.218,0,.04,d-.8,.065,color)
  }
  if (w < 15) {
    part(-1.97,.145,-2.62,3.7,.173,1.19,0x488e8f)
    for (const end of [-1,1]) part(1.54*end,.227,2.55,1.53,.335,.82,0x657075)
    return
  }
  for (let i=-3;i<=3;i++) {
    part(-4+i*.69,.186,4.689,.586,.271,1.031,i%2 ? 0x9a7453 : 0xc69865)
    part(3.52+i*.467,.131,-4.613,.37,.135,1.5,i%2 ? color : 0x875743)
  }
  for (const sign of [-1,1]) {
    screen(sign * 4.451,5.839,7.58,.055,.322,0x477e6e)
    part(-4.529+sign*1.64,.688,-3.04,.265,1.246,.267,0xc9b08b)
  }
  part(-4.529,1.247,-3.04,4.69,.16,.186,0xdeb35b)
  part(-3.4,1.117,-3.04,.367,.164,.36,0x823729)
  part(-3.4,.712,-3.04,.031,.689,.033,0x313941)
}

function yard({ site, landscape, bed, area, along }) {
  area([-130.9,131,-128.4,131,-114.2,139.85,-116.5,146,-119.9,154.8,-129.4,151,
    -139.3,144.5],0xaa9c8a)
  area([-126.6,122.1,-121.4,112.1,-114.3,114,-107.1,132.2,-108.7,132.4],0xb7afa0)
  landscape([-121.3,111,-116,112.4,-113,114.8,-112.2,117.3,-117.2,115.1,-122,114.7])
  landscape([-112.4,141,-110.4,142.6,-114.2,157.5,-118.6,155.5])
  landscape([-130.2,131.5,-137.4,144,-139.2,144.1,-132,130.4])
  landscape([-145,151,-135.2,155.7,-127.3,160.2,-133.2,159.8,-143.8,154.7])
  landscape([-113.3,117.5,-111.3,118.9,-106.1,133.4,-109,132.8])
  podium(site(-125.1,143,-.47),18,13,1)
  podium(site(-116.5,122.4,-.5),10,8,-1)
  for (const [x,z,a,b] of [[-111.3,142.7,-115.3,157],[-132,131,-139,143.6],
    [-122,112.8,-113.5,115.5],[-110.9,121,-107.4,133.1],[-144.1,152.4,-116.6,166.9]]) {
    const edge = along(x,z,a,b)
    edge.shrubs(0,0,edge.length,1.59)
    bed(x,z,a,b,3.65,2.45)
  }
}

// The short course in the Lung King Street recreation parcel is drawn in
// the paving batch. Striped curbs and a pit building identify it from above.
function circuit({ site, stone, area, bed }) {
  area([52.4,211,66.7,209.4,68.6,211.4,68.7,217,65.6,221.9,52.1,223.3],0x6d7f54,-.984,true)
  const course = site(60.5,216.5,.113)
  const path = [[-6,-3],[-5,-4],[3.9,-4.1],[5.7,-3.5],[6.67,-1],[6,2.4],[4,3.5],
    [1,3.6],[-1.3,2.8],[-1.6,1.6],[-.93,.38],[3.2,.07],[3.2,-.9],[-.6,-1.14],[-3,.18],
    [-3.2,2.5],[-4,3.5],[-5.7,3.2],[-6.62,1.44],[-6.6,-1.26]]
  function edge(i, shift) {
    const n = path.length
    const [a,b] = path[(i+n-1)%n], [x,z] = path[i%n], [c,d] = path[(i+1)%n]
    const scale = shift / Math.hypot(d-b,c-a)
    return course.at(x + (d-b) * scale,-.963,z - (c-a) * scale)
  }
  for (let i=0;i<path.length;i++) {
    for (const [a,b,color] of [[-.5,.5,0x525557],[.5,.64,i%2 ? 0xf2eadc : 0xd14633],
      [-.64,-.5,i%2 ? 0xd14633 : 0xf2eadc]]) {
      stone.strip(edge(i,a),edge(i,b),edge(i+1,b),edge(i+1,a),.17,.3,color)
    }
  }
  course.part(-1.1,-.66,-2.72,6.58,.65,.76,0x70452d)
  course.part(-1.1,-.29,-2.72,6.77,.09,.97,0xf6ece0)
  course.part(-1.1,-.41,-3.12,6.53,.096,.067,0xffba71,true)
  bed(53.3,222.61,62.5,222.1,2.1,1.7)
}

function compound({ site, area, landscape, bed, along }) {
  // The construction depot and the adjoining vacant lot stay low so
  // they remain passable to pilots and leave the waterfront sightline open.
  area([44.6,203.3,48.6,199.7,79.65,201.2,79.4,205.5,67.6,206.2,61,209.1,
    52,210,50.7,222.14,40.2,222.1],0x9f9782)
  landscape([12.7,201.3,14.7,198.7,30.9,198.5,33.6,201.1,29,221.6,10.3,214.7])
  landscape([73.3,220.5,74,209.4,79,209.1,84.7,210.8,83.8,217.5])
  landscape([91.4,188.8,102.6,178.5,109.4,183.5,103,189.8,95,189.8])
  const clearing = site(21.4,209.3,-.235)
  clearing.tile(0,0,16.9,14.9,-.982,0xbca888)
  for (let i=-1;i<=1;i++) {
    clearing.tile(0,i*5,16.59,.45,-.972,0xdac6a0)
    clearing.tile(i*5,0,.39,14.6,-.975,0xc9b696)
  }
  // A temporary nursery on the western portion of Site 5.
  for (let i=-2;i<=2;i++) {
    clearing.tile(-3.34,i*2.63,8.41,1.91,-.976,0x606545)
    clearing.shrubs(-3.34,i*2.63,7.6,1.29)
  }
  for (const [x,z,w,d,a] of [[26,207,3.2,9.1,-.235],[46.6,213,3.45,14.3,-.14],
    [55.4,202.5,14.5,3.55,-.04],[71.4,203.4,11,2.5,-.04],[79.3,214.5,4.2,5.7,.09]]) {
    const shed = site(x,z,a)
    shed.tile(-.44,.55,w+.64,d+.81,-.972,0x5f625b)
    shed.part(0,-.52,0,w,.92,d,0x53818c)
    shed.part(0,-.03,0,w+.15,.13,d+.14,0xd8d6c9)
    const n = Math.round(w/1.85)
    for (let i=0;i<n;i++) {
      const u = w * ((i+.5)/n-.5)
      shed.screen(u,-d/2-.01,w/n-.11,-.53,-.24,0x1c4556)
      shed.tile(u,0,.042,d,.044,0x80868a)
    }
    shed.part(0,-.136,-d/2-.03,w-.25,.063,.087,0xffdf98,true)
    shed.part(.14*w,.119,.25*d,.29*w,.155,.18*d,0x788885)
  }
  for (const [x,z,a,b] of [[13.4,200.5,30,199.6],[12.8,201,10.3,214.28],[10.9,215,28.1,221.2],
    [32.6,203.6,28.9,221.6],[45.2,205.6,40.2,221.2],[48.2,199.7,80.41,200.8],
    [74,220.1,82,219.5],[96.92,188.7,105,181.7]]) {
    const fence = along(x,z,a,b)
    fence.screen(0,0,fence.length,-.99,-.49,0x607c74)
    fence.screen(0,0,fence.length,-.49,-.42,0xcfc7a4)
    bed(x,z,a,b,2.99,2.25)
  }
}

export function reclamation(parcels) {
  yard(parcels)
  compound(parcels)
  circuit(parcels)
}
