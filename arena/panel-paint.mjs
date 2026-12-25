import * as T from 'three'
import {seals} from './panel-seals.mjs'
import {shoulder} from './panel-shoulder.mjs'
import {droplets} from './panel-beads.mjs'
import {lacquer} from './panel-metal.mjs'
import {receiver} from './panel-receiver.mjs'
import {isActiveWebGPU,requireTslRuntime} from './renderer-backend.mjs'
const {smoothstep,lerp}=T.MathUtils

// The pilot's pieces are rigidly skinned. Store the coordinates in the
// binding frame, so a stencil moves with its own housing during a transfer.
export function localPaint(geometry,links,inverses){
  const pos=geometry.getAttribute('position'),skin=geometry.getAttribute('skinIndex')
  const out=new Float32Array(pos.count*4)
  const parts=links.map(([name])=> /^(Set|Slide|Extension)\./.test(name)?1:
    /^(Elbow|Guard)\./.test(name)?2:/^Finger [1-5]\./.test(name)?3:
    /^(Petal|Saber)\./.test(name)?4:/^Wrist\./.test(name)?5:0)
  for(let i=0;i<pos.count;i++){
    const bone=skin.getX(i)
    if(!parts[bone]||!inverses?.[bone])continue
    const e=inverses[bone].elements
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),o=i*4
    out[o]=e[0]*x+e[4]*y+e[8]*z+e[12]
    out[o+1]=e[1]*x+e[5]*y+e[9]*z+e[13]
    out[o+2]=e[2]*x+e[6]*y+e[10]*z+e[14]
    out[o+3]=parts[bone]
  }
  return new T.BufferAttribute(out,4)
}

