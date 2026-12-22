// Reuse the facade's world position in the colour, shadow and mirror passes.
// Only fragments in a damaged spatial bucket inspect cuts. The ray test below
// shades the exposed bore wall without a decal plane or an extra draw.
export const channelLookup = /* glsl */`
  uniform float breachTime;
  float channelEdge=1e4, channelLiner=0., channelHeat=0.;
  bool channelOpen=false;
  vec4 channelMouth, channelVector;
  vec3 boreEye() {
    #ifdef BREACH_INSTANCE
      return vCutEye;
    #else
      return cameraPosition;
    #endif
  }

  float cutHash(vec3 p) {
    vec3 q=fract(p*vec3(.1031,.1099,.1379));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
  }

  float cutNoise(vec3 p) {
    // Four lattice values in one vector. The simplex containing p is
    // determined by ranking the three fractional components.
    vec3 c=floor(p),f=fract(p);
    vec3 k=step(f.yzx,f.xyz);
    vec3 a=k*(1.-k.zxy), b=1.-k.zxy*(1.-k);
    vec3 salt=vec3(1.,47.,113.);
    vec4 h=dot(c,salt)+vec4(0.,dot(a,salt),dot(b,salt),161.);
    h=fract(h*.1031);
    h*=h+33.33;
    h=fract(h*(h+h));
    float high=max(max(f.x,f.y),f.z),low=min(min(f.x,f.y),f.z);
    float mid=f.x+f.y+f.z-high-low;
    return dot(h,vec4(1.-high,high-mid,mid-low,low));
  }

  void readChannels(vec3 point,vec4 link,inout vec2 mark) {
    int start=int(-65536.-link.x);
    if (link.y<0.) {
      #ifdef BREACH_DECK
        for (int j=0;j<int(-link.y);j++) {
          vec4 foot=breachCell(start+2*j);
          vec4 dir=breachCell(start+2*j+1);
          vec3 q=point-foot.xyz;
          float inv=inversesqrt(max(.00001,dot(dir.xz,dir.xz)));
          float along=dot(q.xz,dir.xz)*inv;
          float side=abs(q.x*dir.z-q.z*dir.x)*inv;
          float height=q.y-along*inv*dir.y;
          #ifdef BREACH_SURVEY
            // Some survey tiles contain a second, lower photographic
            // viaduct skin. It must not float across a severed roadway.
            if (vDeckClass>.5 || height< -1.94 || height>.42 || side>foot.w+.53) continue;
          #else
            if (height<-.58 || height>.37 || side>foot.w+.23) continue;
          #endif
          float d=1./inv-along;
          if (min(along,d)<-.65) continue;
          // Overlap inside bends. Only exposed ends splinter.
          float a=mod(dir.w,2.)>.5 ? .10+.42*cutNoise(point*5.) : .21;
          float b=dir.w>1.5 ? .10+.42*cutNoise(point*5.) : .21;
          #ifdef BREACH_SURVEY
            float edge=max(-along-a,-d-b);
          #else
            float edge=max(max(-along-a,-d-b),side-foot.w-.16);
          #endif
          if (edge<0.) discard;
          mark.y=max(mark.y,1.-smoothstep(.01,.27,edge));
        }
      #endif
      return;
    }
    for(int i=0;i<int(link.y);i++) {
      vec4 mouth=breachCell(start+i*2);
      vec3 q=point-mouth.xyz;
      if (dot(q,q)>490.) continue;
      vec4 shaft=breachCell(start+i*2+1);
      float depth=max(length(shaft.xyz),.001);
      vec3 axis=shaft.xyz/depth;
      float h=dot(q,axis);
      float span=floor(shaft.w/256.)/16.;
      int kind=int(mod(floor(shaft.w/32.),8.));
      bool opened=mod(shaft.w,32.)>=16.;
      #ifndef BREACH_FIXTURE
        if (kind==2) continue;
      #endif
      #ifdef BREACH_PIERS
        if (kind==5 && distance(vPierAnchor,mouth.xz)>.45) continue;
      #else
        if (kind==5) continue;
      #endif
      #ifndef BREACH_DECK
        if (kind==4) continue;
      #endif
      #ifdef BREACH_SURVEY
        if (kind==4) {
          if (vDeckClass>.5) continue;
          if (opened) depth+=1.56*abs(axis.y);
        }
      #endif
      #ifdef BREACH_INTERIOR
        // Match the exterior bore depth so circular blasts cleanly trim
        // exposed inner ruin walls inside the crater without floating slivers.
        if (kind!=0 || !opened || h>depth+.18 || h<-1.6) continue;
        // Exposed inner surfaces already contain solid concrete, metal
        // and rods. Only trim overlapping plates, never shade a second
        // procedural tunnel on top of the physical inner return.
        vec3 delta=q-axis*h;
        if(dot(delta,delta)<1.02*mouth.w*mouth.w) discard;
      #else
      // Recessed glass can lie metres behind the coarse contact strip.
      // Extend the mouth along the shot only, never onto the opposite face.
      float inset=kind==0 ? min(4.9,span*.77) : .26;
      float entryLip=kind==0 ? max(1.6,min(4.1,1.27*mouth.w)) : .3;
      if (h < -entryLip || h > (opened ? depth+.18 : max(inset,depth+.18))) continue;
      vec3 delta=q-h*axis;
      float r=length(delta), R=mouth.w;
      float band=kind==3 ? min(.47,.08+.54*R) : min(1.66,.43+.58*R);
      if (r>R+band) continue;
      float w=mod(shaft.w,16.);
      bool slug=w==7. || w==3.;
      // Vary the perimeter in metres, without moving the aim point.
      float bite=min(R,1.68)*(slug?1.15:.83);
      float edge=r-R;
      if(abs(edge)<bite*.51+.27) {
        float scale=clamp(1.08/R,.66,5.7);
        float jag=(cutNoise(point*scale*2.14)-.5)*.57+(cutNoise(point*scale*6.7)-.5)*.21;
        float flake=cutHash(floor(point*24.));
        edge+=bite*(jag+.064*(flake-.5));
      }
      float bruised=1.-smoothstep(.0,band,edge);
      mark.x=max(mark.x,bruised*(slug?1.:.86));
      mark.y=max(mark.y,1.-smoothstep(-.1,.46*band,edge));
      if (channelOpen && channelEdge<0. && !opened) continue;
      if (edge>=channelEdge && !(opened && !channelOpen && edge<0.)) continue;
      channelEdge=edge;
      channelOpen=opened;
      channelMouth=mouth;
      channelVector=shaft;
      float stamp=i==0 ? link.z : breachCell(start+int(link.y)*2)[i];
      channelHeat=exp(-max(0.,breachTime-stamp)*(slug?2.8:.82));
      channelLiner=0.;
      if (edge>=0.) continue;
      // A grazing view sees the chipped return of the facade. Looking down
      // the shot axis sees the rooms or the daylight beyond a through cut.
      vec3 ray=normalize(point-boreEye());
      float slope=dot(ray,axis);
      float aa=max(1.-slope*slope,.00001), b=dot(ray,delta);
      float travel=(sqrt(max(.0,b*b-aa*edge*(r+R)))-b)/aa;
      if (!opened) {
        float cap=max(.17,depth-h)/max(.06,slope);
        channelLiner=max(.001,min(cap,travel));
      } else if (gl_FrontFacing) {
        float endH=kind==0 ? min(depth,max(span,.55)) : depth;
        float hHit=h+slope*travel;
        if ((slope>=0. && hHit<=endH+.08) || (slope<0. && hHit>=-.15 && h>0.)) {
          channelLiner=max(.001,travel);
        }
      }
      #endif
    }
  }
`

