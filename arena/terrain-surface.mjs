import * as T from 'three'
import {horizonVertex, ridgeFog, matchHorizonContrast} from './terrain-horizon.mjs'
import {forestMap} from './terrain-forest.mjs'
import {jointMap} from './terrain-geology.mjs'
import {orthoShader,orthoKey} from './terrain-ortho.mjs'

// Recover ground-cover normals from the wrapped height field.
// BA stores the signed slopes, R carries shade and G retains hue.
function repackForest(tex) {
  const {data,width:n}=tex.image, mask=n-1, size=n*n
  const smooth=new Float32Array(size)
  let sum=0
  for (let y=0;y<n;y++) {
    const ym=((y-1)&mask)*n, yc=y*n, yp=((y+1)&mask)*n
    for (let x=0;x<n;x++) {
      const xm=(x-1)&mask, xp=(x+1)&mask
      const h=(
        data[4*(ym+xm)+3]+2*data[4*(ym+x)+3]+data[4*(ym+xp)+3]+
        2*(data[4*(yc+xm)+3]+2*data[4*(yc+x)+3]+data[4*(yc+xp)+3])+
        data[4*(yp+xm)+3]+2*data[4*(yp+x)+3]+data[4*(yp+xp)+3]
      )*(1/4080)
      smooth[yc+x]=h
      sum+=h
    }
  }
  const mean=sum/size, gain=2.4
  for (let y=0;y<n;y++) {
    const ym=((y-1)&mask)*n, yc=y*n, yp=((y+1)&mask)*n
    for (let x=0;x<n;x++) {
      const xm=(x-1)&mask, xp=(x+1)&mask, k=yc+x, o=4*k
      const gx=(3*(smooth[ym+xp]-smooth[ym+xm])+10*(smooth[yc+xp]-smooth[yc+xm])+3*(smooth[yp+xp]-smooth[yp+xm]))*(1/32)
      const gy=(3*(smooth[yp+xm]-smooth[ym+xm])+10*(smooth[yp+x]-smooth[ym+x])+3*(smooth[yp+xp]-smooth[ym+xp]))*(1/32)
      const ao=T.MathUtils.clamp(1+(smooth[k]-mean)*.55,.48,1.16)
      data[o]=Math.round(T.MathUtils.clamp(data[o]*ao,0,255))
      data[o+2]=Math.round(T.MathUtils.clamp(.5-gx*gain,0,1)*255)
      data[o+3]=Math.round(T.MathUtils.clamp(.5-gy*gain,0,1)*255)
    }
  }
  tex.needsUpdate=true
  return tex
}

