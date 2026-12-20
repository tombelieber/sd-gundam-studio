import {
  DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferGeometry,
  InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, ShaderMaterial,
  UniformsLib, UniformsUtils, Vector3, Vector4
} from 'three'
import { finishAtlas } from './skyline-materials.mjs'
import {
  activeRubbleMounds, deterministicSeed, moundHeightAt, rubbleFloorAt, rubbleRay
} from './rubble-mounds-field.mjs'

export { activeRubbleMounds, moundHeightAt, rubbleFloorAt, rubbleRay }

export const MAX_RUBBLE_MOUNDS = 64

const vertexShader = /* glsl */`
#include <fog_pars_vertex>
attribute vec4 detail;
attribute vec4 surface;
attribute vec4 moundPos;
attribute vec4 moundShape;
attribute vec4 moundSeed;
varying vec3 vWorld;
varying vec4 vSurface;
varying vec2 vMeta;

float moundProfile(vec2 uv, float peak, vec3 ph) {
  float r2 = dot(uv, uv);
  if (r2 >= 1.) return 0.;
  float s = 1. - r2;
  float wave = 1. + .14 * r2 * (
    sin(uv.x * 5.2 + ph.x) * cos(uv.y * 4.8 + ph.y) +
    .5 * cos(uv.x * 3.4 - uv.y * 3.9 + ph.z)
  );
  return min(peak, peak * s * (.42 + .58 * s) * wave);
}

void main() {
  float peak = moundPos.w;
  vec2 rxz = moundShape.xy;
  float cs = moundShape.z, sn = moundShape.w;
  vec2 uv = position.xy;
  float kind = surface.x;

  // Evaluate exact analytic mound elevation at normalized (u, v).
  float baseH = moundProfile(uv, peak, moundSeed.xyz);
  // Subtle micro-crag facet relief on the concrete mound shell only.
  float r2 = dot(uv, uv);
  float crag = kind < .5
    ? (.07 * peak * (1. - r2) * sin(uv.x * 19. + moundSeed.x * 2.) * cos(uv.y * 17. + moundSeed.y * 2.))
    : 0.;

  float lx = uv.x * rxz.x;
  float lz = uv.y * rxz.y;
  float ly = baseH + crag + position.z * (kind < .5 ? 1. : clamp(peak * .35, 0., 1.));

  if (kind >= .5) {
    // Concrete slabs, facade remnants & rebar scale smoothly with peak so
    // collapse arrival and WORLD_REPAIR tapering stay grounded with zero pop.
    float spanScale = clamp(min(rxz.x, rxz.y) * .135, .55, 1.55);
    float riseScale = clamp(peak / 2.2, 0., 1.15);
    vec3 off = detail.xyz * vec3(spanScale, riseScale, spanScale);
    if (kind > 2.5) {
      // Protruding rebar keeps crisp structural proportions without ballooning.
      off = detail.xyz * clamp(peak / 3.6, 0., 1.25);
    }
    lx += off.x;
    ly += off.y;
    lz += off.z;
  }

  vec3 world = vec3(
    moundPos.x + lx * cs + lz * sn,
    moundPos.y + ly,
    moundPos.z - lx * sn + lz * cs
  );
  vWorld = world;
  vSurface = surface;
  vMeta = vec2(peak > .01 ? clamp(ly / max(peak, .1), 0., 1.25) : 0., moundSeed.w);

  vec4 mvPosition = viewMatrix * vec4(world, 1.);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const fragmentShader = /* glsl */`
#include <fog_pars_fragment>
varying vec3 vWorld;
varying vec4 vSurface;
varying vec2 vMeta;
uniform vec3 sun;
uniform vec4 climate;
uniform sampler2D grain;

