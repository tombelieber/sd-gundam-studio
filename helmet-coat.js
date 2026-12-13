// The shell uses broad reflections, the crest a narrow card with a dark
// return. Keep the highlights below the optical bloom threshold.
export const helmetCoat=`
vec3 helmetFinish(vec3 c, vec3 base, vec3 N, vec3 V, float f, float lit, float facing, float pearl, float gold){
  // Card reflections in camera coordinates relative to the head pivot.
  vec3 P=mat3(viewMatrix)*panelPoint.xyz;
  vec3 R=reflect(-V,N);
  float keyPower=smoothstep(-.18,.94,f)*(.20+.80*lit);
  float skyLight=smoothstep(-.6,.78,N.y);
  float edge=pow(1.-facing,2.);
  float cool=pow(max(0.,dot(N,normalize(vec3(.88,.26,-.38)))),6.);
  float kick=pow(max(0.,dot(N,normalize(vec3(-.93,.17,-.25)))),6.);
  vec3 rims=(cool+.35*edge)*vec3(.15,.33,.64)+kick*vec3(.36,.47,.68);
  vec3 card=normalize(vec3(-.69,.78,.48)-.32*P);
  float shineCard=max(dot(R,card),0.);
  float soft=pow(shineCard,5.);
  float hard=pow(shineCard,36.);
  float band=R.y+.21*R.x+.29*P.y-.15*P.x;
  float stripLine=exp(-pow(abs(band-.45)*10.,2.));
  if(gold>.5){
    // Slightly slanted box and black flag shape the gold. Leave emission to the optics.
    float u=dot(P,vec3(-.24,.82,.05))+.26*R.y+.16*R.x;
    float wide=exp(-pow(abs(u-.77)*3.6,2.));
    float line=exp(-pow(abs(u-.84)*28.,2.));
    float flag=exp(-pow(abs(u-.44)*7.,2.));
    float tone=clamp(.24+.22*keyPower+.24*skyLight+.14*R.y+.11*P.y+.08*lit-.29*flag,0.,1.);
    vec3 alloy=mix(vec3(.355,.154,.023),vec3(1.,.801,.153),tone);
    alloy=mix(alloy,vec3(1.,.875,.625),.51*wide+.43*line);
    alloy+=vec3(.14,.11,.10)*hard+vec3(.25,.22,.14)*edge;
    alloy+=rims*vec3(.8,.53,.16)+vec3(.169,.15,.13)*stripLine;
    c=mix(c,alloy,.91);
    vec3 knee=vec3(.88,.764,.51);
    vec3 span=vec3(.065,.072,.136);
    vec3 hi=max(c-knee,vec3(0.));
    c=min(c,knee)+span*(1.-exp(-hi/span));
  } else if(pearl>.25){
    float lift=pow(max(dot(N,normalize(vec3(-.32,-.17,.79))),0.),4.);
    float plane=.18*skyLight+.82*keyPower;
    vec3 tint=mix(vec3(.222,.275,.438),vec3(1.,.996,.992),plane);
    // Soft key falloff and a broad low, cool bounce on the polished shell.
    vec3 sheenDir=normalize(vec3(.62,.1,.65)-.63*P);
    float sheenPower=pow(max(0.,dot(R,sheenDir)),5.);
    float bounce=pow(max(dot(N,normalize(vec3(.62,-.67,.25))),0.),5.);
    vec3 col=base*tint*(.96+.13*P.y)+.198*lift*vec3(.93,.923,1.);
    col+=.113*soft+.082*hard+.054*stripLine+.24*sheenPower;
    col+=vec3(.056,.118,.217)*bounce;
    c=mix(c,col,.77*pearl)+rims*.88;
    float side=dot(R,normalize(vec3(.42,-.24,.72)-.30*P));
    float whiteCard=pow(max(0.,side),5.);
    float rail=exp(-pow(abs(P.y+.18*P.x+.14*R.y+.5)*4.,2.));
    c+=vec3(.102,.094,.086)*rail*whiteCard;
    c+=vec3(.038,.052,.09)*pow(max(0.,-N.x),6.);
    c+=vec3(.104,.085,.047)*soft*lift;
    float fillLeft=pow(max(0.,dot(N,normalize(vec3(-.92,-.14,.52)))),3.);
    c+=vec3(.114,.099,.081)*fillLeft;
    c-=max(c-.88,vec3(0.))*.54;
  } else {
    float ruby=smoothstep(.32,.61,base.r-base.b);
    float coatLine=exp(-pow(abs(P.y+.44*P.x+.31*R.y-.22)*11.,2.));
    c*=mix(vec3(.6,.66,.79),vec3(1.04,.98,.97),keyPower);
    c+=rims*.37+(.055*soft+.12*hard+.12*stripLine)*mix(vec3(1.),vec3(.98,.53,.43),ruby);
    c+=ruby*vec3(.205,.053,.036)*(.62+.87*coatLine+.43*R.y);
  }
  return c;
}
`
