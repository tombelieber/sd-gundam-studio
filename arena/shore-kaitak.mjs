// Source: HKSAR Lands Department, CSDI Building (19 Nov 2026) and TDOP
// 2025. Local U follows the 44° apron, V points toward the berths. This
// backdrop is beyond the eastern flight limit and the occupied skyline.
export function cruiseTerminal(stone,box) {
  const angle=.7676, c=Math.cos(angle), s=Math.sin(angle)
  function at(u,y,v) { return [896+u*c-v*s,y,-400+u*s+v*c] }
  function part(u,y,v,w,h,d,col,lit=false,mat=0) {
    box(...at(u,y,v),w,h,d,col,-angle,0,lit,mat)
  }
  function deck(u,v,w,d,y,col,kind=0) {
    stone.strip(at(u-w/2,y,v-d/2),at(u-w/2,y,v+d/2),at(u+w/2,y,v+d/2),
      at(u+w/2,y,v-d/2),d/5,w/5,col,col,kind)
  }
  // Building 1810099822, active main envelope +5.0 to +31.6 mPD.
  // Keep the narrow west extension separate from the 606 m arrival hall.
  const outline=[[-5.18,.86],[-5.36,3.19],[-6.43,3.47],[-6.43,4.94],[-5,4.94],
    [-5,5.78],[7.95,5.78],[7.95,6.69],[159.67,6.69],[160.04,6.2],
    [160.04,-6.78],[159.75,-7.3],[38.56,-7.29],[38.56,-.21]]
  const roof=4.32
  function ring(y,shrink) {
    return outline.map(([u,v])=>at(77+(u-77)*(1-shrink*.005),y,v*(1-shrink*.135)))
  }
  let lower=ring(-1,.18)
  for (const [y,shrink,a,b] of [
    [-.26,.18,0x343833,0x6d6d69],[.19,.14,0xaaa395,0xbebfb6],
    [1.41,.4,0x283735,0x334d59],[1.68,0,0x637484,0xbec5c3],
    [1.95,.06,0xebeee8,0xd0d4ce],[3.79,.31,0x274352,0x163544],
    [3.96,0,0x5e6c6e,0x95b2bf],[roof,0,0xf0eee7,0xffffff],
  ]) {
    const upper=ring(y,shrink)
    for(let i=0,j=upper.length-1;i<upper.length;j=i++) {
      const length=Math.hypot(upper[i][0]-upper[j][0],upper[i][2]-upper[j][2])
      stone.strip(lower[j],lower[i],upper[i],upper[j],length/7,.48,a,b)
    }
    lower=upper
  }
  const plan=outline.flatMap(([u,v])=>{const [x,,z]=at(u,0,v);return [x*10,z*10]})
  stone.surface(plan,roof,0xbbb9af,4)
  // Twelve surveyed rooftop service cores alternate with garden blocks.
  for (const [u,d] of [[56.36,3.4],[85.15,5.2],[113.95,5.2],[142.75,3.4]]) {
    part(u,4.63,-.3,5.9,.77,d,0x829392,false,2)
    for (const sign of [-1,1]) {
      const edge=d*.5+1.25, depth=5.95-edge
      part(u,4.59,-.3+sign*(5.95+edge)*.5,5.77,.73,depth,0x697879,false,2)
      deck(u+10,-.3+sign*2.7,10.8,4.8,4.345,0x557444,1)
      deck(u-6,-.3+sign*2.7,4.9,4.6,4.345,0x647b46,1)
    }
  }
  deck(43,-.32,7.7,10.3,4.35,0x597945,1)
  // Bay divisions are sparse at the 1.6 km minimum viewing distance.
  for(let i=0;i<28;i++){
    const u=40.6+i*4.33
    part(u,1.86,6.48,.36,4.52,.42,0xe0e4e1,false,4)
    if (i%3!==2) part(u+2,2.37,6.59,3.67,.055,.06,0xffd090,true)
  }
  for(const v of [-7.24,6.65]) part(99.3,4.41,v,119.85,.24,.14,0xe7e7da)
  deck(17.2,3.47,37.5,3.84,4.35,0x738450,1)
}
