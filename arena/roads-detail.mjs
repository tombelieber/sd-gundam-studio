import {
  coachwork, BODY, GLASS, METAL, ROOF, TAXI, HEAD, TAIL, CABIN, BOARD, LED, TRIM, FLANK
} from './roads-body.mjs'

const black=0x121b21, chrome=0xc7d1d4, glass=0x203648, paint=0xe7e5e3

export function saloon() {
  const b=coachwork()
  b.loft([
    [.044,.162,.427,-.438,.032],[.071,.174,.455,-.46,.043],
    [.121,.181,.456,-.461,.053],[.15,.181,.452,-.456,.045],
    [.174,.175,.435,-.447,.045],[.186,.169,.409,-.433,.042]
  ],BODY,paint)
  b.loft([
    [.184,.163,.261,-.367,.028],[.198,.161,.246,-.36,.034],
    [.278,.14,.12,-.264,.032],[.287,.136,.106,-.247,.032]
  ],GLASS,glass)
  b.quad([-.129,.198,.248],[.129,.198,.248],[.112,.278,.122],[-.112,.278,.122],CABIN,0x7c96ad,12)
  b.quad([.128,.198,-.362],[-.128,.198,-.362],[-.108,.278,-.266],[.108,.278,-.266],CABIN,0x7e91a2,12)
  b.loft([
    [.285,.144,.114,-.253,.03],[.294,.141,.11,-.249,.03],
    [.303,.122,.088,-.224,.037]
  ],ROOF,0xd1d4d7)
  b.loft([
    [.174,.177,.247,-.409,.029],[.181,.175,.244,-.407,.029]
  ],METAL,0x839094,false)
  b.loft([
    [.302,.061,-.017,-.106,.008],[.339,.054,-.034,-.096,.009]
  ],TAXI,0xfef1da)
  b.top(0,.3396,-.065,.093,.051,TAXI,0xffffff,3)
  b.end(-.1025,0,.311,.09,.021,TAXI,0xffffff,3)
  b.end(-.462,0,.101,.101,.034,BOARD,0xffffff,2)
  b.end(.457,0,.111,.119,.043,TRIM,black)
  for (const y of [.113,.124,.136,.149]) b.end(.459,0,y,.117,.003,METAL,chrome)
  b.end(.458,0,.074,.111,.025,BOARD,0xe7e9eb)
  for (const s of [-1,1]) {
    const x=s*.164
    b.end(.4567,s*.106,.11,.083,.046,TRIM,black)
    b.end(.458,s*.105,.115,.072,.033,HEAD,0xffefcf)
    b.end(.457,s*.149,.115,.012,.03,HEAD,0xf99440)
    b.end(.455,s*.114,.076,.046,.016,HEAD,0xffe6bc)
    b.end(-.462,s*.11,.104,.088,.048,TRIM,0x48060d)
    b.end(-.465,s*.108,.114,.082,.026,TAIL,0xff170a)
    b.end(-.466,s*.137,.111,.006,.037,TAIL,0xff914f)
    b.side(s,.182,.076,0,.65,.009,METAL,0x565c5b)
    b.side(s,.182,.091,-.043,.184,.059,FLANK,0xffffff,7)
    // Pillars and door seams track the slope of the glass.
    for (const [a,c,w] of [[.228,.099,.016],[-.066,-.072,.016],[-.34,-.229,.034]]) {
      b.quad([x,.186,a],[x,.186,a-w],[s*.145,.287,c-w],[s*.145,.287,c],TRIM,black)
    }
    for(const z of [.002,-.222]) {
      b.side(s,.182,.148,z,.045,.008,METAL,chrome)
      b.side(s,.182,.079,z-.041,.003,.093,TRIM,0x333237)
    }
    b.box(.183*s,.211,.166,.041,.026,.046,BODY,paint)
    b.end(.141,s*.184,.201,.032,.018,GLASS,glass)
    for(const z of [-.296,.286]) b.wheel(s,.18,z,.067)
  }
  // Dark cowl and wipers at the foot of the windshield.
  b.top(0,.188,.266,.288,.028,TRIM,black)
  for (const x of [-.079,.044]) {
    b.quad([x-.052,.205,.238],[x+.064,.202,.243],[x+.064,.206,.24],[x-.052,.209,.235],TRIM,black)
  }
  return b.geometry()
}

