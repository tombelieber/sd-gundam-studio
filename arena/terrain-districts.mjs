import * as T from 'three'
import {rangeFog} from './skyline-distance.mjs'
import {housingPlan} from './estate-plan.mjs'
import {outerCoast} from './terrain-coast.mjs'
import {matchHorizonContrast} from './terrain-horizon.mjs'
import {orthoShader,orthoKey} from './terrain-ortho.mjs'

// Narrow belts of low land continue beyond the detailed city. Retain the
// Aberdeen and Ap Lei Chau channels between the individual surveyed rings.
function lowlands(ortho) {
  const points=[], indices=[]
  for (const contour of outerCoast) {
    const outline=[], start=points.length/3
    for(let i=0;i<contour.length;i+=2) {
      const x=contour[i],z=contour[i+1]
      outline.push(new T.Vector2(x,-z))
      points.push(x,-1.04,z)
    }
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(outline,[])) indices.push(start+a,start+b,start+c)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const m=new T.MeshLambertMaterial()
  m.onBeforeCompile=shader=>{
    orthoShader(shader,ortho)
    matchHorizonContrast(shader)
    shader.vertexShader='varying vec2 coastXZ;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n coastXZ=position.xz;')
    shader.fragmentShader='varying vec2 coastXZ;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
        #include <color_fragment>
        vec4 ground=sampleOrtho(coastXZ);
        vec2 tract=floor(mat2(.94,.342,-.342,.94)*coastXZ*.043);
        float grain=fract(sin(dot(tract,vec2(77.11,23.41)))*1375.);
        vec3 gravel=mix(vec3(.082,.122,.104),vec3(.165,.164,.145),grain);
        diffuseColor.rgb=mix(gravel,ground.rgb*vec3(1.72,1.28,1.03),ground.a*.81);
      `)
  }
  m.customProgramCacheKey=()=>'outlying-land-'+orthoKey(ortho)
  const mesh=new T.Mesh(g,m)
  mesh.name='Outer district shorelines'
  mesh.userData.noReflection=true
  return mesh
}

function tenements(twilight) {
  const material=new T.MeshLambertMaterial()
  material.onBeforeCompile=shader=>{
    shader.uniforms.twilight=twilight
    const common='varying vec4 apartments; varying vec2 slab; varying vec3 vPoint;\n'
    shader.vertexShader=common+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 dim=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vPoint=(instanceMatrix*vec4(position,1.)).xyz;
      vec3 lot=instanceMatrix[3].xyz;
      float seed=fract(dot(lot.xz,vec2(.17631,.61026)));
      float axis=abs(normal.x)>.5 ? dim.z:dim.x;
      apartments=vec4(uv*vec2(max(2.,floor(axis*1.32)),max(1.,floor(dim.y*1.57))),seed,normal.y);
      slab=vec2(uv.y,dim.y);
    `)
    shader.fragmentShader=common+'uniform float twilight;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 cell=apartments.xy;
        vec2 footprint=fwidth(cell);
        float detail=1.-smoothstep(.38,1.34,max(footprint.x,footprint.y));
        vec2 window=abs(fract(cell)-.5);
        vec2 pane=1.-smoothstep(vec2(.197,.208)-footprint*.4,vec2(.337,.323)+footprint*.4,window);
        float glass=mix(.44,pane.x*pane.y,detail);
        float weathering=mix(.31,.76,smoothstep(.01,.72,slab.x));
        float accent=smoothstep(.16,.28,window.y)*detail;
        float railing=step(.69,fract(cell.y))*detail;
        float band=step(.44,fract(cell.x*.38+apartments.z));
        float nightCell=fract(sin(dot(floor(cell),vec2(5.11,13.53))+apartments.z*3.1)*651.1);
        float windows=0.;
        if(abs(apartments.w)<.5 && slab.y>1.5) {
          vec3 concrete=diffuseColor.rgb*weathering*(.67+.26*band+.11*accent-.16*railing);
          vec3 tint=mix(vec3(.036,.063,.082),vec3(.081,.099,.109),nightCell);
          diffuseColor.rgb=mix(concrete,tint*(.52+slab.x*.43),glass);
          windows=mix(.09,step(.74,nightCell)*glass,detail);
        } else {
          vec2 edge=min(fract(cell*.5),1.-fract(cell*.5));
          float seam=1.-smoothstep(.01,.048,min(edge.x,edge.y));
          diffuseColor.rgb*=vec3(.235,.281,.318)*(.91-.24*detail*seam+.19*nightCell);
        }
      `).replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=mix(vec3(1.,.57,.24),vec3(.52,.78,1.),apartments.z)*twilight*windows*.71;
      `).replace('#include <fog_fragment>', `
        #if defined(USE_FOG) && defined(FOG_EXP2)
          float range=distance(cameraPosition,vPoint);
          vec3 sun=vec3(0.,1.,0.);
          #if NUM_DIR_LIGHTS > 0
            sun=inverseTransformDirection(directionalLights[0].direction,viewMatrix);
          #endif
          // twilight tracks the evening transition. The fog density carries
          // the cloud cover used for the scene's dry-to-storm transition.
          float cloud=clamp((fogDensity-.00089-.00015*twilight)/.00124,0.,1.);
          vec2 climate=vec2(cloud,twilight);
          float night=smoothstep(.5,1.,twilight);
        #endif
        ${rangeFog}
      `)
  }
  material.customProgramCacheKey=()=>'hillside-districts-air'
  return material
}

function housing(twilight,shade) {
  const parts=[],trim=[]
  housingPlan((x,z,w,d,lo,hi,angle,tint,detail)=>{
    const matrix=new T.Matrix4().makeRotationY(-angle)
    matrix.scale(new T.Vector3(w,hi-lo,d))
    matrix.setPosition(x,(lo+hi)/2,z)
    const batch=detail?trim:parts
    batch.push([matrix,new T.Color(tint)])
  },shade)
  const bodies=parts.length
  parts.push(...trim)
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),tenements(twilight),parts.length)
  for(let i=0;i<parts.length;i++) {
    mesh.setMatrixAt(i,parts[i][0])
    mesh.setColorAt(i,parts[i][1])
  }
  mesh.name='Hillside housing estates'
  mesh.userData.noReflection=true
  return {mesh,bodies}
}

export function districts(group,ortho,twilight,shade,field) {
  const {mesh,bodies}=housing(twilight,shade)
  field?.patch(mesh.material,'vPoint',true)
  const all=mesh.count
  group.add(lowlands(ortho),mesh)
  return {setQuality(q){mesh.count=q===0?bodies:all}}
}
