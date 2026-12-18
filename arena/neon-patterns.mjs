import {Pattern} from './neon-mesh.mjs'

// The shop depth is measured independently for each tenancy. A sliced apron
// of corrugated steel, lightbox and plate glass tracks the original frontage.
export function shop() {
  const p=new Pattern()
  p.face(-.5,.5,-.018,.765,.052,0)
  p.face(-.5,.5,.74,1.046,1,1)
  p.face(-.5,.5,1.046,1.078,1.05,3)
  p.face(-.5,.5,.056,.148,.81,2)
  p.lid(-.5,.5,.148,.04,.81,2,.64)
  p.lid(-.5,.5,1.078,-.05,1.06,4)
  p.lid(-.5,.5,.738,-.05,1,3,.52)
  for(const x of [-.5,.5]){
    p.end(x,.046,1.073,.015,1,2)
    p.face(x-.016,x+.016,.04,.75,1,3)
  }
  return p
}

export function windowFrame() {
  const p=new Pattern()
  p.box(-.495,.495,.718,.751,.31,1.06,3,.73)
  p.lid(-.42,.42,.716,.75,.89,6)
  p.lid(-.3,.3,.712,.26,.38,6,.7)
  // Clear-view division: panels, reveal, raised sill, narrow entrance.
  p.box(-.498,.498,.032,.106,-.06,1.07,2,.83)
  p.lid(-.48,.48,.109,.14,.93,3,.56)
  for(const x of [-.469,-.217,.059,.251,.46]){
    p.box(x-.007,x+.007,.091,.752,.65,.8,3)
  }
  p.box(-.476,.465,.561,.578,.71,.79,3,.73)
  p.box(.06,.24,.09,.135,.69,.78,3)
  p.box(.083,.091,.26,.413,.78,.91,7)
  p.box(.095,.233,.477,.548,.73,.735,9)
  // The vinyl canopy drops below the lettering, including its wet valance.
  p.panel([-.483,.744,.79],[.483,.744,.79],[.483,.615,1.57],[-.483,.615,1.57],5)
  p.face(-.483,.483,.579,.615,1.57,5,.72)
  p.face(-.487,.487,.606,.619,1.59,17)
  return p
}

export function cabinet() {
  const p=new Pattern()
  p.box(-.45,.042,.108,.24,.1,.62,3,.5)
  p.box(-.45,.04,.222,.254,.16,.62,41,.65)
  p.box(-.45,.04,.37,.378,.15,.62,41)
  p.box(-.45,.04,.49,.498,.15,.62,3)
  // Stagger jars behind the framed glass, with a mix of short enamel
  // tins and taller wrapped parcels. The bottles have brass screw caps.
  for(const [i,y] of [.255,.379].entries())for(let j=0;j<9;j++){
    const x=-.433+.051*j
    const h=.052+.043*(.5+.5*Math.sin(i*23.5+j*52.8))
    if((j+i)%4===3){
      p.box(x,x+.031,y,y+h,.32,.54,11,.39)
      p.face(x+.004,x+.027,y+.004,y+h-.003,.545,9,.57)
    }else{
      const r=j%3===1?.009:.014
      p.turn(x+.014,.45,7,[
        [y,r,r*6],[y+h-.013,r,r*6,11,.68],
        [y+h-.006,r*.57,r*3.5,11,.91],[y+h,r*.6,r*3.6,7,.57],[y+h,.0001,.0005,7,.61]
      ])
    }
  }
  p.face(.278,.435,.222,.526,.79,9)
  p.box(.26,.45,.21,.228,.725,.834,3)
  p.face(-.33,-.25,.51,.648,.83,9,.9)
  // An exterior menu case, set off-centre. Its back also catches light.
  p.box(-.47,-.36,.045,.352,.9,1.101,3,.61)
  p.face(-.459,-.37,.112,.328,1.11,9)
  p.box(-.48,-.35,.349,.359,.906,1.12,7)
  // Wall tiles meet at a cast-iron downpipe elbow beside the door.
  p.box(-.503,-.479,.067,1.68,.12,.29,3,.56)
  for(const y of [.124,.511,1.133,1.526])p.box(-.507,-.475,y,y+.026,.08,.32,7,.62)
  return p
}

