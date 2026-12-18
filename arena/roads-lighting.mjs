import { Vector2, Vector3, Vector4 } from 'three'
import { projectors } from './roads-projectors.mjs'

export function roadLight(wet,night,quality,grain) {
  const uniforms={
    uRoadWet:wet,uRoadNight:night,uRoadQuality:quality,
    uRoadGrain:{value:grain??null},uPaved:{value:!!grain},
    uRoadNeon:{value:null},uRoadRect:{value:new Vector4(0,0,1,1)},
    uSignIndex:{value:null},uSignPlanes:{value:null},uSignLetters:{value:null},
    uSignCount:{value:0},uRoadShops:{value:0},uRoadRain:{value:0},uRoadTime:{value:0},
    uRoadWind:{value:new Vector2()},uRoadSun:{value:new Vector3(.65,.65,-.25)}
  }
  let source,table
  function dispose() {
    table?.dispose()
    source=table=null
    uniforms.uSignIndex.value=uniforms.uSignPlanes.value=uniforms.uSignLetters.value=null
    uniforms.uSignCount.value=0
  }
  function update(scene,t,weather) {
    // Optional irradiance belongs to the shopfront system. Both creation
    // orders are safe, including a scene without any street lighting map.
    const field=scene.userData?.neonMap
    const ready=!!(field?.texture && field.rect?.[2]>0 && field.rect?.[3]>0)
    if (ready) uniforms.uRoadRect.value.fromArray(field.rect)
    if (source && source!==field) dispose()
    if (quality.value===2 && ready && field.atlas && field.stores?.length && !table) {
      source=field
      table=projectors(field)
      uniforms.uSignIndex.value=table.cells
      uniforms.uSignPlanes.value=table.poses
      uniforms.uSignLetters.value=field.atlas
      uniforms.uSignCount.value=field.stores.length
    }
    table?.refresh()
    uniforms.uRoadShops.value=+ready
    uniforms.uRoadNeon.value=ready ? field.texture:null
    uniforms.uRoadTime.value=t
    uniforms.uRoadRain.value=weather?.rain??0
    uniforms.uRoadWind.value.set(weather?.windX??0,weather?.windZ??0)
    if (weather?.sun) uniforms.uRoadSun.value.copy(weather.sun)
  }
  return {uniforms,update,dispose}
}

export const shopLight=/* glsl */ `
  uniform sampler2D uRoadNeon;
  uniform vec4 uRoadRect;
  uniform float uRoadShops;
  vec3 streetIrradiance(vec2 point) {
    vec2 uv=(point-uRoadRect.xy)/uRoadRect.zw;
    vec2 border=min(uv,1.-uv);
    float edge=smoothstep(0.,.006,min(border.x,border.y));
    if (edge*uRoadShops<.001) return vec3(0.);
    return edge*texture2D(uRoadNeon,uv).rgb;
  }
`
