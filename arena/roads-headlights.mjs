// Instanced over both traffic LODs. A single premultiplied pass combines
// soft contact shadows with additive light. All ground decals follow grade.
const shared=/* glsl */ `
  uniform float uRoadNight,uRoadWet,uRoadQuality,uRoadTime,uRoadRain;
  uniform vec2 uRoadWind;
  varying vec2 st,world;
  varying vec4 energy,shape;
`
export const vertexShader=shared+/* glsl */ `
  attribute vec4 lightCentre,lightAxis;
  uniform vec3 uRoadSun;

  void main() {
    float lengthZ=lightCentre.w;
    bool vehicle=lengthZ>.01, bulb=lengthZ==0.;
    vec3 centre=lightCentre.xyz;
    vec3 forward=lightAxis.xyz;
    vec3 right=vec3(forward.z,0.,-forward.x);
    vec3 eye=cameraPosition-centre;
    float range=length(eye);
    vec3 view=eye/max(.01,range);
    bool bus=lengthZ>1., tram=lengthZ>.8 && !bus;
    float beamGap=bus?.165:tram?0.:.106;
    float halfWidth=bus?.251:.185;
    bool second=position.z>6.5;
    float role=second?position.z-4.:position.z;
    bool rear=role==2. || role==4. || role==6.;
    float signZ=rear?-1.:1.;
    float fade=1.-smoothstep(48.,99.,range);
    float front=max(.0,signZ*dot(forward,view));
    float braking=lightAxis.w<0.?1.:0.;
    float height=bus?.149:tram?.145:.121;
    vec3 lamp=centre+forward*(lengthZ+.009)*signZ+vec3(0.,height,0.);
    float dim=rear ? .57+.66*braking : (bus ? .84 : .88);
    vec3 tint=rear?vec3(1.,.018,.006):(bus?vec3(1.,.835,.61):vec3(.96,.935,.865));
    if (!vehicle) {
      lamp=centre;
      float type=-lengthZ;
      tint=bulb?vec3(1.,.605,.294):type<1.5?vec3(1.,.029,.006):
        type<2.5?vec3(1.,.43,.046):vec3(.018,1.,.61);
      dim=bulb?.91:1.36;
      beamGap=0.;
      front=1.;
      height=lightAxis.w;
    }
    vec2 uv=position.xy;
    vec4 point;
    st=uv;
    world=centre.xz;
    shape=vec4(0.);
    energy=vec4(tint,fade*dim);
    bool low=uRoadQuality<.5;
    if (position.z>8.5) {
      // Spray from the two rear tyres is carried behind the vehicle and
      // advected by the same crosswind as the harbour rain. No plume at rest.
      float speed=lightAxis.w;
      if (speed<.08 || range>22. || !vehicle || tram) {
        gl_Position=vec4(2.,2.,2.,1.);
        return;
      }
      float side=position.z>9.5?1.:-1.;
      float u=uv.y*.5+.5;
      vec3 jet=-forward*(.52+.82*speed)+vec3(uRoadWind.x*.013,.166,uRoadWind.y*.013);
      vec3 strip=cross(view,jet);
      strip=strip/max(.01,length(strip));
      vec3 start=centre-forward*(bus?.874:.303)+right*side*(halfWidth-.01);
      vec3 v=start+jet*u+strip*uv.x*(.045+.215*u);
      v.y+=.032;
      st=vec2(uv.x,u);
      world=start.xz;
      shape=vec4(4.,speed,side,0.);
      energy=vec4(.66,.74,.83,uRoadRain*speed*(1.-smoothstep(15.,22.,range)));
      gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);
      return;
    }
    // Skip unused quads of fixtures, distant cars and daylight beams.
    if ((second && (!vehicle || tram)) || (!vehicle && role!=3. && !(role==5. && !bulb)) ||
        (low && role>2.) || (role>4.5 && range>34.) ||
        (role==0. && range>52.) || (role>0. && uRoadNight<.01 && (role<3. || role>=5. || bulb))) {
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    if (role==0.) {
      // Sweep a rounded chassis footprint away from the sun. The dark
      // core remains directly beneath the wheels in shadow or at night.
      vec2 sun=vec2(dot(right.xz,uRoadSun.xz),dot(forward.xz,uRoadSun.xz));
      float throwDistance=min(1.45,(bus||tram?.65:.246)/max(.24,uRoadSun.y));
      vec2 shift=-sun*throwDistance*(1.-smoothstep(.51,.98,uRoadNight));
      st=uv*(vec2(halfWidth,lengthZ)+abs(shift)*.5+.199)+shift*.5;
      vec3 v=centre+right*st.x+forward*st.y;
      v.y+=.014;
      point=viewMatrix*vec4(v,1.);
      shape=vec4(0.,halfWidth,lengthZ,1.);
      energy=vec4(shift,0.,1.-smoothstep(28.,52.,range));
    } else if (role<2.5) {
      float along=.5+.5*uv.y;
      float d=along*(rear?.86:2.05);
      float lateral=uv.x*(beamGap+.145+along*(rear?.404:.651));
      vec3 v=lamp+right*lateral+forward*(d-.032)*signZ;
      v.y+=.018-height;
      world=v.xz;
      point=viewMatrix*vec4(v,1.);
      st=vec2(lateral,along);
      shape=vec4(1.,beamGap,rear?1.:0.,0.);
      energy.a*=uRoadNight*(.83+.17*front);
    } else if (role<4.5) {
      float radius=(bulb?.424:vehicle?.277:.256)+range*.0044;
      vec3 socket=lamp+right*beamGap*(second?1.:-1.);
      point=viewMatrix*vec4(socket,1.);
      point.xy+=uv*radius;
      point.z+=min(.078,range*.015);
      shape=vec4(2.,0.,0.,bulb?1.:0.);
      float power=vehicle?(.058+uRoadNight)*(.36+front*.85):bulb?uRoadNight:.31+.71*uRoadNight;
      energy.a*=power;
    } else {
      // A reflected lamp centre lies where the eye crosses the virtual
      // light mirrored under the street. Stretch the lobe toward the eye.
      vec2 ray=cameraPosition.xz-lamp.xz;
      float d=max(.002,length(ray));
      vec2 tangent=ray/d;
      vec2 lateral=vec2(tangent.y,-tangent.x);
      float projected=clamp(d*height/max(.45,eye.y+height),.06,vehicle?.76:1.64);
      float along=uv.y*(vehicle?.49:1.03)+projected;
      float across=uv.x*(vehicle?.37:.46);
      vec2 planar=along*tangent+across*lateral;
      vec3 v=lamp+vec3(planar.x,.019-height+dot(planar,forward.xz)*forward.y,planar.y);
      world=v.xz;
      point=viewMatrix*vec4(v,1.);
      st=vec2(across,uv.y);
      shape=vec4(3.,beamGap*dot(right.xz,lateral),vehicle?1.:0.,rear?1.:0.);
      energy.a*=uRoadNight*(.29+.81*front)*(1.-smoothstep(22.,34.,range));
    }
    gl_Position=projectionMatrix*point;
  }
`