export const channelFinish = /* glsl */`
  vec3 cutFinish(vec3 base,vec3 point,float grain,float chip) {
    float R=channelMouth.w;
    float w=mod(channelVector.w,16.);
    bool slug=w==7. || w==3.;
    vec3 axis=normalize(channelVector.xyz);
    vec3 q=point-channelMouth.xyz;
    float rim=channelEdge;
    float hot=channelHeat;
    vec3 n=normalize(q-axis*dot(q,axis)+vec3(.0001));
    vec3 u=normalize(cross(axis,abs(axis.y)>.9?vec3(1,0,0):vec3(0,1,0)));
    vec3 v=cross(axis,u);
    float a=atan(dot(n,v),dot(n,u));
    float split=abs(sin(a*12.+sin(a*5.)*1.93+rim*.77+.34*(chip-.5)));
    float flare=(1.-smoothstep(.0,.13,split))*(1.-smoothstep(.0,.29+.53*R,rim));
    float slag=cutNoise(point*4.1);
    float glow=exp(-abs(rim)*(slug?22.:13.)/clamp(R,.19,1.1))*(.28+.92*slag+.39*grain);
    float fresh=1.-smoothstep(.01,.14+.07*R,rim+.064*(chip-.5));
    vec3 c=base;
    if (rim<0.) {
      // Intersect the eye ray with the bore, then evaluate aggregate, striations
      // and the torn metal layers at the actual recessed world point.
      vec3 p=point+normalize(point-boreEye())*channelLiner;
      vec3 inner=p-channelMouth.xyz;
      float h=dot(inner,axis);
      vec3 radial=inner-h*axis;
      float t=length(radial)/max(.01,R);
      vec3 face=normalize(radial+.001*u);
      vec3 key=normalize(vec3(-.46,.83,.34));
      float light=.3+.7*max(0.,dot(-face,key));
      float rock=cutNoise(p*8.);
      float layers=fract(h*3.6+.33*rock+.14*slag);
      float steel=smoothstep(.81,.96,layers)*smoothstep(.68,1.,t);
      float grain2=cutHash(floor(p*48.));
      float rough=.22+rock*.9+grain2*.46;
      float fade=exp(-channelLiner*(channelOpen?.34:(slug?.86:.74)));
      float slabBand=channelOpen ? .74+.26*smoothstep(.0,.10,abs(fract(p.y/.88)-.5)) : 1.;
      vec3 matrix=mix(vec3(.18,.165,.15),vec3(.38,.45,.50),steel);
      c=matrix*rough*light*slabBand*((channelOpen?.32:.11)+(channelOpen?.70:.91)*fade);
      float grooves=smoothstep(.82,.98,cos(a*11.+rock*4.41+h*.44));
      c+=vec3(.084,.12,.14)*grooves*light*rough*(slug?.77:.32)*smoothstep(.42,.91,t);
      c+=vec3(.025,.036,.052)*(.11+.61*steel)*rough;
      if (!slug) {
        float flow=.16+.84*smoothstep(.38,.73,rock+.19*grain2);
        glow+=flow*fade*(.22+steel)*(.35+.65*t);
      }
    } else {
      float chips=clamp(.25+.8*grain+.4*chip,0.,1.);
      vec3 ash=mix(vec3(.028,.021,.018),vec3(.29,.32,.31),chips*chips);
      c=mix(c,ash,fresh*(slug?.93:.4));
      c*=1.-flare*(slug?.89:.61);
    }
    // Heat fades independently of permanent soot and chipped aggregate.
    float flux=hot*(glow+.11*flare)*(slug?.21:1.);
    c+=vec3(2.65,.32,.035)*flux+vec3(2.14,1.32,.48)*flux*flux;
    float fade=1.-smoothstep(.02,.27+.17*R,rim);
    return mix(base,c,fade);
  }
`
