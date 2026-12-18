import {Float32BufferAttribute, InstancedBufferGeometry} from 'three'

// The local unit of the rig is one metre. Positive Z is the wearer's front.
// A sleeve, wrist, trouser leg and ankle articulate independently.
export const bone = {
  coat: 0, head: 1, hair: 2, cap: 3, pack: 4, tote: 5, canopy: 6, phone: 7,
  hem: 8, leg: 9, arm: 15, hood: 21, glasses: 22, count: 23
}
export const dye = {
  cloth: 0, trousers: 1, leather: 2, skin: 3, hair: 4, umbrella: 5,
  liner: 6, canvas: 7, rubber: 8, linen: 9, steel: 10, screen: 11, sleeve: 12, collar: 13, count: 14
}

function tailor(detailed) {
  const pos = [], ids = [], rgb = [], triangles = []
  // Ring profiles capture rolled hems, jacket waists, tapered ankles,
  // cuffs and the toe box. t=0 runs down the centre of the front seam.
  function form(joint, color, rings, sides = detailed ? 9 : 5, warp) {
    let origin, closed
    for (let j = 0; j < rings.length; j++) {
      const [y,w,d=w,z=0,tint=1,x=0] = rings[j]
      if (!detailed && j>0 && j<rings.length-1 && rings.length>3 && sides<=5) {
        const keep= Math.floor(rings.length/2)
        if (j!==keep && !(rings.length>5 && j===1)) continue
      }
      const offset = pos.length / 3
      for (let k = 0; k < sides; k++) {
        const a = Math.PI * 2 * k / sides
        const sin = Math.sin(a), cos = Math.cos(a)
        const v = {x:x+w*sin,y,z:z+d*cos,tint}
        if (warp) warp(v, sin, cos, k, j)
        pos.push(v.x,v.y,v.z)
        ids.push(joint,color)
        rgb.push(v.tint,v.tint,v.tint)
        if (j) {
          const next = (k+1) % sides
          if (!closed) triangles.push(origin+k,origin+next,offset+k)
          if (w || d) triangles.push(offset+k,origin+next,offset+next)
        }
      }
      origin = offset
      closed = !w && !d
    }
  }
  function lump(joint,color,x,y,z,w,h,d,tone = 1,sides = 7) {
    form(joint,color,[
      [y-h,0,0,z,tone*.65,x],[y-h*.6,w*.86,d*.86,z,tone*.8,x],
      [y,w,d,z,tone,x],[y+h*.62,w*.86,d*.86,z,tone,x],[y+h,0,0,z,tone,x]
    ],sides)
  }
  function finish() {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(pos,3))
    g.setAttribute('panel',new Float32BufferAttribute(ids,2))
    g.setAttribute('color',new Float32BufferAttribute(rgb,3))
    g.setIndex(triangles)
    g.computeVertexNormals()
    // Empty route batches must never fall through to an unbounded draw.
    g.instanceCount = 0
    return g
  }
  return {form,lump,finish,detailed}
}