export const fragmentShader=shared+/* glsl */ `
  uniform sampler2D uRoadGrain;
  uniform bool uPaved;
  float footprint(vec2 p) {
    vec2 edge=abs(p)-shape.yz+.068;
    return length(max(edge,vec2(0.)))+min(max(edge.x,edge.y),0.)-.068;
  }
  void main() {
    float energyScale=0.,shade=0.;
    if (shape.x>3.5) {
      float drift=uRoadTime*(.75+shape.y*.46);
      vec2 uv=vec2(st.x*.18,st.y*.83-drift)+world*.318;
      float grain=uPaved ? texture2D(uRoadGrain,uv).g:.218;
      float fog=exp(-3.1*st.x*st.x)*smoothstep(.0,.17,st.y)*(1.-smoothstep(.18,.97,st.y));
      energyScale=fog*clamp(.187+.84*(grain-.22),.04,.38);
      shade=energyScale*energy.w*.54;
    } else if (shape.x<.5) {
      vec2 delta=energy.xy;
      float t=clamp(dot(st,delta)/max(.00001,dot(delta,delta)),0.,1.);
      float projected=1.-smoothstep(-.109,.107,footprint(st-delta*t));
      float contact=1.-smoothstep(-.072,.137,footprint(st));
      float tyre=1.-smoothstep(-.01,.059,footprint(st));
      shade=(.47*contact+.26*tyre+.27*projected*(1.-uRoadNight))*energy.w;
    } else if (shape.x>1.5 && shape.x<2.5) {
      float r=length(st);
      float aura=pow(max(0.,1.-r),3.4);
      float core=1.-smoothstep(.014,.143,r);
      float glint=exp(-abs(st.y)*40.)*max(0.,1.-abs(st.x));
      energyScale=.34*aura+.86*core+glint*(.062+.13*shape.w);
    } else {
      vec2 grain=vec2(0.);
      if (uPaved && uRoadQuality>1.5) {
        grain=vec2(texture2D(uRoadGrain,world*.89).g,texture2D(uRoadGrain,world*.18).g)-.235;
      }
      float damp=smoothstep(.47,.94,uRoadWet);
      if (shape.x<1.5) {
        float v=st.y;
        float x=abs(st.x+grain.x*.14);
        float rear=shape.z;
        float curb=mix(1.,1.18,smoothstep(-.05,.25,-st.x))*(1.-rear)+rear;
        float beam=1.-smoothstep(.005,(.118+v*.42+shape.y)*curb,x);
        float pair=1.-smoothstep(.005,(.056+v*.26)*mix(1.,1.08,curb-1.),abs(x-shape.y));
        float spread=(.112*beam+.114*pair)*smoothstep(.0,.27,v)*(1.-smoothstep(.19,.98,v));
        float scatter=clamp(.88+grain.y*4.2+grain.x*2.3,.38,1.55);
        energyScale=spread*scatter*(.78+.58*damp)*(1.-rear*.28);
      } else {
        float x=abs(abs(st.x+grain.x*.23)-abs(shape.y));
        float width=.102-.041*shape.z;
        float core=exp(-pow(x/width,2.));
        float halo=exp(-pow(x/(width*2.15),2.));
        float breakUp=clamp(.91+grain.x*4.68+grain.y*5.,.11,1.93);
        float tail=1.-smoothstep(.03,1.,abs(st.y+grain.x*.53));
        energyScale=(.62*core+.24*halo)*tail*breakUp*(.055+.98*damp);
      }
    }
    gl_FragColor=vec4(energy.rgb*(energy.w*energyScale),min(.95,shade));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
