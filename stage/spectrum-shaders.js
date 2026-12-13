// The camera-facing width is evaluated at draw time. The wing editor frames
// the moving assembly after sampling it, including on reverse scrubs.
export const stripVertex=`
 uniform vec3 origin,axis;
 uniform vec2 span;
 varying vec2 paper;
 void main(){
   vec3 base=(viewMatrix*vec4(origin,1.)).xyz;
   vec3 forward=mat3(viewMatrix)*axis;
   vec3 side=cross(forward,-base);
   side=dot(side,side)>.0000001?normalize(side):vec3(0.,1.,0.);
   paper=vec2(uv.x,2.*uv.y-1.);
   vec3 point=base+forward*(span.x*paper.x)+side*(span.y*paper.y);
   gl_Position=projectionMatrix*vec4(point,1.);
 }`
export const starVertex=`
 uniform vec3 origin;
 uniform vec2 span;
 varying vec2 paper;
 void main(){
   vec4 pos=viewMatrix*vec4(origin,1.);
   paper=uv*2.-1.;
   // Lift the optical disc, preserving its centre in projection. Only
   // the immediate rim can be covered. The rest of the scene still occludes it.
   pos.xyz*=max(.77,1.-min(.24,span.x*.46)/max(.3,-pos.z));
   pos.xy+=paper*span;
   gl_Position=projectionMatrix*pos;
 }`
const ink=`
 varying vec2 paper;
 uniform vec2 span;
 uniform vec3 edge,tint;
 uniform vec4 air,light,phase;
 uniform float seed,scale;
 #define tick air.x
 #define rush air.z
 #define ball air.w
 #define strength light.x
 #define heat light.y
 #define tail light.z
 #define charge light.w
 #define pulse phase.x
 #define ruby phase.y
 #define rose phase.z
 #define veil phase.w
 float sq(float x){return x*x;}
 float band(float x,float width,float blur){
   float aa=max(.56*fwidth(x),blur);
   return 1.-smoothstep(width-aa,width+aa,abs(x));
 }
`
// Work in painted world-space units so tilting the camera or changing
// the visible distance never rescales the streaks or the speed of the flow.
export const column=ink+`
 void main(){
   float u=paper.x;
   float x=u*span.x/scale;
   float y=paper.y*span.y/scale;
   float t=tick*27.+seed;
   float k=1.-smoothstep(0.,.097,x);
   float speed=x*4.1-t;
   float group=sin(speed+.63*sin(speed*.85+2.))+sin(speed*1.82)*.45;
   float wave=sin(x*18.-t*3.2+sign(y))*sin(x*8.1-t*.6);
   float aura=exp(-x*.93);
   float wid=(.036+.008*heat+.058*rush+.017*aura)*(.71+.29*heat);
   float front=1.-smoothstep(.53,1.,u);
   float surge=sin(3.7*x-25.*tick+2.*sign(y));
   float shear=abs(fract(.432*x-2.73*tick+.177*sign(y))-.5)*4.-1.;
   float swell=.773*exp(-sq((tick-.537-.015*x)/.169));
   float drift=.648+.202*surge+.15*shear;
   float fan=(.068+.138*x+.071*(1.-k))*(.223+.91*rush+swell);
   float longShape=.037+fan*(.74+.28*drift);
   float r=mix(wid,longShape,veil);
   r=mix(r,.089+.051*x+.057*(1.-k),ruby);
   float blade=sqrt(max(.0,1.-u))*(1.-smoothstep(.53,1.,u));
   r=mix(r,(.162+.122*rush)*blade,rose);
   r*=mix(.078,1.,heat)*pulse;
   r*=1.+.006*group+.003*wave+(.054+.022*group)*aura;
   r*=mix(1.,front,1.-rose);
   r=max(r,.0001);
   float d=y-.0028*group*(1.-k)*heat*(1.-rose);
   float q=abs(d)/max(.006,r);
   float body=band(d,r,.009);
   float centre=band(d,r*(.431+.022*wave),.006);
   float haze=exp(-.66*q*q)*.52+exp(-.94*q)*.37;
   float filament=pow(max(0.,sin(q*12.2+x*6.43-t*3.+sign(y))),7.);
   float stream=smoothstep(-.45,.94,sin(x*4.57-t*1.28+q*6.3+sign(y)*3.7));
   float rim=band(q-1.18-.044*group,.029,.056);
   vec3 color=mix(edge,tint,.18+.21*stream+.31*veil);
   vec3 lit=mix(color,vec3(1.),centre);
   float opacity=body*.96;
   vec3 brush=lit*body+edge*(haze*.51+.24*rim);
   brush+=tint*(.23+.56*veil)*filament*stream*band(q-.92,.56,.12);
   brush+=vec3(.55,1.,.83)*.34*centre;
   if(veil>.5){
     float moving=strength*band(d,r*(1.28+.076*surge),.029)*pow(max(0.,drift),2.);
     float slice=abs(d)-(.866+shear*.165)*r;
     float wide=band(d,r*(.67+.065*wave),.006);
     float sharp=band(slice,.027,.009);
     float lon=band(d,.019+r*.321,.009);
     brush=(.588+.291*rush+.117*drift)*body*mix(edge,tint,wide*.741+.094);
     brush+=tint*(.194*haze+.175*filament*stream*body+.36*sharp);
     brush+=vec3(.365,1.,.537)*(.17*moving+.29*rim);
     brush+=vec3(.67,.75,.565)*lon;
     opacity=max(body*(.68+.30*rush),lon);
   }
   if(rose>.5){
     brush=mix(vec3(1.,.09,.53),vec3(1.,.96,1.),band(d,r*.64,.013))*body;
     brush+=edge*(.78*haze+.23*filament*stream*body)+tint*.24*centre;
   }
   if(ruby>.5){
     // A vermilion ribbon INSIDE a much broader pearl and ice envelope.
     // The centre survives for a few frames after the ice drops away.
     float inner=.012+(r*(.241+.006*wave+.004*group))*heat;
     float cut=band(d,inner,.004);
     float pale=band(d,r*.71,.038);
     vec3 mantle=mix(vec3(.342,.746,.956),vec3(1.03,1.08,1.1),pale);
     brush=mantle*body+vec3(.187,.487,.861)*(haze*.48+.234*rim);
     brush+=vec3(.72,.923,1.)*.48*filament*stream*band(q-.983,.4,.11);
     brush=mix(brush,vec3(1.,.019,.064)+vec3(.19,.051,.047)*stream,cut);
     opacity=max(opacity,cut);
   }
   float power=tail*(1.-smoothstep(.96,1.,abs(paper.y)));
   if(ruby+rose+veil<.5)power*=.488+.512*heat;
   if(ruby>.5) {
      float after=band(d,.011*front,.006)*.72;
      brush=mix(vec3(1.,.035,.112)*after,brush,smoothstep(.0,.53,heat));
      opacity=mix(after,opacity,smoothstep(.0,.53,heat));
   }
   if(rose>.5)power*=1.-smoothstep(.87,1.,u);
   else power*=(1.-smoothstep(.764,.995,u))*smoothstep(.001,.036,front);
   power*=smoothstep(-.019,.012,x);
   gl_FragColor=vec4(brush,opacity)*power;
 }`
