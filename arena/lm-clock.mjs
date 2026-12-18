// Former Kowloon–Canton Railway clock tower. The four sides have different
// stair-window openings, beneath a common lantern, dome and lattice mast.
export function build(b) {
  const {w,d,h} = b
  const brick = 0x9e4a38, warm = 0xad5743, darkBrick = 0x833a2c
  const stone = 0xc0b8aa, white = 0xe2ddcf, slate = 0x756b5f
  const iron = 0x252932, bronze = 0x171a1f, window = 0x29394a
  const diameter = Math.min(w,d)
  function block(low,high,span,tint) {
    b.box(0,(low+high)*h*.5,0,w*span,(high-low)*h,d*span,tint)
  }
  function post(bottom,top,rb,rt,tint,sides=8) {
    b.cylinder(0,h*(bottom+top)*.5,0,rt*diameter,rb*diameter,(top-bottom)*h,tint,sides,Math.PI/sides)
  }
  function face(i) {
    const sin = [0,1,0,-1][i], cos = [1,0,-1,0][i]
    const depth = (i%2 ? w : d)*.394
    return (x,y,r) => [x*cos+(depth+r)*sin,y,-x*sin+(depth+r)*cos]
  }

  block(0,.021,.963,slate)
  block(.021,.034,.94,stone)
  block(.034,.581,.788,brick)
  // Dressed granite quoins continue uninterrupted up to the cornice.
  for (const i of [-1,1]) for (const j of [-1,1]) {
    b.box(i*w*.315,h*.307,j*d*.315,w*.264,h*.557,d*.264,stone)
  }
  for (let i=0;i<4;++i) {
    const at = face(i)
    const panel = (x,y,r,dx,dy,tint,light=false) => {
      b.quad(at(x-dx*.5,y-dy*.5,r),at(x+dx*.5,y-dy*.5,r),
        at(x+dx*.5,y+dy*.5,r),at(x-dx*.5,y+dy*.5,r),tint,light)
    }
    function opening(y,dx,dy,door) {
      panel(0,y,.022,dx+.076,dy+.076,stone)
      panel(0,y,.026,dx+.028,dy+.024,bronze)
      panel(0,y,.029,dx,dy,door ? 0x553026 : window)
      const cols = door ? 5 : 3
      for (let j=1;j<cols;++j) panel((j/cols-.5)*dx,y,.032,.009,dy,iron)
      if (!door) {
        for (let j=1;j<5;++j) panel(0,y+(j/5-.5)*dy,.034,dx,.009,iron)
      }
      b.box(...at(0,y-dy*.5-.027,.04),dx+.094,.041,.063,white,i*Math.PI/2)
    }
    if (i===0 || i===3) {
      opening(h*.074,.246,h*.079,true)
      opening(h*.22,.225,.34,false)
      opening(h*.329,.225,.34,false)
      opening(h*.403,.225,.27,false)
      b.tri(at(-.146,h*.119,.026),at(.146,h*.119,.026),at(0,h*.133,.026),darkBrick)
    } else if (i===2) opening(h*.29,.225,.27,false)
    // Three narrow windows are set just below the projecting stone ledge.
    panel(0,h*.552,.024,.528,h*.045,stone)
    for (const side of [-1,0,1]) {
      const x=side*.166
      panel(x,h*.552,.029,.135,h*.037,window)
      for (let j=-1;j<=1;j++) panel(x,h*.552+j*.073,.033,.135,.011,iron)
      panel(x,h*.552,.035,.009,h*.037,iron)
    }
    dial(b,at,h*.476,diameter*.147)
  }
  for (const [low,high,span,tint] of [
    [.575,.583,.916,slate],[.583,.59,.95,stone],[.59,.598,.993,white],
    [.598,.608,.858,white],[.608,.64,.827,warm],[.64,.646,.881,white],
  ]) block(low,high,span,tint)
  for (const i of [-1,1]) for (const j of [-1,1]) {
    b.box(i*w*.31,h*.62,j*d*.31,w*.226,.041*h,d*.226,white)
    b.box(i*w*.254,h*.665,j*d*.254,w*.186,.039*h,d*.186,stone)
  }

  // Octagonal lantern. The brick drum has pale columns at the eight corners.
  post(.64,.683,.353,.353,brick)
  post(.683,.69,.378,.374,white)
  post(.69,.767,.313,.313,warm)
  post(.767,.781,.351,.367,white)
  post(.781,.789,.365,.367,stone)
  post(.789,.815,.313,.313,brick)
  post(.815,.824,.307,.312,white)
  for (let i=0;i<8;++i) {
    const angle = (i+.5)*Math.PI/4
    const x = diameter*.317*Math.sin(angle), z = diameter*.317*Math.cos(angle)
    b.cylinder(x,.729*h,z,.027,.033,.081*h,white,8)
    b.box(x,.762*h,z,.085,.052,.085,stone,angle)
    b.box(x,.799*h,z,.073,.197,.073,white,angle)
    if (i%2===0) {
      const center = face(i/2)
      b.box(...center(0,h*.71,-.128),.15,h*.04,.035,iron,i*Math.PI*.25)
    }
  }

  // White segmented cupola and the open, triangulated signal mast.
  post(.824,.843,.277,.265,white,16)
  post(.843,.858,.265,.22,white,16)
  post(.858,.866,.22,.15,white,16)
  post(.866,.874,.15,.033,white,16)
  post(.874,.88,.052,.036,bronze)
  const foot=.88*h
  for (let side=0;side<4;++side) {
    const angle = side*Math.PI*.5
    const mast = (x,y) => {
      const r = .038-.008*y
      return [r*(Math.cos(angle)+x*Math.sin(angle)),foot+(h-foot-.025)*y,
        r*(-Math.sin(angle)+x*Math.cos(angle))]
    }
    b.beam(mast(-1,0),mast(-1,1),.010,iron)
    for (let j=0;j<7;++j) {
      const t=j/7
      b.quad(mast(-1,t),mast(1,t),mast(1,t+.012),mast(-1,t+.012),iron)
      b.quad(mast(-1,t),mast(-1,t+.009),mast(1,t+.142),mast(1,t+.133),iron)
    }
  }
  post(.997,1,.04,.01,iron,8)
}

