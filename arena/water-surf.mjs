import {
  BufferGeometry, DynamicDrawUsage, InterleavedBuffer, InterleavedBufferAttribute, Points, ShaderMaterial, Vector2,
} from 'three'
import {waveGLSL} from './water-height.mjs'
import {seaWalls} from './water-textures.mjs'

// Static shore stations keep spray coherent as the camera passes. One sample
// per half metre, packed in a single buffer. All rings face seaward on the
// left, including the four edges of the central platform.
function stations() {
  const buckets = new Map(), budgets = new Map()
  const offsets = []
  const key = (x,z) => Math.floor(x/32) + 64*Math.floor(z/32)
  for(let row=-2; row<=2; row++) for(let col=-2; col<=2; col++) offsets.push(col+64*row)
  let seed = 1977
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296)
  for (const ring of seaWalls) {
    for (let i=0,j=ring.length-2; i<ring.length; j=i,i+=2) {
      const x=ring[j]*.1,z=ring[j+1]*.1
      const dx=ring[i]*.1-x,dz=ring[i+1]*.1-z
      const length=Math.hypot(dx,dz)
      const count=Math.ceil(length*10)
      for (let k=0; k<count; k++) {
        const t=(k+random())/count, u=x+t*dx, v=z+t*dz
        if (Math.abs(u)>670 || Math.abs(v)>540) continue
        const cell=key(u,v)
        let bucket=buckets.get(cell)
        if (!bucket) buckets.set(cell,bucket=[])
        bucket.push(u,random(),v,-dz/length,dx/length,random())
      }
    }
  }
  // Only upload a neighbourhood of shoreline when crossing a 32-unit cell.
  // Allocate to the exact busiest neighbourhood so a fast dash never resizes.
  for (const [cell,data] of buckets) {
    buckets.set(cell,new Float32Array(data))
    for (const i of offsets) budgets.set(cell+i,(budgets.get(cell+i)??0)+data.length)
  }
  const geometry=new BufferGeometry()
  const buffer=new InterleavedBuffer(new Float32Array(Math.max(...budgets.values())),6)
  buffer.setUsage(DynamicDrawUsage)
  geometry.setAttribute('position',new InterleavedBufferAttribute(buffer,3,0))
  geometry.setAttribute('wall',new InterleavedBufferAttribute(buffer,3,3))
  geometry.setDrawRange(0,0)
  let centre
  function select(position) {
    const next=key(position.x,position.z)
    if (next===centre) return geometry.drawRange.count>0
    centre=next
    let length=0
    for (const i of offsets) {
      const data=buckets.get(centre+i)
      if (!data) continue
      buffer.array.set(data,length)
      length+=data.length
    }
    geometry.setDrawRange(0,length/6)
    if (length) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,length)
      buffer.needsUpdate=true
    }
    return length>0
  }
  return {geometry,select}
}

const vertexShader=`
${waveGLSL}
uniform float uTime, uRain, screenHeight;
uniform vec2 uWind;
attribute vec3 wall;
varying vec3 plume;
void main() {
  gl_Position=vec4(2.,2.,2.,1.);
  gl_PointSize=1.;
  float range=distance(position.xz,cameraPosition.xz);
  if (range>=64.) return;

  // Test the incident wave at launch time. Spray does not rise from troughs.
  float age=mod(uTime + position.y*2.,1.12+.71*wall.z);
  if (age>1.24) return;
  vec2 origin=position.xz+wall.xy*.088;
  vec4 wave=harbourWave(origin,uTime-age,uWind,uRain);
  float energy=smoothstep(.016,.155,wave.x+3.+wave.w*.33);
  float fetch=clamp(.78-.042*dot(wall.xy,uWind),.4,1.);
  float launch=energy*fetch*(.49+.87*wall.z+.28*uRain);
  if (launch<.145) return;

  // Water is five metres per world unit. Gravity acts vertically, spray loses
  // normal velocity to drag and gains lateral drift from the surrounding air.
  float speed= (1.-exp(-3.1*age))/3.1;
  vec2 p=origin+wall.xy*((.24+.67*position.y)*speed) + uWind*(age-speed)*.082;
  float h=mix(-3.,wave.x,harbourFade(origin-cameraPosition.xz))+age*(launch-.981*age);
  vec4 v=viewMatrix*vec4(p.x,h,p.y,1.);
  if (v.z>-.12 || h< -3.17) return;
  float mist=step(.54,wall.z);
  float radius=mix(.022,.113,mist)*(.74+position.y*.74)*(.49+.63*energy+age*.92);
  gl_PointSize=clamp(screenHeight*projectionMatrix[1][1]*radius/-v.z,1.,84.);
  float opacity=energy*smoothstep(.02,.18,age)*(1.-smoothstep(.24,1.2,age));
  plume=vec3(opacity*(1.-smoothstep(33.,64.,range)),mist,position.y);
  gl_Position=projectionMatrix*v;
}
`

const fragmentShader=`
uniform sampler2D uBubbles;
uniform float uCloud, uNight, uFlash;
varying vec3 plume;
void main() {
  vec2 q=gl_PointCoord-.5;
  vec3 noise=texture2D(uBubbles,q*.49+plume.z).rgb;
  float core=1.-smoothstep(.01,.25,dot(q,q)+plume.y*.10*(noise.g-.5));
  float mist=smoothstep(.21,.87,noise.x*.34+noise.y*.38+noise.z*.44);
  float alpha=core*plume.x*mix(.88,mist*.63,plume.y);
  vec3 tint=mix(vec3(.91,.95,.97),vec3(.59,.76,.86),plume.y);
  gl_FragColor=vec4(tint*max(.09,.96-.56*uCloud-.72*uNight+uFlash),alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function surf(scene,renderer,water) {
  const size=new Vector2(), screenHeight={value:0}
  const {uBubbles,uTime,uWind,uRain,uCloud,uNight,uFlash}=water
  const material=new ShaderMaterial({
    uniforms:{uBubbles,uTime,uWind,uRain,uCloud,uNight,uFlash,screenHeight},
    transparent:true,depthWrite:false,vertexShader,fragmentShader,
  })
  const {geometry,select}=stations()
  const points=new Points(geometry,material)
  points.name='Victoria Harbour • breaking surf'
  points.frustumCulled=false
  points.userData.noReflection=true
  scene.add(points)
  return {
    update(camera,quality) {
      points.visible=quality>0&&camera.position.y<40&&select(camera.position)
      if (points.visible) screenHeight.value=renderer.getDrawingBufferSize(size).y
    },
    dispose() {
      points.removeFromParent()
      points.geometry.dispose()
      material.dispose()
    },
  }
}