function clothing({form,lump,detailed}) {
  const {coat,hem,head,pack,tote,phone} = bone
  const {cloth,trousers,canvas,rubber,linen,skin,screen} = dye
  form(coat,trousers,[[-.127,.07,.049,0,.49],[-.09,.13,.096,0,.78],[.005,.136,.102]])
  const layers = [
    [-.074,0],[-.07,.19,.146,0,.7],[-.051,.188,.144,.004,.93],
    [-.035,.191,.144,.003,1.1],[.011,.188,.143,.006,1.03],
    [.084,.167,.118,0,.75],[.112,.175,.126,.003,1.04],
    [.169,.151,.118,.009,.84],[.316,.165,.116,.012,.96],
    [.401,.171,.121,.012,.91],[.449,.179,.11,.009,1.03],
    [.481,.179,.095,0,.93],[.514,.153,.085,-.006,1.04],
    [.546,.089,.066,-.005,.63],[.553,0]
  ]
  form(coat,cloth,detailed?layers:layers.filter((v,i)=>[0,1,5,9,11,13,14].includes(i)),
    detailed ? 16:6, (v,s,c,k,j) => {
      if(j>2 && j<10) {
        v.z += .008 * c * Math.sin(3.1*k+j*.61)
        v.y += .009 * s * Math.sin(1.7*j+3*k)
        v.tint*=.945+.089*Math.cos(2.97*k+.97*j)
      }
    })
  // The tails fall over both thighs. Their lower edge breaks into folds.
  form(hem,cloth,[[-.253,.228,.209,0,.68],[-.239,.229,.209,0,.94],
    [-.102,.218,.185,0,.93],[-.038,.207,.165,0,.82],[.143,.163,.128,.002,.82]],
    detailed?16:6,(v,s,c,k,j)=>{
      v.y += (4-j)*.003*Math.cos(k*2)
      v.z *= 1+.037*Math.sin(k*3.13)
    })
  form(head,skin,[[-.239,.055,.051,-.011,.58],[-.146,.05,.052,-.014,.84],
    [-.091,.044,.051,-.017,.61],[-.054,.057,.053,-.018,.58]])
  lump(bone.hood,cloth,0,.477,-.099,.152,.117,.096,.92,detailed?12:5)
  form(bone.hood,cloth,[[.49,.115,.1],[.523,.122,.124,0,.98],
    [.562,.105,.113,-.001,.86],[.581,.092,.087,-.016,.8]],detailed?12:5)
  form(pack,canvas,[[.053,0,0,-.137],[.064,.122,.085,-.156,.42],
    [.152,.146,.1,-.167,.94],[.398,.127,.089,-.171,.78],[.493,.103,.06,-.143],
    [.52,0,0,-.138]],detailed?10:5)
  form(tote,canvas,[[-.337,0],[-.333,.066,.15,.01,.55],[-.202,.054,.148],
    [-.13,.047,.138,0,.7],[-.128,0]])
  if (!detailed) return
  form(coat,dye.collar,[[.531,.075,.071,.006,.57],[.548,.086,.073,.004],[.561,.065,.057,.002,.85]])
  form(pack,canvas,[[.098,.021,.022,-.263],[.111,.099,.033,-.253,.59],
    [.232,.114,.039,-.249,.73],[.256,.107,.031,-.246,1.1],[.26,.014,.008,-.235]])
  for(const side of [-1,1]) {
    form(pack,canvas,[[.046,.013,.014,-.005,.56,side*.151],[.172,.014,.015,.069,.54,side*.132],
      [.305,.021,.012,.106,.68,side*.104],[.443,.024,.012,.106,.8,side*.107],
      [.504,.023,.023,.066,.72,side*.127],[.55,.023,.048,.024,.82,side*.119],
      [.526,.023,.048,-.049,.72,side*.114],[.43,.02,.054,-.105,.67,side*.103]],6)
    form(tote,canvas,[[-.152,.012,.009,side*.103,.71],[-.066,.009,.009,side*.058,.68],[.018,.01,.008,side*.02,.78]],5)
  }
  form(phone,rubber,[[-.08,.04,.009],[.078,.04,.009]],8)
  form(phone,screen,[[-.067,.034,.005,-.01],[.064,.034,.005,-.01]],8)
}

