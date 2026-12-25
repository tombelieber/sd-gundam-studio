import { DoubleSide, ShaderMaterial } from 'three'
import {Pattern} from './neon-mesh.mjs'

const vertexShader= /* glsl */`
  attribute vec4 locationScale,streetEdge,tenancy,pigment,stock;
  varying vec3 place;
  varying vec4 vista;
  varying vec3 tint;
  varying vec2 uvPane;
  void main() {
    vec2 side=streetEdge.xy;
    vec2 right=vec2(side.y,-side.x);
    vec2 xz=locationScale.xz+right*position.x*streetEdge.z+side*position.z*streetEdge.w;
    place=vec3(xz.x,locationScale.y+position.y*(.947+.121*tenancy.y),xz.y);
    tint=pigment.rgb;
    vista=vec4(side,tenancy.y,clamp(pigment.w*2.+2.,2.1,7.5));
    uvPane=stock.xy;
    gl_Position=projectionMatrix*viewMatrix*vec4(place,1.);
  }
`

const fragmentShader= /* glsl */`
  uniform vec4 climate,streetRect;
  uniform float time;
  uniform sampler2D streetLight;
  varying vec3 place;
  varying vec4 vista;
  varying vec3 tint;
  varying vec2 uvPane;
  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }

  void main(){
    vec3 eye=cameraPosition-place;
    float d=length(eye);
    vec3 v=eye/max(.001,d);
    vec3 n=vec3(vista.x,0.,vista.y);
    float angle=dot(v,n);
    if(angle<.005)discard;
    vec2 p=vec2(dot(place.xz,vec2(vista.y,-vista.x)),place.y);
    float sunset=smoothstep(.1,.75,climate.y);
    float rain=climate.x;
    float ageing=hash(floor(p*451.));
    vec2 cell=p*vec2(160.,97.);
    cell.y+=time*rain*mix(.2,2.2,hash(vec2(floor(cell.x))));
    float moisture=hash(floor(cell));
    float drop=smoothstep(.58,1.,moisture)*rain;
    vec2 delta=fract(cell)-.5;
    float bead=drop*(1.-smoothstep(.11,.22,length(delta)))*(1.-smoothstep(.3,1.,fwidth(cell.y)));
    vec3 ray=reflect(-v,n);
    ray.y+=bead*delta.y;
    vec3 wall=place+ray*(vista.w/max(.26,angle));
    vec3 light=texture2D(streetLight,(wall.xz-streetRect.xy)/streetRect.zw).rgb;
    vec2 lattice=vec2(dot(wall.xz,vec2(vista.y,-vista.x)),wall.y)*vec2(2.58,1.26);
    vec2 frame=abs(fract(lattice)-.5);
    float pane=1.-smoothstep(.34,.48,max(frame.x,frame.y));
    float warm=smoothstep(.61,.91,hash(floor(lattice)));
    vec3 building=mix(vec3(.062,.134,.19),vec3(.014,.027,.048),sunset);
    building+=pane*mix(vec3(.04,.071,.103),vec3(.35,.242,.15),warm)*(.5+.5*sunset);
    vec3 neon=light*(.4+.64*sunset)+tint*.03;
    vec3 color=mix(neon,building,smoothstep(.61,2.4,abs(wall.y)));
    color+=vec3(1.,.91,.78)*(.021*ageing+.15*bead);
    float frameEdge=1.-smoothstep(.018,.043,min(uvPane.x,1.-uvPane.x));
    float fresnel=pow(1.-angle,3.);
    float alpha=(.085+.55*fresnel+.34*bead+.16*frameEdge)*(1.-smoothstep(9.,17.,d));
    gl_FragColor=vec4(color,min(alpha,.72));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function shopGlass(uniforms){
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update !== WebGPU.Node.prototype.update ? n.update.bind(n) : null; if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev?.(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uClimate = uSync(uniforms.climate, new WebGPU.Vector4())
    const uStreetRect = uSync(uniforms.streetRect, new WebGPU.Vector4(0, 0, 1, 1))
    const uTime = uSync(uniforms.time, 0)
    const uStreetLight = texSync(uniforms.streetLight)

    const locScale = TSL.attribute('locationScale', 'vec4')
    const stEdge = TSL.attribute('streetEdge', 'vec4')
    const tenancy = TSL.attribute('tenancy', 'vec4')
    const pigment = TSL.attribute('pigment', 'vec4')
    const stock = TSL.attribute('stock', 'vec4')
    const side = stEdge.xy
    const right = TSL.vec2(side.y, side.x.negate())
    const xz = locScale.xz.add(right.mul(TSL.positionGeometry.x).mul(stEdge.z)).add(side.mul(TSL.positionGeometry.z).mul(stEdge.w))
    const place = TSL.vec3(xz.x, locScale.y.add(TSL.positionGeometry.y.mul(TSL.float(0.947).add(tenancy.y.mul(0.121)))), xz.y)
    const vPlace = place.toVarying('vNgPlace')
    const vVista = TSL.vec4(side, tenancy.y, TSL.clamp(pigment.w.mul(2).add(2), 2.1, 7.5)).toVarying('vNgVista')
    const vTint = pigment.rgb.toVarying('vNgTint')
    const vUvPane = stock.xy.toVarying('vNgUvPane')

    const hash2 = (p) => {
      const q = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
      q.addAssign(TSL.dot(q, q.yzx.add(33.33)))
      return TSL.fract(q.x.add(q.y).mul(q.z))
    }

    const glass = new WebGPU.MeshBasicNodeMaterial({ side: DoubleSide, transparent: true, depthWrite: false, fog: false })
    glass.forceSinglePass = true
    glass.positionNode = place
    glass.colorNode = TSL.Fn(() => {
      const eye = TSL.cameraPosition.sub(vPlace)
      const d = TSL.length(eye)
      const v = eye.div(TSL.max(0.001, d))
      const n = TSL.vec3(vVista.x, 0, vVista.y)
      const angle = TSL.dot(v, n)
      TSL.If(angle.lessThan(0.005), () => { TSL.Discard() })
      const p = TSL.vec2(TSL.dot(vPlace.xz, TSL.vec2(vVista.y, vVista.x.negate())), vPlace.y)
      const sunset = TSL.smoothstep(0.1, 0.75, uClimate.y)
      const rain = uClimate.x
      const ageing = hash2(TSL.floor(p.mul(451)))
      const cell = p.mul(TSL.vec2(160, 97)).toVar()
      cell.y.addAssign(uTime.mul(rain).mul(TSL.mix(0.2, 2.2, hash2(TSL.vec2(TSL.floor(cell.x), 0)))))
      const moisture = hash2(TSL.floor(cell))
      const drop = TSL.smoothstep(0.58, 1.0, moisture).mul(rain)
      const delta = TSL.fract(cell).sub(0.5)
      const bead = drop.mul(TSL.float(1).sub(TSL.smoothstep(0.11, 0.22, TSL.length(delta)))).mul(TSL.float(1).sub(TSL.smoothstep(0.3, 1.0, TSL.fwidth(cell.y))))
      const ray = TSL.reflect(v.negate(), n).toVar()
      ray.y.addAssign(bead.mul(delta.y))
      const wall = vPlace.add(ray.mul(vVista.w.div(TSL.max(0.26, angle))))
      const light = uStreetLight.sample(wall.xz.sub(uStreetRect.xy).div(uStreetRect.zw)).rgb
      const lattice = TSL.vec2(TSL.dot(wall.xz, TSL.vec2(vVista.y, vVista.x.negate())), wall.y).mul(TSL.vec2(2.58, 1.26))
      const frame = TSL.abs(TSL.fract(lattice).sub(0.5))
      const pane = TSL.float(1).sub(TSL.smoothstep(0.34, 0.48, TSL.max(frame.x, frame.y)))
      const warm = TSL.smoothstep(0.61, 0.91, hash2(TSL.floor(lattice)))
      const building = TSL.mix(TSL.vec3(0.062, 0.134, 0.19), TSL.vec3(0.014, 0.027, 0.048), sunset)
        .add(pane.mul(TSL.mix(TSL.vec3(0.04, 0.071, 0.103), TSL.vec3(0.35, 0.242, 0.15), warm)).mul(TSL.float(0.5).add(sunset.mul(0.5))))
      const neon = light.mul(TSL.float(0.4).add(sunset.mul(0.64))).add(vTint.mul(0.03))
      const color = TSL.mix(neon, building, TSL.smoothstep(0.61, 2.4, TSL.abs(wall.y)))
        .add(TSL.vec3(1.0, 0.91, 0.78).mul(ageing.mul(0.021).add(bead.mul(0.15))))
      const frameEdge = TSL.float(1).sub(TSL.smoothstep(0.018, 0.043, TSL.min(vUvPane.x, TSL.float(1).sub(vUvPane.x))))
      const fresnel = TSL.pow(TSL.float(1).sub(angle), 3.0)
      const alpha = TSL.float(0.085).add(fresnel.mul(0.55)).add(bead.mul(0.34)).add(frameEdge.mul(0.16)).mul(TSL.float(1).sub(TSL.smoothstep(9.0, 17.0, d)))
      return TSL.vec4(color, TSL.min(alpha, 0.72))
    })()
    glass.uniforms = uniforms
    return glass
  }
  const glass=new ShaderMaterial({
    vertexShader,fragmentShader,uniforms,side:DoubleSide,transparent:true,depthWrite:false
  })
  glass.forceSinglePass=true
  return glass
}

export function panes(){
  const p=new Pattern()
  const spans=[-.466,-.219,.059,.25,.457]
  for(let i=1;i<spans.length;i++)p.face(spans[i-1],spans[i],.112,.711,.739,0)
  return p
}
