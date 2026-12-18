import * as T from 'three'
import {horizonVertex, ridgeFog, matchHorizonContrast} from './terrain-horizon.mjs'
import {forestMap} from './terrain-forest.mjs'
import {jointMap} from './terrain-geology.mjs'
import {orthoShader,orthoKey} from './terrain-ortho.mjs'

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

  // The winter survey contains cool blue shade. Use its local radiance
  // and mapped clearings, leaving the foliage response to today's sun.
  vec4 survey=sampleOrtho(xz);
  float luma=dot(survey.rgb,vec3(.24,.67,.09));
  float clearing=smoothstep(.044,.157,luma)*survey.a;
  float surveyLight=clamp(sqrt(luma+.001)*5.25,.53,1.46);
  float warmth=smoothstep(.14,.89,grove.g*.49+scrub.g*.32+crown.g*.19);
  float brightness=.032+crown.r*.44+scrub.r*.51+grove.r*.24+leaf.r*.41;
  vec3 canopy=mix(vec3(.48,.61,.66),vec3(1.17,.89,.48),warmth);
  canopy*=brightness*brightness*(.51+.42*crown.a+.23*scrub.a);
  canopy*=mix(1.,surveyLight,survey.a*.94);
  diffuseColor.rgb*=canopy;
  vec3 clearingColor=pow(max(survey.rgb,vec3(.002)),vec3(.79))*vec3(.67,.63,.59);
  diffuseColor.rgb=mix(diffuseColor.rgb,clearingColor,clearing*.84);

  // Map fracture faces in their vertical plane. Upper volcanic faces are
  // darker than exposed, weathered granite at the foot of the Peak.
  float face=smoothstep(.1,.85,abs(n.x));
  vec2 wallX=vec2(xz.x,hillPosition.y),wallZ=vec2(xz.y,hillPosition.y);
  wallX+=vec2(grove.r*.4+scrub.g*.17,crown.r*.081+grove.a*.41);
  wallZ+=vec2(scrub.r*.48+leaf.b*.047,crown.g*.12+grove.g*.18);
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
  vec3 reliefNormal=vec3(fissures.x*(1.-face),fissures.y,fissures.x*face)*rock;

  // Maintenance compound beside the radio masts. Faded aggregate and
  // expansion joints break up the flat top of the survey grid.
  vec2 pad=xz-vec2(-436.,332.);
  float mask=1.-smoothstep(.89,1.06,max(abs(pad.x)*.118,abs(pad.y)*.147)+leaf.g*.12);
  vec2 joint=abs(fract(pad*.42)-.5);
  float cut=1.-smoothstep(.001,.023,min(joint.x,joint.y));
  vec3 aggregate=vec3(.127,.122,.106)*(.53+.83*grain.b+.17*crown.r)*(1.-.29*cut);
  diffuseColor.rgb=mix(diffuseColor.rgb,aggregate,mask);
  float grade=slopeLight.y/max(length(slopeLight.xz),.001);
  float horizon=mix(skylineSlope.y,skylineSlope.x,smoothstep(-.48,.48,slopeLight.x));
  float shade=smoothstep(grade-.12,grade+.18,horizon)*slopeLight.w;
  vec2 shadowUV=(xz-vec2(0.,128.))*vec2(1.11/2048.,1.11/1024.)+vec2(.5,0.);
  vec2 nearEdge=min(shadowUV,1.-shadowUV);
  vec2 projection=texture2D(treeShadows,shadowUV).rg*smoothstep(0.,.022,min(nearEdge.x,nearEdge.y));
  float understory=mix(projection.y,projection.x,smoothstep(-.48,.48,slopeLight.x));
  shade=max(shade,understory*(.44+.56*slopeLight.w));
  diffuseColor.rgb*=mix(vec3(1.),vec3(.29,.385,.57),shade)*(1.-reliefWet*.25);
`

export function mountainMaterial(ortho,shadowMap) {
  const material=new T.MeshLambertMaterial({vertexColors:true})
  const tex=forestMap(), stone=jointMap()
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
  material.customProgramCacheKey=()=>'afterburn-relief-v7-'+orthoKey(ortho)
  material.addEventListener('dispose',()=>{tex.dispose();stone.dispose();shadowMap.dispose()})
  return {material,rain,sunlight,stone}
}