const common='varying vec3 hillPosition, hillNormal; varying vec2 skylineSlope;\n'
const paint=`
  #include <color_fragment>
  vec2 xz=hillPosition.xz;
  vec3 n=normalize(hillNormal);
  vec2 st=xz+vec2(.13,-.17)*hillPosition.y;
  vec4 grove=texture2D(reliefNoise,mat2(.96,.28,-.28,.96)*st*.0039);
  vec4 scrub=texture2D(reliefNoise,mat2(.8,.6,-.6,.8)*st*.012+grove.rr*.006,-.42);
  vec4 crown=texture2D(reliefNoise,st*.056+scrub.gr*.008);
  vec4 leaf=texture2D(reliefNoise,st*.219+vec2(.01,.035)*scrub.r);

  // Color-correct the winter aerial survey and lift dark forest floor midtones
  // with cool shaded forest slate and warm sunlit olive glow.
  vec4 survey=sampleOrtho(xz);
  float luma=dot(survey.rgb,vec3(.24,.67,.09));
  float clearing=smoothstep(.044,.157,luma)*survey.a;
  float surveyLight=clamp(sqrt(luma+.001)*5.25,.53,1.46);
  float warmth=smoothstep(.16,.88,grove.g*.46+scrub.g*.33+crown.g*.21);
  float clump=crown.r*.54+scrub.r*.34+leaf.r*.12;
  float cavity=smoothstep(.24,.78,clump)*(.76+.24*smoothstep(.22,.82,grove.r));
  float micro=smoothstep(.24,.84,leaf.r*.62+crown.r*.38);
  float brightness=.075+crown.r*.44+scrub.r*.48+grove.r*.22+leaf.r*.38;
  vec3 shadeTone=vec3(.36,.42,.52);
  vec3 sunlitTone=mix(vec3(.68,.69,.57),vec3(1.06,.86,.52),warmth);
  vec3 canopy=mix(shadeTone,sunlitTone,mix(.24,1.,cavity));
  canopy*=brightness*brightness*(.38+.60*cavity+.20*micro);
  canopy*=mix(1.,surveyLight,survey.a*.94);
  diffuseColor.rgb*=canopy;
  vec3 clearingColor=pow(max(survey.rgb,vec3(.002)),vec3(.79))*vec3(.67,.63,.59);
  diffuseColor.rgb=mix(diffuseColor.rgb,clearingColor,clearing*.84);

  #ifdef HK_WATERFRONT
  if (hkWingWeight>0.) {
    // Counter the winter survey cool cast and preserve sharp urban cuttings and hillside roads.
    vec2 coastalUV=(xz-hkWingBounds.xy)*hkWingBounds.zw;
    vec2 coastalEdge=min(coastalUV,1.-coastalUV)/max(abs(hkWingBounds.zw),vec2(1e-6));
    float strip=smoothstep(1.,59.,min(coastalEdge.x,coastalEdge.y)+(grove.g-.5)*13.)*hkWingMask(coastalUV)*survey.a;
    float green=(survey.g-.5*(survey.r+survey.b))/(luma+.012);
    float forest=smoothstep(.024,.18,green)*(1.-smoothstep(.067,.156,luma));
    vec3 clean=max(vec3(.006),survey.rgb-vec3(.003,.008,.014))*vec3(1.33,1.06,.94);
    vec3 cityColor=pow(clean,vec3(.83))*vec3(.82,.86,.78);
    cityColor*=.88+.21*leaf.r+.08*scrub.g;
    diffuseColor.rgb=mix(diffuseColor.rgb,cityColor,strip*mix(.82,.27,forest));
    clearing=mix(clearing,max(clearing,1.-forest),strip*.67);
  }
  #endif

  // Exposed dark volcanic cliffs use biplanar stone grain and joint relief.
  float face=smoothstep(.1,.85,abs(n.x));
  vec2 wallX=vec2(xz.x,hillPosition.y),wallZ=vec2(xz.y,hillPosition.y);
  wallX+=vec2(grove.r*.4+scrub.g*.17,crown.r*.081+grove.g*.41);
  wallZ+=vec2(scrub.r*.48+leaf.g*.047,crown.g*.12+grove.g*.18);
  vec4 block=mix(texture2D(reliefStone,wallX*vec2(.239,.171)),texture2D(reliefStone,wallZ*vec2(.239,.171)),face);
  mat2 cutAngle=mat2(.76,.65,-.65,.76);
  vec4 grain=mix(texture2D(reliefStone,cutAngle*wallX*.718),texture2D(reliefStone,cutAngle*wallZ*.718),face);
  float ledge=n.y+(scrub.g-.5)*.36+(crown.r-.5)*.48+(grove.g-.5)*.20;
  float rock=1.-smoothstep(.572,.803,ledge);
  float stain=.056+block.b*.77+grain.b*.39+scrub.r*.29+leaf.r*.31;
  vec3 mineral=mix(vec3(.166,.135,.116),vec3(.103,.097,.084),smoothstep(22.,91.,hillPosition.y));
  mineral*=stain*(.72+.28*block.a)*(.68+.32*grain.a);
  diffuseColor.rgb=mix(diffuseColor.rgb,mineral,rock);
  vec2 fissures=(block.rg-.5)*1.04+(grain.rg-.5)*.81;

  // Concrete summit maintenance pad around the Peak radio masts.
  vec2 pad=xz-vec2(-436.,332.);
  float padBox=max(abs(pad.x)*.118,abs(pad.y)*.147)+leaf.g*.12;
  float mask=1.-smoothstep(.89,1.06,padBox);
  if(mask>0.){
    vec2 padCell=pad*vec2(.833,1.25);
    vec2 joint=abs(fract(padCell+(leaf.ba-.5)*.014)-.5);
    float padJ=min(joint.x,joint.y);
    float cut=(1.-smoothstep(.003,.019+.01*crown.g,padJ))*(.52+.48*leaf.r);
    float padWear=(1.-smoothstep(.014,.105+.04*leaf.g,padJ))*(.35+.65*crown.r);
    float padEdge=smoothstep(.58,.96,padBox);
    float padMottle=clamp(.96+.38*(leaf.r-.65)+.28*(grove.r-.65)+.22*(leaf.b+crown.a-1.),.64,1.28);
    float padStreak=smoothstep(.58,.86,crown.g*.6+scrub.b*.4)*smoothstep(.4,.82,leaf.r);
    float padRunoff=padEdge*(.42+.58*scrub.r)*(.65+.35*grove.g);
    vec3 padBase=mix(vec3(.136,.134,.126),vec3(.112,.115,.112),padEdge*.55+scrub.g*.2);
    padBase=mix(padBase,vec3(.158,.157,.149),padStreak*.22+padWear*.14);
    vec3 aggregate=padBase*padMottle*(.86+.26*crown.r)*(1.-.28*padRunoff)*(1.-.34*cut);
    diffuseColor.rgb=mix(diffuseColor.rgb,aggregate,mask);
  }

  vec2 gScrub=mat2(.8,-.6,.6,.8)*(scrub.ba*2.-1.);
  vec2 gCrown=crown.ba*2.-1.;
  vec2 gLeaf=leaf.ba*2.-1.;
  vec2 canopySlope=gScrub*.32+gCrown*.56+gLeaf*.36;
  vec3 grad3=vec3(canopySlope.x,dot(canopySlope,vec2(.13,-.17)),canopySlope.y);
  vec3 canopyNormal=grad3-n*dot(grad3,n);
  float bumpFade=1.-smoothstep(170.,600.,length(vViewPosition));
  float foliage=(1.-rock)*(1.-clearing*.84)*(1.-mask);
  vec3 reliefNormal=vec3(fissures.x*(1.-face),fissures.y,fissures.x*face)*rock+canopyNormal*(1.15*foliage*bumpFade);

  float grade=slopeLight.y/max(length(slopeLight.xz),.001);
  float horizon=mix(skylineSlope.y,skylineSlope.x,smoothstep(-.48,.48,slopeLight.x));
  float shade=smoothstep(grade-.12,grade+.18,horizon)*slopeLight.w;
  vec2 shadowUV=((xz-vec2(0.,128.))*1.11+vec2(1024.5,.5))/vec2(2048.,1024.);
  vec2 nearEdge=min(shadowUV,1.-shadowUV);
  vec2 projection=texture2D(treeShadows,shadowUV).rg*smoothstep(0.,.022,min(nearEdge.x,nearEdge.y));
  float understory=mix(projection.y,projection.x,smoothstep(-.48,.48,slopeLight.x));
  float contact=min(projection.x,projection.y);
  shade=max(shade,understory*(.48+.52*slopeLight.w));
  diffuseColor.rgb*=mix(vec3(1.),vec3(.27,.36,.54),shade)*(1.-contact*.22)*(1.-reliefWet*.25);
`

