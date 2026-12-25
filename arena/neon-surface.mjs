import {
  DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4
} from 'three'

const vertexShader= /* glsl */`
  attribute vec4 stock,locationScale,streetEdge,tenancy,pigment;
  uniform vec2 draft;
  uniform float time;
  varying vec4 face;
  varying vec3 place,lightColor;
  varying vec4 identity;
  #include <fog_pars_vertex>
  void main() {
    vec2 side=streetEdge.xy;
    vec2 front=vec2(side.y,-side.x);
    vec3 local=position;
    if(stock.z>29.5 && stock.z<39.5){
      local.x*=streetEdge.z;
      local.y+=1.791+.22*tenancy.y;
    }else if(stock.z>19.5 && stock.z<29.5){
      local.y=tenancy.z+local.y*locationScale.w;
      local.z*=tenancy.w;
      // The gantry is bolted to the party wall. Keep the electrical
      // installation slightly skewed relative to the adjoining masonry.
      local.x+=streetEdge.z*(.17-.32*tenancy.y)+.017*tenancy.y*local.y;
    }else{
      if(stock.z==5.||stock.z==17.){
        float roll=step(.68,fract(tenancy.x*.67+tenancy.y))*.9;
        local.z=mix(local.z,.99+.12*(local.z-.8),roll);
        local.y=mix(local.y,.75-.05*(.75-local.y),roll);
      }
      local.x*=streetEdge.z;
      local.z*=streetEdge.w;
      local.y*=.947+.121*tenancy.y;
    }
    vec2 xz=locationScale.xz+front*local.x+side*local.z;
    face=stock;
    if(stock.z>=50.){
      float phase=tenancy.y*41.+sign(position.x)*.83;
      float swing=.006+.003*sin(time*3.68+phase)+.002*sin(time*1.17+phase*.78);
      vec2 angle=clamp(draft,vec2(-16.),vec2(16.))*swing;
      float drop=max(0.,.727-position.y)*(.947+.121*tenancy.y);
      xz+=angle*drop;
      local.y+=.5*dot(angle,angle)*drop;
      face.z-=50.;
    }else if(stock.z==5. || stock.z==17.){
      float wave=sin(position.x*12.+time*4.3+tenancy.y*19.);
      float lip=smoothstep(.85,1.57,local.z/streetEdge.w);
      local.y+=wave*lip*min(.008,length(draft)*.00048);
    }
    place=vec3(xz.x,locationScale.y+local.y,xz.y);
    lightColor=pigment.xyz;
    identity=vec4(tenancy.xy,pigment.w,local.y);
    vec4 mvPosition=viewMatrix*vec4(place,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }
`

