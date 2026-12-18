import { DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, ShaderMaterial, TorusGeometry, Vector3 } from 'three'
import { gates, radius } from './tour-route.mjs'

// Thin solid cores keep the gates visible edge-on. The wider projected bands
// carry the markings, an amber halo, and a travelling white leading edge.
const vertexShader = `
varying vec2 local;
void main() {
  local = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`

const fragmentShader = `
varying vec2 local;
uniform float clock;
uniform float alpha;
uniform float passed;

float line(float d, float r, float w, float aa) {
  return 1. - smoothstep(w, w + aa, abs(d - r));
}

void main() {
  float d = length(local);
  float u = atan(local.y,local.x) * .15915494;
  float aa = clamp(fwidth(d), .001, .048);
  float bloom = exp(-abs(d - 1.) * 22.);
  float core = line(d, 1., .012, aa);
  float track = line(d, 1.056, .012, aa);
  float broken = step(.09, fract(u * 12. + clock * .42));
  float glint = pow(.5 + .5 * sin(u * 18.84956 + clock * 3.2), 8.);
  float pins = step(.84, fract(u * 48.)) * line(d, .937, .017, aa);
  float fill = .68 * bloom + core + track * broken + pins * .6;
  vec3 amber = mix(vec3(1., .31, .009), vec3(.025, 1., .77), passed);
  vec3 color = mix(amber, vec3(1., .93, .62), clamp(core * .7 + glint * .45, 0., 1.));
  gl_FragColor = vec4(color, min(1., fill) * alpha);
  #include <colorspace_fragment>
}`

const forward = new Vector3(0, 0, 1)

export function rings(scene) {
  const halo = new RingGeometry(.76, 1.24, 96)
  const core = new TorusGeometry(1, .014, 6, 96)
  const nodes = [0, 1, 2].map(() => {
    const group = new Group()
    group.visible = false
    group.userData.noReflection = true
    const rim = new MeshBasicMaterial({
      color: 0xffe990, toneMapped: false, transparent: true, depthWrite: false, fog: false
    })
    const light = new ShaderMaterial({
      uniforms: { clock: { value: 0 }, alpha: { value: 1 }, passed: { value: 0 } },
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      toneMapped: false, side: DoubleSide, forceSinglePass: true
    })
    group.add(new Mesh(core, rim), new Mesh(halo, light))
    scene.add(group)
    return { group, rim, light }
  })

  function place({ group, rim, light }, gate, t, alpha, pulse = 0) {
    group.visible = !!gate && alpha > 0
    if (!group.visible) return
    group.position.copy(gate.center)
    group.quaternion.setFromUnitVectors(forward, gate.normal)
    group.scale.setScalar(radius * (1 + pulse * .4))
    rim.opacity = alpha
    rim.color.setHex(pulse ? 0x7ffff2 : 0xffe990)
    light.uniforms.clock.value = t
    light.uniforms.alpha.value = alpha
    light.uniforms.passed.value = pulse ? 1 : 0
  }

  function hide() {
    for (const { group } of nodes) group.visible = false
  }

  function update(t, lap) {
    const i = lap.index
    place(nodes[0], gates[i], t, 1)
    place(nodes[1], gates[i + 1], t, .22)
    const fade = lap.flash / .65
    place(nodes[2], gates[i - 1], t, fade, 1 - fade)
  }

  function dispose() {
    for (const { group, rim, light } of nodes) {
      scene.remove(group)
      rim.dispose()
      light.dispose()
    }
    halo.dispose()
    core.dispose()
  }

  return { update, hide, dispose }
}
