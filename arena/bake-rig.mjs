// Only the game-specific, quantized rigid mesh is distributed. Source GLBs,
// animation tracks, textures, review annotations and scene metadata stay local.
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { occlusion } from './occlusion.mjs'
import { padJsonHeader } from './zero-copy.mjs'
import { bakeActions, bakeClipSamples } from './bake-motion.mjs'
import { bakePaint } from './bake-paint.mjs'
import { CARTRIDGE_VERSION } from './cartridge-format.mjs'
import { puppet } from '../motion-player.js'

export const LEGACY_RIGID_RE = /^(ZGMF-X20A|Kite|Breaker|Helmet|Pelvis|Backpack|Shoulder|Upper arm|Elbow|Wrist|Set|Thigh|Knee|Ankle|Dorsal|Leaf\d|Fan\d|Skirt|Binder|Plume\d|Muzzle|Jet|Wing|Slide|Drone|Turbine|Saber|Blade|Petal|Bloom|Halo|Trim|Offset|Clasp|Guard)(\.[LR])?$/
const rigid = LEGACY_RIGID_RE
const socket = /^(Core|(?:Port[0-3]|Rail)\.[LR])$/
const TRIO_MAX_LINKS = 254
const TRIO_TIER0_RE = /^(Unit|Torso|Head|Eye1P|Waist|Pelvis|Hip|Knee|Calf|Ankle|Foot|Shoulder|Arm|Elbow|Hand|Pack|Wing|Disc|Fatum|Socket|Carrier|Skirt|Pod|Shield|Rifle|Cannon|Sword|Saber|Boom|SubArm|Tail)/
const TRIO_TIER1_RE = /(Tip|Jet|Palma|Tail|Spike|Vulcan|Sole|Guard|Muzzle|Eye|Cable|Grapple|Clamp|Root|End|Emitter|Blade|Port)/
const TRIO_TIER2_RE = /(Finger|Phalanx|Knuckle|Thumb|PalmFrame|PalmSeat|Foregrip|Scope|Cuff|Hood|Pivot|Shell|Band|Jaw|Fold|Grip|Latch|Fin|Flank|Frame)/
const nameOf = o => o.userData?.name ?? o.name
const array = v => v.toArray().map(x => +x.toFixed(6))

export function detectRigProfile(scene, options = {}) {
  if (options.profile === 'freedom' || options.profile === 'trio') return options.profile
  if (options.spec?.capabilities?.hasLegacyBodyFrame === true) return 'freedom'
  if (options.spec?.capabilities?.hasLegacyBodyFrame === false) return 'trio'
  if (scene.getObjectByName('ZGMF-X20A') || scene.getObjectByName('Kite') || scene.getObjectByName('Breaker')) {
    return 'freedom'
  }
  if (scene.getObjectByName('Unit')) return 'trio'
  return 'freedom'
}

export function injectAuthoredSockets(links, rest, spec, bind = null) {
  const offsets = spec?.sockets?.socketOffsets
  if (!offsets || typeof offsets !== 'object') return { links, rest, injected: [] }
  const indexByName = new Map()
  for (let i = 0; i < links.length; i++) indexByName.set(links[i].name, links[i])
  const injected = []
  for (const [sockName, info] of Object.entries(offsets)) {
    if (indexByName.has(sockName) || links.length >= TRIO_MAX_LINKS) continue
    const parentLink = indexByName.get(info?.parent) || links[0]
    if (!parentLink) continue
    const gLocal = Array.isArray(info?.gltfLocal) && info.gltfLocal.length === 3 ? info.gltfLocal : [0, 0, 0]
    const node = new T.Object3D()
    node.name = sockName
    node.position.set(+gLocal[0] || 0, +gLocal[1] || 0, +gLocal[2] || 0)
    node.quaternion.identity()
    node.scale.set(1, 1, 1)
    const link = { id: links.length, name: sockName, parent: parentLink, o: node, syntheticSocket: true }
    const entry = [node.position.x, node.position.y, node.position.z, 0, 0, 0, 1, 1, 1, 1]
    links.push(link)
    rest.push(entry)
    if (Array.isArray(bind)) bind.push(entry.slice())
    indexByName.set(sockName, link)
    injected.push(sockName)
  }
  return { links, rest, injected }
}

function trioPriority(name, isEmptyLeaf) {
  if (TRIO_TIER0_RE.test(name) && !TRIO_TIER2_RE.test(name)) return 0
  if (isEmptyLeaf || TRIO_TIER1_RE.test(name)) return 1
  if (TRIO_TIER2_RE.test(name)) return 2
  return 3
}

