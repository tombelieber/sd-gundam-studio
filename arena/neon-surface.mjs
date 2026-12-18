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
  return new ShaderMaterial({vertexShader,fragmentShader,uniforms,side:DoubleSide,fog:true})
}
