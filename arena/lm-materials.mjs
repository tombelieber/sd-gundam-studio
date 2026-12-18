import { DoubleSide, MeshStandardMaterial, Vector2, Vector4 } from 'three'
import { glazing } from './lm-glazing.mjs'
import { landmarks } from './landmarks.mjs'
import { neighbourMap, tenantMap, weatheringMap } from './lm-maps.mjs'

// Finish assignments use the authored palettes, with a conservative default
// for small details such as mullions, beads and trim.
const brick = new Set([0x9e4a38,0xad5743,0x833a2c,0x6b2f24])
const roof = new Set([0xf0f5fa,0xe2eaf2,0xd0dce8,0xbdcbd9,0xa7b7c7])
const louvres = new Set([0x283847,0x152536,0x243444,0x263747,0x313b46,0x202832,0x1e2d3c])
const lobby = new Set([0x24384b,0x1a2a3a,0x162e47,0x1e3040,0x163248])
export function finishOf(key,tint,rgb,ny,area,light) {
  if (light) return -1
  if (key==='ifc' && (tint===0x7f919f || tint===0x394550)) return 0
  if (key==='clock' && brick.has(tint)) return 3
  if (key==='plaza' && tint===0x587a99) return 1
  if (key==='plaza' && tint===0xabc0cb) return 0
  if (key==='convention' && roof.has(tint)) return 4
  if (key==='museum' && (tint===0xf3eee4 || tint===0xe9e4da || tint===0xd2d5da)) return 5
  const {r,g,b} = rgb
  if (Math.abs(ny)<.48 && area>.105 && key!=='wheel' && key!=='clock') {
    if (louvres.has(tint)) return 6
    if (lobby.has(tint)) return 7
    if (key==='plaza' && tint===0xb8a679) return 1
    if (b>r*1.35 && b>.025 && r<.56 && g<b*1.08) return 1
  }
  if ((r>b && g>.08 && b>r*.61) || (key==='museum' && r>.12 && b<.68)) return 2
  return 0
}

const declarations = /* glsl */`
  uniform vec4 lmWeather;
  uniform float lmQuality;
  uniform vec2 lmRain;
  uniform sampler2D lmGrain;
  varying vec4 vLmPanel;
  varying vec3 vLmWorld;
  float lmHash(vec2 id) {
    vec3 p = fract(id.xyx * vec3(.1031,.1030,.0973));
    p += dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float lmLine(float edge, float width, float footprint) {
    float mask = 1.-smoothstep(width-footprint,width+footprint,edge);
    return mix(mask,width*2.,smoothstep(.12,.49,footprint));
  }
  ${glazing}
`

