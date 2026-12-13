// World-space brushes for the studio light study. RGB is premultiplied;
// the hot core may emit more than its coverage. The edge stays gold on paper.
const ink=`
 uniform float seed;
 float sq(float x){return x*x;}
 float peak(float x,float sigma){return exp(-sq(x/sigma));}
 float mask(float x,float b,float feather){return 1.-smoothstep(b-feather,b+feather,x);}
 float rand1(float x){return fract(sin(x*437.34+seed*13.01)*4183.45);}
 float brush(float x){
   float i=floor(x),f=fract(x);
   return mix(rand1(i),rand1(i+1.),smoothstep(0.,1.,f));
 }
 const vec3 honey=vec3(.99,.557,.132);
 const vec3 lemon=vec3(1.,.913,.37);
 const vec3 white=vec3(1.,1.,.922);
`

export const lance=ink+`
 uniform vec2 extent;
 void main(){
   vec2 p=vec2(st.x*extent.x,(2.*st.y-1.)*extent.y);
   float x=p.x,y=p.y,t=clock;
   float age=max(t,0.);
   // A short round head, then an almost instantaneous streak. The tail
   // narrows from the near end, so it visibly travels out of the frame.
   float front=.065+age*20.+max(0.,age-.027)*137.;
   float tail=pow(max(0.,age-.149),2.)*764.;
   float alive=1.-smoothstep(.09,.24,age);
   float line=mix(.195,.021,smoothstep(.077,.205,age));
   float aa=clamp(fwidth(y)*.79,.001,.058);
   float u=x-age*40.;
   float n=brush(u*1.67+seed);
   float top=step(0.,y);
   float phase=seed+top*12.;
   float v=abs(y+.0027*(2.*n-1.));
   if(abs(y)>.947||x>front+1.72||x<tail-.17)discard;
   float r=mix(.063,line,smoothstep(.012,.484,x));
   r+=min(x,7.5)*.0076*alive;
   r+=.179*peak(x-.82,.75)*alive*smoothstep(.0,.38,x);
   r*=.975+.031*n+.012*brush(13.*u+phase);
   float leave=smoothstep(tail-.059,tail+.035+.12*tail,x);
   float join=mask(x,front,.08+.069*front);
   float head=length(vec2((x-front)*.698,y));
   float bloom=(.087+.24*smoothstep(.0,.02,t))*(1.-smoothstep(.025,.069,t));
   float phaseAngle=atan(y,x-front+.0000001);
   float sun=1.-smoothstep(.048,.07,t);
   float haloRadius=bloom*(1.+.038*cos(phaseAngle*7.+seed+123.*t));
   float rim=mask(head,haloRadius*1.29,.052)*sun;
   float orb=mask(head,haloRadius,.035)*sun;
   float whisker=pow(abs(sin(phaseAngle*4.+seed*.51+21.*t)),22.);
   float spray=whisker*mask(head,haloRadius*1.82,.17)*sun;
   float body=join*leave;
   float band=mask(v,r,aa);
   float core=mask(v,r*(.668+.062*brush(u*1.92)),aa);
   float glint=.775+.224*brush(u*1.632+phase)+.121*peak(y,.077);
   float wire=mask(v,r*.417,aa);
   float fan=0.;
   float aaStroke=min(aa,.013);
   // Hooked accents are fat at the root and break into long triangular tips.
   if(x<3.17)for(int i=0;i<6;i++){
     float k=float(i);
     float rough=rand1(k+phase);
     float root=.02+.247*rough+.16*k;
     float rise=.36+.239*rand1(phase+3.+k)+.067*mod(k,2.);
     float len=.489+.904*rand1(k+7.+phase)+.47*alive;
     float a=clamp((x-root)/len,0.,1.);
     float curve=mix(.05,rise,a)+.089*sin(a*3.14159)+.04*a*k;
     float w=(.065+.154*rough)*pow(1.-a,1.14)*smoothstep(0.,.18,a);
     float brushEdge=mask(abs(v-curve),w,aaStroke);
     fan=max(fan,brushEdge*mask(a,.917,.081)*smoothstep(.0,.12,a));
   }
   float slashes=0.;
   for(int i=0;i<3;i++){
     float k=float(i),s=rand1(k+phase+17.);
     float z=clamp((x-t*(2.+s*6.)-s*1.35)/(1.1+1.95*s),0.,1.);
     float w=.035*sin(z*3.14159)*(.34+.53*s);
     float offset=.141+.018*k+.183*s*z;
     float cut=mask(abs(v-offset),max(.001,w),aaStroke);
     slashes=max(slashes,cut*mask(abs(z-.5),.4,.099));
   }
   float rays=max(fan,slashes*.84)*body*alive;
   float outer=max(max(band*body,rays),max(.84*rim,orb));
   float cream=max(max(core*body,rays*.144),orb*.88);
   float bright=max(orb,max(wire*body,cream*.78));
   float light=peak(y,r*1.66+.079)*body*.269+peak(head,.484)*.19+spray*.83;
   float soft=mask(v,r*(.84+.214*brush(u*2.173))+.067,.17);
   float wash=soft*body*.411+peak(y,.46)*peak(x-.95,.945)*.131*alive*body;
   float halo=peak(abs(v-r*.98),.16)*body;
   cream=max(cream,rays*(.29+.39*peak(x-.42,.78)));
   vec3 color=mix(honey,lemon,.14+.86*cream);
   color=mix(color,white,bright);
   color=color*outer+lemon*light*.693+honey*wash;
   color.b=mix(color.b,min(.881,color.b*(.86+.12*n)),body*.82);
   color.g=mix(color.g,mix(.772,1.,core*.82+wire*.18)*glint,band*body*.61);
   color.rb-=vec2(.036,.044)*smoothstep(r*.48,r*.92,v)*band*body;
   color+=vec3(.063,.039,.02)*halo;
   color-=vec3(.0,.05,.09)*rim*(1.-orb);
   float clip=mask(abs(2.*st.y-1.),.739,.241)*smoothstep(.0,.058,x);
   clip*=mask(x-front,1.15,.49)*mask(st.x,.899,.1)*smoothstep(tail-.141,tail+.012,x);
   gl_FragColor=vec4(color,outer)*strength*clip;
 }`