export function mountainMaterial(ortho,shadowMap) {
  const tex=repackForest(forestMap()), stone=jointMap()
  const rain={value:0}, sunlight={value:new T.Vector4(.77,.61,-.23,1)}
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); dummy.needsUpdate = true
    const uRain = TSL.uniform(rain.value)
    uRain.onUpdate(() => { uRain.value = rain.value; return uRain.value }, TSL.NodeUpdateType.OBJECT)
    const uSun = TSL.uniform(sunlight.value)
    uSun.onUpdate(() => { uSun.value = sunlight.value; return uSun.value }, TSL.NodeUpdateType.OBJECT)
    const uNoise = TSL.texture(tex)
    const uStone = TSL.texture(stone)
    const uTreeSh = TSL.texture(shadowMap)
    const inner = ortho?.texture ? ortho : ortho?.outer
    const outer = ortho?.texture && ortho?.outer?.texture ? ortho.outer : null
    const wing = ortho?.wing
    const sampleLayer = (layer, xz) => {
      const z0 = layer.texture.flipY ? layer.south : layer.north
      const sx = 1 / (layer.east - layer.west)
      const sy = (layer.texture.flipY ? -1 : 1) / (layer.south - layer.north)
      const uv = xz.sub(TSL.vec2(layer.west, z0)).mul(TSL.vec2(sx, sy))
      const border = TSL.min(uv, TSL.vec2(1).sub(uv))
      const g = TSL.texture(layer.texture, uv)
      return TSL.vec4(g.rgb, g.a.mul(TSL.smoothstep(0.0, 0.012, TSL.min(border.x, border.y))))
    }
    const uWingMap = wing?.map ? TSL.texture(wing.map.value ?? dummy) : null
    if (uWingMap && wing.map) { const prev = uWingMap.update.bind(uWingMap); uWingMap.onUpdate((f) => { uWingMap.value = wing.map.value ?? dummy; return prev(f) }, TSL.NodeUpdateType.OBJECT) }
    const uWingBounds = wing?.bounds ? TSL.uniform(wing.bounds.value ?? new T.Vector4()) : null
    if (uWingBounds && wing.bounds) uWingBounds.onUpdate(() => { uWingBounds.value = wing.bounds.value; return uWingBounds.value }, TSL.NodeUpdateType.OBJECT)
    const uWingWeight = wing?.weight ? TSL.uniform(wing.weight.value ?? 0) : null
    if (uWingWeight && wing.weight) uWingWeight.onUpdate(() => { uWingWeight.value = wing.weight.value; return uWingWeight.value }, TSL.NodeUpdateType.OBJECT)
    const wingMask = (uv) => {
      const border = TSL.min(uv, TSL.vec2(1).sub(uv))
      const dist = border.div(TSL.max(TSL.abs(uWingBounds.zw), TSL.vec2(1e-6)))
      return TSL.clamp(uWingWeight, 0, 1).mul(TSL.smoothstep(0.0, 22.0, TSL.min(dist.x, dist.y)))
    }
    const sampleOrtho = (xz) => {
      const base = !inner?.texture
        ? TSL.vec4(0)
        : outer
          ? (() => {
              const c = sampleLayer(inner, xz), h = sampleLayer(outer, xz)
              const fw = h.a.mul(TSL.float(1).sub(c.a)), w = c.a.add(fw)
              return TSL.vec4(c.rgb.mul(c.a).add(h.rgb.mul(fw)).div(TSL.max(0.0001, w)), w)
            })()
          : sampleLayer(inner, xz)
      if (!uWingMap) return base
      const uvW = xz.sub(uWingBounds.xy).mul(uWingBounds.zw)
      const mask = wingMask(uvW)
      const wSample = uWingMap.sample(uvW)
      return TSL.vec4(TSL.mix(base.rgb, wSample.rgb, mask.mul(wSample.a)), base.a)
    }

    const vHillPos = TSL.positionGeometry.toVarying('hillPosition')
    const vHillNrm = TSL.normalGeometry.toVarying('hillNormal')
    const vSlope = TSL.attribute('skylineHorizon', 'vec2').toVarying('skylineSlope')
    const material = new WebGPU.MeshLambertNodeMaterial({ vertexColors: true })
    material.positionNode = TSL.Fn(() => {
      const p = TSL.positionGeometry
      const range = TSL.length(p.xz.sub(TSL.cameraPosition.xz))
      const beyond = TSL.max(0.0, range.sub(2070.0))
      const comp = beyond.sub(beyond.div(TSL.float(1).add(beyond.div(1170.0)))).div(TSL.max(range, 1.0))
      return p.sub(p.sub(TSL.vec3(TSL.cameraPosition.x, -3.0, TSL.cameraPosition.z)).mul(comp))
    })()
    material.colorNode = TSL.Fn(() => {
      const xz = vHillPos.xz
      const n = TSL.normalize(vHillNrm)
      const st = xz.add(TSL.vec2(0.13, -0.17).mul(vHillPos.y))
      const grove = uNoise.sample(TSL.vec2(st.x.mul(0.96).add(st.y.mul(-0.28)), st.x.mul(0.28).add(st.y.mul(0.96))).mul(0.0039))
      const scrub = uNoise.sample(TSL.vec2(st.x.mul(0.8).add(st.y.mul(-0.6)), st.x.mul(0.6).add(st.y.mul(0.8))).mul(0.012).add(grove.rr.mul(0.006))).bias(-0.42)
      const crown = uNoise.sample(st.mul(0.056).add(scrub.gr.mul(0.008)))
      const leaf = uNoise.sample(st.mul(0.219).add(TSL.vec2(0.01, 0.035).mul(scrub.r)))
      const survey = sampleOrtho(xz)
      const luma = TSL.dot(survey.rgb, TSL.vec3(0.24, 0.67, 0.09))
      const clearing = TSL.smoothstep(0.044, 0.157, luma).mul(survey.a).toVar()
      const surveyLight = TSL.clamp(TSL.sqrt(luma.add(0.001)).mul(5.25), 0.53, 1.46)
      const warmth = TSL.smoothstep(0.16, 0.88, grove.g.mul(0.46).add(scrub.g.mul(0.33)).add(crown.g.mul(0.21)))
      const clump = crown.r.mul(0.54).add(scrub.r.mul(0.34)).add(leaf.r.mul(0.12))
      const cavity = TSL.smoothstep(0.24, 0.78, clump).mul(TSL.float(0.76).add(TSL.smoothstep(0.22, 0.82, grove.r).mul(0.24)))
      const micro = TSL.smoothstep(0.24, 0.84, leaf.r.mul(0.62).add(crown.r.mul(0.38)))
      const brightness = TSL.float(0.075).add(crown.r.mul(0.44)).add(scrub.r.mul(0.48)).add(grove.r.mul(0.22)).add(leaf.r.mul(0.38))
      const canopy = TSL.mix(TSL.vec3(0.36, 0.42, 0.52), TSL.mix(TSL.vec3(0.68, 0.69, 0.57), TSL.vec3(1.06, 0.86, 0.52), warmth), TSL.mix(0.24, 1.0, cavity))
        .mul(brightness.mul(brightness)).mul(TSL.float(0.38).add(cavity.mul(0.60)).add(micro.mul(0.20)))
        .mul(TSL.mix(1.0, surveyLight, survey.a.mul(0.94)))
      const clearingColor = TSL.pow(TSL.max(survey.rgb, TSL.vec3(0.002)), TSL.vec3(0.79)).mul(TSL.vec3(0.67, 0.63, 0.59))
      const col = TSL.mix(TSL.vertexColor().rgb.mul(canopy), clearingColor, clearing.mul(0.84)).toVar()
      if (uWingMap) {
        TSL.If(uWingWeight.greaterThan(0), () => {
          const cUV = xz.sub(uWingBounds.xy).mul(uWingBounds.zw)
          const cEdge = TSL.min(cUV, TSL.vec2(1).sub(cUV)).div(TSL.max(TSL.abs(uWingBounds.zw), TSL.vec2(1e-6)))
          const strip = TSL.smoothstep(1.0, 59.0, TSL.min(cEdge.x, cEdge.y).add(grove.g.sub(0.5).mul(13.0))).mul(wingMask(cUV)).mul(survey.a)
          const green = survey.g.sub(survey.r.add(survey.b).mul(0.5)).div(luma.add(0.012))
          const forest = TSL.smoothstep(0.024, 0.18, green).mul(TSL.float(1).sub(TSL.smoothstep(0.067, 0.156, luma)))
          const clean = TSL.max(TSL.vec3(0.006), survey.rgb.sub(TSL.vec3(0.003, 0.008, 0.014))).mul(TSL.vec3(1.33, 1.06, 0.94))
          const cityCol = TSL.pow(clean, TSL.vec3(0.83)).mul(TSL.vec3(0.82, 0.86, 0.78)).mul(TSL.float(0.88).add(leaf.r.mul(0.21)).add(scrub.g.mul(0.08)))
          col.assign(TSL.mix(col, cityCol, strip.mul(TSL.mix(0.82, 0.27, forest))))
          clearing.assign(TSL.mix(clearing, TSL.max(clearing, TSL.float(1).sub(forest)), strip.mul(0.67)))
        })
      }
      const face = TSL.smoothstep(0.1, 0.85, TSL.abs(n.x))
      const wallX = TSL.vec2(xz.x, vHillPos.y).add(TSL.vec2(grove.r.mul(0.4).add(scrub.g.mul(0.17)), crown.r.mul(0.081).add(grove.g.mul(0.41))))
      const wallZ = TSL.vec2(xz.y, vHillPos.y).add(TSL.vec2(scrub.r.mul(0.48).add(leaf.g.mul(0.047)), crown.g.mul(0.12).add(grove.g.mul(0.18))))
      const block = TSL.mix(uStone.sample(wallX.mul(TSL.vec2(0.239, 0.171))), uStone.sample(wallZ.mul(TSL.vec2(0.239, 0.171))), face)
      const gX = TSL.vec2(wallX.x.mul(0.76).add(wallX.y.mul(-0.65)), wallX.x.mul(0.65).add(wallX.y.mul(0.76))).mul(0.718)
      const gZ = TSL.vec2(wallZ.x.mul(0.76).add(wallZ.y.mul(-0.65)), wallZ.x.mul(0.65).add(wallZ.y.mul(0.76))).mul(0.718)
      const grain = TSL.mix(uStone.sample(gX), uStone.sample(gZ), face)
      const ledge = n.y.add(scrub.g.sub(0.5).mul(0.36)).add(crown.r.sub(0.5).mul(0.48)).add(grove.g.sub(0.5).mul(0.20))
      const rock = TSL.float(1).sub(TSL.smoothstep(0.572, 0.803, ledge))
      const stain = TSL.float(0.056).add(block.b.mul(0.77)).add(grain.b.mul(0.39)).add(scrub.r.mul(0.29)).add(leaf.r.mul(0.31))
      const mineral = TSL.mix(TSL.vec3(0.166, 0.135, 0.116), TSL.vec3(0.103, 0.097, 0.084), TSL.smoothstep(22, 91, vHillPos.y))
        .mul(stain).mul(TSL.float(0.72).add(block.a.mul(0.28))).mul(TSL.float(0.68).add(grain.a.mul(0.32)))
      col.assign(TSL.mix(col, mineral, rock))
      const pad = xz.sub(TSL.vec2(-436, 332))
      const padBox = TSL.max(TSL.abs(pad.x).mul(0.118), TSL.abs(pad.y).mul(0.147)).add(leaf.g.mul(0.12))
      const mask = TSL.float(1).sub(TSL.smoothstep(0.89, 1.06, padBox))
      TSL.If(mask.greaterThan(0), () => {
        const joint = TSL.abs(TSL.fract(pad.mul(TSL.vec2(0.833, 1.25)).add(leaf.ba.sub(0.5).mul(0.014))).sub(0.5))
        const padJ = TSL.min(joint.x, joint.y)
        const cut = TSL.float(1).sub(TSL.smoothstep(0.003, TSL.float(0.019).add(crown.g.mul(0.01)), padJ)).mul(TSL.float(0.52).add(leaf.r.mul(0.48)))
        const padWear = TSL.float(1).sub(TSL.smoothstep(0.014, TSL.float(0.105).add(leaf.g.mul(0.04)), padJ)).mul(TSL.float(0.35).add(crown.r.mul(0.65)))
        const padEdge = TSL.smoothstep(0.58, 0.96, padBox)
        const padMottle = TSL.clamp(TSL.float(0.96).add(leaf.r.sub(0.65).mul(0.38)).add(grove.r.sub(0.65).mul(0.28)).add(leaf.b.add(crown.a).sub(1).mul(0.22)), 0.64, 1.28)
        const padStreak = TSL.smoothstep(0.58, 0.86, crown.g.mul(0.6).add(scrub.b.mul(0.4))).mul(TSL.smoothstep(0.4, 0.82, leaf.r))
        const padRunoff = padEdge.mul(TSL.float(0.42).add(scrub.r.mul(0.58))).mul(TSL.float(0.65).add(grove.g.mul(0.35)))
        const padBase = TSL.mix(TSL.mix(TSL.vec3(0.136, 0.134, 0.126), TSL.vec3(0.112, 0.115, 0.112), padEdge.mul(0.55).add(scrub.g.mul(0.2))), TSL.vec3(0.158, 0.157, 0.149), padStreak.mul(0.22).add(padWear.mul(0.14)))
        col.assign(TSL.mix(col, padBase.mul(padMottle).mul(TSL.float(0.86).add(crown.r.mul(0.26))).mul(TSL.float(1).sub(padRunoff.mul(0.28))).mul(TSL.float(1).sub(cut.mul(0.34))), mask))
      })
      const grade = uSun.y.div(TSL.max(TSL.length(uSun.xz), 0.001))
      const horizon = TSL.mix(vSlope.y, vSlope.x, TSL.smoothstep(-0.48, 0.48, uSun.x))
      const sh0 = TSL.smoothstep(grade.sub(0.12), grade.add(0.18), horizon).mul(uSun.w)
      const sUV = xz.sub(TSL.vec2(0, 128)).mul(1.11).add(TSL.vec2(1024.5, 0.5)).div(TSL.vec2(2048, 1024))
      const nearEdge = TSL.min(sUV, TSL.vec2(1).sub(sUV))
      const proj = uTreeSh.sample(sUV).rg.mul(TSL.smoothstep(0.0, 0.022, TSL.min(nearEdge.x, nearEdge.y)))
      const understory = TSL.mix(proj.y, proj.x, TSL.smoothstep(-0.48, 0.48, uSun.x))
      const contact = TSL.min(proj.x, proj.y)
      const shade = TSL.max(sh0, understory.mul(TSL.float(0.48).add(uSun.w.mul(0.52))))
      return col.mul(TSL.mix(TSL.vec3(1), TSL.vec3(0.27, 0.36, 0.54), shade)).mul(TSL.float(1).sub(contact.mul(0.22))).mul(TSL.float(1).sub(uRain.mul(0.25)))
    })()
    material.customProgramCacheKey = () => 'afterburn-relief-v8-' + orthoKey(ortho)
    material.addEventListener('dispose', () => { tex.dispose(); stone.dispose(); shadowMap.dispose() })
    return { material, rain, sunlight, stone }
  }
  const material=new T.MeshLambertMaterial({vertexColors:true})
  material.onBeforeCompile=shader=>{
    matchHorizonContrast(shader)
    orthoShader(shader,ortho)
    shader.uniforms.reliefNoise={value:tex}
    shader.uniforms.treeShadows={value:shadowMap}
    shader.uniforms.reliefStone={value:stone}
    shader.uniforms.reliefWet=rain
    shader.uniforms.slopeLight=sunlight
    shader.vertexShader=common+'attribute vec2 skylineHorizon;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        hillPosition=position;
        hillNormal=normal;
        skylineSlope=skylineHorizon;
      `+horizonVertex
    ).replace('#include <fog_vertex>',ridgeFog)
    shader.fragmentShader=common+
      'uniform sampler2D reliefNoise,reliefStone,treeShadows; uniform float reliefWet; uniform vec4 slopeLight;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',paint)
        .replace('#include <normal_fragment_maps>',`
          #include <normal_fragment_maps>
          normal=normalize(normal+mat3(viewMatrix)*reliefNormal);
        `)
  }
  material.customProgramCacheKey=()=>'afterburn-relief-v8-'+orthoKey(ortho)
  material.addEventListener('dispose',()=>{tex.dispose();stone.dispose();shadowMap.dispose()})
  return {material,rain,sunlight,stone}
}
