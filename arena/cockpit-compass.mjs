// The moulded lens uses +X starboard and +Y down. Course.xy is a unit
// vector in that frame. Course.z is the bearing on the chart, in degrees.
export const compassShader=`
  uniform vec4 flightCourse;
  const highp int navMask[10]=int[10](63,6,91,79,102,109,125,7,127,111);

  float navAa(float d,float w,float px){
    return 1.-smoothstep(w-px*.62,w+px*.62,d);
  }
  float navSeg(vec2 p,vec2 a,vec2 b){
    vec2 ba=b-a;
    float h=clamp(dot(p-a,ba)/dot(ba,ba),0.,1.);
    return length(p-a-ba*h);
  }

  // Evaluate only the nearest horizontal and vertical LCD bars. The
  // antialiased bevels stay separated when the lens projects to ~100px.
  float navDigit(vec2 p,int number,float px){
    int mask=navMask[number];
    int h=abs(p.y)<.074?6:p.y<0.?0:3;
    int v=p.x<0.?(p.y<0.?5:4):(p.y<0.?1:2);
    vec2 q=abs(p);
    float y=abs(q.y-(h==6?0.:.148)),x=abs(q.x-.077);
    float row=max(q.x+.8*y-.064,y-.026);
    float bar=max(abs(q.y-.074)+.8*x-.067,x-.024);
    float d=min((mask&(1<<h))!=0?row:1.,(mask&(1<<v))!=0?bar:1.);
    return navAa(d,0.,px);
  }

  vec3 navigation(vec2 p,float r,float px,vec3 ink,vec3 mint,vec3 honey){
    vec2 dir=flightCourse.xy;
    float course=flightCourse.z,lift=flightCourse.w;
    vec3 plum=vec3(.24,.09,.34);
    vec3 cyan=vec3(.11,1.25,1.46);
    vec3 amber=mix(honey,vec3(1.45,1.38,1.18),.34);
    vec3 ground=ink*vec3(.78,.62,1.05)+vec3(.003,.001,.006);
    vec3 col=ground+plum*(.042+.104*smoothstep(.35,.86,r));

    // Fixed relative scale. Major divisions every 30 degrees.
    float a=r>.0001?atan(p.x,-p.y):0.;
    float small=abs(fract(a*5.729578+.5)-.5)*.174533*r;
    float large=abs(fract(a*1.909859+.5)-.5)*.523599*r;
    float minor=navAa(small,.005,px)*navAa(abs(.852-r),.029,px);
    float major=navAa(large,.008,px)*navAa(abs(.843-r),.054,px);
    float rail=.34*trace(r-.855,.004,px)+.28*trace(r-.562,.004,px);
    col+=mint*(rail+max(minor*.47,major*.75));
    col+=plum*navAa(small,.005,px)*navAa(abs(r-.607),.022,px)*.36;

    if(course<-.5){
      // No horizontal bearing directly over or under the fix.
      if(abs(lift)<.5)return col+amber*(trace(r-.16,.017,px)+navAa(r,.041,px));
      vec2 q=vec2(abs(p.x),p.y*lift);
      float arrow=min(navSeg(q,vec2(0.,-.24),vec2(.24,-.03)),navSeg(q,vec2(0.,-.22),vec2(0.,.24)));
      return col+cyan*navAa(arrow,.032,px);
    }

    // The shortest arc from the bow fades across the aft discontinuity.
    float turn=atan(dir.x,-dir.y);
    float along=a*sign(turn),span=abs(turn);
    float fade=smoothstep(.08,.22,span)*(1.-smoothstep(2.96,3.14,span));
    float arcMask=smoothstep(-px,px,along)*(1.-smoothstep(span-px,span+px,along));
    float value=mix(.47,1.,clamp(along/max(.001,span),0.,1.));
    col+=honey*trace(r-.721,.01,px)*arcMask*value*fade;
    vec2 delta=abs(p-.721*dir);
    float diamond=delta.x+delta.y;
    col=mix(col,ground,navAa(diamond,.14,px));
    col+=amber*(trace(diamond-.111,.018,px)+1.4*navAa(length(delta),.022,px));

    if(r<.54){
      int deg=int(course);
      int i=int(clamp(floor((p.x+.044)/.268+1.5),0.,2.));
      int digit=i==0?deg/100:i==1?(deg/10)%10:deg%10;
      vec2 q=p-vec2(float(i-1)*.268-.044,-.057);
      float d=navDigit(q,digit,px);
      float mark=navAa(abs(length(p-vec2(.421,-.176))-.038),.013,px);
      col=mix(col,amber,max(d,mark));

      vec2 vp=p-vec2(0.,.304);
      float cue=navSeg(vp,vec2(-.106,0.),vec2(.106,0.));
      if(abs(lift)>.5){
        vec2 cp=vec2(abs(vp.x),vp.y*lift);
        cue=min(navSeg(cp,vec2(0.,-.087),vec2(.138,.023)),navSeg(cp,vec2(0.,-.072),vec2(0.,.089)));
      }
      col+=cyan*navAa(cue,.025,px);
    }
    return col;
  }
`