function collectTrioNodes(model, keyed, maxLinks = TRIO_MAX_LINKS) {
  const candidates = []
  function inspect(o, depth) {
    if (o.isMesh) return
    const name = nameOf(o)
    let directNonMesh = 0
    for (const c of o.children) if (!c.isMesh) directNonMesh++
    const isEmptyLeaf = o.children.length === 0
    const mandatory = o === model || name === 'Unit' || name === 'Torso' || name === 'Head' || name === 'Eye1P' || keyed.has(o.name)
    if (mandatory || directNonMesh > 0 || isEmptyLeaf) {
      candidates.push({ o, name, depth, mandatory, priority: mandatory ? -1 : trioPriority(name, isEmptyLeaf) })
    }
    for (const c of o.children) inspect(c, depth + 1)
  }
  inspect(model, 0)
  const kept = new Set(candidates.map(c => c.o))
  if (kept.size > maxLinks) {
    const droppable = candidates
      .filter(c => !c.mandatory)
      .sort((a, b) => b.priority - a.priority || b.depth - a.depth || b.name.localeCompare(a.name))
    for (const entry of droppable) {
      if (kept.size <= maxLinks) break
      kept.delete(entry.o)
    }
  }
  return kept
}

function gather(model, animations, profile = 'freedom') {
  // Include every keyed pivot, even the little linkage between a leaf and
  // its individual fins. Bone tracks use the loader's unique node names.
  const keyed = new Set(animations.flatMap(c => c.tracks.map(t => T.PropertyBinding.parseTrackName(t.name).nodeName)))
  const keptTrio = profile === 'trio' ? collectTrioNodes(model, keyed, TRIO_MAX_LINKS) : null
  const links = [], primitives = []
  function walk(o, parent) {
    const include = profile === 'trio'
      ? (keptTrio.has(o) && !o.isMesh)
      : (o === model || ((rigid.test(nameOf(o)) || socket.test(nameOf(o)) || keyed.has(o.name)) && !o.isMesh))
    if (include) {
      const link = { id: links.length, name: nameOf(o), parent, o }
      links.push(link)
      parent = link
    }
    if (o.isMesh && !(o.material?.name ?? '').startsWith('Light ')) {
      const stowed = Math.abs(o.matrixWorld.determinant()) < 1e-7
      primitives.push({ node: o, id: parent.id, stowed })
    }
    for (const child of o.children) walk(child, parent)
  }
  walk(model, null)
  if (links.length > TRIO_MAX_LINKS || links.length < 4) throw Error('Unexpected joint count: ' + links.length)
  return { links, primitives }
}
function frame(links) {
  return links.map(({o,parent,syntheticSocket})=>{
    if(syntheticSocket||o.parent===parent?.o)return [...array(o.position),...array(o.quaternion),...array(o.scale)]
    const mat = parent ? parent.o.matrixWorld.clone().invert().multiply(o.matrixWorld) : o.matrixWorld
    const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3()
    mat.decompose(p,q,s)
    if (!Number.isFinite(q.w))q.identity()
    return [...array(p),...array(q),...array(s)]
  })
}
function paint(m) {
  const matName = m?.name ?? ''
  const color = m?.color ? m.color.clone().convertLinearToSRGB() : new T.Color(1, 1, 1)
  const emissive = m?.emissive ? m.emissive.toArray() : [0, 0, 0]
  const emissiveIntensity = m?.emissiveIntensity ?? 0
  const light = /Sensor|Optic|Core|Emitter|Lens|Beacon|LED|Glow|^Rose$|^Peach$/i.test(matName) ? 1.5 :
    T.MathUtils.clamp(Math.max(...emissive) * emissiveIntensity, 0, 2)
  const metalness = m?.metalness ?? 0
  const roughness = m?.roughness ?? 0.5
  return [...color.toArray().map(x => Math.round(Math.min(x, 1) * 255)), Math.round(metalness * 255),
    Math.round(roughness * 255), Math.round(light * 120)]
}
// Collapse seams only within a material and a single mechanical link.
// Keep normals at shared angular creases and keep tiny coloured details at full resolution.
function simplifyTier(src, xyz, targetIndices, maxError) {
  const aligned = Math.max(0, Math.floor(targetIndices / 3) * 3)
  if (!aligned) return src.slice(0, 0)
  const [out] = MeshoptSimplifier.simplify(src, xyz, 3, aligned, maxError, ['Permissive', 'Prune'])
  return out
}

