// Two IFC. The recessed glass corners continue past the mechanical floors.
// Each setback takes a little out of the central shaft before the outer
// nickel fins peel away from the penthouse at the top.
export function build(b) {
  const {w,d,h} = b
  const step = .886
  const metal = 0xb9c5cd, pearl = 0xd7e0e4, cool = 0x7f919f
  const granite = 0x968f84, travertine = 0xc5bba8, charcoal = 0x394550
  const lagoon = 0x426684, marine = 0x32516b, sky = 0x577e9e
  const grille = 0x283847
  const quarter = [
    [0,.487],[.164,.486],[.315,.477],[.315,.446],[.372,.446],
    [.446,.372],[.446,.315],[.477,.315],[.486,.164],
  ]

  function at(face,u,y,r) {
    switch (face&3) {
      case 0: return [w*u,y,d*r]
      case 1: return [w*r,y,-d*u]
      case 2: return [-w*u,y,-d*r]
      default:return [-w*r,y,d*u]
    }
  }
  function box(face,x,y,z,width,height,depth,color,lamp=false) {
    // Most trim lies flush against the shell. Model its visible folds and
    // skip the hidden end caps, back plates and reverse side of every lamp.
    const center = at(face,x,y,z)
    const yaw = face*Math.PI*.5
    if (!lamp && width<depth*4 && height<depth*4 && depth<width*4) {
      b.box(...center,width,height,depth,color,yaw)
      return
    }
    const u=.5*width/(face%2 ? d : w), r=.5*depth/(face%2 ? w : d)
    const point = (i,j,k) => at(face,x+u*i,y+height*.5*j,z+r*k)
    const quad = (a,b0,c,d0) => b.quad(a,b0,c,d0,color,lamp)
    if (lamp || depth<4*width) {
      quad(point(-1,-1,1),point(1,-1,1),point(1,1,1),point(-1,1,1))
    }
    if (lamp) return
    for (const i of [-1,1]) {
      if (width>height) {
        quad(point(-1,i,1),point(1,i,1),point(1,i,-1),point(-1,i,-1))
      } else {
        quad(point(i,-1,1),point(i,1,1),point(i,1,-1),point(i,-1,-1))
      }
    }
  }

  // Small changes in facet direction produce separate slivers of reflected
  // sky. The dark slots frame a continuous glass corner on each side.
  function course(lo,hi,lower,upper,tint,belt=false) {
    for (let face=0; face<4; ++face) {
      function vertex(i,k,y) {
        const [u,r] = i===quarter.length ? [.487,0] : quarter[i]
        return at(face,u*k,y,r*k)
      }
      for (let i=0; i<quarter.length; ++i) {
        const corner = i>=2 && i<=6
        const glass = corner && hi>step*7 ? (i===4 ? marine : 0x253f55) : tint
        b.quad(vertex(i,lower,lo),vertex(i+1,lower,lo),
          vertex(i+1,upper,hi),vertex(i,upper,hi),glass)
      }
      for (const [u,r] of [[-.315,.477],[0,.487],[.315,.477]]) {
        const rib = (k,y,s) => at(face,u*k+.0023*s,y,r*k+.006*(1-Math.abs(s)))
        for (let s=-1;s<1;s++) {
          b.quad(rib(lower,lo,s),rib(lower,lo,s+1),rib(upper,hi,s+1),rib(upper,hi,s),metal)
        }
      }
      if (!belt) continue
      for (const t of [.02,.5,.98]) {
        const y = lo+(hi-lo)*t, k = lower+(upper-lower)*t
        for (const side of [-1,1]) {
          const edge = (x,dy) => at(face,.315*x*side*k,y+dy,(.491-.01*x)*k)
          b.quad(edge(0,0),edge(1,0),edge(1,.046),edge(0,.046),cool)
        }
      }
      for (let bay=-4;bay<=4;bay++) {
        const u = bay*.069
        const post = (k,x,y) => at(face,(u+x)*k,y,(.49-.029*Math.abs(u))*k)
        b.quad(post(lower,-.0015,lo),post(lower,.0015,lo),
          post(upper,.0015,hi),post(upper,-.0015,hi),cool)
      }
    }
  }
  // The street-level glass wraps around all four corners. Thin metal fins,
  // stepped granite and tension rods form the double-height entrance.
  b.box(0,.08,0,w*.996,.16,d*.996,granite)
  b.box(0,.192,0,w*.976,.064,d*.976,travertine)
  b.box(0,.252,0,w*.966,.056,d*.966,granite)
  course(.28,5*step,.894,.894,0x24384b)
  course(5*step,7*step,.894,1,sky)
  for (let face=0; face<4; face++) {
    for (let i=-4; i<=4; i++) {
      if (!i) continue
      const x=i*.075
      box(face,x,3.2,.465,.067,5.85,.142,metal)
      box(face,x,1.6,.475,.082,2.75,.048,cool)
      box(face,x,.59,.461,.213,.63,.246,travertine)
      b.beam(at(face,x,4.61,.467),at(face,x,6.1,.49),.044,pearl)
    }
    for (const y of [1.56,3.05,4.78,5.82]) {
      box(face,0,y,.472,w*.616,.066,.18,metal)
      box(face,0,y-.036,.466,w*.60,.018,.038,0xffe4bd,true)
    }
    for (const side of [-1,1]) {
      box(face,side*.183,1.31,.457,.09,2.12,.104,metal)
      box(face,side*.137,.96,.447,.038,1.43,.042,cool)
      box(face,side*.062,.93,.446,.04,1.34,.054,metal)
      b.beam(at(face,side*.142,2.87,.471),at(face,side*.142,1.69,.495),.022,metal)
      b.beam(at(face,side*.27,2.87,.471),at(face,side*.27,1.69,.495),.022,metal)
    }
    box(face,0,1.63,.473,w*.59,.047,.621,0x598492)
    box(face,0,1.63,.498,w*.59,.082,.055,pearl)
    for (let i=-5; i<=5; i++) box(face,i*.057,1.588,.473,.043,.062,.595,cool)
  }

  // Shaft taper and vent heights expressed in curtain-wall modules.
  const levels = [
    [7,1],[9,1,grille],[31,1,lagoon],[33,.981,grille],
    [52,.981,lagoon],[54,.952,grille],[65,.952,sky],[67,.914,grille],
    [77,.914,lagoon],[79,.862,grille],[84,.834,sky],[86,.79,grille],
  ]
  for (let i=1; i<levels.length; ++i) {
    const [a,lo] = levels[i-1], [c,hi,tint] = levels[i]
    course(a*step,c*step,lo,hi,tint,tint===grille)
  }

  // Recessed mechanical room and the light well behind the open crown.
  const crown = 86*step
  b.box(0,crown+.047,0,w*.653,.094,d*.653,charcoal)
  b.box(0,crown+1.54,0,w*.496,2.94,d*.496,grille)
  b.box(0,crown+3.06,0,w*.507,.116,d*.507,metal)
  b.cylinder(0,crown+3.41,0,1.35,1.40,.58,cool,20)
  b.cylinder(0,crown+3.72,0,1.17,1.17,.056,charcoal,20)
  for (const x of [-1,1]) for (const z of [-1,1]) {
    b.box(x*1.94,crown+3.26,z*1.94,.9,.29,.85,metal)
    b.cylinder(x*1.94,crown+3.42,z*1.94,.315,.325,.045,charcoal,12)
  }

  // Eight tapered blade sections on each face. Their tips sweep inward
  // and the lit inner facets remain visible when looking up from below.
  for (let face=0; face<4; ++face) {
    for (const y of [.17,.58,1.1]) {
      box(face,0,crown+y,.368,w*.52,.046,.066,pearl)
      box(face,0,crown+y+.04,.369,w*.52,.041,.067,0xfff7e2,true)
    }
    for (const side of [-1,1]) {
      b.beam(at(face,side*.23,crown+.12,.345),at(face,side*.193,crown+2.88,.247),.096,cool)
      b.beam(at(face,side*.279,crown,.301),at(face,side*.234,crown+1.11,.344),.067,pearl)
    }
    for (let i=0; i<8; ++i) {
      const x=(i-3.5)/14.2
      const edge = Math.abs(x)*4
      const apex = h-1.23*(edge*edge-1/49)
      function blade(t,k) {
        const width = .012*(1-.85*t*t*t)
        const x0 = x*(1-.08*t*t)
        const r=.378-.032*edge*edge-.051*t-.069*t*t*t
        const depth = .062*(1-.97*t*t*t)
        return at(face,x0+(k===0 ? -width : k===1 ? width : 0),crown+(apex-crown)*t,r-(k===2 ? depth : 0))
      }
      for (let j=0;j<5;++j) {
        for (let k=0;k<3;++k) {
          const next=(k+1)%3
          b.quad(blade(j/5,k),blade(j/5,next),blade((j+1)/5,next),blade((j+1)/5,k),
            k===0 ? 0xfff8e2 : k===1 ? pearl : metal,k===0)
        }
      }
    }
  }
}
