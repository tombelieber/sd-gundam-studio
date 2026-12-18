import * as T from 'three'
import { reflectedLettering } from './roads-projectors.mjs'
import { shopLight } from './roads-lighting.mjs'
import { localReflection } from './roads-reflection.mjs'
import { pavement, stripeHelpers } from './roads-paint.mjs'
import { streetLight } from './roads-rain.mjs'

export function asphalt(lighting,facades) {
  const mat = new T.MeshStandardMaterial({
    roughness:.84,metalness:.03,polygonOffset:true,polygonOffsetFactor:-.4,polygonOffsetUnits:-1
  })
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,lighting.uniforms,{uStreetMap:{value:facades}})
    const shared='varying vec4 vLane,vPool,vWalk; varying float vCentre; varying vec3 vRoad;\n'
    shader.vertexShader=shared+'attribute vec4 lane,lightPool,crossing;attribute float centre;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vLane=lane;
        vWalk=crossing;
        vCentre=centre;
        vPool=lightPool;
        vRoad=position;
      `)
    shader.fragmentShader=shared+`
      uniform float uRoadWet,uRoadNight,uRoadQuality,uRoadRain,uRoadTime;
      uniform bool uPaved;
      uniform sampler2D uRoadGrain;
      ${shopLight}
      ${reflectedLettering}
      ${stripeHelpers}
      ${localReflection}
    `+shader.fragmentShader
      .replace('#include <map_fragment>',pavement)
      .replace('#include <emissivemap_fragment>',streetLight)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(.78-.295*roadWet-.342*film+.24*coating+.12*gutter
                              +.58*breakup.x+.41*grit-.065*groove-.27*rail,.119,.95);
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 micro=(breakup+aggregate*.73)*(.31-.12*film+.14*coating);
        normal=normalize(normal+mat3(viewMatrix)*vec3(micro.x,0.,micro.y)*detail);
      `)
      .replace('#include <opaque_fragment>',`
        if (uRoadQuality>1.5) outgoingLight=roadMirror(outgoingLight,eye,film*(1.-.66*rail),shine);
        #include <opaque_fragment>
      `)
  }
  return mat
}