const facade = /* glsl */`
  float condition = floor(vLmPanel.z+.5);
  float wet = lmWeather.y;
  float night = lmWeather.x;
  float flash = lmWeather.z;
  vec3 outward = inverseTransformDirection(normal,viewMatrix);
  bool horizontal = abs(outward.y)>.72;
  vec3 axis = horizontal ? vec3(1.,0.,0.) : normalize(vec3(outward.z,0.,-outward.x));
  if (!horizontal) axis *= abs(outward.z)>abs(outward.x) ? sign(outward.z) : sign(outward.x);
  vec3 up = cross(outward,axis);
  if (horizontal) up *= sign(up.z);
  else up *= sign(up.y);
  vec2 uvLm = vLmPanel.xy;
  vec3 toCamera = vLmWorld-cameraPosition;
  float dist2 = dot(toCamera,toCamera);
  vec4 grain = vec4(.5);
  if (dist2<3100. && lmQuality>.5) {
    grain = mix(texture2D(lmGrain,uvLm*.63),grain,smoothstep(1500.,3100.,dist2));
  }
  vec2 relief = grain.ba-.5;
  float ao = mix(.65,1.,smoothstep(-1.,7.,vLmWorld.y));
  if (condition==1. || condition==7.) {
    lmGlass(diffuseColor.rgb,totalEmissiveRadiance,outward,roughnessFactor,metalnessFactor,axis,up,condition,grain);
  } else if (condition==-1.) {
    // Lamps use their housing colour in daylight. Lens output increases
    // gradually at dusk under the same weather clock as the office lights.
    roughnessFactor = .32;
    metalnessFactor = .23;
    totalEmissiveRadiance += diffuseColor.rgb*(.034+2.14*night+.36*lmWeather.w);
    diffuseColor.rgb *= .39;
  } else {
    bool masonry = condition==2. || condition==3.;
    bool sheet = condition==4. || condition==5.;
    bool vertical = condition==4.;
    vec2 tileSize = condition==3. ? vec2(.049,.017) :
      masonry ? vec2(.293,.138) : vertical ? vec2(.152,1.38) :
      sheet ? vec2(.26,.27) : vec2(.44,.84);
    vec2 grid = uvLm/tileSize;
    vec2 fm = max(fwidth(grid)*.51,vec2(.001));
    float visible = 1.-smoothstep(.21,.83,max(fm.x,fm.y));
    if (masonry) grid.x += .5*mod(floor(grid.y),2.);
    vec2 edge = .5-abs(fract(grid)-.5);
    vec2 w = condition==3. ? vec2(.028,.052) :
      masonry ? vec2(.009,.019) : vertical ? vec2(.034,.005) : vec2(.01,.006);
    float rib = lmLine(edge.x,w.x,fm.x);
    float seam = max(rib,lmLine(edge.y,w.y,fm.y));
    float variation = (lmHash(floor(grid))-.5)*visible;
    float runoff = dist2<17500. ? texture2D(lmGrain,uvLm*vec2(.198,.118)).g : .5;
    float stain = (.51-runoff)*.40+(.5-grain.r)*.26;
    if (masonry) {
      float red = condition==3. ? 1. : 0.;
      vec3 cement = mix(vec3(.12,.11,.097),vec3(.31,.235,.175),red);
      diffuseColor.rgb *= (.58+.18*red)*(1.-stain+(.22+.41*red)*variation);
      diffuseColor.rgb = mix(diffuseColor.rgb,cement,.66*seam);
      roughnessFactor = .81-.26*wet+.11*stain;
      metalnessFactor = .025;
      relief *= .238;
    } else if (sheet) {
      // Standing seams and shallow corrugation on the convention centre,
      // small ceramic cladding panels on the neighbouring hemispherical dome.
      float roll = (.5+.5*cos(grid.x*6.2831853))*visible;
      float shade = 1.-.32*seam+.046*roll+variation*.096;
      vec3 average = vertical ? vec3(.79,.80,.786) : vec3(.76,.72,.65);
      diffuseColor.rgb = mix(diffuseColor.rgb,average,.67)*(vertical?.54:.63)*shade*(1.-stain*.74);
      roughnessFactor = (vertical?.46:.71)-wet*.175+.11*stain+.15*seam;
      metalnessFactor = vertical?.47:.036;
      relief *= .043;
      relief.x += visible*(rib*.066+roll*.016)*sign(fract(grid.x)-.5);
    } else if (condition==6.) {
      float slat = uvLm.y*13.;
      float spacing = lmLine(abs(fract(slat)-.5),.15,max(.002,.5*fwidth(slat)));
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.071,.103,.135),.60)*(.55+1.14*spacing);
      totalEmissiveRadiance += vec3(.008,.014,.019)*(1.-night);
      roughnessFactor = .62-.14*wet;
      metalnessFactor = .39;
      relief = vec2(0.,.18*spacing*visible);
    } else {
      float pale = smoothstep(.064,.40,max(diffuseColor.r,diffuseColor.b));
      float brushed = dist2<1200. ? texture2D(lmGrain,uvLm*vec2(.18,2.35)).r : .5;
      diffuseColor.rgb *= (.75-.26*pale)*(1.+variation*.095-.47*stain-.37*seam);
      roughnessFactor = .53-.13*wet-.095*pale+.08*stain+.17*(brushed-.5);
      metalnessFactor = .32+.28*pale;
      relief = vec2(relief.x*.023,(brushed-.5)*.071);
      if (floor(vLmPanel.w+.5)==${landmarks.findIndex(l=>l.key==='ifc')}. && vLmWorld.y>75.) {
        float bounce = exp(-.27*(vLmWorld.y-75.));
        totalEmissiveRadiance += vec3(.39,.36,.31)*night*bounce*pale;
      }
    }
    outward = normalize(outward+axis*relief.x+up*relief.y);
  }
  normal = normalize(mat3(viewMatrix)*outward);
  diffuseColor.rgb *= ao;
  totalEmissiveRadiance += diffuseColor.rgb*(.028+.39*flash);
`

export function facadeMaterial(scene) {
  const turn = new Vector2(1,0)
  const weather = new Vector4(0,0,0,0)
  const grain = weatheringMap(), tenants = tenantMap(), neighbours = neighbourMap()
  const uniforms = {
    lmWeather:{value:weather},lmTurn:{value:turn},lmQuality:{value:2},lmRain:{value:new Vector2()},
    lmGrain:{value:grain},lmTenants:{value:tenants},lmNeighbours:{value:neighbours},
    lmHasSky:{value:false},lmSky:{value:null},
  }
  const material = new MeshStandardMaterial({vertexColors:true,side:DoubleSide})
  material.name = 'Harbour glass, stone and steel'
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader = /* glsl */ `
      attribute vec4 panel;
      attribute float landmark;
      varying vec4 vLmPanel;
      varying vec3 vLmWorld;
      uniform vec2 lmTurn;
    ` + shader.vertexShader.replace('#include <beginnormal_vertex>', /* glsl */ `
      #include <beginnormal_vertex>
      mat2 spin = mat2(lmTurn.x,lmTurn.y,-lmTurn.y,lmTurn.x);
      if (panel.w == 1.) objectNormal.xy = spin * objectNormal.xy;
    `).replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vLmPanel = vec4(panel.xyz,landmark);
      if (panel.w > 0.) {
        transformed.xy += spin * panel.xy - panel.xy;
        vLmPanel.xy = position.xy;
      }
      vLmWorld = transformed;
    `)
    shader.fragmentShader = declarations+shader.fragmentShader.replace('#include <emissivemap_fragment>',facade)
  }
  return {
    material,
    setQuality(level) {
      uniforms.lmQuality.value=level
    },
    update(t,dt,camera,{night=0,wet=0,lightning=0,cloud=0,rain=0} = {},wheelTime=t) {
      const phase = wheelTime * Math.PI / 150
      turn.set(Math.cos(phase), Math.sin(phase))
      weather.set(night,wet,lightning,cloud)
      uniforms.lmRain.value.set(t%1024,rain)
      const sky = scene.environment
      uniforms.lmHasSky.value = !!sky?.isTexture && !sky.isCubeTexture
      uniforms.lmSky.value = uniforms.lmHasSky.value ? sky : null
    },
    dispose() {
      grain.dispose()
      tenants.dispose()
      neighbours.dispose()
      material.dispose()
    },
  }
}