function dial(b,at,y,r) {
  const dark = 0x151b22, ivory = 0xdce2db, glass = 0x748885
  const polar = (t,k,z) => at(Math.sin(t)*r*k,y+Math.cos(t)*r*k,z)
  const point = (x,v,z) => at(x*r,y+v*r,z)
  function stroke(x0,y0,x1,y1,size,z,tint=dark,lamp=false) {
    const dx = x1-x0,dy = y1-y0
    const scale = .5*size/Math.hypot(dx,dy)
    const a = -dy*scale, c = dx*scale
    b.quad(point(x0+a,y0+c,z),point(x0-a,y0-c,z),
      point(x1-a,y1-c,z),point(x1+a,y1+c,z),tint,lamp)
  }
  const center = at(0,y,.047)
  for (let i=0; i<36; ++i) {
    const a = i*Math.PI/18,c = (i+1)*Math.PI/18
    const rim = (lo,hi,z0,z1,tint) => b.quad(
      polar(a,lo,z0),polar(c,lo,z0),polar(c,hi,z1),polar(a,hi,z1),tint)
    rim(1.19,1.19,.006,.041,0xc2bbae)
    rim(.97,1.19,.041,.041,ivory)
    rim(.89,.983,.044,.044,dark)
    b.tri(center,polar(a,.90,.047),polar(c,.90,.047),glass,true)
  }
  // Roman numerals, with the traditional four-stroke IIII.
  const numerals = ['XII','I','II','III','IIII','V','VI','VII','VIII','IX','X','XI']
  for (let i=0;i<12;++i) {
    const ca=Math.cos(i*Math.PI/6), sa=Math.sin(i*Math.PI/6)
    const text=numerals[i]
    const glyph=(x0,x1,weight) => stroke(
      .593*sa+x0*ca,.593*ca-x0*sa,.89*sa+x1*ca,.89*ca-x1*sa,weight,.056)
    for (let j=0; j<text.length; ++j) {
      const x=(j-(text.length-1)*.5)*.092
      if (text[j]==='I') glyph(x,x,.04)
      else {
        const span=text[j]==='X' ? .041 : 0
        glyph(x-span,x+.043,.026)
        glyph(x+span,x-.043,.042)
      }
    }
  }
  // The small silver star and the concentric black minute ring.
  for (let i=0;i<16;++i) {
    const a=i*Math.PI/8, c=(i+1)*Math.PI/8
    const r0=i%2 ? .347 : .581, r1=i%2 ? .581 : .347
    const x0=r0*Math.sin(a),y0=r0*Math.cos(a),x1=r1*Math.sin(c),y1=r1*Math.cos(c)
    stroke(x0,y0,x1,y1,.049,.053)
    stroke(x0,y0,x1,y1,.017,.055,ivory,true)
    const edge = i*Math.PI/8, next=(i+1)*Math.PI/8
    b.quad(polar(edge,.58,.052),polar(next,.58,.052),
      polar(next,.62,.052),polar(edge,.62,.052),dark)
  }
  for (let i=0;i<60;++i) {
    const a=i*Math.PI/30
    b.quad(polar(a-.014,.925,.045),polar(a+.014,.925,.045),
      polar(a+.014,.956,.045),polar(a-.014,.956,.045),ivory)
  }
  stroke(.13,-.084,-.44,.277,.079,.063)
  stroke(-.15,-.075,.74,.392,.052,.067)
}