void main() {
  vec3 rawN = cross(dFdx(vWorld), dFdy(vWorld));
  float nLen = length(rawN);
  vec3 n = nLen > 1e-6 ? rawN / nLen : vec3(0., 1., 0.);
  vec3 view = normalize(cameraPosition - vWorld);

  float cloud = climate.x, night = climate.y, flash = climate.z, wet = climate.w;
  float dusk = smoothstep(.08, .68, night), dark = smoothstep(.71, 1., night);
  vec3 sky = mix(vec3(.55, .72, .94), vec3(.215, .342, .561), dark);
  vec3 key = mix(vec3(1.08, .96, .82), vec3(1.24, .53, .21), dusk);
  key = mix(key, vec3(.29, .397, .63), dark) * (1. - .8 * cloud);

  // World-space triplanar concrete grain matching ruins-light.mjs.
  vec2 uv = abs(n.y) > .64 ? vWorld.xz : vec2(abs(n.x) > .63 ? vWorld.z : vWorld.x, vWorld.y);
  uv += vWorld.zy * .017;
  vec4 ground = texture2D(grain, uv * .014);
  vec4 chips = texture2D(grain, uv * .062);
  vec4 powder = texture2D(grain, uv * .24);
  float low = ground.r, mid = chips.r, grit = powder.r;
  float ash = texture2D(grain, uv * .028 + vec2(.37, .82)).r;
  float grime = .32 * low + .31 * mid + .23 * grit + .14 * ash;

  float kind = vSurface.x;
  float ao = vSurface.y;
  float rim = vSurface.z;
  float tint = vSurface.w;
  float elev = vMeta.x;
  float hasGlass = vMeta.y;

  float metal = 0., glass = 0.;
  vec3 albedo;
  if (kind < .5) {
    // Crushed concrete rubble heap with dark carbonized strata & limestone dust.
    float strata = sin(vWorld.y * 5.8 + low * 4.5 + ash * 3.1) * .5 + .5;
    float darkBand = smoothstep(.62, .88, strata) * .42;
    albedo = mix(vec3(.345, .316, .282), vec3(.145, .134, .122), darkBand);
    albedo *= .68 + .74 * grime;
    // Coarse crushed aggregate chips & pale concrete powder on upper crests.
    albedo += vec3(.16, .145, .13) * smoothstep(.64, .88, grit) * (.55 + .45 * elev);
    albedo = mix(albedo, vec3(.21, .195, .178), smoothstep(.62, .98, rim) * .48);
  } else if (kind < 1.5) {
    // Broken tilted reinforced concrete floor slabs.
    albedo = vec3(.435, .404, .364) * (.76 + .48 * tint) * (.72 + .56 * grime);
    float cut = abs(chips.b + .18 * (mid - .5) + .04 * (grit - .5) - .45);
    float score = (1. - smoothstep(.002, .035, cut)) * smoothstep(.28, .56, low);
    albedo *= 1. - .46 * score;
    albedo += vec3(.09, .084, .078) * smoothstep(.74, .92, powder.b);
  } else if (kind < 2.5) {
    // Shattered skyscraper curtain-wall / spandrel panel fragments.
    if (hasGlass > .5) {
      glass = .78;
      vec2 pane = abs(fract(uv * vec2(1.4, .9) + tint) - .5);
      float mullion = smoothstep(.42, .48, max(pane.x, pane.y));
      vec3 paneCol = vec3(.052, .102, .142) * (.65 + .6 * tint);
      vec3 frameCol = vec3(.18, .205, .225);
      albedo = mix(paneCol, frameCol, mullion);
      glass *= 1. - mullion;
    } else {
      albedo = vec3(.31, .285, .255) * (.72 + .5 * grime);
    }
  } else {
    // Protruding twisted steel rebar & oxidised structural girder stubs.
    metal = .84;
    albedo = mix(vec3(.075, .064, .058), vec3(.235, .112, .068), smoothstep(.32, .78, .5 * ash + .5 * tint));
  }

  float soot = 1. - smoothstep(.16, .48, grime + .26 * (ash - .5));
  vec3 dust = mix(albedo, vec3(.092, .081, .068), (kind > 2.5 ? .22 : .52) * soot) * (.68 + .64 * grime);
  float diffuse = max(dot(n, sun), 0.);
  vec3 fill = sky * (.28 + .14 * n.y) * (1. - .32 * cloud) + flash * vec3(.46, .55, .71);
  fill += dark * vec3(.069, .044, .031) * (.32 + ash);

  float film = wet * max(.07 * ground.g, smoothstep(.58, .94, n.y)) * (1. - .72 * soot);
  film *= .52 + .72 * powder.g;
  vec3 halfDir = normalize(view + sun);
  float spec = pow(max(0., dot(n, halfDir)), mix(21., 76., metal + glass));
  float fresnel = pow(1. - clamp(dot(view, n), 0., 1.), 4.);

  vec3 color = dust * (fill + key * diffuse * .84) * (1. - .36 * film);
  color += sky * (.04 * metal + .09 * film + .26 * glass) * (.14 + fresnel);
  color += key * spec * diffuse * (.08 + 1.18 * metal + film + 3.4 * glass);

  gl_FragColor = vec4(color * ao, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

function buildMoundGeometry() {
  const pos = [], det = [], surf = []
  function pushV(u, v, yOff, dx, dy, dz, sSeed, kind, shade, rim) {
    pos.push(u, v, yOff)
    det.push(dx, dy, dz, sSeed)
    surf.push(kind, shade, rim, sSeed)
  }
  function tri(a, b, c) {
    pushV(...a); pushV(...b); pushV(...c)
  }
  function quad(a, b, c, d) {
    tri(a, b, c); tri(a, c, d)
  }

  // 1. Sloped concrete rubble dome shell with grounded perimeter skirt.
  const RINGS = 9, SECTORS = 26
  const ringPt = (ri, si) => {
    const t = ri / RINGS
    const skirt = ri > RINGS
    const r = skirt ? 1.03 : t * (0.45 + 0.55 * t)
    const ang = (si % SECTORS) * (2 * Math.PI / SECTORS)
    // Deterministic slight radial irregularity so silhouette reads organic.
    const jitter = ri === 0 ? 0 : (deterministicSeed(ri * 97 + (si % SECTORS) * 13 + 5) - 0.5) * 0.055 * (1 - 0.5 * t)
    const rr = Math.min(skirt ? 1.03 : 0.999, Math.max(0, r + jitter))
    const u = Math.cos(ang) * rr, v = Math.sin(ang) * rr
    const yOff = skirt ? -0.42 : 0
    const shade = skirt ? 0.54 : 0.72 + 0.28 * (1 - t * 0.65)
    return [u, v, yOff, 0, 0, 0, 0.5, 0, shade, Math.min(1, rr)]
  }
  const center = [0, 0, 0, 0, 0, 0, 0.5, 0, 1.0, 0]
  for (let s = 0; s < SECTORS; s++) {
    tri(center, ringPt(1, s), ringPt(1, s + 1))
  }
  for (let r = 1; r <= RINGS; r++) {
    for (let s = 0; s < SECTORS; s++) {
      quad(ringPt(r, s), ringPt(r + 1, s), ringPt(r + 1, s + 1), ringPt(r, s + 1))
    }
  }

  // Helper: emit an oriented 3D box anchored on the mound surface at (au, av).
  function addBox(au, av, yOff, hx, hy, hz, yaw, pitch, roll, kind, tint) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw)
    const cp = Math.cos(pitch), sp = Math.sin(pitch)
    const cr = Math.cos(roll), sr = Math.sin(roll)
    const rim = Math.min(1, Math.hypot(au, av))
    const xform = (x, y, z, shade) => {
      // Roll (Z), Pitch (X), Yaw (Y)
      const x1 = x * cr - y * sr, y1 = x * sr + y * cr
      const y2 = y1 * cp - z * sp, z2 = y1 * sp + z * cp
      const x3 = x1 * cy + z2 * sy, z3 = -x1 * sy + z2 * cy
      return [au, av, yOff, x3, y2, z3, tint, kind, shade, rim]
    }
    const p000 = xform(-hx, -hy, -hz, 0.62), p100 = xform(hx, -hy, -hz, 0.62)
    const p110 = xform(hx, hy, -hz, 0.98), p010 = xform(-hx, hy, -hz, 0.98)
    const p001 = xform(-hx, -hy, hz, 0.62), p101 = xform(hx, -hy, hz, 0.62)
    const p111 = xform(hx, hy, hz, 1.0), p011 = xform(-hx, hy, hz, 1.0)
    quad(p010, p110, p111, p011) // top
    quad(p001, p101, p100, p000) // bottom
    quad(p001, p011, p111, p101) // front
    quad(p100, p110, p010, p000) // back
    quad(p101, p111, p110, p100) // right
    quad(p000, p010, p011, p001) // left
  }

  // 2. Tumbled fractured concrete floor slabs & shattered facade panels.
  const SLABS = 18
  for (let i = 0; i < SLABS; i++) {
    const k = 3001 + i * 47
    const ang = (i / SLABS) * Math.PI * 2 + (deterministicSeed(k) - 0.5) * 0.42
    const rad = 0.14 + 0.66 * Math.sqrt(deterministicSeed(k + 1))
    const au = Math.cos(ang) * rad, av = Math.sin(ang) * rad
    const hx = 0.62 + 0.92 * deterministicSeed(k + 2)
    const hz = 0.52 + 0.78 * deterministicSeed(k + 3)
    const hy = 0.16 + 0.24 * deterministicSeed(k + 4)
    const yaw = deterministicSeed(k + 5) * Math.PI * 2
    const pitch = (deterministicSeed(k + 6) - 0.5) * 0.85
    const roll = (deterministicSeed(k + 7) - 0.5) * 0.75
    const kind = i % 4 === 1 ? 2 : 1
    addBox(au, av, -0.05, hx, hy, hz, yaw, pitch, roll, kind, deterministicSeed(k + 8))
  }

  // 3. Bent protruding steel rebar rods & exposed girder stubs.
  const RODS = 22
  for (let i = 0; i < RODS; i++) {
    const k = 7001 + i * 59
    const ang = (i / RODS) * Math.PI * 2 + (deterministicSeed(k) - 0.5) * 0.35
    const rad = 0.08 + 0.62 * deterministicSeed(k + 1)
    const au = Math.cos(ang) * rad, av = Math.sin(ang) * rad
    const girder = i % 5 === 0
    const thickness = girder ? 0.09 : 0.036
    const len = girder ? (1.15 + 0.85 * deterministicSeed(k + 2)) : (0.75 + 0.95 * deterministicSeed(k + 2))
    const yaw = deterministicSeed(k + 3) * Math.PI * 2
    const pitch = 0.22 + 0.65 * deterministicSeed(k + 4)
    const roll = (deterministicSeed(k + 5) - 0.5) * 0.6
    // Shift rod upward along its axis so half emerges from the crushed concrete.
    addBox(au, av, 0.25 * len, thickness, len * 0.5, thickness, yaw, pitch, roll, 3, deterministicSeed(k + 6))
  }

  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geometry.setAttribute('detail', new Float32BufferAttribute(det, 4))
  geometry.setAttribute('surface', new Float32BufferAttribute(surf, 4))
  return geometry
}

