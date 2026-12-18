// Match the sheer, cutwater and skyline of the detailed craft at a distance.
// Metres: stern, bow, beam, deck, hull, deck paint, cabin roof.
const profiles = {
  yacht:     [-6.75,8.15,4.5,1.55,0xe0e5ec,0xe7e4dd,0xf1f0ee],
  speedboat: [-4.65,5.1,2.98,.97,0x17345b,0xe9e5db,0xf0eae0],
  workboat:  [-6.72,7,3.94,1.06,0x275846,0x936b49,0x215847],
  sampan:    [-3.95,4,2.44,.74,0x227d78,0x67472c,0x276590],
  sloop:     [-6.85,7,4.18,1.18,0xe4e5e6,0xd8dbe0,0xf4f5f8],
  houseboat: [-9.4,9.45,5.9,1.16,0x655040,0xaf8961,0x34685c],
  launch:    [-6.3,6.5,3.9,1.22,0xd5531c,0x34383e,0xe16e28],
  trawler:   [-10.9,11,6.5,1.93,0x245b80,0x6f695b,0xcb6b2c],
}

export function silhouette(b,type) {
  const [stern,bow,width,d,hull,deck,roof]=profiles[type]
  let left,right
  for(const [t,span,rise] of [[0,.79,.88],[.17,.965,.94],[.46,1,1],[.72,.84,1.1],[.886,.51,1.17],[.963,.21,1.25],[1,.018,1.31]]) {
    const z=stern+t*(bow-stern), x=width*.5*span
    const a=[-x,d*rise,z],e=[x,d*rise,z]
    if(left){
      b.quad(left,a,e,right,deck)
      for(const [u,v] of [[left,a],[right,e]]){
        const strip=(p,h,w)=>[p[0]*w,p[1]*h,p[2]*(h<0&&p[2]>0?.943:1)]
        const c=strip(u,.84,.99),f=strip(v,.84,.99)
        b.quad(u,v,f,c,type==='sloop'?0x8d999e:0x354048)
        if((type==='yacht'||type==='sloop')&&t>.5){
          const high=p=>[p[0],p[1]+.38,p[2]]
          b.beam(high(u),high(v),.045,0xbabec5)
          b.beam(u,high(u),.045,0xbabec5)
        }
        b.quad(c,f,strip(v,-.4,.72),strip(u,-.4,.72),hull)
      }
    }else b.quad(a,e,[x*.72,-.35,z],[-x*.72,-.35,z],hull)
    left=a
    right=e
  }
  function cabin(z,w,length,base,top,paint,cap=roof) {
    const a=w*.5,l=length*.5,y=top-.16,h=base+.48*(y-base)
    const rim=(u,j,c,k,r)=>[[u,j,k],[u,j,r],[-u,j,r],[-u,j,k]].map(v=>[v[0],v[1],v[2]+c])
    const sill=rim(a,base,z,-l,l),trim=rim(a,h,z,-l,l)
    const upper=rim(a*.9,y,z,-l,l*.68),lip=rim(a*1.05,y,z,-l*1.05,l*.96)
    const shade=rim(a*1.05,top,z,-l*1.05,l*.96)
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      b.quad(sill[i],sill[j],trim[j],trim[i],paint)
      // Recessed glazing with visible mullions at the intermediate scale.
      const panes=Math.max(2,Math.round((i%2?w:length)/1.32))
      const at=(r,t)=>r[i].map((v,k)=>v+(r[j][k]-v)*t)
      for(let k=0;k<panes;k++){
        const t=k/panes,u=(k+.12)/panes,v=(k+1)/panes
        b.quad(at(trim,t),at(trim,u),at(upper,u),at(upper,t),paint)
        const lit=(k*7+i)%4===0
        b.quad(at(trim,u),at(trim,v),at(upper,v),at(upper,u),lit?0x22394d:0x122232,lit ? .26 : .045)
      }
      b.quad(lip[i],lip[j],shade[j],shade[i],cap)
    }
    b.quad(...shade,cap)
  }
  function mast(z,y,h,width=.11) {
    b.beam([0,y,z],[0,h,z],width,0xadb8bd)
    b.glow(0,h,z,.14,.16,.14,0xffdda1)
  }
  switch(type) {
    case 'yacht':
      cabin(-1.7,3.49,7.5,1.35,3.1,0xf4f4f4)
      b.box(0,3.14,-2.7,2.74,.08,4.6,0xb2916c)
      b.box(0,3.47,-2.15,2.55,.61,3.66,0xe4e7e9)
      b.box(0,3.8,-.85,2.44,.28,.7,0x283443,0,-.4)
      b.box(0,4.69,-1.85,2.74,.24,.78,0x172332)
      for(const s of [-1,1])b.beam([s*1.22,3.1,-3.3],[s*1.18,4.75,-1.95],.22,0x37434e)
      b.box(0,.33,-7.38,3.48,.17,1.24,0xa98365)
      b.box(0,1.82,4.3,2.24,.14,2.42,0xfaf7ee)
      for(const s of [-1,1]){
        const line=(r,y,z)=>[s*r,y,z]
        b.quad(line(2.19,.86,-.57),line(2.02,1.04,3.15),line(2.08,1.24,3.15),line(2.24,1.18,-.57),0x222f40)
        b.beam(line(1.7,1.44,-4.1),line(1.43,3.04,-4.9),.145,0xe1e4e6)
      }
      mast(-1.91,4.8,5.8)
      break
    case 'speedboat':
      cabin(-.62,1.92,2.3,.79,2.23,0x243647)
      for(const s of [-1,1])b.box(.49*s,.45,-5,.61,.94,.85,0x263849)
      b.box(0,1.04,-2.83,2,.17,.92,0x56504c)
      break
    case 'sloop':
      cabin(-.24,2.67,5.2,.98,1.87,0xf5f7f9)
      b.box(0,1.22,-4.52,2.14,.18,2.62,0x97704b)
      for(const z of [-1.75,1.45])b.quad([-.51,1.89,z-.39],[.51,1.89,z-.39],[.51,1.89,z+.39],[-.51,1.89,z+.39],0x1f3145)
      b.box(0,3.08,-1.82,.31,.39,5.19,0x244776)
      mast(.85,1.5,20.8,.16)
      for(const y of [8,13]){
        b.box(0,y,.85,3,.09,.11,0xc5ccd2)
        for(const s of [-1,1])b.beam([1.5*s,y,.85],[0,y+5.5,.85],.046,0x72777c)
      }
      b.beam([0,20.65,.85],[0,1.32,-6.68],.05,0x828287)
      b.beam([0,20.65,.85],[0,1.32,6.79],.087,0x1f4d7d)
      break
    case 'workboat':
      cabin(-.22,2.31,2,1,3.12,0xddd3ba)
      cabin(-2.9,2.43,3.43,.98,2.63,0xced2b7)
      b.box(0,4.22,3,.17,6.4,.17,0x60442a)
      b.box(0,5.77,3,3.4,.13,.14,0x755640)
      b.beam([0,7.41,3],[0,1.45,6.9],.047,0x313131)
      b.beam([0,7.41,3],[0,5,-.7],.043,0x363839)
      b.box(0,3.72,-.7,.15,2.54,.16,0x423527)
      b.box(0,1.31,2,1.42,.4,2.33,0x574633)
      break
    case 'sampan':
      for(const s of [-1,1]){
        b.box(.54*s,1.89,-1,1.2,.1,4.65,roof,0,0,-s*.36)
        for(const z of [-3,1])b.box(1.08*s,1.21,z,.08,1.02,.08,0x755240)
      }
      cabin(1.27,1.55,1.49,.62,1.67,0x186764,0xf2edda)
      break
    case 'launch':
      cabin(.38,2.49,4.22,.93,2.54,0x353c43)
      mast(.22,2.5,5.25,.18)
      b.box(0,3.97,.22,1.42,.13,.18,0xd2dadc)
      b.box(0,1.43,-4.5,2.51,.54,2,0x484f51)
      break
    case 'trawler':
      cabin(1.4,3.74,6.2,1.4,3.29,0xe3dbce)
      cabin(2.16,3.31,3.43,3.23,5.27,0xe9e4da)
      mast(2.62,5,11,.24)
      mast(-8.7,1.6,5.4,.16)
      b.box(0,5.37,-8.68,5.12,.17,.19,0xba4628)
      for(const s of [-1,1])b.beam([2.48*s,1.73,-8.57],[2.48*s,5.4,-8.72],.18,0x1f537d)
      b.box(0,2.04,-2.7,3.2,1,1.75,0xbd8d3c)
      for(const s of [-1,1])b.beam([s*2.82,2.1,2.25],[s*3.74,9.35,1.05],.19,0x997349)
      break
    case 'houseboat':
      cabin(-.15,4.5,11.3,1.05,3.3,0x9d764b,0x805e3e)
      cabin(.61,3.38,6.51,3.26,5.4,0x905e42,0x817464)
      b.box(0,5.42,-4.9,4,.12,4.53,0x376451)
      for(const s of [-1,1])b.box(s*1.84,4.31,-6.85,.08,2.19,.08,0x61483c)
      for(const s of [-1,1]){
        b.box(s*2.27,2.89,-.68,.17,.61,9.9,0x497661)
        for(const z of [-5.1,-1.52,2.64,5.3])b.beam([s*2.31,1.1,z],[s*2.31,3.18,z],.139,0x6b4636)
        b.beam([s*2.41,1.95,-7.2],[s*2.41,1.95,6.34],.118,0x493728)
      }
      b.box(0,5.85,.49,.61,.94,.63,0x534c40)
      b.box(3.24,.29,-3.9,1.21,.31,2.77,0x2d696e)
      break
  }
}
