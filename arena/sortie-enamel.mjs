import {helmetCoat} from '../helmet-coat.js'
import {wingCoat} from '../wing-coat.js'

const VERT_DECLS = /* glsl */ `
attribute vec4 studioPoint;
attribute vec3 studioFinish;
varying vec3 eyePanel;
varying vec4 panelPoint;
varying vec3 shellFinish;`;

const VERT_PASS = /* glsl */ `
  eyePanel=studioPoint.xyz;
  panelPoint = studioPoint;
  #ifdef USE_SKINNING
    if(studioPoint.w>.5&&studioPoint.w<1.5){
      mat3 h=mat3(modelViewMatrix*bindMatrixInverse*boneMatX*bindMatrix);
      panelPoint.xyz=mat3(normalize(h[0]),normalize(h[1]),normalize(h[2]))*studioPoint.xyz;
    }
  #endif
  shellFinish = vec3(studioFinish.x * 255.,studioFinish.yz);`;

const FRAG_HELPERS = /* glsl */ `
varying vec4 panelPoint;
varying vec3 shellFinish;
uniform bool paintHero;
varying vec3 eyePanel;
vec3 key;
float energy;
float flash;

const float STUDIO_EXPOSURE = 1.05;
const vec3 LUMA_W = vec3(0.2126, 0.7152, 0.0722);
const mat3 INV_ACES_OUT = mat3(
  0.64304, 0.05927, 0.00596,
  0.31119, 0.93144, 0.06393,
  0.04578, 0.00929, 0.93012
);
const mat3 INV_ACES_IN = mat3(
  1.76474, -0.14703, -0.03634,
 -0.67578,  1.16025, -0.16244,
 -0.08896, -0.01322,  1.19877
);
vec3 srgbToLin(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}
vec3 invAcesFilmic(vec3 targetSrgb, float exposure) {
  vec3 u = INV_ACES_OUT * srgbToLin(clamp(targetSrgb, 0.0, 1.0));
  vec3 over = max(u - 0.92, 0.0);
  u = min(u, 0.92) + over / (1.0 + over * 4.0);
  vec3 a = max(1.0 - 0.983729 * u, 1e-4);
  vec3 b = 0.0245786 - 0.4329510 * u;
  vec3 c = -(0.000090537 + 0.238081 * u);
  vec3 v = (-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / (2.0 * a);
  return max((INV_ACES_IN * v) * (0.6 / exposure), 0.0);
}
`;

const FRAG_ADAPT = /* glsl */ `
  if (paintHero && panelPoint.w>.5 && (panelPoint.w<1.5 || shellFinish.x>.5)) {

    key=normalize(vec3(.76,1.,.57));
    energy=0.;
    flash=0.;
    vec3 V=normalize(vViewPosition);
    float facing=clamp(dot(normal,V),0.,1.);
    float f=dot(normal,key);
    float light=clamp(.14+1.05*vis,0.,1.);
    float dusk=clamp(edgeLight.x,0.,1.);
    float shade=clamp((.5+.5*f)*light,0.,1.);
    vec3 studio;
    float select;
    bool helmet=panelPoint.w<1.5;
    bool glass=helmet&&shellFinish.x>2.5;
    if(glass){
      vec3 lens;
      if(shellFinish.x>3.5){
        float hot=1.-smoothstep(.0,.22,abs(eyePanel.x));
        lens=mix(vec3(0.,.48,.67),vec3(0.,1.13,1.24),hot);
        lens*=.9+.1*facing;
      }else{
        float core=smoothstep(.175,.245,c.b);
        studio=mix(vec3(.991,.714,.063),vec3(.984,.947,.246),core);
        studio+=vec3(0.,.022,.068)*core*smoothstep(-.33,-.11,eyePanel.y);
        lens=invAcesFilmic(studio,STUDIO_EXPOSURE);
      }
      outgoingLight=lens+emissive;
    }else{
      vec3 surface=max(outgoingLight-totalEmissiveRadiance,vec3(0.));
      if(helmet){
        float gold=step(1.5,shellFinish.x);
        float pearl=smoothstep(.5,.80,min(c.b,c.g))*(1.-gold);
        vec3 shaded=c*mix(vec3(.34,.38,.58),vec3(1.05,1.06,1.08),shade);
        float ruby=smoothstep(.32,.61,c.r-c.b)*(1.-gold);
        shaded*=mix(vec3(1.),vec3(1.12,.52,.5),ruby);
        studio=helmetFinish(shaded,c,normal,V,f,light,facing,pearl,gold);
        studio=mix(studio,min(studio*vec3(1.035,1.042,1.04)+vec3(.062,.022,0.),vec3(.975,.875,.66)),gold);
        studio*=mix(vec3(1.),vec3(1.022+.098*f,1.016+.084*f,1.067),pearl);
        studio*=mix(vec3(.942,.942,.962),vec3(.964,.954,.973),gold);
        // Maintain the white edge without feeding a solid line into bloom.
        float under=1.-smoothstep(.19,.59,max(c.r,c.g));
        studio*=1.-.24*under*(1.-max(gold,ruby));
        vec3 roll=max(studio-.78,vec3(0.));
        studio=min(studio,vec3(.78))+roll/(1.+2.65*(1.-max(gold,ruby))*roll);
        studio*=1.-.18*gold*(1.-smoothstep(.21,.78,eyePanel.y));
        studio*=mix(vec3(1.),vec3(.92,.61,.57),ruby);
        select=.83+.12*gold+.134*ruby;
      }else{
        studio=wingFinish(normal,V,f,light,pow(1.-facing,3.));
        select=.52;
      }
      float strength=select*(1.-.40*dusk)*(.6+.4*light);
      float L=dot(surface,LUMA_W);
      float sun=clamp(L/max(.08,dot(srgbToLin(c),LUMA_W)),.0,2.3);
      float cover=mix(.54,1.12,smoothstep(.03,1.9,sun));
      float brass=helmet?step(1.5,shellFinish.x):0.;
      cover=mix(cover,.96,brass*(1.-dusk)*.58);
      if(helmet)cover*=mix(.72,1.09,max(brass,shade));
      vec3 paint=invAcesFilmic(studio,STUDIO_EXPOSURE)*cover;
      vec3 glint=max(totalEmissiveRadiance-emissive,vec3(0.));
      paint+=glint*.045+min(reflectedLight.directSpecular*.07,paint*.29);
      outgoingLight=mix(outgoingLight-emissive,paint,strength)+emissive;
    }
  }`;

export function integrateExhibit(shader,enable) {
  shader.uniforms.paintHero=enable
  const wingFn = String(wingCoat).replace(/\bcoat\b/g, 'shellFinish');
  const headFn = helmetCoat.replace('mat3(viewMatrix)*panelPoint.xyz','panelPoint.xyz');
  const fragHeader = `${FRAG_HELPERS}\n${headFn}\n${wingFn}\n`;

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_DECLS}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_PASS}`);

  shader.fragmentShader = shader.fragmentShader
    .replace(/void\s+main\s*\(\s*\)\s*\{/, `${fragHeader}void main() {`)
    .replace('#include <opaque_fragment>', `${FRAG_ADAPT}\n#include <opaque_fragment>`);

  return shader;
}