const stamps=`
varying vec4 vPanel;
float sdBox(vec2 p, vec2 b, float r) {
    vec2 d = abs(p) - b + r;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

float sdSeg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

vec3 unitLabel(vec2 q, vec3 under) {
    vec2 p = vec2(q.x * 3.0, q.y);
    float pxW = 1.0 / max(length(vec2(dFdx(q.x), dFdy(q.x))), 1e-5);
    float fade = smoothstep(12.0, 22.0, pxW);
    float aa = max(0.35 * length(fwidth(p)), 0.002);

    if (fade <= 0.0 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) {
        return under;
    }

    float dPanel = sdBox(p - vec2(1.5, 0.5), vec2(1.46, 0.45), 0.05);
    float panelCov = (1.-smoothstep(-aa,aa,dPanel));
    if (panelCov <= 0.0) return under;

    float dRed = sdBox(p - vec2(0.34, 0.5), vec2(0.14), 0.015);
    float w = 0.048;
    float dZero = abs(sdBox(p - vec2(0.86, 0.5), vec2(0.14, 0.24), 0.10)) - w;
    float dFour = min(
        sdSeg(p, vec2(1.49, 0.26), vec2(1.49, 0.74)),
        min(sdSeg(p, vec2(1.22, 0.41), vec2(1.57, 0.41)),
            sdSeg(p, vec2(1.22, 0.41), vec2(1.49, 0.74)))
    ) - w;
    float dLines = min(
        sdSeg(p, vec2(1.78, 0.66), vec2(2.34, 0.66)),
        min(sdSeg(p, vec2(1.78, 0.50), vec2(2.20, 0.50)),
            sdSeg(p, vec2(1.78, 0.34), vec2(2.28, 0.34)))
    ) - 0.026;
    float dChev = min(
        sdSeg(p, vec2(2.54, 0.70), vec2(2.76, 0.50)),
        sdSeg(p, vec2(2.54, 0.30), vec2(2.76, 0.50))
    ) - 0.044;

    float dInk = min(min(dZero, dFour), min(dLines, dChev));
    vec3 col = vec3(0.90, 0.91, 0.89);
    col = mix(col, vec3(0.78, 0.14, 0.12), (1.-smoothstep(-aa,aa,dRed)));
    col = mix(col, vec3(0.16, 0.17, 0.18), (1.-smoothstep(-aa,aa,dInk)));
    return mix(under, col, panelCov * fade);
}

float aaFill(float d) {
    float w = max(fwidth(d), 0.0006);
    return 1.0 - smoothstep(-w, w, d);
}
float sdBox(vec2 q, vec2 b) {
    vec2 d = abs(q) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float sdTri(vec2 q, float r) {
    const float k = 1.7320508;
    q.x = abs(q.x) - r;
    q.y += r / k;
    if (q.x + k * q.y > 0.0) q = vec2(q.x - k * q.y, -k * q.x - q.y) * 0.5;
    q.x -= clamp(q.x, -2.0 * r, 0.0);
    return -length(q) * sign(q.y);
}
float arrowPair(vec2 q, float sep, float sz) {
    return min(sdTri(vec2(q.y, q.x - sep), sz), sdTri(vec2(q.y, q.x + sep), sz));
}
float cautionStrip(vec2 q, vec2 hs, float pitch) {
    float k = 3.14159265 / pitch;
    return max(sdBox(q, hs), -cos((q.x + q.y * 0.7) * k) / (1.22 * k));
}
float screwPair(vec2 q, float sep, float rad) {
    vec2 s = vec2(abs(q.x) - sep, q.y);
    return min(abs(length(s) - rad) - 0.0014, sdBox(s, vec2(rad * 0.68, 0.0011)));
}
vec3 enamelMarks(vec3 base, vec3 p, float part) {
    vec2 yz = p.yz;
    float ax = abs(p.x);
    float grv = 0.0, amb = 0.0, cau = 0.0, tri = 0.0, scr = 0.0;
    if (abs(part - 1.0) < 0.5) {
        float side = smoothstep(0.04, 0.08, ax);
        float top = smoothstep(-0.14, -0.05, p.z);
        float g1 = abs(sdBox(yz - vec2(0.42, -0.24), vec2(0.18, 0.075))) - 0.0017;
        float g2 = abs(sdBox(yz - vec2(1.58, -0.20), vec2(0.22, 0.048))) - 0.0015;
        float g3 = abs(sdBox(vec2(ax - 0.06, p.y - 0.85), vec2(0.032, 0.14))) - 0.0015;
        grv = max(aaFill(min(g1, g2)) * side, aaFill(g3) * top);
        amb = aaFill(min(arrowPair(yz - vec2(0.72, -0.21), 0.019, 0.011), arrowPair(yz - vec2(1.92, -0.18), 0.017, 0.010))) * side;
        cau = aaFill(min(cautionStrip(yz - vec2(1.14, -0.24), vec2(0.042, 0.009), 0.014), cautionStrip(yz - vec2(-0.28, -0.34), vec2(0.034, 0.008), 0.012))) * side;
        tri = aaFill(abs(sdTri(yz - vec2(0.14, -0.23), 0.020)) - 0.0023) * side;
        scr = aaFill(min(screwPair(yz - vec2(0.42, -0.14), 0.13, 0.0075), screwPair(yz - vec2(-0.08, -0.38), 0.09, 0.007))) * side;
    } else if (abs(part - 2.0) < 0.5) {
        float side = smoothstep(0.10, 0.16, ax);
        float top = smoothstep(0.18, 0.28, p.z);
        float g1 = abs(sdBox(yz - vec2(-0.36, 0.08), vec2(0.20, 0.09))) - 0.0019;
        float g2 = abs(sdBox(vec2(ax - 0.11, p.y + 0.22), vec2(0.055, 0.16))) - 0.0017;
        grv = max(aaFill(g1) * side, aaFill(g2) * top);
        amb = aaFill(arrowPair(yz - vec2(-0.04, 0.12), 0.020, 0.012)) * side;
        cau = aaFill(cautionStrip(yz - vec2(0.14, 0.06), vec2(0.038, 0.009), 0.013)) * side;
        tri = aaFill(abs(sdTri(yz - vec2(-0.62, 0.14), 0.022)) - 0.0024) * side;
        scr = aaFill(min(screwPair(yz - vec2(-0.36, 0.21), 0.15, 0.0085), screwPair(yz - vec2(-0.68, -0.04), 0.08, 0.008))) * side;
    }
    // Stripe sits on the side of the receiver. Read from the stock.
    vec2 mark=vec2((p.y-.30)*1.52,(-p.z-.401)*4.56);
    if(p.x>0.0)mark.x=1.0-mark.x;
    if(part>.5&&part<1.5&&ax>.145)base=unitLabel(mark,base);
    vec3 col = mix(base, base * 0.51, grv * 0.73);
    col = mix(col, base * 0.44 + vec3(0.02), scr * 0.64);
    col = mix(col, vec3(0.05, 0.055, 0.065), cau * 0.78);
    col = mix(col, vec3(0.84, 0.55, 0.14), amb * 0.80);
    return mix(col, vec3(0.88, 0.89, 0.87), tri * 0.76);
}
`

