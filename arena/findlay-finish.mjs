export function finishFindlay(material) {
  const fdpUni = { value: 1 };
  const fdpPrevCompile = material.onBeforeCompile;
  const fdpPrevKey = material.customProgramCacheKey;
  material.customProgramCacheKey = function () {
    const fdpK = typeof fdpPrevKey === 'function' ? fdpPrevKey.call(this) : '';
    return fdpK ? `${fdpK}|fdp2` : 'fdp2';
  };
  material.onBeforeCompile = function (fdpShader, fdpRenderer) {
    if (typeof fdpPrevCompile === 'function') fdpPrevCompile.call(this, fdpShader, fdpRenderer);
    fdpShader.uniforms.uFindlayFinish = fdpUni;
    fdpShader.vertexShader = fdpShader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 findlay;\nvarying vec3 fdpAttr;\nvarying float fdpDist;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nfdpAttr=findlay;\nfdpDist=length(mvPosition.xyz);');
    fdpShader.fragmentShader = fdpShader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uFindlayFinish;
varying vec3 fdpAttr;
varying float fdpDist;
float fdpH1(vec2 fdpP){vec3 fdpQ=fract(vec3(fdpP.xyx)*0.1031);fdpQ+=dot(fdpQ,fdpQ.yzx+33.33);return fract((fdpQ.x+fdpQ.y)*fdpQ.z);}
vec2 fdpH2(vec2 fdpP){vec3 fdpQ=fract(vec3(fdpP.xyx)*vec3(0.1031,0.1030,0.0973));fdpQ+=dot(fdpQ,fdpQ.yzx+33.33);return fract((fdpQ.xx+fdpQ.yz)*fdpQ.zy);}
float fdpN(vec2 fdpP){vec2 fdpI=floor(fdpP),fdpF=fract(fdpP);fdpF*=fdpF*(3.0-2.0*fdpF);return mix(mix(fdpH1(fdpI),fdpH1(fdpI+vec2(1.0,0.0)),fdpF.x),mix(fdpH1(fdpI+vec2(0.0,1.0)),fdpH1(fdpI+vec2(1.0,1.0)),fdpF.x),fdpF.y);}
float fdpFbm(vec2 fdpP){float fdpA=0.5,fdpS=0.0;mat2 fdpR=mat2(0.8,0.6,-0.6,0.8);for(int fdpI=0;fdpI<3;fdpI++){fdpS+=fdpA*fdpN(fdpP);fdpP=fdpR*fdpP*2.03+vec2(17.1,9.7);fdpA*=0.5;}return fdpS*1.143;}
float fdpSpot(vec2 fdpP,float fdpS,float fdpD,float fdpR,float fdpA){vec2 fdpC=floor(fdpP),fdpF=fract(fdpP);if(fdpH1(fdpC+19.3)<1.0-fdpD)return 0.0;vec2 fdpV=fdpF-(0.28+0.44*fdpH2(fdpC));float fdpG=fdpH1(fdpC+41.7)*6.28318;vec2 fdpU=vec2(cos(fdpG),sin(fdpG));float fdpL=length(vec2(dot(fdpV,fdpU),dot(fdpV,vec2(-fdpU.y,fdpU.x))*fdpA)),fdpRr=fdpR*(0.7+0.6*fdpH1(fdpC+7.1));return 1.0-smoothstep(fdpRr,fdpRr+max(fdpS,0.015),fdpL);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if(uFindlayFinish>0.001){
  vec2 fdpP=fdpAttr.xy,fdpFw=clamp(fwidth(fdpP),vec2(1e-4),vec2(0.08));
  float fdpAmt=clamp(uFindlayFinish,0.0,1.0),fdpFwm=max(fdpFw.x,fdpFw.y),fdpFade=1.0-smoothstep(14.0,27.0,fdpDist);
  float fdpLo=smoothstep(0.0,0.25,fdpAmt),fdpHi=smoothstep(0.25,1.0,fdpAmt)*fdpFade,fdpKind=floor(fdpAttr.z+0.5);
  vec3 fdpCol=diffuseColor.rgb;
  float fdpLum=max(dot(fdpCol,vec3(0.2126,0.7152,0.0722)),0.04);
  if(fdpKind>0.5&&fdpKind<1.5){
    float fdpWy=max(fdpP.y,0.0),fdpMac=fdpN(vec2(fdpP.x*0.55,fdpWy*0.7)),fdpBand=fdpN(vec2(fdpP.x*2.1+fdpMac*0.6,fdpWy*0.35));
    float fdpGrime=smoothstep(0.0,0.85,fdpWy)*(0.5+0.5*fdpBand);
    fdpCol*=mix(vec3(1.0),mix(vec3(0.84,0.89,0.95),vec3(1.06,1.03,0.96),fdpMac)*(1.0-0.18*(1.0-fdpBand)-0.14*fdpGrime),fdpLo);
    if(fdpHi>0.001){
      vec2 fdpWp=vec2(fdpP.x,fdpWy);
      float fdpRy=fdpWy/0.072,fdpRow=floor(fdpRy),fdpRf=fract(fdpRy),fdpBw=mix(0.145,0.195,fdpH1(vec2(fdpRow,1.7)));
      float fdpRx=fdpP.x/fdpBw+0.5*mod(fdpRow,2.0)+0.23*fdpH1(vec2(fdpRow,5.3)),fdpCf=fract(fdpRx);
      vec2 fdpBid=vec2(floor(fdpRx),fdpRow),fdpBh=fdpH2(fdpBid+11.4);
      float fdpJit=(fdpN(fdpWp*14.0)-0.5)*0.0022,fdpBf=1.0-smoothstep(0.012,0.036,fdpFwm),fdpGr=fdpFbm(fdpWp*18.0+fdpBh*7.0);
      float fdpDy=(0.5-abs(fdpRf-0.5))*0.072+fdpJit,fdpDx=(0.5-abs(fdpCf-0.5))*fdpBw+fdpJit;
      float fdpMort=max(1.0-smoothstep(0.0024,0.0024+max(fdpFw.y*1.25,0.0012),fdpDy),1.0-smoothstep(0.0020,0.0020+max(fdpFw.x*1.25,0.0012),fdpDx))*fdpBf;
      vec3 fdpMh=mix(vec3(0.84,0.90,0.98),mix(vec3(1.06,1.02,0.94),vec3(0.95,0.89,0.82),fdpBh.y),fdpBh.x);
      float fdpShld=smoothstep(0.03,0.10,fdpRf)*(1.0-smoothstep(0.11,0.24,fdpRf))*(1.0-fdpMort)*(0.55+0.45*fdpGr)*fdpBf;
      float fdpUnd=smoothstep(0.80,0.96,fdpRf)*(1.0-fdpMort)*fdpBf;
      vec3 fdpW=fdpCol*fdpMh*(0.86+0.24*fdpH1(fdpBid+29.1)+(fdpGr-0.5)*0.14)*(1.0+0.16*fdpShld-0.14*fdpUnd-0.30*fdpMort);
      float fdpSw=fdpP.x+(fdpFbm(vec2(fdpP.x*1.6,fdpWy*0.9))-0.5)*0.16;
      float fdpSt1=fdpFbm(vec2(fdpSw*3.4,fdpWy*0.42)),fdpSt2=fdpN(vec2(fdpSw*9.5,fdpWy*0.85));
      float fdpStL=smoothstep(0.0,0.06,fdpWy)*(1.0-smoothstep(0.28+0.95*fdpSt1,0.68+1.15*fdpSt1,fdpWy));
      float fdpWet=smoothstep(0.36,0.72,fdpSt1*0.68+fdpSt2*0.32+0.14*fdpMort)*(0.45+0.55*fdpStL);
      float fdpMos=smoothstep(0.46,0.80,fdpSt1*0.62+fdpSt2*0.38+0.22*fdpMort)*(0.35+0.65*fdpStL);
      fdpW=mix(fdpW*(1.0-0.44*fdpWet),fdpW*vec3(0.22,0.34,0.16)+vec3(0.004,0.010,0.003),fdpMos*0.78);
      float fdpWcol=floor(fdpP.x/0.52),fdpWrow=max(floor((fdpWy-0.22)/0.42),0.0);
      vec2 fdpWid=vec2(fdpWcol,fdpWrow),fdpWh=fdpH2(fdpWid+63.7);
      float fdpWok=step(fdpWrow<0.5?0.42:0.30,fdpH1(fdpWid+81.2))*step(0.24,fdpWy);
      vec2 fdpWd=fdpWp-vec2((fdpWcol+0.22+0.56*fdpWh.x)*0.52,0.22+(fdpWrow+0.42+0.22*fdpWh.y)*0.42);
      float fdpWr=0.0105+0.0025*fdpWh.x,fdpWl=length(fdpWd*vec2(1.0,1.15));
      float fdpWeep=fdpWok*(1.0-smoothstep(fdpWr,fdpWr+max(fdpFwm*1.4,0.0018),fdpWl));
      float fdpWrim=fdpWok*smoothstep(fdpWr*0.75,fdpWr*1.25,fdpWl)*(1.0-smoothstep(fdpWr*1.25,fdpWr*2.1,fdpWl))*smoothstep(-0.002,0.009,fdpWd.y);
      float fdpWdrib=fdpWok*smoothstep(-0.004,0.014,fdpWd.y)*(1.0-smoothstep(0.03,0.145,fdpWd.y))*exp(-abs(fdpWd.x+(fdpN(fdpWp*16.0)-0.5)*0.008)/(0.013+0.035*max(fdpWd.y,0.0)));
      fdpW*=max(1.0-0.78*fdpWeep+0.14*fdpWrim,0.16)*(1.0-0.40*fdpWdrib);
      float fdpIvyP=smoothstep(0.26,0.75,fdpWy)*smoothstep(0.46,0.76,fdpFbm(vec2(fdpP.x*1.9,fdpWy*1.4)+5.2));
      float fdpVein=1.0-abs(fdpN(vec2(fdpP.x*15.0,fdpWy*11.0)+fdpFbm(fdpWp*5.0)*1.4)*2.0-1.0);
      float fdpIvy=fdpIvyP*smoothstep(0.68,0.90,fdpVein+fdpMort*0.26)*(1.0-smoothstep(0.010,0.030,fdpFwm));
      fdpCol=mix(fdpCol,mix(fdpW,vec3(0.022,0.044,0.013)+fdpCol*vec3(0.18,0.30,0.12),fdpIvy*0.85),fdpHi);
    }
  }else if(fdpKind>1.5&&fdpKind<2.5){
    float fdpAw=fdpN(vec2(fdpP.x*0.85,fdpP.y*2.4)),fdpEl=max(fdpP.y+0.174,0.0),fdpEr=max(0.154-fdpP.y,0.0);
    float fdpELo=max(1.0-smoothstep(0.0,0.042+0.068*fdpN(vec2(fdpP.x*1.4+3.1,1.7)),fdpEl),1.0-smoothstep(0.0,0.065+0.085*fdpN(vec2(fdpP.x*1.1-7.4,9.2)),fdpEr));
    fdpCol*=mix(vec3(1.0),mix(vec3(0.95,0.93,0.91),vec3(1.09,1.03,0.94),fdpAw*(1.0-0.65*fdpELo))*(1.0-0.22*fdpELo),fdpLo);
    if(fdpHi>0.001){
      vec2 fdpAr=mat2(0.82,0.57,-0.57,0.82)*fdpP;
      float fdpWear=fdpFbm(vec2(fdpP.x*2.8,fdpP.y*4.5)),fdpAgF=1.0-smoothstep(0.0035,0.014,fdpFwm),fdpAg1=fdpN(fdpAr*42.0),fdpAg2=fdpN(fdpAr*88.0+13.7);
      float fdpChip=smoothstep(0.54,0.80,fdpAg1*0.55+fdpAg2*0.45)*fdpAgF,fdpPit=smoothstep(0.56,0.82,1.0-(fdpAg1*0.6+fdpAg2*0.4))*fdpAgF;
      vec3 fdpAsp=mix(fdpCol*mix(vec3(0.95,0.92,0.89),vec3(1.07,1.02,0.95),fdpWear),fdpCol*vec3(0.92,1.02,1.15)+vec3(0.012,0.016,0.022)*fdpLum,fdpChip*0.55)*(1.0-0.14*fdpPit);
      float fdpDnL=fdpFbm(vec2(fdpP.x*4.8+1.3,fdpP.y*9.0)),fdpDnR=fdpFbm(vec2(fdpP.x*3.9-6.2,fdpP.y*8.0));
      float fdpDirt=clamp(max((1.0-smoothstep(0.008,0.025+0.075*fdpDnL,fdpEl+(fdpDnL-0.5)*0.024))*0.78,1.0-smoothstep(0.012,0.045+0.095*fdpDnR,fdpEr+(fdpDnR-0.5)*0.032)),0.0,1.0);
      vec3 fdpDC=mix(vec3(0.045,0.034,0.018),vec3(0.095,0.072,0.038),fdpFbm(fdpAr*24.0+4.1))*(0.65+1.4*fdpLum);
      fdpAsp=mix(fdpAsp,mix(fdpDC,fdpDC*vec3(0.65,0.95,0.55),(1.0-smoothstep(0.0,0.028,min(fdpEl,fdpEr)))*smoothstep(0.45,0.75,fdpDnR)*0.65),fdpDirt*0.76);
      float fdpSF=(1.0-smoothstep(0.003,0.011,fdpFwm))*smoothstep(0.35,0.72,fdpFbm(fdpP*4.5+8.3)+fdpDirt*0.38);
      float fdpSd=clamp(max(fdpSpot(fdpAr*34.0+vec2(fdpWear*0.7,-fdpWear*0.5),fdpFwm*34.0,0.34,0.085,1.85),fdpSpot(mat2(0.64,-0.77,0.77,0.64)*fdpP*47.0+11.2,fdpFwm*47.0,0.24,0.080,1.65))*fdpSF,0.0,1.0);
      fdpCol=mix(fdpCol,mix(fdpAsp,mix(vec3(0.28,0.145,0.032),vec3(0.46,0.245,0.055),fdpAg1)*(0.7+1.1*fdpLum),fdpSd*0.88),fdpHi);
    }
  }else if(fdpKind>3.5){
    float fdpPatch=fdpN(fdpP*vec2(2.6,1.43));
    fdpCol*=mix(vec3(1.0),mix(vec3(.60,.59,.55),vec3(.99,.98,.92),fdpPatch),fdpLo);
    if(fdpHi>0.001) {
      float fdpDust=fdpFbm(fdpP*19.4),fdpGravel=fdpN(fdpP*118.);
      fdpCol*=1.+fdpHi*((fdpDust-.43)*.58+(fdpGravel-.50)*.49*(1.-smoothstep(.004,.013,fdpFwm)));
    }
  }else if(fdpKind>2.5){
    fdpCol*=mix(vec3(1.0),mix(vec3(0.86,0.89,0.84),vec3(1.06,1.05,1.02),fdpN(vec2(fdpP.x*1.3,fdpP.y*3.5))),fdpLo);
    if(fdpHi>0.001){
      float fdpCj=(0.5-abs(fract(fdpP.x/0.24)-0.5))*0.24,fdpCs=(1.0-smoothstep(0.002,0.002+max(fdpFw.x*1.3,0.0014),fdpCj))*(1.0-smoothstep(0.012,0.036,fdpFwm));
      float fdpCt=fdpFbm(fdpP*16.0+3.7),fdpCm=smoothstep(0.46,0.78,fdpFbm(vec2(fdpP.x*3.2,fdpP.y*6.5)+9.4)+0.22*fdpCs);
      vec3 fdpCop=mix(fdpCol*(0.94+0.14*fdpCt)*(1.0-0.26*fdpCs),mix(vec3(0.045,0.078,0.028),vec3(0.095,0.145,0.052),fdpCt)*(0.65+1.35*fdpLum),fdpCm*0.68);
      float fdpRn=clamp((fdpSpot(mat2(0.87,0.49,-0.49,0.87)*fdpP*19.0+2.1,fdpFwm*19.0+0.05,0.48,0.12,1.18)*0.65+fdpSpot(fdpP*44.0+7.4,fdpFwm*44.0+0.04,0.42,0.11,1.12)*0.55)*(1.0-smoothstep(0.005,0.020,fdpFwm)),0.0,1.0);
      fdpCol=mix(fdpCol,fdpCop*mix(vec3(1.0),vec3(0.70,0.72,0.70),fdpRn*(1.0-0.5*fdpCm)),fdpHi);
    }
  }
  diffuseColor.rgb=fdpCol;
}`);
  };
  material.needsUpdate = true;
  return fdpUni;
}