export function condenser() {
  const p=new Pattern()
  for(const x of [-.38,-.2]){
    p.box(x,x+.014,1.071,1.112,-.025,.62,3,.61)
  }
  p.box(-.424,-.155,1.11,1.365,-.04,.56,3)
  p.face(-.424,-.155,1.11,1.365,.562,8)
  p.box(-.435,-.142,1.366,1.386,-.01,.58,4)
  p.face(-.408,-.214,1.153,1.329,.572,10)
  // The insulated condensate line exits at the back under the coping.
  p.box(-.161,-.119,1.187,1.207,.046,.17,2)
  p.box(-.123,-.108,1.055,1.205,.046,.18,2)
  return p
}

export function lanterns() {
  const p=new Pattern()
  for(const x of [.34,-.36]){
    p.box(x-.003,x+.003,.487,.748,1.314,1.346,3)
    p.box(x-.005,x+.005,.727,.75,.12,1.397,3)
    p.box(x-.019,x+.019,.479,.494,1.234,1.426,3)
    let ring=null
    for(const [y,r] of [[.48,.56],[.452,.94],[.378,.98],[.35,.57]]){
      const edges=[]
      for(let i=0;i<=10;i++){
        const a=i*.2*Math.PI
        const v=[x+Math.cos(a)*r*.033,y,1.33+Math.sin(a)*r*.216]
        if(ring&&i>0)p.panel(ring[i-1],ring[i],v,edges[i-1],12,.69+.23*Math.sin(a))
        edges.push(v)
      }
      ring=edges
    }
    p.box(x-.019,x+.019,.337,.352,1.234,1.426,3)
    p.box(x-.009,x+.009,.311,.336,1.29,1.371,7)
  }
  // Preserve each metal/glass material number while identifying lamps
  // whose cords turn about a fixed attachment in the wind.
  for(let i=5;i<p.data.length;i+=7)p.data[i]+=50
  return p
}

export function plants(){
  const p=new Pattern(),x=.362
  p.box(x-.054,x+.054,.021,.165,.9,1.31,19)
  p.box(x-.06,x+.06,.146,.173,.88,1.33,19,.73)
  for(let i=0;i<12;i++){
    const a=i*2.4
    const w=.039*Math.sin(a),v=.12*Math.cos(a),h=.246+.081*Math.cos(a*.75)
    p.panel([x-.003,.16,1.11],[x+w-.019,h+.06,1.12+v],
      [x+w*1.51,h+.043,1.21+v*1.42],[x+w+.02,h+.039,1.2+v],18,.51+i*.067)
  }
  return p
}

export function blade() {
  const p=new Pattern()
  for(const sign of [-1,1]){
    p.end(sign*.0255,0,1,.19,.99,20,1,sign>0)
  }
  p.brace(.925,-.42,.925,1.015,.009)
  p.brace(.07,-.27,.07,1.015,.009)
  p.brace(1.093,-.38,.935,.83,.004)
  return p
}

export function bracket() {
  const p=new Pattern()
  p.box(-.045,.045,-.05,1.118,-.03,.032,21)
  p.box(-.027,.027,.028,.976,.18,.212,22,.81)
  p.box(-.024,.024,.014,.986,.946,.989,22,.81)
  p.brace(.439,0,.439,.2,.012)
  p.brace(.066,.01,.23,.19,.008)
  p.brace(.555,.01,.32,.19,.007)
  p.brace(.92,.01,.603,.19,.007)
  p.brace(.107,0,.107,.48,.01)
  p.brace(.978,0,.978,.68,.006)
  p.brace(1.108,-.31,.961,.984,.003)
  // Twin outer electrode rails and an amber pilot.
  for(const x of [-.025,.025]){
    p.end(x,.097,.912,.953,.983,24,.9)
    p.end(x,.243,.273,.101,.191,24,.61)
  }
  p.lid(-.012,.012,.019,.25,.925,23,.65)
  return p
}

// Marker bends are raised on both sides of the stamped carrier. Each
// network is made from thick glass, with a break where the leads return.
export function tubing() {
  const p=new Pattern()
  p.tube([[.235,.58],[.235,.916],[.263,.946],[.295,.961],[.88,.961],[.935,.93],[.935,.048],[.238,.048],[.235,.505]],24,.0067)
  return p
}

export function pawn() {
  const p=new Pattern()
  const arc=[]
  for(let i=0;i<=24;i++){
    const a=i/24*Math.PI*2-.72
    arc.push([.59+.32*Math.cos(a),.424+.288*Math.sin(a)])
  }
  p.tube(arc,24,.0092)
  p.tube([[.347,.928],[.59,.822],[.839,.928],[.89,.81],[.734,.707],[.595,.756],[.45,.715],[.29,.813],[.335,.903]],24,.0101)
  return p
}
