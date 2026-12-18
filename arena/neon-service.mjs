import {Pattern} from './neon-mesh.mjs'

// The ledge is mounted behind the inner electrode. Its metal angles
// reach back into the podium, even where an upper floor steps inward.
export function catwalk(){
  const p=new Pattern()
  p.box(-.487,.487,-.045,.013,-.36,.24,30)
  p.box(-.495,.495,.013,.034,.22,.247,31)
  for(let i=0;i<5;i++){
    const x=-.462+i*.231
    p.box(x-.004,x+.004,.018,.245,.212,.226,31)
    p.box(x-.01,x+.01,-.073,-.045,-.32,.24,30)
    p.panel([x-.004,-.24,-.045],[x+.004,-.24,-.045],
      [x+.004,-.063,.218],[x-.004,-.063,.218],30)
  }
  for(const y of [.121,.237])p.box(-.47,.47,y,y+.009,.208,.224,31)
  // Two cable trays, conduit and a weep pipe. Thin ties and slack
  // service loops break up the straight lines behind the sign.
  for(const x of [-.29,.422]){
    p.box(x-.009,x+.009,-.74,.689,.011,.046,32)
    for(const y of [-.486,.281,.531])p.box(x-.015,x+.015,y,y+.019,-.08,.059,30)
  }
  p.box(-.484,.484,.456,.479,-.266,.031,32)
  p.box(-.484,.484,.432,.445,.002,.042,30)
  for(let j=0;j<2;j++){
    let a=-.459,b=.41,c=.063+j*.016
    for(let n=1;n<=10;n++){
      const x=n*.0918-.459,y=.41-(.062+j*.14)*Math.sin(n*Math.PI/10)
      const z=c+.004*Math.sin(2*n)
      p.panel([a,b,c],[x,y,z],[x,y+.007,z],[a,b+.007,c],33)
      a=x;b=y;c=z
    }
  }
  // Weatherproof disconnect box, porcelain isolators and the tell-tale.
  p.box(.213,.335,.014,.248,-.02,.142,31)
  p.face(.22,.329,.035,.239,.143,34)
  p.face(.251,.316,.089,.194,.145,35)
  p.box(.233,.251,.16,.177,.14,.153,37)
  for(const x of [.232,.271,.307])p.box(x-.01,x+.01,.238,.284,.059,.085,34)
  return p
}

// The embossed carrier and the raised glass use the same sign-maker's
// coordinate system. Reverse the depth on the return face so both read
// correctly from the street. A pair of clips holds each bend off the metal.
export function emblem(){
  const p=new Pattern()
  const paths=[
    [[97,58],[86,39],[104,44],[121,29],[120,45],[139,51],[130,69],[111,71],[109,93],
      [132,123],[133,151],[116,196],[93,211],[90,245],[115,260],[136,246],[134,224],[119,229],[123,242]],
    [[137,61],[115,57],[107,76],[95,88],[93,110],[119,135],[122,156],[108,183],[90,194]],
    [[96,133],[110,148],[97,160]]
  ]
  for(const x of [-.037,.037]){
    for(const [i,path] of paths.entries()){
      const bent=path.map(([u,v])=>[.59-Math.sign(x)*.8*((u-1)/161-.5),1.-(v-1)/331])
      p.tube(bent,i===1?24:23,i===1?.0055:.007,[x])
      for(let j=0;j<bent.length;j+=5){
        const [z,y]=bent[j]
        p.box(Math.min(x,0),Math.max(x,0),y-.005,y+.005,z-.009,z+.009,21)
      }
    }
  }
  return p
}