function face({form,lump,detailed}) {
  const {head,hair,cap,glasses} = bone
  const {skin,hair:dark,rubber,cloth} = dye
  // The profile narrows at the jaw and has a recessed eye line. Model the
  // nose in the face itself so the bridge remains attached in silhouette.
  const profile=[
    [-.113,.01,.015,.043,.53],[-.105,.029,.039,.043,.89],
    [-.091,.049,.061,.029,.9],[-.074,.063,.066,.018,1],
    [-.056,.071,.079,.012,.99],[-.042,.075,.085,.008,.938],
    [-.031,.078,.089,.007,1.01],[-.016,.079,.092,.005,1.04],
    [-.002,.081,.09,.003,.93],[.013,.082,.098,.002,1.02],
    [.04,.083,.095,.002,.88],[.079,.076,.087,-.002,.71],[.107,.048,.061,-.007,.7],
    [.119,0]
  ]
  form(head,skin,detailed?profile:profile.filter((v,j)=>[0,3,7,10,13].includes(j)),
    detailed?24:6,(v,s,c,k,j)=>{
      if(c<.5 || !detailed)return
      if(j>4 && j<10){
        const rise = [ .005,.026,.019,.011,.006 ][j-5]
        v.z += rise * Math.exp(-s*s*28)
        if(j===7) v.z += .004*Math.sin(Math.abs(s)*6)
      }
      if(Math.abs(s)<.53 && j===8)v.tint*=.91
      if(Math.abs(s)>.2 && j===7)v.tint*=1.06
    })
  form(head,dark,[[-.078,.073,.092,-.016,.63],[-.012,.086,.107,-.009,1.06],
    [.052,.091,.108,-.001],[.087,.086,.1,0,1.24],[.113,.072,.073,.005,1.13],
    [.132,.035,.041,.01,1.21],[.134,0]],detailed?16:5,(v,s,c,k,j)=>{
      if(j>2)return
      v.y += Math.max(0,c)*(.13+.029*s) * [1,.65,.29][j]
      v.y -= .009*Math.cos(3.67*k)
      v.tint *= .93+.19*Math.sin(1.2*k)
    })
  form(hair,dark,[[-.249,.068,.042,-.088,.86],[-.153,.091,.064,-.076,.63],
    [-.054,.092,.07,-.048,.84],[.039,.091,.073,-.036],[.094,.071,.055,-.027]],
    detailed?12:5,(v,s,c,k,j)=>{
      v.tint*=.88+.17*Math.cos(k*2.8)
      if(!j)v.y+=.02*Math.sin(k*1.8)
    })
  if (!detailed) return
  form(cap,cloth,[[.028,.096,.114],[.052,.099,.115],[.104,.085,.094],[.139,.047,.063],[.143,0]],
    12,(v,s,c,k,j)=>{if(j<2)v.y+=.006*s*s})
  lump(cap,cloth,0,.039,.1,.096,.007,.093,.79,10)
  lump(head,skin,0,-.061,.091,.019,.004,.005,.72,10)
  lump(head,skin,0,-.065,.091,.016,.003,.004,.87,10)
  lump(glasses,dark,0,-.002,.105,.023,.003,.004,.8,5)
  for (const s of [-1,1]) {
    lump(head,skin,s*.077,-.019,.002,.011,.025,.013,.84,7)
    form(head,dark,[[.011,.016,.003,.094,.8,s*.033],[.013,.021,.003,.095,1,s*.033],
      [.015,.015,.002,.094,.93,s*.036]],9,(v,u,c,k)=>{
        v.z-=s*u*.009
        v.y+=.003*(1-u*u)-.002*u*s
      })
    lump(head,skin,s*.009,-.04,.105,.005,.003,.004,.61,6)
    const eyelid=(v,u,c)=>{ v.z-=s*u*.006; v.y+=s*u*.001 }
    form(head,dye.linen,[[-.006,.003,.002,.088,.43,s*.032],
      [-.004,.011,.002,.088,.54,s*.032],[-.001,.014,.002,.088,.58,s*.032],
      [.002,.011,.002,.088,.51,s*.032],[.003,.004,.002,.088,.37,s*.032]],8,eyelid)
    form(head,dark,[[.0002,.014,.002,.089,.74,s*.032],[.0022,.013,.002,.089,.65,s*.032]],
      9,(v,u,c)=>{eyelid(v,u,c); v.y+=.002-.004*u*u})
    lump(head,dark,s*.031,-.0015,.091,.0044,.0041,.0018,.58,8)
    lump(head,dye.linen,s*.031-.0016,.0002,.0928,.0009,.0009,.0007,.81,5)
    lump(glasses,rubber,s*.036,-.005,.102,.031,.021,.007,.7,10)
    lump(glasses,dark,s*.071,-.003,.045,.003,.004,.055,.8,6)
  }
}