export const glint=ink+`
 void main(){
   vec2 p=2.*st-1.;
   float d=length(p);
   float a=atan(p.y,p.x+.0000001);
   float flare=exp(-abs(p.y)*169.-sq(p.x/.328))+.7*exp(-abs(p.x)*184.-sq(p.y/.286));
   float diamond=abs(p.x*p.y)+.011*d;
   float spikes=mask(diamond,.003,.0025)*mask(d,.47,.33);
   float centre=peak(d,.067);
   float corona=.38*exp(-d*7.12)+.295*peak(d,.215);
   float flarelets=pow(max(cos(7.*a+seed),0.),24.)*peak(d,.145);
   float k=spikes+.979*flare+.397*flarelets;
   vec3 c=honey*corona+(lemon*k+white*centre*1.54);
   gl_FragColor=vec4(c,min(1.,k*.63+centre))*strength*mask(d,.8,.195);
 }`

// The vapour is built in local ribbon space. Move and roll the curls at
// different rates, tearing off the densest edges before they evaporate.
export const vapour=ink+`
 uniform vec2 extent;
 vec2 curl(vec2 p,vec2 center,float radius,float phase){
   vec2 d=p-center;
   float angle=phase*exp(-dot(d,d)/(radius*radius));
   float s=sin(angle),c=cos(angle);
   return center+mat2(c,s,-s,c)*d;
 }
 void main(){
   float t=clock;
   vec2 p=vec2(st.x*extent.x,(2.*st.y-1.)*extent.y);
   float x=p.x;
   float k=seed*1.564;
   float grow=smoothstep(.05,.48,t);
   float v=x-t*(1.18+.57*sin(k));
   float w=smoothstep(.0,2.1,x);
   float amp=(.081+.16*grow+.074*min(x,3.))*(.44+.56*w);
   if(abs(2.*st.y-1.)>.996||x>1.66+t*14.)discard;
   p.y-=.236*grow+.164*sin(v*2.897+k)*w+.091*sin(v*4.144+k+.83*t)*w;
   vec2 raw=p;
   for(int i=0;i<6;i++){
     float m=float(i);
     float side=mod(m,2.)*2.-1.;
     vec2 pivot=vec2(.24+.834*m+t*.851+.237*rand1(m),side*(.13+.19*grow));
     float radius=(.205+.29*w+.204*grow)*(.7+.73*rand1(m+10.));
     p=curl(p,pivot,radius,side*(1.81+1.21*grow+.68*sin(k+m)));
   }
   float u=p.x-t*1.36;
   float flow=sin(4.14*u+k)+.43*sin(6.18*u+k+t)+.16*sin(14.07*u-3.*t+k);
   float r=p.y-flow*amp*.328;
   float noise=.68+.49*brush(4.2*u+k)+.211*brush(9.*u-p.y);
   float den=r/(amp*noise);
   float body=mask(abs(den),1.,.21);
   float curlEdge=mask(abs(den-.52),.32,.23);
   float gaps=brush(u*2.38+k+den*.16);
   float outer=mask(abs(den+1.46),.28,.14)*smoothstep(.16,.69,gaps);
   float cloud=0.,chalk=0.;
   for(int j=0;j<6;j++){
      float id=float(j);
      float cx=.52+id*.872+t*(.71+.16*rand1(id));
      float cy=(rand1(id+1.4)-.5)*(.123+.95*w)+.227*cos(id+4.*t);
      float q=(.132+.475*w+.186*t)*(.646+.58*rand1(id+14.));
      vec2 point=(mix(p,raw,.817)-vec2(cx,cy))/q;
      float a=atan(point.y,point.x);
      float l=length(point)-.143*cos(4.*a+id+t*9.)-.047*sin(7.*a+id);
      cloud=max(cloud,mask(l,.94,.272));
      chalk=max(chalk,mask(abs(l-.884),.144,.229)*smoothstep(.02,.66,point.y)*mask(l,1.44,.11));
   }
   float breakup=1.-smoothstep(.34,.78,t)*(1.-gaps);
   float drift=smoothstep(t*.72,t*.72+.174,x)*mask(x,1.+t*14.,.66);
   float a=(.139*body+.125*curlEdge+.088*outer+.486*cloud+.153*chalk)*breakup*drift;
   a*=mask(abs(2.*st.y-1.),.813,.18)*mask(st.x,.84,.14);
   vec3 color=mix(vec3(.253,.292,.35),vec3(.609,.665,.764),min(1.,.22+curlEdge*.513+outer*.34+chalk*.472+cloud*.271));
   gl_FragColor=vec4(color*a,a)*strength;
 }`
