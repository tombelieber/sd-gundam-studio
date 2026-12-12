export const galaxy=`
 float hash(vec2 p){vec3 p3=fract(p.xyx*vec3(.1031,.103,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
 float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
 }
 float cloud(vec2 p){
  mat2 m=mat2(1.68,1.15,-1.15,1.68);
  return .5*noise(p)+.25*noise(m*p)+.135*noise(m*m*p)+.08*noise(m*m*m*p);
 }
 vec3 stars(vec2 p,float scale){
   vec2 xy=p*scale;
   vec2 u=floor(xy);
   float a=hash(u);
   if(a<.815)return vec3(0.);
   vec2 q=fract(xy)-.12-.76*vec2(hash(u-65.9),hash(u-32.2));
   float r=length(q),l=exp(-r*54.)+.26*exp(-r*17.);
   if(a>.995)l+=.22*exp(-min(abs(q.x),abs(q.y))*430.-r*10.);
   return mix(vec3(.29,.65,1.),vec3(1.,.91,.77),hash(u+2.5))*l*pow(a,16.)*1.67;
 }
 vec3 space(vec2 p){
   float f=length(p*vec2(.74,1.)); p+=pan;
   vec3 col=vec3(.021,.035,.085)+vec3(.036,.078,.122)*exp(-f*f*4.);
   float a=(p.y-.36*p.x);
   float mist=cloud(p*vec2(1.4,3.7)+vec2(2.,4.5));
   float gas=cloud(p*vec2(4.3,7.9)+mist*1.73);
   col+=mix(vec3(.128,.071,.331),vec3(.034,.283,.489),smoothstep(-.5,.27,p.x))*
        smoothstep(.31,.98,mist*.66+gas*.55)*exp(-abs(a+.06)*5.)*1.6;
   col+=stars(p,27.)+stars(p+4.,61.)*.54+stars(p+8.,107.)*.24;
   float r=length(p-vec2(1.03,-2.627))-2.402;
   if(r<.15){
      float light=exp(-abs(p.x-.56)*2.15);
      if(r<0.){
        float c=cloud(vec2(p.x*5.,sqrt(-r)*8.));
        col=mix(vec3(.016,.029,.091),vec3(.037,.204,.59)+c*c*vec3(.31,.43,.63),exp(10.*r)*(.45+light));
      }
      col+=vec3(.02,.41,.97)*exp(-abs(r)*31.)*(.22+.85*light)+vec3(.4,.74,.97)*exp(-abs(r)*252.)*(.19+.82*light);
   }
   float air=cloud(p*vec2(2.,2.75)+vec2(1.8,5.6)+clock*vec2(.008,-.004));
   float rays=pow(smoothstep(.32,.91,air),1.7);
   float curtain=exp(-abs(p.y-p.x*.52+.123)*3.);
   vec3 veil=mix(vec3(.035,.097,.281),vec3(.086,.429,.614),smoothstep(.15,.8,air));
   col+=vec3(.013,.025,.041)*exp(-f*f*1.51);
   col+=curtain*veil*(.16+.52*rays)+rays*vec3(.023,.046,.079);
   col+=nebula*mix(vec3(.024,.096,.284),vec3(.124,.468,.502),smoothstep(-.417,.671,.68-p.x*.37+air*1.25+p.y*.431-.73))*(.539+air*.45);
   col+=nebula*pow(rays,1.74)*vec3(.224,.176,.306)*(.62+curtain*.48);
   col+=nebula*pow(1.-smoothstep(.0,.11,abs(.358-.184*p.x-p.y)),3.)*vec3(.05,.08,.131);
   col*=1.08-.37*smoothstep(.15,.99,f);
   return mix(col,vec3(.95,.965,.995)-.146*f,paper);
 }
`
