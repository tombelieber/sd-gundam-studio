import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3, Vector4 } from 'three'
import { landmarks } from './landmarks.mjs'
import { orientation } from './lm-survey.mjs'
import { compressBay } from './demolition-effects-slab.mjs'

// Each of these towers is independently labelled in the district mesh.
// Use the resident survey, including the roof, masts, UVs and day/night
// finish, in place of the generic falling block draw. Never fetch an asset
// on impact. Concurrent or unlabelled failures use the bounded shared batch.
const profiles = [null,['ifc',2,6],['icc',8,10],['bank',10,9]]
const limit=16
const vertex=/* glsl */`
  uniform vec4 dropPose[64];
  uniform vec4 dropLimit;
  uniform int dropCount;
  varying vec3 fallState;
  vec3 turnTier(vec4 q,vec3 v) {
    return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);
  }
  ${compressBay}
`
const identify=/* glsl */`
  #include <beginnormal_vertex>
  vec3 restPoint = (modelMatrix * vec4(position,1.)).xyz;
  int band=0;
  for(int j=1;j<dropCount;j++) {
    if (restPoint.y>=dropPose[j*4].w) band=j*4;
  }
  vec4 target=dropPose[band], rotation=dropPose[band+1];
  vec4 section=dropPose[band+2], shape=dropPose[band+3];
  objectNormal=turnTier(rotation,objectNormal);
  fallState=vec3(clamp(-section.z,0.,1.),section.w,
    restPoint.y>section.x+.01 && band+4<dropCount*4 ? 0. : 1.);
`
const position=/* glsl */`
  vec3 arm=vPoint-vec3(dropLimit.x,section.y,dropLimit.z);
  vec3 folded=turnTier(rotation,arm*shape.w);
  if(section.z< -1.) folded=compressBay(folded,-1.-section.z,arm/shape.xyz,section.w);
  transformed=(target.xyz+folded-modelMatrix[3].xyz)/modelMatrix[0].x;
  #include <project_vertex>
`
const torn=/* glsl */`
  if(vPoint.y<dropLimit.y || vPoint.y>dropLimit.w || fallState.z<.51) discard;
  vec3 cell=floor(vPoint*vec3(1.63,1.22,1.63));
  vec3 noise=fract(cell*vec3(.1031,.1099,.1379));
  noise+=dot(noise,noise.zyx+19.19);
  float paneLoss=fract((noise.x+noise.y)*noise.z);
  float strain=smoothstep(.24,1.,fallState.x);
  float fissure=abs(sin(.91*vPoint.y+2.87*(vPoint.x+.35*vPoint.z)+.21*paneLoss));
  float broken=strain*(.15+.14*(1.-fissure))+fallState.y*.39;
  if(paneLoss<broken*.18 || (fallState.y>.62 && paneLoss<smoothstep(.62,1.,fallState.y))) discard;
  #include <alphatest_fragment>
`

// Retain the source's interleaved attributes. Only this short index belongs
// to the detached skin. No re-packing, UV projection or texture duplication.
function skinGeometry(source,kind) {
  const {attributes,index}=source.geometry
  const tags=attributes.surfaceClass
  if(!tags || !index) return
  const ids=index.array, values=tags.data?.array
  const stride=tags.data?.stride??1, offset=tags.offset??0
  const parts=[]
  for(let i=0;i<ids.length;i+=3) {
    if((values ? values[ids[i]*stride+offset] : tags.getX(ids[i]))!==kind) continue
    parts.push(ids[i],ids[i+1],ids[i+2])
  }
  if(!parts.length) return
  const g=new BufferGeometry()
  for(const name of Object.keys(attributes))g.setAttribute(name,attributes[name])
  g.setIndex(new BufferAttribute(new ids.constructor(parts),1))
  return g
}

