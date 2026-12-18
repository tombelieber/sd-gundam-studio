/*! Geometry derived from © OpenStreetMap contributors, ODbL 1.0.
 * https://www.openstreetmap.org/copyright • Geofabrik HK, 2026-12-16
 * Wan Chai Sports Ground perimeter and athletics infield, ways 27058787
 * and 1151600590–606. Curves fitted to the inner and outer running lanes.
 */
export function sportsGround({origin,vec,face,sign,bulbs}) {
  const chalk=0xf2e9da, clay=0xaf5341, length=8.54
  const green=0x56804a, fence=0x366864
  origin(237.82,-.931,215.51,.34,.9404)
  function surface(a,b,x,z,tint,y=0) {
    face(vec(a,y,x),vec(b,y,x),vec(b,y,z),vec(a,y,z),tint)
  }
  function racePoint(s,r,y=0) {
    const side=s<24 ? 1:-1
    const angle=(s%24)/23*Math.PI
    return vec((length+Math.sin(angle)*r)*side,y,Math.cos(angle)*r*side)
  }
  function band(start,end,y,color) {
    for (let s=0;s<48;s++) {
      const t=(s+1)%48
      face(racePoint(s,start,y),racePoint(t,start,y),racePoint(t,end,y),racePoint(s,end,y),color)
    }
  }
  // Alternating cuts across the grass, then the eight curved lanes.
  band(.001,7.27,-.019,green)
  surface(-length,length,-7.27,7.27,green,-.019)
  for (let n=-7;n<7;n+=2) surface(-length,length,n,n+1,0x60854a,-.012)
  for (let i=0;i<8;i++) {
    const r=7.26+i*.248
    band(r,r+.248,0,i%2 ? 0xa84838:clay)
    band(r,r+.018,.007,chalk)
    surface(-9.13+i*.08,-9.09+i*.08,-r-.23,-r,chalk,.009)
  }
  band(9.236,9.28,.007,chalk)
  band(9.29,9.41,-.009,0x69726a)
  surface(5.2,6.34,7.26,9.25,clay,.012)
  for (let i=0;i<9;i++) surface(5.2,6.34,7.26+i*.248,7.28+i*.248,chalk,.017)
  surface(6.25,6.32,7.26,9.25,chalk,.018)
  // Long jump strips and sand pits on the grandstand side.
  for (const v of [-6.69,-4.08]) {
    surface(-5.88,5.14,v-.175,v+.175,clay,.006)
    surface(-5.88,5.14,v-.21,v-.176,chalk,.009)
    surface(-5.88,5.14,v+.176,v+.21,chalk,.009)
    surface(4.75,4.84,v-.18,v+.18,chalk,.009)
    surface(5.14,6.97,v-.41,v+.41,0xd5b477,.008)
  }
  for (let j=0;j<23;j++) {
    face(racePoint(j,.01,.005),racePoint(j+1,.01,.005),
      racePoint(j+1,7.14,.005),racePoint(j,7.14,.005),0xa84a37)
  }
  // Landing mat and standards, a pair of high floodlight banks, and a
  // perimeter advertising rail seen from Gloucester Road.
  surface(8.03,9.24,-.81,.72,0x3989a3,.15)
  for (const v of [-.81,.72]) {
    face(vec(8.03,.01,v),vec(8.03,.15,v),vec(9.24,.15,v),vec(9.24,.01,v),0x316e83)
    sign(8.02,.012,v-.012,.024,.48,chalk)
  }
  for (let s=1;s<20;s++) {
    const a=racePoint(s,9.63,.023),b=racePoint(s+1,9.63,.023)
    const c=racePoint(s+1,9.63,.212),d=racePoint(s,9.63,.212)
    face(a,b,c,d,[0x237d81,0x2b6292,0xcee1de,0xa23933][s%4])
    face(d,c,racePoint(s+1,9.63,.242),racePoint(s,9.63,.242),fence)
  }
  for (const u of [-9.8,9.8]) {
    const v=9.68
    sign(u,-.07,v-.047,.094,4.96,0x747a76)
    face(vec(u-.05,-.07,v),vec(u+.05,-.07,v),vec(u+.05,4.88,v),vec(u-.05,4.88,v),0x596264)
    face(vec(u-.7,4.59,v),vec(u+.7,4.59,v),vec(u+.7,5.15,v),vec(u-.7,5.15,v),0x454d50)
    for (let j=-2;j<=2;j++) {
      for (const h of [4.63,4.885]) {
        const x=u+j*.262
        face(vec(x-.11,h,v-.013),vec(x+.11,h,v-.013),
          vec(x+.11,h+.215,v-.013),vec(x-.11,h+.215,v-.013),0xcadddd,1.95)
      }
      bulbs.push(vec(u+j*.262,4.88,v-.05))
    }
  }
}
