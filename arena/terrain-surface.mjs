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
  const material=new T.MeshLambertMaterial({vertexColors:true})
  const tex=repackForest(forestMap()), stone=jointMap()
  const rain={value:0}, sunlight={value:new T.Vector4(.77,.61,-.23,1)}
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
