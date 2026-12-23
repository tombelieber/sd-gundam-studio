import * as T from 'three'
import { uploadRange } from './zero-copy.mjs'

const byDist=(a,b)=>a.d-b.d

// Packed branchlets give each spray a serrated edge in motion. A narrow
// opaque strip in the bottom of the texture also supplies the bark grain.
function leaflets(random) {
  const n=256
  const pixels=new Uint8ClampedArray(n*n*4)
  function dot(x,y,r,g,b) {
    if(x<0||x>=n||y<0||y>=n)return
    if(y>=20 && (x<5 || x>250 || y>252 || y<29))return
    const i=(Math.floor(y)*n+Math.floor(x))*4
    pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;pixels[i+3]=255
  }
  for(let i=0;i<41;i++) {
    const x=43+(i%7)*26+10*random()
    const y=46+Math.floor(i/7)*25+random()*17
    const a=(x-128)*.012 + (random()-.5)*1.6
    const angleX=Math.sin(a),angleY=Math.cos(a)
    for(let j=0;j<48;j++) {
      const cx=x+j*angleX,cy=y+j*angleY
      dot(cx,cy,104,91,64)
      if(j%3)continue
      const k=(j/3)%2 ? -1 : 1
      const angle=a+k*(.48+random()*.83),length=5+random()*10
      const dx=Math.sin(angle),dy=Math.cos(angle)
      const shade=.39+.37*random()+cy*.0016
      for(let h=0;h<length;h++){
        const r=length*.198*Math.sin(Math.PI*h/length)
        for(let s=-r;s<=r;s+=.87){
          const y=cy+h*dy-s*dx
          const brightness=shade*(.91+(s>0?.06:-.11)+random()*.17)
          dot(cx+dx*h+s*dy,y,224*brightness,226*brightness,205*brightness)
        }
      }
    }
  }
  for(let y=0;y<20;y++)for(let x=0;x<n;x++) {
    const strength=(.56+.29*random()+.15*Math.sin(x*.84))*255
    dot(x,y,strength,strength,strength)
  }
  const map=new T.DataTexture(new Uint8Array(pixels.buffer),n,n)
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  map.needsUpdate=map.generateMipmaps=true
  return map
}