const fragmentShader= /* glsl */`
  uniform sampler2D lettering, streetLight;
  uniform vec4 climate,streetRect;
  uniform vec3 sun;
  uniform float time,relief;
  varying vec4 face;
  varying vec3 place,lightColor;
  varying vec4 identity;
  #include <fog_pars_fragment>

  float noise(vec2 coord){
    vec3 p=fract(vec3(coord.xyx)*vec3(.1031,.103,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  vec4 atlas(vec2 coord,vec2 origin,vec2 size){
    vec2 tile=vec2(512.*mod(identity.x,4.),340.*floor(identity.x*.25));
    vec2 uv=(vec2(3.)+tile+origin+coord*size)/2048.;
    return texture2D(lettering,vec2(uv.x,1.-uv.y));
  }
  float extent(vec3 c){return max(c.r,max(c.g,c.b));}
  float stripe(float t,float sharp){
    return 1.-smoothstep(.04,.04+sharp+min(.32,fwidth(t)),abs(fract(t)-.5));
  }
  void main() {
    float cloud=climate.x,night=climate.y,wet=climate.z,lightning=climate.w;
    float on=max(smoothstep(.23,.77,night),.52*cloud);
    int k=int(floor(face.z+.5));
    float seed=identity.y;
    vec2 st=face.xy;
    vec3 eye=normalize(cameraPosition-place);
    vec3 normal=normalize(cross(dFdx(place),dFdy(place))+vec3(.0000000001));
    float facing=abs(dot(eye,normal));
    float glancing=(1.-facing)*(1.-facing);
    vec2 surface=place.xz+vec2(place.y*.453,-place.y*1.26);
    float patina=noise(floor(219.*surface)+identity.x);
    float variation=.9+patina*.10;
    vec2 speckle=place.xz+vec2(-place.y*.619,place.y*.738);
    float pits=noise(floor(speckle*440.)+seed);
    float sky=clamp(.5+.5*normal.y,0.,1.);
    vec3 gas=lightColor;
    vec3 enamel=mix(vec3(.082,.092,.091),gas*.126+.018,.73);
    vec3 outColor=enamel;
    vec3 glow=vec3(0.);
    vec3 pool=texture2D(streetLight,(place.xz-streetRect.xy)/streetRect.zw).rgb;
    float gleam=0.;
    vec3 warm=mix(vec3(1.,.474,.161),vec3(.6,.85,1.),smoothstep(.64,.9,seed));
    float closeScript=1.-smoothstep(3.,6.1,length(cameraPosition-place));
    closeScript*=relief;
    if(k==20){
      vec4 sign=atlas(st,vec2(1.),vec2(161.,331.));
      if(sign.a<.37)discard;
      vec3 paint=sign.rgb;
      float lit=smoothstep(.021,.43,extent(paint));
      float cycle=seed<.03?.94+.06*sin(time*6.+seed*44.):1.;
      float ceramic=smoothstep(.083,.41,min(paint.r,min(paint.g,paint.b)));
      glow=paint*(.16+lit*(.49+2.12*on)*cycle)*mix(1.,.23,ceramic);
      if(abs(identity.x-12.)<.1 && st.x<.474 && st.y>.067 && st.y<.818){
        glow*=1.-closeScript*.91;
        paint*=1.-closeScript*.79;
      }
      outColor=paint*.39+enamel*.28;
      gleam=.15;
    }else if(k==0){
      // The far wall remains in partial shadow behind the lit counter.
      vec3 glass=atlas(st,vec2(167.,91.),vec2(337.,237.)).rgb;
      float falloff=.39+.61*smoothstep(.06,.4,st.x)*smoothstep(.03,.38,1.-st.x);
      glow=glass*falloff*(.64+.37*on);
      outColor=glass*.46;
      gleam=.28;
    }else if(k==1){
      vec3 printInk=atlas(st,vec2(167.,1.),vec2(337.,81.)).rgb;
      outColor=printInk*.82;
      float halo=pow(max(.0,1.-st.y),2.);
      glow=printInk*(.31+on*(.81+halo*.43));
      gleam=.26;
    }else if(k==2){
      vec2 line=abs(fract(vec2(place.x+place.z,place.y)*vec2(16.,22.))-.5);
      outColor=mix(vec3(.17,.212,.2),vec3(.399,.334,.278),seed);
      outColor*=.69+.31*smoothstep(.0,.12,min(line.x,line.y));
      gleam=.37;
    }else if(k==4){
      float rib=stripe(st.x*42.,.34);
      float grime=smoothstep(.12,.62,st.y);
      float gutter=smoothstep(.76,.98,st.y);
      float finish=fract(seed*7.31);
      vec3 sheet=finish<.26 ? vec3(.078,.175,.142) : finish<.54 ? vec3(.135,.152,.168) : finish<.78 ? vec3(.210,.115,.082) : vec3(.188,.182,.165);
      outColor=mix(sheet,enamel,.24)*(.34+.42*grime+.46*rib)*(1.-.34*gutter);
      gleam=.28+.66*rib+.16*wet;
    }else if(k==5){
      float bandCount=7.+floor(seed*9.);
      float fabric=step(.52,fract(st.x*bandCount));
      float tone=fract(seed*11.73);
      vec3 pri=tone<.25 ? vec3(.062,.275,.195) : tone<.50 ? vec3(.36,.075,.068) : tone<.75 ? vec3(.082,.182,.355) : vec3(.46,.28,.085);
      vec3 sec=tone<.25 ? vec3(.69,.63,.51) : tone<.50 ? vec3(.70,.63,.52) : tone<.75 ? vec3(.68,.71,.73) : vec3(.14,.16,.18);
      vec3 cloth=mix(pri,sec,fabric);
      outColor=mix(cloth,enamel*.82,.18);
      outColor*=1.-.34*stripe(st.x*(2.*bandCount),.07);
      outColor*=.90+.18*pits;
      gleam=.22+.34*wet;
      glow=warm*(.042+.068*on)*(.55+.45*(1.-st.y));
    }else if(k==6){
      glow=warm*(1.32+1.12*on);
    }else if(k==7){
      outColor=vec3(.5,.31,.108);gleam=1.2;
      glow=warm*.05;
    }else if(k==8){
      outColor=mix(vec3(.302,.313,.305),vec3(.647,.67,.632),st.y);
      outColor*=1.-.36*step(.81,st.x)*stripe(st.y*32.,.24);
      gleam=.47;
    }else if(k==9){
      vec3 board=atlas(st,vec2(170.,178.),vec2(78.,139.)).rgb;
      outColor=board*.73;
      glow=board*.27*warm;
    }else if(k==10){
      vec2 p=st-.5;
      float r=length(p);
      if(r>.49)discard;
      float theta=atan(p.y,p.x)+(.31-1.13*r)+time*mix(0.,4.+seed*2.,step(.25,seed));
      outColor=vec3(.025+.08*smoothstep(.09,.63,sin(theta*5.)));
      if(r<.07||abs(p.x)<.012||abs(p.y)<.012)outColor=vec3(.156,.168,.178);
      outColor+=stripe(r*15.,.04)*.133;
      gleam=.32;
    }else if(k==11){
      float label=step(.32,st.y)*step(st.y,.78);
      float glass=pow(max(cos(st.x*9.-2.1),0.),19.);
      float edge=step(.945,fract(st.y*4.));
      float stamp=step(.55,fract(st.y*18.))*step(.79,fract(st.x*15.));
      outColor=mix(vec3(.036,.097,.063),vec3(.212,.049,.026),seed);
      outColor=mix(outColor,vec3(.7,.553,.279)*(.64-.23*stamp+.31*edge),label);
      gleam=.31;
      glow=outColor*warm*.31+glass*vec3(.231,.121,.054);
    }else if(k==12){
      float w=(1.-.38*stripe(place.y*78.,.11))*(.4+.6*facing);
      glow=vec3(1.,.103,.02)*(.27+.81*on)*w;
      outColor=vec3(.56,.068,.015);
    }else if(k==13){
      float wood=1.-.49*stripe(place.y*48.,.053);
      wood*=.92+.08*sin(place.y*3951.)+.12*noise(floor(surface*vec2(97.,503.)));
      float rung=step(.84,fract(st.x*6.));
      wood*=1.-.22*rung-.19*stripe(st.x*31.,.086)*rung;
      wood*=.68+.32*sin(st.x*4.1+.98);
      outColor=vec3(.515,.194,.048)*wood;
      glow=vec3(.92,.415,.103)*wood*(.112+.17*sky);
      gleam=.05;
    }else if(k==14){
      outColor=vec3(.77,.019,.009);
      glow=outColor*.186;
      gleam=.31;
    }else if(k==15||k==16){
      outColor=k==15 ? vec3(.927,.796,.527) : vec3(.992,.436,.042);
      float crease=k==15 ? .8+.2*sin(st.x*37.7) : .9+.1*sin(st.x*25.1);
      outColor*=crease*(.583+.29*sky);
      glow=outColor*vec3(.55,.337,.129)*(.56+.43*sky);
      gleam=.14;
    }else if(k==40||k==41){
      // Contact darkening under the fixed jars and steamer bases is
      // expressed in the worktop UVs. No shadow pass for small goods.
      gleam=.16;
      float ink=1.;
      float scuff=noise(floor(surface*vec2(517.,41.)));
      if(normal.y>.82){
        if(k==40){
          vec2 tray=vec2((st.x-.1194)*6.3898,(st.y-.5956)*1.76);
          tray.x-=clamp(floor(tray.x+.5),0.,4.);
          ink=.18+.82*smoothstep(.34,.57,length(tray));
          vec2 sauce=vec2((st.x-.846)*15.9,(st.y-.432)*4.3);
          sauce.x-=clamp(floor(sauce.x+.5),0.,2.);
          ink*=.33+.67*smoothstep(.27,.66,length(sauce));
        }else{
          vec2 jar=vec2((st.x-.0633)*9.608,(st.y-.633)*1.92);
          jar.x=fract(jar.x+.5)-.5;
          ink=.19+.81*smoothstep(.22,.51,length(jar));
        }
      }
      float metal=(.67+.08*sin(st.y*215.)+.34*scuff)*ink;
      outColor=vec3(.327,.292,.253)*metal;
      glow=vec3(.12,.084,.058)*metal;
    }else if(k==18){
      outColor=mix(vec3(.041,.123,.031),vec3(.181,.328,.059),seed);
      gleam=.48;
    }else if(k==19){
      outColor=vec3(.34,.189,.088);
    }else if(k>=30){
      vec3 iron=vec3(.08,.092,.098);
      float rust=smoothstep(.54,.95,patina)*smoothstep(.38,1.,pits);
      outColor=mix(iron,vec3(.193,.064,.026),rust);
      gleam=.68;
      if(k==30 && normal.y>.88){
        vec2 grill=abs(fract(st*vec2(46.,13.))-.5);
        float gap=max(grill.x,grill.y);
        if(gap<.37)discard;
        outColor+=.035*wet;
      }
      if(k==31)outColor+=.082;
      if(k==32)outColor+=vec3(.19,.119,.04);
      if(k==33)outColor*=.13;
      if(k==34)outColor=vec3(.207,.25,.236);
      if(k==35){
        outColor=vec3(.73,.58,.028);
        outColor*=1.-.86*step(.63,fract((st.x+st.y)*3.));
      }
      if(k==37)glow=vec3(1.7,.036,.012);
      glow+=gas*(.025+.14*on)*(.27+glancing*.36);
    }else if(k>=23){
      vec3 rim=mix(gas.gbr,vec3(.83,.94,.97),.48);
      if(abs(identity.x-11.)<.1)rim=vec3(.09,1.,.34);
      if(abs(identity.x-12.)<.1)rim=vec3(1.,.33,.047);
      glow=((k==23||k==25)?gas:rim)*(1.06+on*3.3);
      if(k>=25){
        if(closeScript<=.01)discard;
        glow*=closeScript;
      }
      outColor=vec3(.65);
    }else{
      // Folded steel, corroded clamp plates, brass and iron.
      float rust=smoothstep(.65,.96,patina)*step(.69,seed)*.18*pits;
      outColor=mix(vec3(.113,.132,.138),vec3(.181,.06,.023),rust);
      gleam=(.54-.24*rust);
    }
    float direct=max(dot(normal,sun),0.);
    vec3 indirect=mix(vec3(.48,.52,.57),vec3(.065,.105,.188),on);
    vec3 sunlight=vec3(1.,.817,.604)*mix(.69,.045,on)*(1.-.88*cloud);
    vec3 diffuse=indirect*(.61+.67*sky)+sunlight*direct+vec3(.65,.86,1.)*lightning;
    float shade=smoothstep(.0,.21,identity.w);
    float fresnel=glancing*.87+.12;
    vec3 fill=pool*(.13+1.75*on)*mix(1.,.29,smoothstep(1.,8.,identity.w));
    float gloss=(wet+.38)*gleam*fresnel;
    vec3 specular=gloss*(.29*indirect+fill*.56+sunlight*pow(max(dot(reflect(-eye,normal),sun),.0),23.));
    vec3 lit=((diffuse+fill)*outColor+specular)*(.59+.41*shade)*variation;
    if(k==3 || k==4 || k==21)lit*=mix(.83,1.12,pits);
    vec3 col=(lit+glow)*face.w;
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

export function marketSurface(texture,lighting) {
  const uniforms={
    ...UniformsUtils.clone(UniformsLib.fog),
    lettering:{value:texture},streetLight:{value:lighting.texture},
    streetRect:{value:new Vector4(...lighting.rect)},
    climate:{value:new Vector4()},sun:{value:new Vector3(0,1,0)},time:{value:0},draft:{value:new Vector2()},relief:{value:0}
  }
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update !== WebGPU.Node.prototype.update ? n.update.bind(n) : null; if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev?.(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uLettering = texSync(uniforms.lettering)
    const uStreetLight = texSync(uniforms.streetLight)
    const uStreetRect = uSync(uniforms.streetRect, new Vector4(0, 0, 1, 1))
    const uClimate = uSync(uniforms.climate, new Vector4())
    const uSun = uSync(uniforms.sun, new Vector3(0, 1, 0))
    const uTime = uSync(uniforms.time, 0)
    const uDraft = uSync(uniforms.draft, new Vector2())
    const uRelief = uSync(uniforms.relief, 0)

    const stock = TSL.attribute('stock', 'vec4')
    const locScale = TSL.attribute('locationScale', 'vec4')
    const stEdge = TSL.attribute('streetEdge', 'vec4')
    const tenancy = TSL.attribute('tenancy', 'vec4')
    const pigment = TSL.attribute('pigment', 'vec4')

    const vFace = stock.toVarying('vMkFace')
    const vPlace = TSL.vec3(0).toVarying('vMkPlace')
    const vLight = pigment.xyz.toVarying('vMkLight')
    const vId = TSL.vec4(0).toVarying('vMkId')

    const mat = new WebGPU.MeshBasicNodeMaterial({ side: DoubleSide, fog: true })
    mat.positionNode = TSL.Fn(() => {
      const side = stEdge.xy
      const front = TSL.vec2(side.y, side.x.negate())
      const local = TSL.positionGeometry.toVar()
      const sz = stock.z.toVar()
      TSL.If(sz.greaterThan(29.5).and(sz.lessThan(39.5)), () => {
        local.x.mulAssign(stEdge.z)
        local.y.addAssign(TSL.float(1.791).add(tenancy.y.mul(0.22)))
      }).ElseIf(sz.greaterThan(19.5).and(sz.lessThan(29.5)), () => {
        local.y.assign(tenancy.z.add(local.y.mul(locScale.w)))
        local.z.mulAssign(tenancy.w)
        local.x.addAssign(stEdge.z.mul(TSL.float(0.17).sub(tenancy.y.mul(0.32))).add(tenancy.y.mul(0.017).mul(local.y)))
      }).Else(() => {
        TSL.If(sz.equal(5.0).or(sz.equal(17.0)), () => {
          const roll = TSL.step(0.68, TSL.fract(tenancy.x.mul(0.67).add(tenancy.y))).mul(0.9)
          local.z.assign(TSL.mix(local.z, TSL.float(0.99).add(local.z.sub(0.8).mul(0.12)), roll))
          local.y.assign(TSL.mix(local.y, TSL.float(0.75).sub(TSL.float(0.75).sub(local.y).mul(0.05)), roll))
        })
        local.x.mulAssign(stEdge.z)
        local.z.mulAssign(stEdge.w)
        local.y.mulAssign(TSL.float(0.947).add(tenancy.y.mul(0.121)))
      })
      const xz = locScale.xz.add(front.mul(local.x)).add(side.mul(local.z)).toVar()
      const faceOut = stock.toVar()
      TSL.If(sz.greaterThanEqual(50.0), () => {
        const phase = tenancy.y.mul(41.0).add(TSL.sign(TSL.positionGeometry.x).mul(0.83))
        const swing = TSL.float(0.006).add(TSL.sin(uTime.mul(3.68).add(phase)).mul(0.003)).add(TSL.sin(uTime.mul(1.17).add(phase.mul(0.78))).mul(0.002))
        const angle = TSL.clamp(uDraft, TSL.vec2(-16), TSL.vec2(16)).mul(swing)
        const drop = TSL.max(0.0, TSL.float(0.727).sub(TSL.positionGeometry.y)).mul(TSL.float(0.947).add(tenancy.y.mul(0.121)))
        xz.addAssign(angle.mul(drop))
        local.y.addAssign(TSL.dot(angle, angle).mul(0.5).mul(drop))
        faceOut.z.subAssign(50.0)
      }).ElseIf(sz.equal(5.0).or(sz.equal(17.0)), () => {
        const wave = TSL.sin(TSL.positionGeometry.x.mul(12.0).add(uTime.mul(4.3)).add(tenancy.y.mul(19.0)))
        const lip = TSL.smoothstep(0.85, 1.57, local.z.div(stEdge.w))
        local.y.addAssign(wave.mul(lip).mul(TSL.min(0.008, TSL.length(uDraft).mul(0.00048))))
      })
      vFace.assign(faceOut)
      const wp = TSL.vec3(xz.x, locScale.y.add(local.y), xz.y)
      vPlace.assign(wp)
      vId.assign(TSL.vec4(tenancy.xy, pigment.w, local.y))
      return wp
    })()

    const noise2 = (coord) => {
      const p = TSL.fract(coord.xyx.mul(TSL.vec3(0.1031, 0.103, 0.0973))).toVar()
      p.addAssign(TSL.dot(p, p.yzx.add(33.33)))
      return TSL.fract(p.x.add(p.y).mul(p.z))
    }
    const atlas = (coord, origin, size) => {
      const tile = TSL.vec2(TSL.mod(vId.x, 4.0).mul(512.0), TSL.floor(vId.x.mul(0.25)).mul(340.0))
      const uvA = TSL.vec2(3.0).add(tile).add(origin).add(coord.mul(size)).div(2048.0)
      return uLettering.sample(TSL.vec2(uvA.x, TSL.float(1).sub(uvA.y))).level(0)
    }
    const extent = (c) => TSL.max(c.r, TSL.max(c.g, c.b))

    mat.colorNode = TSL.Fn(() => {
      const cloud = uClimate.x, night = uClimate.y, wet = uClimate.z, lightning = uClimate.w
      const on = TSL.max(TSL.smoothstep(0.23, 0.77, night), cloud.mul(0.52))
      const k = TSL.floor(vFace.z.add(0.5))
      const seed = vId.y
      const st = vFace.xy
      const fwSt = TSL.fwidth(st).toVar()
      const fwPlaceY = TSL.fwidth(vPlace.y).toVar()
      const stripe = (t, sharp, fwT) => TSL.float(1).sub(TSL.smoothstep(0.04, TSL.float(0.04).add(sharp).add(TSL.min(0.32, fwT)), TSL.abs(TSL.fract(t).sub(0.5))))
      const eye = TSL.normalize(TSL.cameraPosition.sub(vPlace))
      const nrm = TSL.normalize(TSL.cross(TSL.dFdx(vPlace), TSL.dFdy(vPlace)).add(TSL.vec3(1e-10))).toVar()
      const facing = TSL.abs(TSL.dot(eye, nrm))
      const glancing = TSL.float(1).sub(facing).mul(TSL.float(1).sub(facing))
      const surf = vPlace.xz.add(TSL.vec2(vPlace.y.mul(0.453), vPlace.y.mul(-1.26)))
      const patina = noise2(TSL.floor(surf.mul(219.0)).add(vId.x))
      const variation = TSL.float(0.9).add(patina.mul(0.10))
      const speckle = vPlace.xz.add(TSL.vec2(vPlace.y.mul(-0.619), vPlace.y.mul(0.738)))
      const pits = noise2(TSL.floor(speckle.mul(440.0)).add(seed))
      const sky = TSL.clamp(TSL.float(0.5).add(nrm.y.mul(0.5)), 0, 1)
      const gas = vLight
      const enamel = TSL.mix(TSL.vec3(0.082, 0.092, 0.091), gas.mul(0.126).add(0.018), 0.73)
      const outColor = enamel.toVar()
      const glow = TSL.vec3(0).toVar()
      const pool = uStreetLight.sample(vPlace.xz.sub(uStreetRect.xy).div(uStreetRect.zw)).rgb
      const gleam = TSL.float(0).toVar()
      const warm = TSL.mix(TSL.vec3(1.0, 0.474, 0.161), TSL.vec3(0.6, 0.85, 1.0), TSL.smoothstep(0.64, 0.9, seed))
      const closeScript = TSL.float(1).sub(TSL.smoothstep(3.0, 6.1, TSL.length(TSL.cameraPosition.sub(vPlace)))).mul(uRelief)

      TSL.If(k.equal(20), () => {
        const s = atlas(st, TSL.vec2(1, 1), TSL.vec2(161, 331))
        TSL.If(s.a.lessThan(0.37), () => { TSL.Discard() })
        const paint = s.rgb.toVar()
        const lit = TSL.smoothstep(0.021, 0.43, extent(paint))
        const cycle = TSL.select(seed.lessThan(0.03), TSL.float(0.94).add(TSL.sin(uTime.mul(6).add(seed.mul(44))).mul(0.06)), TSL.float(1))
        const ceramic = TSL.smoothstep(0.083, 0.41, TSL.min(paint.r, TSL.min(paint.g, paint.b)))
        glow.assign(paint.mul(TSL.float(0.16).add(lit.mul(TSL.float(0.49).add(on.mul(2.12))).mul(cycle))).mul(TSL.mix(1.0, 0.23, ceramic)))
        TSL.If(TSL.abs(vId.x.sub(12.0)).lessThan(0.1).and(st.x.lessThan(0.474)).and(st.y.greaterThan(0.067)).and(st.y.lessThan(0.818)), () => {
          glow.mulAssign(TSL.float(1).sub(closeScript.mul(0.91)))
          paint.mulAssign(TSL.float(1).sub(closeScript.mul(0.79)))
        })
        outColor.assign(paint.mul(0.39).add(enamel.mul(0.28)))
        gleam.assign(0.15)
      }).ElseIf(k.equal(0), () => {
        const g = atlas(st, TSL.vec2(167, 91), TSL.vec2(337, 237)).rgb
        const falloff = TSL.float(0.39).add(TSL.smoothstep(0.06, 0.4, st.x).mul(TSL.smoothstep(0.03, 0.38, TSL.float(1).sub(st.x))).mul(0.61))
        glow.assign(g.mul(falloff).mul(TSL.float(0.64).add(on.mul(0.37))))
        outColor.assign(g.mul(0.46))
        gleam.assign(0.28)
      }).ElseIf(k.equal(1), () => {
        const ink = atlas(st, TSL.vec2(167, 1), TSL.vec2(337, 81)).rgb
        outColor.assign(ink.mul(0.82))
        const halo = TSL.pow(TSL.max(0.0, TSL.float(1).sub(st.y)), 2.0)
        glow.assign(ink.mul(TSL.float(0.31).add(on.mul(TSL.float(0.81).add(halo.mul(0.43))))))
        gleam.assign(0.26)
      }).ElseIf(k.equal(2), () => {
        const line = TSL.abs(TSL.fract(TSL.vec2(vPlace.x.add(vPlace.z), vPlace.y).mul(TSL.vec2(16, 22))).sub(0.5))
        outColor.assign(TSL.mix(TSL.vec3(0.17, 0.212, 0.2), TSL.vec3(0.399, 0.334, 0.278), seed).mul(TSL.float(0.69).add(TSL.smoothstep(0.0, 0.12, TSL.min(line.x, line.y)).mul(0.31))))
        gleam.assign(0.37)
      }).ElseIf(k.equal(4), () => {
        const rib = stripe(st.x.mul(42), 0.34, fwSt.x.mul(42))
        const grime = TSL.smoothstep(0.12, 0.62, st.y)
        const gutter = TSL.smoothstep(0.76, 0.98, st.y)
        const fin = TSL.fract(seed.mul(7.31))
        const sheet = TSL.select(fin.lessThan(0.26), TSL.vec3(0.078, 0.175, 0.142), TSL.select(fin.lessThan(0.54), TSL.vec3(0.135, 0.152, 0.168), TSL.select(fin.lessThan(0.78), TSL.vec3(0.210, 0.115, 0.082), TSL.vec3(0.188, 0.182, 0.165))))
        outColor.assign(TSL.mix(sheet, enamel, 0.24).mul(TSL.float(0.34).add(grime.mul(0.42)).add(rib.mul(0.46))).mul(TSL.float(1).sub(gutter.mul(0.34))))
        gleam.assign(TSL.float(0.28).add(rib.mul(0.66)).add(wet.mul(0.16)))
      }).ElseIf(k.equal(5), () => {
        const bc = TSL.float(7).add(TSL.floor(seed.mul(9)))
        const fab = TSL.step(0.52, TSL.fract(st.x.mul(bc)))
        const tone = TSL.fract(seed.mul(11.73))
        const pri = TSL.select(tone.lessThan(0.25), TSL.vec3(0.062, 0.275, 0.195), TSL.select(tone.lessThan(0.5), TSL.vec3(0.36, 0.075, 0.068), TSL.select(tone.lessThan(0.75), TSL.vec3(0.082, 0.182, 0.355), TSL.vec3(0.46, 0.28, 0.085))))
        const sec = TSL.select(tone.lessThan(0.25), TSL.vec3(0.69, 0.63, 0.51), TSL.select(tone.lessThan(0.5), TSL.vec3(0.70, 0.63, 0.52), TSL.select(tone.lessThan(0.75), TSL.vec3(0.68, 0.71, 0.73), TSL.vec3(0.14, 0.16, 0.18))))
        outColor.assign(TSL.mix(TSL.mix(pri, sec, fab), enamel.mul(0.82), 0.18).mul(TSL.float(1).sub(stripe(st.x.mul(bc.mul(2)), 0.07, fwSt.x.mul(bc.mul(2))).mul(0.34))).mul(TSL.float(0.90).add(pits.mul(0.18))))
        gleam.assign(TSL.float(0.22).add(wet.mul(0.34)))
        glow.assign(warm.mul(TSL.float(0.042).add(on.mul(0.068))).mul(TSL.float(0.55).add(TSL.float(1).sub(st.y).mul(0.45))))
      }).ElseIf(k.equal(6), () => {
        glow.assign(warm.mul(TSL.float(1.32).add(on.mul(1.12))))
      }).ElseIf(k.equal(7), () => {
        outColor.assign(TSL.vec3(0.5, 0.31, 0.108)); gleam.assign(1.2); glow.assign(warm.mul(0.05))
      }).ElseIf(k.equal(8), () => {
        outColor.assign(TSL.mix(TSL.vec3(0.302, 0.313, 0.305), TSL.vec3(0.647, 0.67, 0.632), st.y).mul(TSL.float(1).sub(TSL.step(0.81, st.x).mul(stripe(st.y.mul(32), 0.24, fwSt.y.mul(32))).mul(0.36))))
        gleam.assign(0.47)
      }).ElseIf(k.equal(9), () => {
        const b = atlas(st, TSL.vec2(170, 178), TSL.vec2(78, 139)).rgb
        outColor.assign(b.mul(0.73)); glow.assign(b.mul(0.27).mul(warm))
      }).ElseIf(k.equal(10), () => {
        const p = st.sub(0.5), r = TSL.length(p)
        TSL.If(r.greaterThan(0.49), () => { TSL.Discard() })
        const theta = TSL.atan(p.y, p.x).add(TSL.float(0.31).sub(r.mul(1.13))).add(uTime.mul(TSL.mix(0, TSL.float(4).add(seed.mul(2)), TSL.step(0.25, seed))))
        const fan = TSL.vec3(TSL.float(0.025).add(TSL.smoothstep(0.09, 0.63, TSL.sin(theta.mul(5))).mul(0.08))).toVar()
        TSL.If(r.lessThan(0.07).or(TSL.abs(p.x).lessThan(0.012)).or(TSL.abs(p.y).lessThan(0.012)), () => { fan.assign(TSL.vec3(0.156, 0.168, 0.178)) })
        outColor.assign(fan.add(stripe(r.mul(15), 0.04, TSL.length(fwSt).mul(15)).mul(0.133))); gleam.assign(0.32)
      }).ElseIf(k.equal(11), () => {
        const label = TSL.step(0.32, st.y).mul(TSL.step(st.y, 0.78))
        const gls = TSL.pow(TSL.max(TSL.cos(st.x.mul(9).sub(2.1)), 0), 19)
        const edg = TSL.step(0.945, TSL.fract(st.y.mul(4)))
        const stmp = TSL.step(0.55, TSL.fract(st.y.mul(18))).mul(TSL.step(0.79, TSL.fract(st.x.mul(15))))
        const col = TSL.mix(TSL.vec3(0.036, 0.097, 0.063), TSL.vec3(0.212, 0.049, 0.026), seed)
        outColor.assign(TSL.mix(col, TSL.vec3(0.7, 0.553, 0.279).mul(TSL.float(0.64).sub(stmp.mul(0.23)).add(edg.mul(0.31))), label))
        gleam.assign(0.31); glow.assign(outColor.mul(warm).mul(0.31).add(gls.mul(TSL.vec3(0.231, 0.121, 0.054))))
      }).ElseIf(k.equal(12), () => {
        const w = TSL.float(1).sub(stripe(vPlace.y.mul(78), 0.11, fwPlaceY.mul(78)).mul(0.38)).mul(TSL.float(0.4).add(facing.mul(0.6)))
        glow.assign(TSL.vec3(1.0, 0.103, 0.02).mul(TSL.float(0.27).add(on.mul(0.81))).mul(w))
        outColor.assign(TSL.vec3(0.56, 0.068, 0.015))
      }).ElseIf(k.equal(13), () => {
        const wood = TSL.float(1).sub(stripe(vPlace.y.mul(48), 0.053, fwPlaceY.mul(48)).mul(0.49))
          .mul(TSL.float(0.92).add(TSL.sin(vPlace.y.mul(3951)).mul(0.08)).add(noise2(TSL.floor(surf.mul(TSL.vec2(97, 503)))).mul(0.12)))
          .mul(TSL.float(1).sub(TSL.step(0.84, TSL.fract(st.x.mul(6))).mul(TSL.float(0.22).add(stripe(st.x.mul(31), 0.086, fwSt.x.mul(31)).mul(0.19)))))
          .mul(TSL.float(0.68).add(TSL.sin(st.x.mul(4.1).add(0.98)).mul(0.32)))
        outColor.assign(TSL.vec3(0.515, 0.194, 0.048).mul(wood))
        glow.assign(TSL.vec3(0.92, 0.415, 0.103).mul(wood).mul(TSL.float(0.112).add(sky.mul(0.17))))
        gleam.assign(0.05)
      }).ElseIf(k.equal(14), () => {
        outColor.assign(TSL.vec3(0.77, 0.019, 0.009)); glow.assign(outColor.mul(0.186)); gleam.assign(0.31)
      }).ElseIf(k.equal(15).or(k.equal(16)), () => {
        const base = TSL.select(k.equal(15), TSL.vec3(0.927, 0.796, 0.527), TSL.vec3(0.992, 0.436, 0.042))
        const crease = TSL.select(k.equal(15), TSL.float(0.8).add(TSL.sin(st.x.mul(37.7)).mul(0.2)), TSL.float(0.9).add(TSL.sin(st.x.mul(25.1)).mul(0.1)))
        outColor.assign(base.mul(crease).mul(TSL.float(0.583).add(sky.mul(0.29))))
        glow.assign(outColor.mul(TSL.vec3(0.55, 0.337, 0.129)).mul(TSL.float(0.56).add(sky.mul(0.43))))
        gleam.assign(0.14)
      }).ElseIf(k.equal(40).or(k.equal(41)), () => {
        gleam.assign(0.16)
        const ink = TSL.float(1).toVar()
        const scuff = noise2(TSL.floor(surf.mul(TSL.vec2(517, 41))))
        TSL.If(nrm.y.greaterThan(0.82), () => {
          TSL.If(k.equal(40), () => {
            const tx = st.x.sub(0.1194).mul(6.3898)
            const tray = TSL.vec2(tx.sub(TSL.clamp(TSL.floor(tx.add(0.5)), 0, 4)), st.y.sub(0.5956).mul(1.76))
            ink.assign(TSL.float(0.18).add(TSL.smoothstep(0.34, 0.57, TSL.length(tray)).mul(0.82)))
            const sx = st.x.sub(0.846).mul(15.9)
            const sauce = TSL.vec2(sx.sub(TSL.clamp(TSL.floor(sx.add(0.5)), 0, 2)), st.y.sub(0.432).mul(4.3))
            ink.mulAssign(TSL.float(0.33).add(TSL.smoothstep(0.27, 0.66, TSL.length(sauce)).mul(0.67)))
          }).Else(() => {
            const jar = TSL.vec2(TSL.fract(st.x.sub(0.0633).mul(9.608).add(0.5)).sub(0.5), st.y.sub(0.633).mul(1.92))
            ink.assign(TSL.float(0.19).add(TSL.smoothstep(0.22, 0.51, TSL.length(jar)).mul(0.81)))
          })
        })
        const metal = TSL.float(0.67).add(TSL.sin(st.y.mul(215)).mul(0.08)).add(scuff.mul(0.34)).mul(ink)
        outColor.assign(TSL.vec3(0.327, 0.292, 0.253).mul(metal))
        glow.assign(TSL.vec3(0.12, 0.084, 0.058).mul(metal))
      }).ElseIf(k.equal(18), () => {
        outColor.assign(TSL.mix(TSL.vec3(0.041, 0.123, 0.031), TSL.vec3(0.181, 0.328, 0.059), seed)); gleam.assign(0.48)
      }).ElseIf(k.equal(19), () => {
        outColor.assign(TSL.vec3(0.34, 0.189, 0.088))
      }).ElseIf(k.greaterThanEqual(30), () => {
        const rust = TSL.smoothstep(0.54, 0.95, patina).mul(TSL.smoothstep(0.38, 1.0, pits))
        outColor.assign(TSL.mix(TSL.vec3(0.08, 0.092, 0.098), TSL.vec3(0.193, 0.064, 0.026), rust)); gleam.assign(0.68)
        TSL.If(k.equal(30).and(nrm.y.greaterThan(0.88)), () => {
          const grill = TSL.abs(TSL.fract(st.mul(TSL.vec2(46, 13))).sub(0.5))
          TSL.If(TSL.max(grill.x, grill.y).lessThan(0.37), () => { TSL.Discard() })
          outColor.addAssign(wet.mul(0.035))
        })
        TSL.If(k.equal(31), () => { outColor.addAssign(0.082) })
        TSL.If(k.equal(32), () => { outColor.addAssign(TSL.vec3(0.19, 0.119, 0.04)) })
        TSL.If(k.equal(33), () => { outColor.mulAssign(0.13) })
        TSL.If(k.equal(34), () => { outColor.assign(TSL.vec3(0.207, 0.25, 0.236)) })
        TSL.If(k.equal(35), () => { outColor.assign(TSL.vec3(0.73, 0.58, 0.028).mul(TSL.float(1).sub(TSL.step(0.63, TSL.fract(st.x.add(st.y).mul(3))).mul(0.86)))) })
        TSL.If(k.equal(37), () => { glow.assign(TSL.vec3(1.7, 0.036, 0.012)) })
        glow.addAssign(gas.mul(TSL.float(0.025).add(on.mul(0.14))).mul(TSL.float(0.27).add(glancing.mul(0.36))))
      }).ElseIf(k.greaterThanEqual(23), () => {
        const rim = TSL.mix(gas.gbr, TSL.vec3(0.83, 0.94, 0.97), 0.48).toVar()
        TSL.If(TSL.abs(vId.x.sub(11)).lessThan(0.1), () => { rim.assign(TSL.vec3(0.09, 1.0, 0.34)) })
        TSL.If(TSL.abs(vId.x.sub(12)).lessThan(0.1), () => { rim.assign(TSL.vec3(1.0, 0.33, 0.047)) })
        glow.assign(TSL.select(k.equal(23).or(k.equal(25)), gas, rim).mul(TSL.float(1.06).add(on.mul(3.3))))
        TSL.If(k.greaterThanEqual(25), () => {
          TSL.If(closeScript.lessThanEqual(0.01), () => { TSL.Discard() })
          glow.mulAssign(closeScript)
        })
        outColor.assign(TSL.vec3(0.65))
      }).Else(() => {
        const rust = TSL.smoothstep(0.65, 0.96, patina).mul(TSL.step(0.69, seed)).mul(0.18).mul(pits)
        outColor.assign(TSL.mix(TSL.vec3(0.113, 0.132, 0.138), TSL.vec3(0.181, 0.06, 0.023), rust))
        gleam.assign(TSL.float(0.54).sub(rust.mul(0.24)))
      })

      const direct = TSL.max(TSL.dot(nrm, uSun), 0)
      const indirect = TSL.mix(TSL.vec3(0.48, 0.52, 0.57), TSL.vec3(0.065, 0.105, 0.188), on)
      const sunlight = TSL.vec3(1.0, 0.817, 0.604).mul(TSL.mix(0.69, 0.045, on)).mul(TSL.float(1).sub(cloud.mul(0.88)))
      const diffuse = indirect.mul(TSL.float(0.61).add(sky.mul(0.67))).add(sunlight.mul(direct)).add(TSL.vec3(0.65, 0.86, 1.0).mul(lightning))
      const shade = TSL.smoothstep(0.0, 0.21, vId.w)
      const fresnel = glancing.mul(0.87).add(0.12)
      const fill = pool.mul(TSL.float(0.13).add(on.mul(1.75))).mul(TSL.mix(1.0, 0.29, TSL.smoothstep(1.0, 8.0, vId.w)))
      const gloss = wet.add(0.38).mul(gleam).mul(fresnel)
      const spec = gloss.mul(indirect.mul(0.29).add(fill.mul(0.56)).add(sunlight.mul(TSL.pow(TSL.max(TSL.dot(TSL.reflect(eye.negate(), nrm), uSun), 0), 23))))
      const lit = diffuse.add(fill).mul(outColor).add(spec).mul(TSL.float(0.59).add(shade.mul(0.41))).mul(variation).toVar()
      TSL.If(k.equal(3).or(k.equal(4)).or(k.equal(21)), () => { lit.mulAssign(TSL.mix(0.83, 1.12, pits)) })
      return TSL.vec4(lit.add(glow).mul(vFace.w), 1.0)
    })()
    mat.uniforms = uniforms
    return mat
  }
  return new ShaderMaterial({vertexShader,fragmentShader,uniforms,side:DoubleSide,fog:true})
}