// Single instanced WebGL2 draw call for all persistent 3D concrete/rebar rubble
// mounds across Hong Kong. Zero extra wire bytes; coordinates smooth arrival
// with collapse timing and WORLD_REPAIR shrinking, with zero per-frame GC.
export function rubbleMoundsMesh(scene, skylineUniforms) {
  const geometry = buildMoundGeometry()
  const stride = 12
  const buffer = new InstancedInterleavedBuffer(new Float32Array(MAX_RUBBLE_MOUNDS * stride), stride)
  buffer.setUsage(DynamicDrawUsage)
  geometry.setAttribute('moundPos', new InterleavedBufferAttribute(buffer, 4, 0))
  geometry.setAttribute('moundShape', new InterleavedBufferAttribute(buffer, 4, 4))
  geometry.setAttribute('moundSeed', new InterleavedBufferAttribute(buffer, 4, 8))
  geometry.instanceCount = 0

  const ownGrain = !skylineUniforms?.patina
  const uniforms = {
    ...UniformsUtils.clone(UniformsLib.fog),
    sun: { value: new Vector3(0.8, 0.5, -0.2).normalize() },
    climate: { value: new Vector4() },
    grain: skylineUniforms?.patina ?? { value: finishAtlas() }
  }
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    side: DoubleSide,
    fog: true
  })

  const mesh = new Mesh(geometry, material)
  mesh.name = 'Rubble mounds'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.visible = false
  scene.add(mesh)

  // Fixed pre-allocated slot table -> zero allocations per frame.
  const slots = Array.from({ length: MAX_RUBBLE_MOUNDS }, () => ({
    active: false, seen: false, id: 0,
    x: 0, z: 0, baseY: 0,
    targetPeak: 0, displayPeak: 0,
    rx: 0, rz: 0, cos: 1, sin: 0,
    a: 0, b: 0, c: 0, glass: 0,
    age: 0, delay: 0, ramp: 1.25
  }))

  let prevRows = null
  let prevTime = null
  let activeCount = 0
  let dirtyGpu = false

  function findSlot(id) {
    for (let i = 0; i < MAX_RUBBLE_MOUNDS; i++) {
      if (slots[i].active && slots[i].id === id) return slots[i]
    }
    return null
  }

  function claimSlot() {
    for (let i = 0; i < MAX_RUBBLE_MOUNDS; i++) {
      if (!slots[i].active) return slots[i]
    }
    // If all 64 slots are busy, recycle the smallest mound.
    let best = slots[0]
    for (let i = 1; i < MAX_RUBBLE_MOUNDS; i++) {
      if (slots[i].targetPeak < best.targetPeak) best = slots[i]
    }
    return best
  }

  function syncMounds(rows, instant) {
    const mounds = activeRubbleMounds(rows)
    for (let i = 0; i < MAX_RUBBLE_MOUNDS; i++) slots[i].seen = false

    for (let i = 0; i < mounds.length; i++) {
      const m = mounds[i]
      let slot = findSlot(m.id)
      const isNew = !slot
      if (!slot) {
        slot = claimSlot()
        slot.active = true
        slot.id = m.id
        slot.age = instant ? 10 : 0
        slot.delay = instant ? 0 : Math.min(0.95, Math.max(0.48, 0.44 + 0.032 * Math.sqrt(m.collapsedHeight)))
        slot.ramp = 1.25
        slot.displayPeak = instant ? m.peak : 0
      }
      slot.seen = true
      slot.x = m.x
      slot.z = m.z
      slot.baseY = m.baseY
      slot.targetPeak = m.peak
      slot.rx = m.rx
      slot.rz = m.rz
      slot.cos = m.cos
      slot.sin = m.sin
      slot.a = m.a
      slot.b = m.b
      slot.c = m.c
      slot.glass = m.glass
      if (instant && !isNew) slot.displayPeak = m.peak
    }

    for (let i = 0; i < MAX_RUBBLE_MOUNDS; i++) {
      const slot = slots[i]
      if (!slot.active || slot.seen) continue
      slot.targetPeak = 0
      if (instant) {
        slot.displayPeak = 0
        slot.active = false
      }
    }
    dirtyGpu = true
  }

  function clear() {
    for (let i = 0; i < MAX_RUBBLE_MOUNDS; i++) {
      slots[i].active = false
      slots[i].seen = false
      slots[i].displayPeak = 0
      slots[i].targetPeak = 0
    }
    prevRows = null
    prevTime = null
    activeCount = 0
    dirtyGpu = false
    geometry.instanceCount = 0
    mesh.visible = false
  }

  function update(clock, dt, camera, weather, state) {
    const rows = state?.damageChunks
    const now = Number.isFinite(state?.time) ? state.time : null
    const continuous = prevRows !== null && (prevTime === null || now === null || (now >= prevTime - 1e-4 && now - prevTime <= 3))
    if (!rows?.length) {
      if (activeCount > 0) {
        if (!continuous) {
          clear()
          prevRows = rows ?? null
          prevTime = now
          return
        }
        if (rows !== prevRows) {
          syncMounds(rows, false)
          prevRows = rows ?? null
        }
      } else {
        prevRows = rows ?? null
        prevTime = now
        return
      }
    }
    if (weather?.sun) uniforms.sun.value.copy(weather.sun)
    uniforms.climate.value.set(
      weather?.cloud ?? 0,
      weather?.night ?? 0,
      weather?.lightning ?? 0,
      weather?.wet ?? 0
    )

    if (rows?.length && rows !== prevRows) {
      // First frame / late-join / big time jump settles immediately; live
      // collapses rise smoothly from the dust cloud during Phase 2-3 impact.
      syncMounds(rows, !continuous)
      prevRows = rows
    }
    prevTime = now

    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0
    let count = 0
    let changed = dirtyGpu
    const data = buffer.array
    for (let i = 0; i < MAX_RUBBLE_MOUNDS; i++) {
      const slot = slots[i]
      if (!slot.active) continue
      const before = slot.displayPeak
      if (slot.targetPeak <= 0) {
        // Taper smoothly away when WORLD_REPAIR finishes restoring the building.
        slot.displayPeak = step > 0 ? slot.displayPeak * Math.exp(-5.5 * step) : 0
        if (slot.displayPeak < 0.02) {
          slot.displayPeak = 0
          slot.active = false
          changed = true
          continue
        }
      } else if (slot.age < slot.delay + slot.ramp) {
        slot.age += step
        const u = Math.max(0, Math.min(1, (slot.age - slot.delay) / slot.ramp))
        const ease = u * u * (3 - 2 * u)
        slot.displayPeak = slot.targetPeak * ease
      } else if (Math.abs(slot.displayPeak - slot.targetPeak) > 0.002) {
        const k = step > 0 ? 1 - Math.exp(-4.5 * step) : 1
        slot.displayPeak += (slot.targetPeak - slot.displayPeak) * k
      } else {
        slot.displayPeak = slot.targetPeak
      }
      if (Math.abs(slot.displayPeak - before) > 1e-5) changed = true
      if (slot.displayPeak <= 0.01) continue

      let k = count * stride
      data[k++] = slot.x
      data[k++] = slot.baseY
      data[k++] = slot.z
      data[k++] = slot.displayPeak
      data[k++] = slot.rx
      data[k++] = slot.rz
      data[k++] = slot.cos
      data[k++] = slot.sin
      data[k++] = slot.a
      data[k++] = slot.b
      data[k++] = slot.c
      data[k++] = slot.glass
      count++
    }

    if (count !== activeCount) changed = true
    activeCount = count
    dirtyGpu = false
    geometry.instanceCount = count
    mesh.visible = count > 0
    if (changed && count > 0) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, count * stride)
      buffer.needsUpdate = true
    }
  }

  return {
    mesh,
    uniforms,
    update,
    clear,
    setQuality(q) { mesh.castShadow = q > 0 },
    dispose() {
      clear()
      mesh.removeFromParent()
      geometry.dispose()
      if (ownGrain) uniforms.grain.value.dispose()
      material.dispose()
    }
  }
}