function boughs(random) {
  const xyz=[],indices=[],rgb=[],uv=[],normal=[]
  const tint=new T.Color()
  const tau=Math.PI*2
  const up=new T.Vector3(0,1,0), east=new T.Vector3(1,0,0)
  function vertex(p,n,u,v,color,light) {
    xyz.push(...p)
    normal.push(...n)
    tint.setHex(color).multiplyScalar(light)
    rgb.push(...tint)
    uv.push(u,v)
  }
  function timber(a,b,r,s,steps) {
    const axis=b.clone().sub(a).normalize()
    const right=new T.Vector3().crossVectors(Math.abs(axis.y)>.99?east:up,axis).normalize()
    const along=new T.Vector3().crossVectors(axis,right)
    const first=xyz.length/3
    for(let j=0;j<steps;j++) {
      const k=j*tau/steps
      const n=right.clone().multiplyScalar(Math.cos(k)).addScaledVector(along,Math.sin(k))
      const grain=.59+.32*random()
      const base=a.clone().addScaledVector(n,r)
      vertex(base,n,j/steps,.017,0x968575,grain*(.42+.73*Math.min(1,a.y*5)))
      vertex(b.clone().addScaledVector(n,s),n,j/steps,.061,0x8d897d,grain)
      const i=first+j*2,h=first+((j+1)%steps)*2
      indices.push(i,h,h+1,i,h+1,i+1)
    }
  }
  // Each spray bends along its own tangent. Branch tips are distributed
  // through the whole volume, including the shaded underside of the crown.
  function spray(p,lateral,size,color,angle) {
    const stem=new T.Vector3(Math.sin(angle),0,Math.cos(angle))
    const side=new T.Vector3(stem.z,0,-stem.x)
    const lift=(random()-.4)*1.1+lateral
    const first=xyz.length/3
    const brightness=.74+Math.max(0,p.y-.36)*.74+random()*.36
    const centre=p.clone().addScaledVector(stem,size*.048)
    const normal=new T.Vector3(p.x,.37+p.y-.49,p.z).normalize()
    for (const [i,k,h] of [[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0],[0,0,.22]]) {
      const a=centre.clone().addScaledVector(stem,size*k*.49).addScaledVector(side,size*i*.58)
      a.y+=(lift*.49*k+.14*i+h)*size
      const n=normal.clone().addScaledVector(side,i*.36).addScaledVector(stem,k*.35).normalize()
      vertex(a,n,i*.5+.5,.55+.447*k,color,brightness*(.95+.19*k))
    }
    for(let i=0;i<4;i++)indices.push(first+i,first+4,first+(i+1)%4)
  }
  const foot=new T.Vector3(.002,-.015,-.016)
  const elbow=new T.Vector3(.018,.139,.012)
  const fork=new T.Vector3(-.015,.289,-.007)
  const crownEnd=new T.Vector3(.052,.491,.072)
  timber(foot,elbow,.037,.021,8)
  timber(elbow,fork,.024,.021,8)
  timber(fork,crownEnd,.023,.014,6)
  // Coalescing stems and prop roots wind around a short bole. Strong
  // branch attachments start at staggered heights along this curved stem.
  for(let j=0;j<7;j++){
    const phase=j*tau/7
    const at=(angle,r,y)=>new T.Vector3(r*Math.cos(angle),y,r*Math.sin(angle))
    const a=at(phase,.089+.016*Math.sin(j*3),-.007)
    const b=at(phase+.27,.049,.032+.017*Math.cos(j*1.29))
    const c=elbow.clone().add(at(phase+.7,.023,-.025+j*.008))
    const d=fork.clone().add(at(phase+1.51,.015,.01*Math.sin(j)))
    timber(a,b,.013,.014,5)
    timber(b,c,.014,.011,5)
    timber(c,d,.013,.006,4)
  }
  const palette=[0x708d58,0x72894e,0x496944,0x6e8855,0x76955d]
  for(let i=0;i<10;i++){
    const t=2.4*i+.22*Math.sin(i*3.742)
    const crown=i/9
    const reach=.394-.192*crown+random()*.081
    const tip=new T.Vector3(Math.cos(t)*reach,.475+.34*crown+random()*.05,Math.sin(t)*reach)
    const base=fork.clone().lerp(crownEnd,crown)
    const curve=base.clone().lerp(tip,.53)
    curve.y+=.043*Math.sin(i*1.63)
    curve.x+=.041*Math.sin(i*3.54)
    timber(base,curve,.018,.011,5)
    timber(curve,tip,.013,.006,5)
    if(i===1||i===4||i===7){
      const twist=curve.clone().add(new T.Vector3(.012,-.078,.028))
      timber(curve,twist,.003,.002,4)
      timber(twist,new T.Vector3(twist.x-.018,-.011,twist.z+.017),.002,.0024,4)
    }
    for(let j=0;j<3;j++) {
      const a=t+j*tau/3
      const end=tip.clone().add(new T.Vector3(Math.sin(a)*.094,.064+random()*.082,Math.cos(a)*.107))
      timber(tip,end,.004,.002,4)
      const base=tip.clone().lerp(end,.31)
      for(let k=0;k<3;k++) {
        const p=base.clone().lerp(end,k*.36)
        spray(p,k*.24-.36,.289+random()*.108,palette[(i+j+k)%palette.length],a+k*1.534)
      }
      // A backlit fringe with a different aspect breaks up the limb silhouette.
      const fringe=base.clone().lerp(curve,.37)
      spray(fringe,.39,.287+random()*.1,palette[(i+j)%palette.length],a-.91)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  return geometry
}

export function closeTrees(group,trees,sites,wind,random) {
  const map = leaflets(random)
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  const mat = rt
    ? new rt.WebGPU.MeshLambertNodeMaterial({ map, alphaTest:.36, side:T.DoubleSide, vertexColors:false })
    : new T.MeshLambertMaterial({ map, alphaTest:.36, side:T.DoubleSide, vertexColors:true })
  if (rt) {
    const { TSL } = rt
    const uWind = TSL.uniform(wind.value)
    if (wind && typeof wind === 'object' && 'value' in wind) {
      const prevDesc = Object.getOwnPropertyDescriptor(wind, 'value')
      if (!prevDesc || prevDesc.configurable) {
        let cur = wind.value
        Object.defineProperty(wind, 'value', {
          configurable: true,
          enumerable: true,
          get() { return prevDesc?.get ? prevDesc.get.call(wind) : cur },
          set(v) {
            cur = v
            if (prevDesc?.set) prevDesc.set.call(wind, v)
            uWind.value = v
          },
        })
      }
    }
    mat.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const p = TSL.positionGeometry.toVar()
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new rt.WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        const im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        const c0 = im.element(0).xyz, c1 = im.element(1).xyz, c2 = im.element(2).xyz, c3 = im.element(3).xyz
        const top = TSL.max(0.0, TSL.positionGeometry.y.sub(0.23))
        const phase = TSL.dot(c3.xz, TSL.vec2(0.087, 0.137)).add(uWind.z)
        const gust = uWind.xy.mul(TSL.float(0.78).add(TSL.sin(phase).mul(0.37)).add(TSL.sin(phase.mul(3.7)).mul(0.145)))
        const localGust = TSL.vec2(TSL.dot(TSL.normalize(c0.xz), gust), TSL.dot(TSL.normalize(c2.xz), gust))
        const age = TSL.fract(TSL.sin(TSL.dot(c3.xz, TSL.vec2(91.17, 37.5))).mul(109.23))
        p.xz.addAssign(localGust.mul(top).mul(top).mul(1.44))
        p.y.mulAssign(TSL.float(1).sub(top.mul(age).mul(0.21)))
        TSL.If(TSL.uv().y.greaterThan(0.09), () => {
          p.y.addAssign(TSL.float(0.124).mul(top).mul(TSL.length(gust)).mul(TSL.sin(phase.mul(4.5).add(TSL.positionGeometry.z.mul(23.0)))))
          p.x.addAssign(TSL.float(0.012).mul(TSL.sin(phase.add(TSL.positionGeometry.x.mul(16.0)))).mul(top))
          p.y.addAssign(TSL.float(0.055).mul(TSL.sin(TSL.positionGeometry.z.mul(16.0).add(age.mul(31.0)))).mul(top))
        })
        TSL.If(TSL.length(c1).lessThan(TSL.length(c0).mul(0.7)), () => {
          p.y.assign(TSL.max(0.0, p.y.mul(1.42).sub(0.4)))
        })
        return im.mul(TSL.vec4(p, 1.0)).xyz
      }
      return p
    })()
    const samp = TSL.texture(map, TSL.uv())
    const litBase = samp.rgb.mul(TSL.vertexColor().rgb)
    mat.colorNode = TSL.vec4(litBase, samp.a)
    mat.emissiveNode = TSL.select(
      TSL.uv().y.greaterThan(0.09),
      litBase.mul(TSL.float(0.11).add(TSL.max(0.0, TSL.normalView.y).mul(0.19))),
      TSL.vec3(0.0)
    )
    mat.userData.uniforms = { gardenWind: wind }
  } else {
    mat.onBeforeCompile = shader => {
      // Thin clusters pass some diffuse light on their back faces.
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(vMapUv.y > .09) outgoingLight += diffuseColor.rgb * (.11 + .19*max(0.,normal.y));
        #include <opaque_fragment>
      `)
      shader.uniforms.gardenWind=wind
      shader.vertexShader='uniform vec3 gardenWind;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float top = max(.0,position.y-.23);
        float phase = dot(instanceMatrix[3].xz, vec2(.087,.137)) + gardenWind.z;
        vec2 gust = gardenWind.xy * (.78+.37*sin(phase)+.145*sin(phase*3.7));
        vec2 localGust = vec2(dot(normalize(instanceMatrix[0].xz),gust),
                              dot(normalize(instanceMatrix[2].xz),gust));
        float age = fract(sin(dot(instanceMatrix[3].xz,vec2(91.17,37.5)))*109.23);
        transformed.xz += localGust*top*top*1.44;
        transformed.y *= 1.-.21*top*age;
        if (uv.y > .09) {
          transformed.y += .124 * top * length(gust) * sin(phase*4.5 + position.z*23.);
          transformed.x += .012*sin(phase+16.*position.x)*top;
          transformed.y += .055*sin(position.z*16.+age*31.)*top;
        }
        if (length(instanceMatrix[1].xyz) < .7 * length(instanceMatrix[0].xyz)) {
          transformed.y = max(0., 1.42*transformed.y-.4);
        }
      `)
    }
  }
  const near=new T.InstancedMesh(boughs(random),mat,42)
  near.setColorAt(0,new T.Color(1,1,1))
  near.name='Harbour • windblown branches'
  near.count=0
  near.visible=false
  near.frustumCulled=false
  near.receiveShadow=true
  near.userData.noReflection=true
  group.add(near)
  const flags=new T.InstancedBufferAttribute(new Float32Array(sites.length),1)
  trees.geometry.setAttribute('replaced',flags)
  const last=new T.Vector3(Infinity,0,0)
  const transform=new T.Matrix4(), tint=new T.Color()
  const key=(x,z)=>x+1024*z
  const cells=new Map()
  for(const [i,{x,z}] of sites.entries()) {
    const bucket=key(Math.floor(x/18),Math.floor(z/18))
    if(!cells.has(bucket))cells.set(bucket,[])
    cells.get(bucket).push(i)
  }
  const matches=[], matchPool=[]
  let quality=2
  function clear(){
    last.x=Infinity
    if(!near.visible)return
    near.visible=false
    near.count=0
    flags.array.fill(0)
    flags.needsUpdate=true
  }
  function change(q) {
    quality=q
    last.x=Infinity
    near.castShadow=q===2
    if(!q)clear()
  }
  function update(camera,changed=false) {
    if(!quality||!camera?.position)return clear()
    if(last.distanceToSquared(camera.position)<1.38) {
      if(changed && near.visible) {
        for(let k=0;k<near.count;k++) {
          trees.getMatrixAt(matches[k].i,transform)
          near.setMatrixAt(k,transform)
        }
        if(near.userData?._wgInstStorage)uploadRange(near.userData._wgInstStorage,near.count*16)
        else uploadRange(near.instanceMatrix,near.count*16)
      }
      return
    }
    last.copy(camera.position)
    const radius=quality===2?32:17
    const radius2=radius*radius
    const count=quality===2?42:19
    let matchCount=0
    const x0=Math.floor((last.x-radius)/18), x1=Math.floor((last.x+radius)/18)
    const z0=Math.floor((last.z-radius)/18), z1=Math.floor((last.z+radius)/18)
    for(let x=x0;x<=x1;x++){
      for(let z=z0;z<=z1;z++){
        const entries=cells.get(key(x,z))
        if (!entries) continue
        for(let e=0;e<entries.length;e++) {
          const i=entries[e]
          if (i>=trees.count)continue
          const v=sites[i]
          const d=(last.x-v.x)**2+(last.z-v.z)**2+(last.y-v.y-v.size*.438)**2
          if(d<radius2){
            let m=matchPool[matchCount]
            if(!m){m={i:0,d:0};matchPool[matchCount]=m}
            m.i=i;m.d=d
            matches[matchCount++]=m
          }
        }
      }
    }
    matches.length=matchCount
    matches.sort(byDist)
    if(!matchCount&&!near.visible)return
    flags.array.fill(0)
    near.count=Math.min(count,matchCount)
    near.visible=near.count>0
    for(let k=0;k<near.count;k++) {
      const {i}=matches[k]
      flags.array[i]=1
      trees.getMatrixAt(i,transform)
      near.setMatrixAt(k,transform)
      trees.getColorAt(i,tint)
      const light=.81+i%19*.021
      near.setColorAt(k,tint.multiplyScalar(light))
    }
    flags.needsUpdate=true
    if(near.count>0){
      if(near.userData?._wgInstStorage)uploadRange(near.userData._wgInstStorage,near.count*16)
      else uploadRange(near.instanceMatrix,near.count*16)
      if(near.instanceColor)uploadRange(near.instanceColor,near.count*3)
    }
  }
  return {setQuality:change,update}
}