export const helios=ink+`
 float glint(vec2 p,float limit,float thin){
   vec2 v=abs(p);
   float h=1.-smoothstep(.0,limit,v.x);
   return h*band(v.y,.0006+thin*h*h*h,.0017);
 }
 void main(){
   vec2 p=paper;
   float d=length(p);
   float a=atan(p.y,p.x)+seed;
   float radial=exp(-13.3*d*d)*.417+exp(-7.4*d)*.54;
   float fog=radial*(.25+.65*strength);
   float s=sin(5.*a+tick*4.)*.052+.036*sin(13.*a-tick*15.);
   float radius=.02+.031*charge+.061*heat+.148*ball;
   float r=radius*(1.+s*(1.-.75*ruby));
   float ray=1.-smoothstep(.05,.73,d);
   float crown=(pow(max(0.,cos(11.*a+.6*sin(a*3.))),15.)*.86+
                pow(max(0.,sin(17.*a)),27.)*.637)*ray*ray;
   float orb=band(d,r,.022);
   float spoke=glint(p,.69+.25*ball,.016)+glint(p.yx,.61+.177*charge,.014);
   float phi=.761+.098*sin(tick*6.+seed);
   vec2 b=mat2(cos(phi),sin(phi),-sin(phi),cos(phi))*p;
   spoke+=.64*(glint(b,.51,.008)+glint(b.yx,.39,.008));
   float pin=exp(-d*23.);
   vec3 col=edge*(fog+pin*.26)+tint*(.19*fog+pin*.553);
   col+=mix(tint,vec3(1.),.44)*spoke*(.26*heat+1.29*charge+.78*ball+.33*rush);
   col+=orb*(tint*.42+vec3(.921,.94,.981));
   col+=mix(edge,tint,.574)*crown*ball*2.82;
   float cover=orb*.94;
   if(ruby>.5){
     float pearl=band(d-r,.019,.014);
     float disc=band(d,r-.026,.014)*smoothstep(.05,.75,ball);
     float rays=glint(b,.78,.023)+glint(b.yx,.77,.024);
     vec3 dawn=vec3(1.,.056,.39)*fog+vec3(1.,.45,.916)*(spoke*.43+rays*.92+pin*.81);
     dawn+=vec3(1.,.769,1.)*(pearl*1.88+exp(-abs(d-r)*28.)*.68)*ball;
     dawn=mix(dawn,vec3(1.,.051,.166)+vec3(.0,.173,.202)*pin,disc);
     dawn+=vec3(.98,.844,1.)*rays*1.1*smoothstep(.55*r,.97*r,d)*ball;
     col=mix(dawn,vec3(.578,.812,1.)*(fog*.74+pin)+orb*vec3(1.4,.98,1.1),heat);
     cover=max(disc,orb*heat);
   }
   float fadeOut=1.-smoothstep(.78,1.,d);
   gl_FragColor=vec4(col,cover)*clamp(strength,0.,1.)*fadeOut;
 }`