export function fallingSurvey(scene,light,sources) {
  const frames=new Float32Array(limit*16)
  const order=new Uint8Array(limit)
  const dropPose={value:frames},dropLimit={value:new Vector4()},dropCount={value:0}
  const turn=new Quaternion(), bearing=new Quaternion(), up=new Vector3(0,1,0)
  let skin,active,site,paint
  function prepare(sample) {
    paint=light.material(sample.material.map)
    const compile=paint.onBeforeCompile, key=paint.customProgramCacheKey()
    paint.customProgramCacheKey=()=>key+'|released'
    paint.onBeforeCompile=(shader,renderer)=>{
      compile.call(paint,shader,renderer)
      Object.assign(shader.uniforms,{dropPose,dropLimit,dropCount})
      shader.vertexShader=vertex+shader.vertexShader
        .replace('#include <beginnormal_vertex>',identify)
        .replace('#include <project_vertex>',position)
      shader.fragmentShader='uniform vec4 dropLimit; varying vec3 fallState;\n'+shader.fragmentShader
        .replace('#include <alphatest_fragment>',torn)
        .replace('#include <opaque_fragment>',`
          outgoingLight*=1.-.93*smoothstep(.0,.045+broken,max(.0,broken*1.4-paneLoss));
          outgoingLight*=1.-.29*strain-.47*fallState.y;
          #include <opaque_fragment>`)
    }
    sample.add(new Mesh(sample.geometry,paint))
  }
  function clear() {
    if(skin) skin.visible=false
  }
  function release() {
    if(!skin) return
    skin.removeFromParent()
    for(const name of Object.keys(skin.geometry.attributes))skin.geometry.deleteAttribute(name)
    skin.geometry.dispose()
    active=skin=null
  }
  function install(profile) {
    const [key,id,kind]=profiles[profile]
    const source=sources(id)
    if(!source || !paint) return false
    if(active===source) return true
    const geometry=skinGeometry(source,kind)
    if(!geometry) return false
    release()
    active=source
    paint.map=source.material.map
    skin=new Mesh(geometry,paint)
    skin.name='Released survey facade'
    skin.matrixAutoUpdate=false
    skin.matrix.copy(source.matrix)
    skin.frustumCulled=false
    skin.receiveShadow=true
    site=landmarks.find(s=>s.key===key)
    const {cos,sin}=orientation(site)
    bearing.setFromAxisAngle(up,-Math.atan2(sin,cos))
    scene.add(skin)
    return true
  }
  function update({mesh,data}) {
    clear()
    const count=mesh.geometry.instanceCount, profile=data[12]
    if(!count || count>limit || !profiles[profile]) return
    for(let j=0;j<count;j++) {
      if(data[j*16+12]!==profile) return
      order[j]=j
    }
    // Sort by ascending rest elevation so ring-buffer wrap preserves the survey skin.
    for(let j=1;j<count;j++) {
      const idx=order[j], low=data[idx*16+13]
      let k=j-1
      while(k>=0 && data[order[k]*16+13]>low) {
        order[k+1]=order[k]
        k--
      }
      order[k+1]=idx
    }
    for(let j=1;j<count;j++) {
      if(data[order[j]*16+13]<=data[order[j-1]*16+13]) return
    }
    if(!install(profile))return
    const {x,z,w,d,h}=site
    const firstIdx=order[0], lastIdx=order[count-1]
    const top=data[lastIdx*16+14]
    dropLimit.value.set(x,data[firstIdx*16+13]*h,z,top>.999? h+3:top*h)
    dropCount.value=count
    for(let j=0;j<count;j++) {
      const src=order[j]*16, dst=j*16, low=data[src+13]*h, high=data[src+14]*h
      frames[dst]=data[src]
      frames[dst+1]=data[src+1]
      frames[dst+2]=data[src+2]
      frames[dst+3]=low
      turn.fromArray(data,src+4).multiply(bearing).toArray(frames,dst+4)
      frames[dst+8]=high
      frames[dst+9]=(low+high)*.5
      frames[dst+10]=data[src+11]
      frames[dst+11]=data[src+15]
      frames[dst+12]=w
      frames[dst+13]=high-low
      frames[dst+14]=d
      frames[dst+15]=data[src+9]/Math.max(.01,high-low)
    }
    mesh.visible=false
    skin.visible=true
  }
  return {prepare,update,clear,dispose(){release();paint?.dispose()}}
}
