import * as T from 'three'
import { saloon, coach } from './roads-detail.mjs'
import { shopLight } from './roads-lighting.mjs'

const surface=/* glsl */ `
  float kind=floor(vPanel.z+.5);
  float label=floor(vPanel.w+.5);
  vec2 st=vPanel.xy;
  float key=vDrive.w;
  float brake=vDrive.y;
  float wet=smoothstep(.42,.97,uRoadWet);
  float night=uRoadNight;
  float glass=step(abs(kind-2.),.1)+step(abs(kind-10.),.1);
  float alloy=step(abs(kind-3.),.1)+step(abs(kind-5.),.1);
  float enamel=step(abs(kind-1.),.1)+step(abs(kind-6.),.1);

  if (label>-.5 && uDecals) {
    if (label==0. && key>.65) label=5.;
    if (label==0. && key<.29) label=15.;
    if (label==1. && key>.63) label=13.;
    if (label==1. && key<.35) label=14.;
    vec2 uv=vec2(mix(.009,.991,st.x),1.-(label+.976-.952*st.y)*.0625);
    diffuseColor.rgb*=texture2D(uLivery,uv).rgb;
  }
  if (kind==5.) {
    vec2 hub=st-.5;
    float a=atan(hub.y,hub.x)+vDrive.x;
    float radius=length(hub);
    float vents=step(.135,radius)*step(radius,.384)*smoothstep(-.2,.18,cos(7.*a));
    diffuseColor.rgb*=1.-.89*vents*(1.-smoothstep(.018,.1,fwidth(radius)));
  }
  // Small differences in the paint and the tint of the windscreens keep a
  // row of vehicles from reflecting every window with the same intensity.
  diffuseColor.rgb*=.86+.24*key;
  diffuseColor.rgb*=1.-enamel*.21*wet;
`

const response=/* glsl */ `
  vec3 surfaceNormal=inverseTransformDirection(normal,viewMatrix);
  vec3 ray=normalize(vPaintWorld-cameraPosition);
  vec3 bounce=reflect(ray,surfaceNormal);
  float edge=1.-clamp(-dot(ray,surfaceNormal),0.,1.);
  float glint=pow(edge,3.);
  vec3 spill=vec3(0.);
  if (uRoadShops>.5) {
    vec3 nearShop=streetIrradiance(vPaintWorld.xz);
    vec3 reflection=streetIrradiance(vPaintWorld.xz+bounce.xz*(1.2+2.9*edge));
    spill=nearShop*.23+reflection*(.31+.77*glint);
  }
  float pitch=dot(bounce.xz,vec2(.87,.68));
  float gap=fract(pitch*7.+key*1.7);
  float slat=smoothstep(.02,.16,gap)*(1.-smoothstep(.27,.49,gap));
  float gloss=(.23+.77*glint)*(enamel*.44+glass*.78+alloy*.46);
  vec3 city=mix(vec3(.19,.28,.36),vec3(.016,.032,.056),night);
  vec3 strip=vec3(.48,.72,.9)*slat*smoothstep(-.18,.64,bounce.y);
  city+=strip*(.12+.27*night);
  totalEmissiveRadiance+=city*gloss;
  totalEmissiveRadiance+=spill*(.047+night*1.09)*(.113+gloss*.68+.117*glass+.068*wet);
  if (kind==10.) {
    float coachGlow=label==12.?.35:1.19+.37*sin(6.28*key);
    float strips=abs(fract(st.x*3.17+st.y*.42+bounce.x+key)-.5);
    float panel=smoothstep(.27,.42,strips);
    totalEmissiveRadiance+=spill*panel*(.07+.28*night);
    totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.04,.827,.66)*night*coachGlow;
  }
  if (kind==8.) totalEmissiveRadiance+=diffuseColor.rgb*(.13+night*4.9);
  if (kind==9.) totalEmissiveRadiance+=diffuseColor.rgb*(.18+night*2.1+brake*2.7);
  if (kind==12.) totalEmissiveRadiance+=diffuseColor.rgb*(.78+night*1.4);
  if (kind==7.) totalEmissiveRadiance+=diffuseColor.rgb*(.05+night*.75);
  if (kind==11. || kind==14.) totalEmissiveRadiance+=diffuseColor.rgb*night*.062;
`

export function closeVehicle(type,lighting,atlas) {
  const geo=type===0?saloon():coach(type===2)
  const capacity=[44,14,6][type]
  const drive=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
  drive.setUsage(T.DynamicDrawUsage)
  geo.setAttribute('drive',drive)
  const mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})
  if (type===0) mat.defines={SALOON:1}
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,lighting.uniforms,{uLivery:{value:atlas},uDecals:{value:!!atlas}})
    const vary='varying vec4 vPanel,vDrive; varying vec3 vPaintWorld;\n'
    shader.vertexShader=vary+'attribute vec2 finish; attribute vec4 drive;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`
        vColor=vec4(color,1.);
        float kind=finish.x;
        bool taxi=instanceColor.r>.40 && instanceColor.g<.075;
        if (kind==1. || (kind==6. && !taxi)) vColor.rgb*=instanceColor;
        vPanel=vec4(uv,finish);
        vDrive=drive;
      `)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        if (!taxi && kind==7.) transformed.y=.108;
        #ifdef SALOON
          // Raise the D pillar and extend the roof behind the rear axle for
          // taller estate cars. Wheel centres and bumper lengths stay fixed.
          if (!taxi && drive.w>.61) {
            float cabin=smoothstep(.18,.28,transformed.y);
            float rear=smoothstep(.02,.25,-transformed.z);
            transformed.y+=cabin*.073;
            transformed.z+=cabin*(.014-.153*rear);
          }
        #endif
        if (!taxi && kind==14.) transformed.x*=.7;
        vPaintWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      `)
    shader.fragmentShader=vary+`
      uniform float uRoadWet,uRoadNight;
      uniform sampler2D uLivery;
      uniform bool uDecals;
      ${shopLight}
    `+shader.fragmentShader
      .replace('#include <map_fragment>',surface)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=clamp(.74-.40*enamel-.52*glass-.32*alloy-.115*wet,.125,.9);
      `)
      .replace('#include <metalnessmap_fragment>',`
        float metalnessFactor=.026+.35*enamel+.59*alloy+.25*glass;
      `)
      .replace('#include <emissivemap_fragment>',response)
  }
  const batch=new T.InstancedMesh(geo,mat,capacity)
  batch.name=['Street detail · saloons','Street detail · buses','Street detail · trams'][type]
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
  batch.setColorAt(0,new T.Color())
  batch.instanceColor.setUsage(T.DynamicDrawUsage)
  batch.receiveShadow=true
  batch.userData.noReflection=true
  batch.frustumCulled=false
  batch.count=0
  batch.visible=false
  return batch
}