// Same staged day, dusk, night and squall as the scene. Linear-light multiplier.
function channel(day,night,dusk,rain,wetNight,bolt,dark,amber,storm,flash){
  const sky=lerp(lerp(day,night,dark),dusk,amber)
  return lerp(lerp(sky,lerp(rain,wetNight,dark),storm),bolt,flash)
}
export function envelope(out,weather){
  const {cloud=.06,rain=0,night=0,lightning=0}=weather
  const shade=smoothstep(cloud,.06,1), shower=smoothstep(rain,0,1)
  const storm=.55*shade+.45*shower
  const dark=smoothstep(night,.50,1)
  const amber=smoothstep(night,.28,.59)*(1-smoothstep(night,.59,.75))*(1-.72*storm)
  const flash=smoothstep(lightning,0,1)*(.45+.40*(.35*shade+.65*shower))
  return out.set(
    channel(.96,.41,1.06,.52,.31,1.18,dark,amber,storm,flash),
    channel(.98,.52,.89,.69,.40,1.26,dark,amber,storm,flash),
    channel(1.03,.71,.78,.86,.54,1.42,dark,amber,storm,flash))
}

export function markPanels(material){
  const panelWet=material.userData.panelWet={value:0}
  const tint=material.userData.envelope={value:new T.Vector3(1,1,1)}
  const ammo=material.userData.ammo={value:0}
  if(material?.isNodeMaterial||isActiveWebGPU()){
    const {TSL}=requireTslRuntime()
    const {Fn,float,vec2,vec3,attribute,uniform,mix,clamp,smoothstep:ss,step,abs,max,min,length,fwidth,select}=TSL
    const uWet=uniform(0)
    const uEnv=uniform(tint.value)
    const uAmmo=uniform(0)
    const bindScalar=(src,node)=>{
      let v=src.value
      Object.defineProperty(src,'value',{
        configurable:true,enumerable:true,
        get(){return node.value},
        set(next){v=next;node.value=next}
      })
      node.value=v
    }
    bindScalar(panelWet,uWet)
    bindScalar(ammo,uAmmo)
    const vPanel=attribute('panelPosition','vec4').toVarying('vPanelTSL')
    const vCoat=attribute('finish','vec3').toVarying('vPanelCoatTSL')
    const sdBox2=(p,b,r)=>{
      const d=abs(p).sub(b).add(r)
      return length(max(d,vec2(0,0))).add(min(max(d.x,d.y),0)).sub(r)
    }
    const prevColor=material.colorNode||vec3(1,1,1)
    const panelColorMod=Fn(()=>{
      const p=vPanel.xyz,part=vPanel.w,ax=abs(p.x)
      // Unit label plate on receiver flanks (part==1)
      const q=vec2(select(p.x.greaterThan(0),float(1).sub(p.y.sub(0.3).mul(1.52)),p.y.sub(0.3).mul(1.52)),p.z.negate().sub(0.401).mul(4.56))
      const lp=vec2(q.x.mul(3),q.y)
      const aa=max(length(fwidth(lp)).mul(0.35),0.002)
      const inLabel=part.greaterThan(0.5).and(part.lessThan(1.5)).and(ax.greaterThan(0.145)).and(q.x.greaterThanEqual(0)).and(q.x.lessThanEqual(1)).and(q.y.greaterThanEqual(0)).and(q.y.lessThanEqual(1))
      const dPanel=sdBox2(lp.sub(vec2(1.5,0.5)),vec2(1.46,0.45),0.05)
      const panelCov=select(inLabel,float(1).sub(ss(aa.negate(),aa,dPanel)),float(0))
      const dRed=sdBox2(lp.sub(vec2(0.34,0.5)),vec2(0.14,0.14),0.015)
      const lblCol=mix(vec3(0.9,0.91,0.89),vec3(0.78,0.14,0.12),float(1).sub(ss(aa.negate(),aa,dRed)))
      // Receiver seam & panel shading
      const groove1=float(1).sub(ss(0.001,0.003,abs(sdBox2(p.yz.sub(vec2(0.42,-0.24)),vec2(0.18,0.075),0.002))))
      const seamed=mix(vec3(1,1,1),vec3(0.51,0.51,0.51),groove1.mul(ss(0.04,0.08,ax)).mul(select(part.greaterThan(0.5).and(part.lessThan(1.5)),float(0.73),float(0))))
      const base=prevColor.mul(seamed)
      const stamped=mix(base,lblCol,panelCov)
      return stamped.mul(mix(uEnv,vec3(1,1,1),ss(0,0.72,vCoat.b)))
    })()
    const batteryGlow=Fn(()=>{
      const p=vec2(vPanel.x.mul(1.12),vPanel.z.add(0.505).negate().mul(0.87)).sub(vec2(0,0.074))
      const aft=float(1).sub(ss(0.009,0.018,abs(vPanel.y.add(0.78)))).mul(float(1).sub(step(0.1,abs(vPanel.w.sub(1)))))
      const q=vec2(max(abs(p.x).sub(0.0236),0),p.y)
      const slit=float(1).sub(ss(-0.001,0.001,length(q).sub(0.0044))).mul(aft)
      const a=clamp(uAmmo,0,12),frac=a.div(12),u=p.x.add(0.028).div(0.056)
      const fill=step(u,frac).mul(step(0.001,a))
      const col=mix(vec3(0.17,2.38,3.42),vec3(2.45,1.12,0.1),float(1).sub(ss(2.05,2.35,a)))
      return clamp(mix(vec3(0.025,0.04,0.05),col,fill).mul(slit),0,3.5)
    })()
    material.colorNode=panelColorMod
    if(material.roughnessNode){
      material.roughnessNode=clamp(material.roughnessNode.mul(mix(1,0.88,uWet)),0.04,1)
    }
    material.emissiveNode=(material.emissiveNode||vec3(0,0,0)).add(batteryGlow)
    const prevKey=material.customProgramCacheKey?.()||''
    material.customProgramCacheKey=()=>prevKey+'-panels-tsl'
    return
  }
  const compile=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-panels'
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    shader.vertexShader='attribute vec4 panelPosition; varying vec4 vPanel;\n'+shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanel=panelPosition;')
    shader.uniforms.ammo=ammo
    shader.uniforms.envelope=tint
    shader.uniforms.panelWet=panelWet
    shader.fragmentShader='uniform float ammo; uniform vec3 envelope; uniform float panelWet;\n'+stamps+receiver+shoulder+seals+lacquer+droplets+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        outgoingLight*=mix(envelope,vec3(1.),smoothstep(0.0,0.72,coat.b));
        #include <opaque_fragment>`)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        if(panelWet>0.0)beading(normal,roughnessFactor,vPanel,-vViewPosition,panelWet,viewMatrix[1].xyz);`)
      .replace('#include <normal_fragment_begin>',`
        polish(diffuseColor.rgb,roughnessFactor,metalnessFactor,vPanel,1.0-vis);
        handDetail(diffuseColor.rgb,roughnessFactor,vPanel);
        shoulderPaint(diffuseColor.rgb,roughnessFactor,vPanel);
        nearPlate(diffuseColor.rgb,roughnessFactor,vPanel.xyz,vPanel.w);
        #include <normal_fragment_begin>`)
      .replace('#include <alphatest_fragment>',`
        #include <alphatest_fragment>
        diffuseColor.rgb=enamelMarks(diffuseColor.rgb,vPanel.xyz,vPanel.w);`)
  }
}