export function coach(rail=false) {
  const b=coachwork()
  const x=rail?.183:.245, z=rail?.861:1.141
  const cabin=rail?.846:.815
  b.loft([
    [.061,x-.019,z-.014,-z+.015,.044],[.097,x,z,-z,.048],
    [.31,x,z,-z,.039],[cabin-.077,x-.003,z,-z,.047],
    [cabin-.023,x-.01,z-.006,-z+.01,.045],[cabin,x-.036,z-.031,-z+.036,.035]
  ],BODY,paint)
  b.top(0,cabin+.001,0,2*x-.077,2*z-.108,METAL,rail?0x918f80:0x75808a)
  for (const s of [-1,1]) {
    for (const [floor,h] of [[.176,.185],[.503,.219]]) {
      b.side(s,x+.001,floor,0,2*z-.081,h,TRIM,black)
      b.side(s,x+.003,floor+.011,0,2*z-.098,h-.018,CABIN,0xb6c4ce,4)
      // Separate gasket, sill and thin vent rail on both decks.
      b.side(s,x+.005,floor,0,2*z-.1,.006,METAL,0x939c99)
      b.side(s,x+.005,floor+h-.041,0,2*z-.1,.005,TRIM,black)
      const panels=rail?9:8
      for (let k=0;k<=panels;k++) {
        b.side(s,x+.004,floor,(2*z-.103)*(k/panels-.5),.016,h,TRIM,black)
      }
    }
    b.side(s,x+.003,.374,0,2*z-.10,.117,BOARD,0xf3ede7,rail?5:0)
    b.side(s,x+.005,.084,0,2*z-.10,.012,METAL,0x9199a1)
    b.side(s,x+.005,.139,-z+.18,.22,.039,LED,0xffce80,1)
    for (const zz of [z-.174,rail?-z+.172:.139]) {
      if (s>0 || rail) {
        b.side(s,x+.007,.074,zz,.211,.303,TRIM,black)
        for (const d of [-.052,.052]) b.side(s,x+.009,.105,zz+d,.081,.244,GLASS,glass)
        b.side(s,x+.01,.076,zz,.205,.012,METAL,chrome)
      }
    }
    if (s<0) b.side(s,x+.005,.101,-z+.214,.275,.052,TRIM,0x84919b,6)
    for(const zz of rail?[-.37,.37]:[-.855,-.584,.672]) b.wheel(s,x+.004,zz,rail?.073:.091)
    const front=s*z
    for(const [base,h] of [[.18,.205],[.505,.225]]) {
      b.end(front+s*.004,0,base,x*2-.064,h,TRIM,black)
      const upper=base>.35
      b.end(front+s*.007,0,base+.012,x*2-.084,h-.029,
        upper || s>0 ? CABIN:TRIM,0xc4cdd1,upper?8:s>0?9:10)
      b.end(front+s*.01,0,base+.004,x*2-.082,.006,METAL,0x81898e)
      if (!upper && s>0) for(const x of [-.094,.094]) {
        b.quad([x-.064,base+.014,front+.012],[x+.051,base+.089,front+.012],
               [x+.051,base+.095,front+.012],[x-.064,base+.02,front+.012],TRIM,black)
      }
      b.end(front+s*.01,0,base+.005,.011,h-.014,TRIM,black)
    }
    b.end(front+s*.011,0,.39,x*2-.088,.093,TRIM,black)
    b.end(front+s*.014,0,.401,x*2-.116,.074,LED,0xffc875,1)
    b.end(front+s*.012,0,.097,.116,.036,BOARD,0xffffff,s>0?-1:2)
    b.end(front+s*.006,0,.067,x*2-.059,.018,TRIM,black)
    const head=s>0?HEAD:TAIL
    for (const lamp of [-1,1]) {
      b.end(front+s*.009,lamp*(x-.073),.105,.084,.057,TRIM,black)
      b.end(front+s*.011,lamp*(x-.073),.113,.067,.044,head,s>0?0xffefcd:0xff1909)
    }
    b.box(s*(x+.028),.331,z-.044,.052,.083,.035,TRIM,black)
  }
  if (rail) {
    b.box(0,.896,.542,.205,.087,.052,BOARD,0xffe7a1)
    b.box(0,.886,0,.108,.09,.22,TRIM,black)
    for (const s of [-1,1]) {
      b.quad([-.008,.92,.02*s],[.008,.92,.02*s],[.008,1.216,-.55],[ -.008,1.216,-.55],METAL,0x383c39)
    }
    b.box(0,1.215,-.55,.036,.025,.077,METAL,0x6a767b)
  } else {
    // HK Enviro500 stepped HVAC fairing, twin condenser fans, hatches, safety rails and corner pips.
    b.box(0,.834,.46,.31,.048,.28,BODY,paint)
    b.box(0,.848,.24,.32,.068,.36,METAL,0x6f7b82)
    b.box(0,.845,-.22,.33,.064,.76,METAL,0x58656d)
    for (const zz of [-.44,-.02]) {
      b.top(0,.879,zz,.25,.26,TRIM,0xd8e2e6,11)
    }
    for (const zz of [.78,-.88]) {
      b.box(0,.826,zz,.185,.022,.165,METAL,0x7d8583)
      b.top(0,.838,zz,.145,.125,TRIM,0x3c484e)
    }
    for (const s of [-1,1]) {
      b.box(s*.168,.844,-.22,.012,.042,.68,TRIM,0x29343b)
      b.box(s*.206,.824,0,.012,.018,2.02,TRIM,0x39444b)
      b.end(z+.004,s*.185,.795,.028,.016,HEAD,0xffb85c)
      b.end(-z-.004,s*.185,.795,.028,.016,TAIL,0xff2a14)
    }
  }
  return b.geometry()
}