function geometry(primitives, profile = 'freedom') {
  const positions = [], normals = [], colors = [], joints = [], indices = [], hidden = []
  let top = -Infinity, bottom = Infinity
  for (const { node, id, stowed } of primitives) {
    const g = node.geometry.clone().applyMatrix4(node.matrixWorld)
    if (!g.attributes.normal) g.computeVertexNormals()
    const { position: p, normal: n } = g.attributes
    const finish = paint(node.material)
    const first = joints.length
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      if (!stowed) { top = Math.max(top, y); bottom = Math.min(bottom, y) }
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) >= 31.99) throw Error('Model outside packing range')
      positions.push(x, y, z)
      normals.push(Math.round(n.getX(i) * 127), Math.round(n.getY(i) * 127), Math.round(n.getZ(i) * 127))
      colors.push(...finish)
      joints.push(id)
      hidden.push(+stowed)
    }
    if (g.index) for (const index of g.index.array) indices.push(first + index)
    else for (let i = 0; i < p.count; i++) indices.push(first + i)
    g.dispose()
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || top <= bottom) {
    top = 1
    bottom = 0
  }
  const xyz = Float32Array.from(positions)
  const src = Uint32Array.from(indices)
  const srcTris = src.length / 3
  const mid = simplifyTier(src, xyz, src.length * 0.25, 0.003)
  const far = simplifyTier(src, xyz, src.length * 0.052, 0.018)
  const remoteTarget = profile === 'trio' && srcTris > 6000
    ? 5052 * 3
    : src.length * (profile === 'trio' && srcTris <= 6000 ? 0.25 : 0.02)
  const remote = simplifyTier(src, xyz, remoteTarget, profile === 'trio' ? 0.08 : 0.035)
  const lod1 = mid.length ? mid : src
  const lod2 = far.length ? far : lod1
  const lod3 = remote.length ? remote : lod2
  // Never weld across two independently animated rigid regions. Such
  // triangles stretch apart when a far-away pilot moves an arm or wing.
  for (const tier of [lod1, lod2, lod3]) {
    for (let i = 0; i < tier.length; i += 3) {
      if (joints[tier[i]] !== joints[tier[i + 1]] || joints[tier[i]] !== joints[tier[i + 2]]) {
        throw Error('Cross-joint face at ' + i)
      }
    }
  }
  const buffers = [
    Int16Array.from(xyz, x => Math.round(x * 1024)),
    Int8Array.from(normals),
    Uint8Array.from(colors),
    Uint8Array.from(joints),
    src,
    lod1,
    lod2,
    lod3,
    occlusion(xyz, normals, src, hidden)
  ]
  return { bottom, top, buffers }
}

function readGlbBuffer(input) {
  if (input instanceof ArrayBuffer) return input
  if (ArrayBuffer.isView(input)) {
    return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
  }
  const raw = fs.readFileSync(input)
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
}