function limbs({form,lump,detailed}) {
  const {cloth,skin,trousers,leather,linen} = dye
  for(let i=0; i<2;i++){
    const arm=bone.arm+i*3, leg=bone.leg+i*3
    const sleeve=[[-.341,.046,.051,0,.65],[-.292,.051,.058,0,.83],
      [-.203,.052,.059],[-.156,.056,.062,0,.96],[-.095,.059,.066,.001,.92],
      [-.045,.058,.069,.007,.93],[.003,.059,.068,.005,.98],
      [.037,.051,.062],[.053,.032,.041,.002,1.1],[.061,0]]
    form(arm,cloth,detailed?sleeve:sleeve.filter((v,j)=>[0,3,6,9].includes(j)))
    form(arm+1,dye.sleeve,[[-.269,0],[-.261,.033,.042,0,.77],[-.2,.04,.044],
      [-.09,.05,.059],[-.054,.048,.054,-.002,.79],[-.03,.049,.052,0,.94],
      [.006,.052,.053,0,.85],[.047,.044,.049]])
    form(arm+2,skin,[[-.127,0],[-.115,.014,.026,.01,.76],
      [-.078,.018,.037],[-.044,.021,.039],[.031,.027,.032]])
    const thigh=[[-.477,.058,.062,.005,.77],[-.446,.063,.071,.002,.91],
      [-.398,.063,.071,.001,.88],[-.293,.069,.076,0,.92],[-.238,.076,.08,0,.95],[-.173,.082,.086],
      [-.104,.083,.089],[-.054,.081,.089,0,.78],[-.018,.074,.074,0,.56],[.021,.056,.059]]
    form(leg,trousers,detailed?thigh:thigh.filter((v,j)=>[0,2,4,6,9].includes(j)))
    const lower=[[-.434,.059,.069,.001,.68],[-.403,.059,.063,.003,.94],
      [-.385,.064,.07,.001,.9],[-.362,.059,.066,0,.83],
      [-.185,.064,.075,-.016,.92],[-.113,.067,.076,-.011,.89],
      [-.077,.061,.064,0,.86],[-.045,.064,.067,-.004,.77],
      [-.031,.059,.063],[.018,.059,.067,0,.84]]
    form(leg+1,trousers,detailed?lower:lower.filter((v,j)=>[0,4,7,9].includes(j)))
    form(leg+2,leather,[[detailed?-.067:-.079,.055,.135,.043,.65],[-.042,.054,.132,.042],
      [-.019,.053,.109,.035,1.1],[.007,.048,.083,.011,.94],
      [.029,.046,.072,-.012,.83],[.041,.047,.061,-.012,.57]],detailed?12:5)
    if (!detailed) continue
    lump(leg+1,trousers,0,0,.002,.059,.044,.064,.78,7)
    lump(arm+2,skin,0,-.055,.031,.018,.03,.018,.9,5)
    for(const f of [-1,0,1])lump(arm+2,skin,.01,-.098,.006+f*.017,.011,.024,.009,.87,5)
    form(arm+1,dye.sleeve,[[-.262,.034,.042,0,.69],[-.243,.037,.045,0,.92],[-.22,.038,.043]])
    form(leg+2,linen,[[-.08,0,0,.043,.48],[-.079,.054,.136,.043,.55],
      [-.061,.056,.138,.043,.72]],12)
    for(const z of [.052,.072,.094]) lump(leg+2,linen,0,.019-z*.39,z,.033,.006,.004,.52,5)
  }
}

// A ribbed eight-gore canopy. Curved panels, a raised ferrule and an
// inset contrasting stripe catch separate pools of light from street signs.
function umbrella({form,detailed}) {
  const {canopy} = bone
  const {steel,umbrella:rain,liner,rubber} = dye
  const n=detailed?32:12
  function panel(v,s,c,k,j) {
    const a = Math.PI*2*k/n
    const bow = (1-Math.abs(Math.cos(4*a)))
    const r = Math.hypot(v.x,v.z)
    const scale = 1-.051*bow*r
    v.x*=scale; v.z*=scale
    v.y+=bow*r*.062
    v.tint*=.975+.082*Math.cos(8*a)+.13*Math.sin(a*3)
  }
  const fabric=[[.522,.551,.551,0,.72],[.637,.45],[.71,.28],[.736,.14],[.76,0]]
  form(canopy,rain,detailed?fabric:fabric.filter((v,j)=>j%2===0),n,panel)
  form(canopy,steel,[[-.064,.008],[.781,.008]],detailed?7:3)
  if (!detailed) return
  form(canopy,liner,[[.507,.563,.563,0,.71],[.522,.551,.551,0,.91]],n,panel)
  form(canopy,rubber,[[-.13,.017],[.028,.018]],8)
  form(canopy,rubber,[[.752,.021],[.797,.012],[.799,0]],6)
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4
    form(canopy,steel,[[.503,.005,.005,.566*Math.cos(a),.73,.566*Math.sin(a)],
      [.628,.005,.005,.45*Math.cos(a),.77,.45*Math.sin(a)],
      [.697,.005,.005,.28*Math.cos(a),.76,.28*Math.sin(a)],[.756,.005]],4)
  }
}

export function figures(detailed) {
  const tailorMesh = tailor(detailed)
  clothing(tailorMesh)
  face(tailorMesh)
  limbs(tailorMesh)
  umbrella(tailorMesh)
  return tailorMesh.finish()
}
