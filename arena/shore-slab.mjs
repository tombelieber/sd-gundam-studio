// Coarse granite-pour joints use the existing aggregate's two scales of
// weathering. fwidth in metres fades the bevel before its joint, then the
// change in value between slabs. No distant colour change or new sampler.
export const slab = /* glsl */ `
  float apH(vec2 p) {
    vec3 r=fract(p.xyx*vec3(.1031,.103,.0973)+vec3(.19,.37,.73));
    r+=dot(r,r.yzx+33.33);
    return fract((r.x+r.y)*r.z);
  }
  vec3 apConcourse(vec3 base,vec2 q,vec2 fw,float wet,float damp,float grit) {
    if(max(fw.x,fw.y)>2.2)return base;
    float row=floor(q.y/2.6);
    vec2 size=vec2(mix(3.7,4.7,apH(vec2(row,11.))),2.6);
    vec2 p=q/size;
    p.x+=fract(row*.5)+.24*(apH(vec2(row,19.))-.5);
    vec2 id=floor(p),f=p-id;
    vec2 s=(f-step(.5,f))*size,a=abs(s);
    vec2 keep=1.-smoothstep(size*.18,size*.45,fw);
    float hp=apH(id);
    vec2 major=step(vec2(.68,.64),vec2(apH(vec2(floor(p.x+.5),id.y+37.)),
      apH(vec2(floor(p.y+.5),53.))));
    vec2 hw=mix(vec2(.013),vec2(.027,.029),major);
    vec2 g=(1.-smoothstep(max(hw-fw*.75,0.),hw+fw*.75,a))*(2.*hw/(2.*hw+fw))*keep;
    vec2 b=smoothstep(hw,hw+.015,a)*(1.-smoothstep(hw+.018,hw+.072,a))
      *sign(s)*(1.-smoothstep(.012,.085,fw));
    float exposure=(hp-.5)*.22+(smoothstep(.8,.97,hp)+smoothstep(.03,.2,hp)-1.)*.092;
    float seam=max(g.x,g.y)*(.84+.32*grit);
    float wear=(damp-.5)*.26+(grit-.5)*.14;
    vec3 shift=vec3(.042,.008,-.045)*(hp-.5);
    vec3 finish=vec3(exposure+wear)+shift-vec3(.13*wet*(1.32-damp));
    return base*(1.+finish*keep.x*keep.y+dot(b,vec2(.059,.053)))
      *(1.-seam*(.52+.24*wet));
  }
`
