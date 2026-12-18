import * as T from 'three'
import {terrainHeight,relief} from './terrain-height.mjs'
import {extent,islands,south,banks} from './terrain-islands.mjs'

// The camera clips at 3,500 arena units. Compress only distant geometry,
// anchored on sea level so islands stay attached to the water at altitude.
// Keep the direction, angular size and haze distance of the original peaks.
export const horizonVertex = `
  float range = length(position.xz - cameraPosition.xz);
  float beyond = max(0., range - 2070.);
  float compression = (beyond - beyond / (1. + beyond / 1170.)) / max(range, 1.);
  transformed -= (position - vec3(cameraPosition.x, -3., cameraPosition.z)) * compression;
`

// Match city haze at the edge of the basin, then let successive ridges
// recede more slowly. Fog colour and weather still come from the scene.
export const ridgeFog = `
  #ifdef USE_FOG
    float distanceToRidge = length(position - cameraPosition);
    float farAir = max(distanceToRidge - 680., 0.);
    float valleyMist = 303. - 249. * smoothstep(-2., 83., position.y);
    valleyMist += 178.*smoothstep(900.,1650.,distanceToRidge)*(1.-smoothstep(-1.,16.,position.y));
    valleyMist += 262. * smoothstep(2200., 5100., distanceToRidge);
    vFogDepth = distanceToRidge - farAir + farAir / (1. + farAir / 695.);
    vFogDepth += valleyMist * smoothstep(840., 1690., distanceToRidge);
  #endif
`

const {width,depth}=relief[1]
const shelf=-15.8

function heights(encoded,{columns,rows}) {
  const values=new Float32Array(columns*rows).fill(shelf)
  const raw=atob(encoded)
  let count=0
  for(let i=0;i<raw.length;i++) {
    const h=raw.charCodeAt(i)
    if(h) values[count++]=h-1
    else count+=raw.charCodeAt(++i)
  }
  if(count!==values.length) throw Error('Incomplete island relief')
  return values
}

const ranges=heights(islands,extent)
const headlands=heights(banks,south)
const east=south.x+(south.columns-1)*south.pitch
const end=south.z+(south.rows-1)*south.pitch

// Interpolate the common edges of adjoining surveys. Using a submerged
// shelf under the coastal triangles keeps coarse cell corners underwater.
function border(u,v) {
  const {x,z,pitch,columns}=extent
  const sx=(u-x)/pitch,sz=(v-z)/pitch
  const index=Math.floor(sx)+Math.floor(sz)*columns
  const offset=sx%1 ? 1:columns
  return T.MathUtils.lerp(ranges[index],ranges[index+offset],sx%1+sz%1)
}

for(let i=0;i<headlands.length;i++) {
  const u=south.x+(i%south.columns)*south.pitch,v=south.z+Math.floor(i/south.columns)*south.pitch
  if (u===south.x || u===east || v===south.z || v===end) headlands[i]=border(u,v)
}

// The collision survey fades to water in its last three rows. These rows
// lie well outside the playfield. Join them to the distant ring, retaining
// the continuous ridges of Lamma and the southern bays of Hong Kong Island.
export function rimHeight(u,v) {
  const {pitch}=extent
  const dx=width-Math.abs(u),dz=depth-Math.abs(v)
  const t=Math.min(dx,dz)/pitch
  if(t>=1) return terrainHeight(u,v)
  const bx=dx<dz?Math.sign(u)*width:u, bz=dx<dz?v:Math.sign(v)*depth
  const inner=terrainHeight(T.MathUtils.clamp(u,pitch-width,width-pitch),T.MathUtils.clamp(v,pitch-depth,depth-pitch))
  return T.MathUtils.lerp(border(bx,bz),inner===-1?-3.4:inner,t)
}

// The coarse outer ring contains Lantau, the western harbour islands and
// the hills behind Kowloon. Its inner edge belongs to both adjoining meshes.
export function horizon(material) {
  const points=[],colors=[],faces=[]
  function layer({x,z,pitch,columns,rows},data,outer) {
    const ids=new Int32Array(data.length).fill(-1)
    function vertex(i) {
      if(ids[i]>=0) return ids[i]
      const h=data[i]
      ids[i]=points.length/3
      points.push(x+(i%columns)*pitch,h,z+Math.floor(i/columns)*pitch)
      const lift=4*h-(data[i-1]||0)-(data[i+1]||0)-(data[i-columns]||0)-(data[i+columns]||0)
      const light=.74+Math.min(.45,h*.0046)+T.MathUtils.clamp(lift*.009,-.31,.37)
      colors.push(.043*light,.096*light,.074*light)
      return ids[i]
    }
    for(let j=0;j<rows-1;j++) for(let i=j*columns;i<(j+1)*columns-1;i++) {
      const u=x+(i%columns)*pitch,v=z+j*pitch
      if(u>=-width && u<width && v>=-depth && v<depth) continue
      if(outer && u>=south.x && u<east && v>=south.z && v<end) continue
      const b=i+1,c=i+columns,d=c+1
      const ridge=data[b]>-3||data[c]>-3
      if(ridge||data[i]>-3) faces.push(vertex(i),vertex(c),vertex(b))
      if(ridge||data[d]>-3) faces.push(vertex(b),vertex(c),vertex(d))
    }
  }
  layer(extent,ranges,true)
  layer(south,headlands,false)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('skylineHorizon',new T.BufferAttribute(new Float32Array(points.length/3*2),2))
  g.setIndex(faces)
  g.computeVertexNormals()
  const mesh=new T.Mesh(g,material)
  mesh.name='Outlying islands and New Territories'
  mesh.userData.noReflection=true
  return mesh
}

// Before the lens pass, Three applies fog to linear radiance. Exponential
// falloff tuned for a display-referred blend washes out distant silhouettes
// in that pass. Preserve the normal direct-to-screen and storm treatments.
export function matchHorizonContrast(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
    #if defined(USE_FOG) && defined(FOG_EXP2) && !defined(TONE_MAPPING)
      float clearAir = 1. - smoothstep(.00135, .0021, fogDensity);
      float correction = .265 * smoothstep(530., 1160., vFogDepth);
      float thickness = fogDensity * vFogDepth * (1. - clearAir * correction);
      gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, exp(-thickness * thickness));
    #else
      #include <fog_fragment>
    #endif
  `)
}