export async function bakeRig(input, options = {}) {
  await MeshoptSimplifier.ready
  const { scene, animations } = await new GLTFLoader().parseAsync(readGlbBuffer(input), '')
  const profile = detectRigProfile(scene, options)
  const shellPaint = profile === 'freedom' ? bakePaint(scene) : undefined
  const actor = puppet(scene, animations)
  if (profile === 'freedom' && actor.clips.Crosslight) actor.sample('Crosslight', 0)
  else scene.updateMatrixWorld(true)
  const { links, primitives } = gather(scene, animations, profile)
  const restBase = frame(links)
  // Bind both weapons at full size. The actual clip scales the inactive
  // mount down to a point, which is unsuitable as an inverse bind matrix.
  const mounts = links.filter(({ o }) => Math.abs(o.scale.x * o.scale.y * o.scale.z) < 1e-7)
    .map(({ o }) => [o, o.scale.clone()])
  for (const [o] of mounts) o.scale.setScalar(1)
  scene.updateMatrixWorld(true)
  const bindBase = frame(links)
  const { top, bottom, buffers } = geometry(primitives, profile)
  for (const [o, scale] of mounts) o.scale.copy(scale)
  const { injected } = injectAuthoredSockets(links, restBase, options.spec, bindBase)
  const rest = restBase
  const bind = bindBase
  const poses = { rest, bind }
  for (const [label, clip, t] of [['aim', 'Crosslight', 1.22], ['fly', 'Comet', 1.21], ['idle', 'Float', 0], ['guard', 'Aegis', 1.64],
    ['ready', 'Rose', 3.31], ['draw', 'Rose', .835], ['right', 'Rose', 1.035], ['follow', 'Rose', 1.26],
    ['check', 'Rose', 2.08], ['left', 'Rose', 2.295], ['counter', 'Rose', 2.535], ['burst', 'Corona', 2.555], ['rescue', 'Rescue', 1.21], ['recoil', 'Crosslight', 1.30]]) {
    if (!actor.clips[clip]) continue
    actor.sample(clip, t)
    const pose = frame(links)
    if (!pose.every(p => p.every(Number.isFinite))) throw Error('Invalid bind at ' + clip)
    poses[label] = pose
  }
  const clipFilter = options.clipNames || null
  const parents = links.map(l => l.parent?.id ?? -1)
  let motion = bakeActions(actor, () => frame(links), rest, parents, clipFilter)
  if (options.extraActionsGlb && fs.existsSync(options.extraActionsGlb)) {
    const extraLoaded = await new GLTFLoader().parseAsync(readGlbBuffer(options.extraActionsGlb), '')
    if (extraLoaded.animations?.length) {
      const extraScene = extraLoaded.scene
      const extraActor = puppet(extraScene, extraLoaded.animations)
      extraScene.updateMatrixWorld(true)
      const extraLinks = links.map((l, idx) => {
        const match = extraScene.getObjectByName(l.name)
        return match ? { o: match, parentName: l.parent?.name || null, idx, fallback: false } : { o: null, parentName: l.parent?.name || null, idx, fallback: true }
      })
      const extraByName = new Map()
      for (const l of links) {
        const m = extraScene.getObjectByName(l.name)
        if (m) extraByName.set(l.name, m)
      }
      const readExtraFrame = () => extraLinks.map(({ o, parentName, idx, fallback }) => {
        if (fallback || !o) return rest[idx].slice()
        const parentObj = parentName ? extraByName.get(parentName) : null
        if (!parentObj || o.parent === parentObj) {
          return [...array(o.position), ...array(o.quaternion), ...array(o.scale)]
        }
        const mat = parentObj.matrixWorld.clone().invert().multiply(o.matrixWorld)
        const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3()
        mat.decompose(p, q, s)
        if (!Number.isFinite(q.w)) q.identity()
        return [...array(p), ...array(q), ...array(s)]
      })
      const extraMotion = bakeActions(extraActor, readExtraFrame, rest, parents, null)
      for (const [clipName, clipData] of Object.entries(extraMotion.actions || {})) {
        if (!motion.actions[clipName]) motion.actions[clipName] = clipData
      }
    }
  }
  for (const [clipName, clipData] of Object.entries({ ...motion.actions })) {
    const w5Match = /^W5\s*•\s*(.+)$/.exec(clipName)
    if (w5Match && !motion.actions[w5Match[1]]) {
      motion.actions[w5Match[1]] = clipData
    }
  }
  if (motion.actions.stagger && !motion.actions.hit_flinch) motion.actions.hit_flinch = motion.actions.stagger
  if (motion.actions.hit_flinch && !motion.actions.stagger) motion.actions.stagger = motion.actions.hit_flinch
  if (typeof options.sampleExtraClips === 'function') {
    const extraSamples = await options.sampleExtraClips({ scene, links, rest, poses, existingActions: motion.actions })
    if (extraSamples && Object.keys(extraSamples).length) {
      const bakedExtra = bakeClipSamples(extraSamples, rest, parents)
      motion = {
        ...motion,
        actions: { ...motion.actions, ...bakedExtra.actions }
      }
    }
  }
  const version = options.spec ? CARTRIDGE_VERSION : 3
  const manifest = {
    version,
    ...(options.spec ? { spec: options.spec, injectedSockets: injected } : {}),
    ...(shellPaint ? { shellPaint } : {}),
    top,
    bottom,
    poses,
    motion,
    links: links.map(l => [l.name, l.parent?.id ?? -1]),
    counts: buffers.map(b => b.length)
  }
  const header = Buffer.from(padJsonHeader(JSON.stringify(manifest)))
  const len = Buffer.alloc(4)
  len.writeUInt32LE(header.length)
  const data = Buffer.concat([len, header, ...buffers.map(b => Buffer.from(b.buffer, b.byteOffset, b.byteLength))])
  const packed = gzipSync(data, { level: 6 })
  if (!options.quiet) {
    console.log('Arena rig', links.length, 'joints', manifest.counts.slice(4, 8).map(n => n / 3), 'triangles', packed.length, 'bytes')
  }
  return packed
}
