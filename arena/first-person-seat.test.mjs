import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {firstPerson} from './first-person.mjs'

const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e)
const sameMat = (a, b) => a.elements.forEach((v, i) => near(v, b.elements[i], 1e-8))
const part = (v, k) => v.getObjectByName('First person ' + k)
const pilotState = weapon => ({id: 0, vx: 2, vy: -1, vz: 8, yaw: 0, pitch: 0, dashing: false, ammo: 7, weapon})

function setup(){
  const world = new T.Scene(), camera = new T.PerspectiveCamera(70, 1.6, .08, 300)
  camera.position.set(113, 23, -91)
  camera.rotation.set(-.12, .27, 0, 'YXZ')
  camera.updateMatrixWorld()
  const root = new T.Group(), bones = [], byName = {}, anchors = {}
  root.rotation.set(.15, -.3, .08)
  root.scale.setScalar(.392)
  function bone(name, p){
    const b = new T.Bone()
    b.name = name
    p.add(b)
    byName[name] = b
    bones.push(b)
    return b
  }
  const hub = bone('ZGMF-X20A', root)
  for(const s of ['R', 'L']){
    const set = bone('Set.' + s, bone('Wrist.' + s, bone('Elbow.' + s, bone('Upper arm.' + s, hub))))
    set.position.set(0, -.239, .195)
    set.rotation.set(.21, s === 'R' ? -.14 : .14, .11)
    const slide = bone('Slide.' + s, set), gun = new T.Object3D()
    slide.position.set(0, 2.58, -.45)
    gun.position.set(0, .76, 0)
    slide.add(gun)
    anchors['gun' + s] = gun
  }
  root.updateMatrixWorld(true)
  const pos = [], skin = [], weight = [], idx = []
  bones.forEach((_, i) => {
    pos.push(i, 0, 0, i + .1, 0, 0, i, .1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  const asset = {links: bones.map(b => [b.name]), lod: [geo]}, mesh = new T.Group()
  mesh.skeleton = new T.Skeleton(bones)
  mesh.userData.gear = {id: 'twin', panels: {L: 0, R: 0}, draw: 1, shield: 0}
  mesh.userData.cue = {weapon: 2, key: 'rifleR', weight: 1, elapsed: 0}
  const pilot = {root, mesh, byName, anchors, asset, mat: {userData: {edgeLight: {value: new T.Vector3()}}}}
  const fp = firstPerson(world, [asset], {pilot: () => pilot, anchor: () => null})
  let view
  const renderer = {autoClear: true, clearDepth(){}, render(s){view = s}}
  function step(w, ev, k){
    fp.update(true, pilotState(w), ev, 1 / 60, k / 60, camera, {}, false, [])
    fp.render(renderer, camera)
    return view
  }
  return {pilot, fp, renderer, step}
}

function stroke({pilot, fp, step}, weapon, event, side, hide){
  let p0, peak = 0, view
  for(let k = 0; k < 9; k++){
    view = step(weapon, k ? [] : [event], k)
    const h = part(view, 'hand ' + side), c = part(view, 'cuff ' + side), r = part(view, 'rifle ' + side)
    assert.equal(h.visible && c.visible && r.visible, true)
    sameMat(h.matrix, r.matrix)
    sameMat(c.matrix, r.matrix)
    if(hide)assert.equal(part(view, 'rifle ' + hide).visible, false)
    near(fp.anchor(0, 'gun' + side).distanceTo(pilot.anchors['gun' + side].getWorldPosition(new T.Vector3()).applyMatrix4(r.matrix)), 0, 1e-7)
    const p = new T.Vector3().setFromMatrixPosition(r.matrix)
    if(k){
      peak = Math.max(peak, p.distanceTo(p0))
    }else{
      p0 = p
    }
  }
  assert.ok(peak > 5e-3)
  return view
}

test('twin R and L seat hand, cuff, rifle and muzzle through recoil', () => {
  for(const [hand, side] of [[1, 'R'], [2, 'L']])stroke(setup(), 2, {id: 0, type: 'shot', weapon: 2, hand}, side)
})

test('linked seats left only while right rifle stays visible independently', () => {
  const ctx = setup()
  Object.assign(ctx.pilot.mesh.userData, {gear: {id: 'linked', panels: {L: 0, R: 0}, draw: 1, shield: 0}, cue: {weapon: 5, key: 'rifleR', weight: 1, elapsed: 0}})
  const view = stroke(ctx, 5, {id: 0, type: 'shot', weapon: 5}, 'L')
  const r = part(view, 'rifle R'), h = part(view, 'hand R')
  assert.equal(r.visible && h.visible, true)
  assert.ok(r.matrix.elements.some((v, i) => Math.abs(v - h.matrix.elements[i]) > 1e-3))
})

test('single counters hide guard rifle and gripLoad tracks hold and reset', () => {
  const ctx = setup(), {gear, cue} = ctx.pilot.mesh.userData
  const s = {uniforms: T.UniformsUtils.clone(T.ShaderLib.standard.uniforms), vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader}
  part(ctx.step(2, [], 0), 'rifle R').material.onBeforeCompile(s, ctx.renderer)
  const load = s.uniforms.gripLoad.value
  assert.deepEqual([load.x, load.y], [1, 1])
  for(const [w, id, panels, side, hide, exp] of [[9, 'right', {L: 1, R: 0}, 'R', 'L', [0, 1]], [10, 'left', {L: 0, R: 1}, 'L', 'R', [1, 0]]]){
    Object.assign(gear, {id, panels})
    cue.weapon = w
    stroke(ctx, w, {id: 0, type: 'shot', weapon: w}, side, hide)
    assert.deepEqual([load.x, load.y], exp)
  }
  Object.assign(gear, {id: 'linked', panels: {L: 0, R: 0}})
  ctx.step(5, [], 0)
  assert.deepEqual([load.x, load.y], [1, 0])
  gear.panels = {L: 1, R: 1}
  const view = ctx.step(5, [], 1)
  assert.deepEqual([load.x, load.y], [0, 0])
  assert.equal(part(view, 'rifle L').visible || part(view, 'rifle R').visible, false)
})

test('docked rifle hides holstered pieces and remounts on draw and shot', () => {
  const ctx = setup()
  Object.assign(ctx.pilot.mesh.userData, {
    gear: {id: 'twin', phase: 'stow', panels: {L: 0, R: 0}, draw: .15, shield: 0},
    cue: null
  })
  const stowed = ctx.step(2, [], 0)
  for(const s of ['R', 'L']){
    assert.equal(part(stowed, 'hand ' + s).visible, false)
    assert.equal(part(stowed, 'cuff ' + s).visible, false)
    assert.equal(part(stowed, 'rifle ' + s).visible, false)
  }
  Object.assign(ctx.pilot.mesh.userData, {
    gear: {id: 'twin', phase: 'draw', panels: {L: 0, R: 0}, draw: 1, shield: 0},
    cue: {weapon: 2, key: 'rifleR', weight: 1, elapsed: 0}
  })
  stroke(ctx, 2, {id: 0, type: 'shot', weapon: 2, hand: 1}, 'R')
})

test('an interrupted shoulder transfer cannot equip the other hand in the cockpit', () => {
  const ctx = setup(), {gear} = ctx.pilot.mesh.userData
  for(const [id, weapon, side, spare] of [['left',10,'L','R'],['right',9,'R','L'],['left',10,'L','R']]){
    const free = ctx.pilot.byName['Set.' + spare]
    free.scale.setScalar(.82)
    free.position.set(.31, .24, .85)
    const held = ctx.pilot.byName['Set.' + side]
    held.scale.setScalar(1)
    held.position.set(0, -.239, .195)
    Object.assign(gear, {id, phase:'attack'})
    ctx.pilot.mesh.userData.cue = {weapon, key:'rifle' + side, weight:1, elapsed:0}
    const view = stroke(ctx, weapon, {id:0,type:'shot',weapon,hand:weapon - 8}, side, spare)
    assert.equal(part(view, 'hand ' + spare).visible, true)
  }
  for(const id of ['core','waist','wings']){
    gear.id = id
    const view = ctx.step(8, [], 1)
    for(const s of ['L','R'])assert.equal(part(view, 'rifle ' + s).visible, false)
  }
})

test('belt transfer preserves full-scale rifle and palm contact on either wrist', () => {
  const {pilot, step} = setup()
  pilot.bones = pilot.mesh.skeleton.bones
  pilot.asset.poses = {rest:pilot.bones.map(b=>({p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()}))}
  for(const s of ['L','R']){
    const set = pilot.byName['Set.' + s]
    set.position.set(.37,.24,.91)
    set.rotateX(.81)
    set.scale.setScalar(.63)
  }
  pilot.root.updateMatrixWorld(true)
  const view = step(2, [], 0)
  for(const s of ['L','R']){
    const set = pilot.byName['Set.' + s], home = pilot.asset.poses.rest[pilot.bones.indexOf(set)]
    const hand = part(view, 'hand ' + s), gun = part(view, 'rifle ' + s)
    const palm = hand.matrix.clone().multiply(set.parent.matrixWorld).multiply(new T.Matrix4().compose(home.p,home.q,home.s))
    const grip = gun.matrix.clone().multiply(set.matrixWorld)
    sameMat(palm, grip)
    sameMat(hand.matrix, part(view, 'cuff ' + s).matrix)
    near(grip.getMaxScaleOnAxis(), .338, 1e-7)
  }
})

test('the two halves stow together on guard and the counter uses only the free palm', () => {
  const {pilot, step} = setup(), data = pilot.mesh.userData
  let k = 0
  function check(id, weapon, L, R, expected, hand = 0){
    const shield = Math.max(L, R)
    Object.assign(data.gear, {id, phase:shield ? 'guard' : 'ready', panels:{L,R}, shield})
    data.cue = hand ? {weapon,key:'rifleR',weight:1,elapsed:0} : null
    const scale = id === 'linked' && shield ? .68 : 1
    for(const side of ['L','R'])pilot.byName['Set.' + side].scale.setScalar(scale)
    pilot.root.updateMatrixWorld(true)
    const view = step(weapon, hand ? [{type:'shot',id:0,weapon,hand}] : [], k++)
    for(const side of ['L','R']){
      assert.equal(part(view, 'hand ' + side).visible, true)
      assert.equal(part(view, 'cuff ' + side).visible, true)
      assert.equal(part(view, 'rifle ' + side).visible, expected.includes(side))
      assert.equal(pilot.byName['Set.' + side].scale.x, scale)
    }
  }
  check('linked', 5, 0, 0, 'LR')
  for(const [L,R] of [[.006,0],[0,.006],[.625,0],[0,.625],[1,1],[0,.12],[.12,0]]){
    check('linked', 5, L, R, '')
  }
  check('right', 9, .55, 0, 'R', 1)
  check('twin', 2, .55, 0, 'R')
  check('linked', 5, 0, .55, '')
  check('left', 10, 0, .55, 'L', 2)
  check('twin', 2, 0, .55, 'L')
  check('linked', 5, 0, 0, 'LR')
})

test('unarmed cockpit hands point straight forward with natural roll and shield emitter faces front on guard', () => {
  const {pilot, step} = setup(), data = pilot.mesh.userData
  const cam = new T.PerspectiveCamera(70, 1.6, .08, 300)
  cam.position.set(113, 23, -91)
  cam.rotation.set(-.12, .27, 0, 'YXZ')
  cam.updateMatrixWorld()
  const camInv = cam.matrixWorld.clone().invert()
  const axes = (view, side) => {
    const hand = part(view, 'hand ' + side)
    assert.equal(hand.visible, true)
    const wristInCam = new T.Matrix4().multiplyMatrices(camInv, hand.matrix).multiply(pilot.byName['Wrist.' + side].matrixWorld)
    const basis = new T.Matrix3().setFromMatrix4(wristInCam)
    return {
      fingers: new T.Vector3(0, -1, 0).applyMatrix3(basis).normalize(),
      elbow: new T.Vector3(0, 1, 0).applyMatrix3(basis).normalize(),
      palm: new T.Vector3(0, 0, 1).applyMatrix3(basis).normalize(),
      shield: new T.Vector3(0, 0, -1).applyMatrix3(basis).normalize(),
      thumb: new T.Vector3(side === 'L' ? 1 : -1, 0, 0).applyMatrix3(basis).normalize(),
    }
  }
  for(const side of ['L','R'])pilot.byName['Set.' + side].scale.setScalar(0)
  pilot.root.updateMatrixWorld(true)

  // Unarmed ready stance (lift = 0): straight forward, never reversed or sharply angled inward.
  Object.assign(data.gear, {id:'burst', phase:'ready', panels:{L:0,R:0}, draw:1, shield:0})
  data.cue = null
  const ready = step(4, [], 0)
  for(const side of ['L','R']){
    const sign = side === 'R' ? 1 : -1
    const {fingers, elbow, palm, thumb} = axes(ready, side)
    assert.ok(fingers.z < -0.85, `${side} fingers must point forward (-Z), got ${fingers.z}`)
    assert.ok(elbow.z > 0.85, `${side} elbow must point back (+Z), got ${elbow.z}`)
    assert.ok(sign * fingers.x >= -0.05, `${side} forearm must not angle sharply inward, got x=${fingers.x}`)
    assert.ok(thumb.y > 0.55, `${side} thumb must point up (+Y), got ${thumb.y}`)
    assert.ok(-sign * palm.x > 0.5 && palm.y < -0.35, `${side} palm should rest at a relaxed inward-down angle`)
  }

  // Raised Canon B upright-V shield (lift = 1): beam shield emitter (-Z) faces forward while forearms stand upright.
  Object.assign(data.gear, {id:'burst', phase:'guard', panels:{L:1,R:1}, draw:1, shield:1})
  const guard = step(4, [], 1)
  for(const side of ['L','R']){
    const sign = side === 'R' ? 1 : -1
    const {fingers, shield, thumb} = axes(guard, side)
    assert.ok(shield.z < -0.85, `${side} shield emitter must face forward (-Z), got ${shield.z}`)
    assert.ok(fingers.y > 0.80, `${side} guarded fingers must rise upright (+Y), got ${fingers.y}`)
    assert.ok(fingers.z < -0.30, `${side} guarded fingers must lean forward (-Z), got ${fingers.z}`)
    assert.ok(sign * thumb.x > 0.85, `${side} guarded thumb must align outward, got x=${thumb.x}`)
  }

  // Waist railguns (unarmed): keep BOTH hands cleanly visible flanking outside & above the railguns,
  // and raise shields cleanly on front guard.
  Object.assign(data.gear, {id:'waist', phase:'ready', panels:{L:0,R:0}, draw:1, shield:0})
  const waist = step(7, [], 2)
  for(const side of ['L','R']){
    assert.equal(part(waist, 'hand ' + side).visible, true)
  }
  Object.assign(data.gear, {id:'waist', phase:'guard', panels:{L:1,R:1}, draw:1, shield:1})
  const waistGuard = step(7, [], 3)
  assert.equal(part(waistGuard, 'hand L').visible, true)
  assert.equal(part(waistGuard, 'hand R').visible, true)
})

test('forearm red shield emitter (Guard +Z) stays strictly outward regardless of Wrist-to-Elbow clip twist', () => {
  const {pilot, step} = setup(), data = pilot.mesh.userData
  const cam = new T.PerspectiveCamera(70, 1.6, .08, 300)
  cam.position.set(113, 23, -91)
  cam.rotation.set(-.12, .27, 0, 'YXZ')
  cam.updateMatrixWorld()
  const camInv = cam.matrixWorld.clone().invert()
  // Attach Guard bones to Elbow with canonical offsets (Wrist at -1.034 Y, Guard at +0.229 Z)
  for (const s of ['L', 'R']) {
    const elbow = pilot.byName['Elbow.' + s], wrist = pilot.byName['Wrist.' + s]
    wrist.position.set(0, -1.034, 0)
    const guard = new T.Bone()
    guard.name = 'Guard.' + s
    guard.position.set(0, -.073, .229)
    elbow.add(guard)
    pilot.byName['Guard.' + s] = guard
  }
  Object.assign(data.gear, {id:'wings', phase:'ready', panels:{L:0,R:0}, draw:1, shield:0})
  data.cue = null
  for (const s of ['L', 'R']) pilot.byName['Set.' + s].scale.setScalar(0)
  for (const [rx, ry, rz] of [[0, 0, 0], [0, Math.PI / 2, 0], [0, Math.PI, 0], [0.65, -Math.PI / 2, -0.4], [-0.55, 2.1, 0.5]]) {
    for (const s of ['L', 'R']) pilot.byName['Wrist.' + s].rotation.set(rx, ry, rz)
    pilot.root.updateMatrixWorld(true)
    const view = step(6, [], 0)
    for (const s of ['L', 'R']) {
      const sign = s === 'R' ? 1 : -1
      const cuff = part(view, 'cuff ' + s)
      const guardInCam = new T.Matrix4().multiplyMatrices(camInv, cuff.matrix).multiply(pilot.byName['Guard.' + s].matrixWorld)
      const normal = new T.Vector3(guardInCam.elements[8], guardInCam.elements[9], guardInCam.elements[10]).normalize()
      assert.ok(sign * normal.x > 0.75, `${s} Guard +Z must face outward even at wrist rot=(${rx},${ry},${rz}), got (${normal.x.toFixed(2)}, ${normal.y.toFixed(2)}, ${normal.z.toFixed(2)})`)
    }
  }
})

test('first-person DRAGOON deploys all 8 crosshair-aimed pods, registers plume anchors, and triggers Sigma hand gesture on fire', () => {
  const world = new T.Scene(), camera = new T.PerspectiveCamera(70, 1.6, .08, 300)
  camera.position.set(10, 20, -30)
  camera.rotation.set(0, 0, 0, 'YXZ')
  camera.updateMatrixWorld()
  const camInv = camera.matrixWorld.clone().invert()
  const root = new T.Group(), bones = [], byName = {}, anchors = {}
  root.scale.setScalar(.392)
  const add = (name, p) => {
    const b = new T.Bone(); b.name = name; p.add(b); byName[name] = b; bones.push(b); return b
  }
  const hub = add('ZGMF-X20A', root)
  for (const s of ['R', 'L']) {
    const elbow = add('Elbow.' + s, add('Upper arm.' + s, hub))
    const wrist = add('Wrist.' + s, elbow)
    wrist.position.set(0, -1.034, 0)
    const guard = add('Guard.' + s, elbow)
    guard.position.set(0, -.073, .229)
    const set = add('Set.' + s, wrist)
    set.scale.setScalar(0)
    const sash = add('Sash.' + s, hub)
    sash.position.set(s === 'L' ? 0.65 : -0.65, -0.2, 0.1)
    const offset = add('Offset.' + s, sash)
    offset.position.set(0, -0.52, 0)
    for (let i = 0; i < 4; i++) {
      const plume = add('Plume' + i + '.' + s, hub)
      const tip = new T.Object3D()
      tip.position.set(0, 3.5, 0)
      plume.add(tip)
      anchors['plume' + i + s] = tip
    }
  }
  root.updateMatrixWorld(true)
  const pos = [], skin = [], weight = [], idx = []
  bones.forEach((_, i) => {
    pos.push(i, 0, 0, i + .1, 0, 0, i, .1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  const asset = {links: bones.map(b => [b.name]), lod: [geo]}, mesh = new T.Group()
  mesh.skeleton = new T.Skeleton(bones)
  mesh.userData.gear = {id: 'wings', phase: 'ready', panels: {L: 0, R: 0}, draw: 1, shield: 0}
  mesh.userData.cue = null
  const pilot = {root, mesh, byName, anchors, asset, mat: {userData: {edgeLight: {value: new T.Vector3()}}}}
  const fp = firstPerson(world, [asset], {pilot: () => pilot, anchor: () => null})
  let view
  const renderer = {autoClear: true, clearDepth(){}, render(s){view = s}}
  const targetWorld = new T.Vector3(0, 0, -48).applyMatrix4(camera.matrixWorld)

  // Standby: all 8 pods visible, registered in ports, inside |ndc| <= 0.88, and aimed at targetWorld.
  fp.update(true, pilotState(6), [], 1 / 60, 0, camera, {}, false, [targetWorld])
  fp.render(renderer, camera)
  const readyHandRPos = new T.Vector3().setFromMatrixPosition(new T.Matrix4().multiplyMatrices(camInv, part(view, 'hand R').matrix))
  const readyHandRMat = part(view, 'hand R').matrix.clone()
  for (const s of ['R', 'L']) {
    for (let i = 0; i < 4; i++) {
      const pod = part(view, 'pod' + i + ' ' + s)
      assert.equal(pod.visible, true, `pod${i} ${s} must be visible in 1P DRAGOON standby`)
      const tip = fp.anchor(0, 'plume' + i + s)
      assert.ok(tip, `plume${i}${s} anchor must resolve in 1P ports`)
      const podWorld = new T.Matrix4().multiplyMatrices(pod.matrix, byName['Plume' + i + '.' + s].matrixWorld)
      const podPos = new T.Vector3().setFromMatrixPosition(podWorld)
      const podNdc = podPos.clone().applyMatrix4(camInv).applyMatrix4(camera.projectionMatrix)
      assert.ok(Math.abs(podNdc.x) <= 0.88 && Math.abs(podNdc.y) <= 0.88, `1P pod${i}${s} clipped viewport edge: ndc=(${podNdc.x.toFixed(2)}, ${podNdc.y.toFixed(2)})`)
      const podFwd = new T.Vector3(0, 1, 0).transformDirection(podWorld).normalize()
      const toTarget = targetWorld.clone().sub(podPos).normalize()
      assert.ok(podFwd.dot(toTarget) > 0.995, `1P pod${i}${s} must aim at crosshair target, dot=${podFwd.dot(toTarget)}`)
    }
  }

  // Multi-target distribution: with 3 targets, all 8 pods aim at contacts[(i*2 + (s==='L'?1:0)) % contacts.length].
  const multiTargets = [
    new T.Vector3(-12, 4, -42).applyMatrix4(camera.matrixWorld),
    new T.Vector3(14, -2, -55).applyMatrix4(camera.matrixWorld),
    new T.Vector3(0, 8, -36).applyMatrix4(camera.matrixWorld)
  ]
  fp.update(true, pilotState(6), [], 1 / 60, 0.02, camera, {}, false, multiTargets)
  fp.render(renderer, camera)
  for (const s of ['R', 'L']) {
    for (let i = 0; i < 4; i++) {
      const pod = part(view, 'pod' + i + ' ' + s)
      const podWorld = new T.Matrix4().multiplyMatrices(pod.matrix, byName['Plume' + i + '.' + s].matrixWorld)
      const podPos = new T.Vector3().setFromMatrixPosition(podWorld)
      const podFwd = new T.Vector3(0, 1, 0).transformDirection(podWorld).normalize()
      const expected = multiTargets[(i * 2 + (s === 'L' ? 1 : 0)) % multiTargets.length]
      const toExpected = expected.clone().sub(podPos).normalize()
      assert.ok(podFwd.dot(toExpected) > 0.995, `1P pod${i}${s} must aim at assigned multi-target, dot=${podFwd.dot(toExpected)}`)
    }
  }

  // Full Burst / Waist hip railguns stay cleanly inside |ndc| <= 0.88.
  mesh.userData.gear.id = 'waist'
  fp.update(true, pilotState(7), [], 1 / 60, 0.04, camera, {}, false, [targetWorld])
  fp.render(renderer, camera)
  for (const s of ['R', 'L']) {
    const rail = part(view, 'rail ' + s)
    assert.equal(rail.visible, true, `1P rail ${s} must be visible`)
    const railWorld = new T.Matrix4().multiplyMatrices(rail.matrix, byName['Sash.' + s].matrixWorld)
    const railNdc = new T.Vector3().setFromMatrixPosition(railWorld).applyMatrix4(camInv).applyMatrix4(camera.projectionMatrix)
    assert.ok(Math.abs(railNdc.x) <= 0.88 && Math.abs(railNdc.y) <= 0.88, `1P rail ${s} clipped viewport edge: ndc=(${railNdc.x.toFixed(2)}, ${railNdc.y.toFixed(2)})`)
  }
  mesh.userData.gear.id = 'wings'
  fp.update(true, pilotState(6), [], 1 / 60, 0.04, camera, {}, false, [targetWorld])
  fp.render(renderer, camera)

  // Firing beat: Sigma command gesture thrusts lead right hand forward & flicks wrist while Guard stays outward.
  mesh.userData.gear.phase = 'attack'
  mesh.userData.cue = {weapon: 6, key: 'drones', clip: 'Aurora', elapsed: 0.06, weight: 1, progress: 0.08}
  fp.update(true, pilotState(6), [], 1 / 60, 0.06, camera, {}, false, [targetWorld])
  fp.render(renderer, camera)
  const fireHandRPos = new T.Vector3().setFromMatrixPosition(new T.Matrix4().multiplyMatrices(camInv, part(view, 'hand R').matrix))
  assert.ok(fireHandRPos.z < readyHandRPos.z - 0.05, `Sigma fire gesture must thrust lead right hand forward (-Z), got ${fireHandRPos.z} vs ${readyHandRPos.z}`)
  assert.ok(part(view, 'hand R').matrix.elements.some((v, i) => Math.abs(v - readyHandRMat.elements[i]) > 0.05))
  for (const s of ['R', 'L']) {
    const sign = s === 'R' ? 1 : -1
    const guardInCam = new T.Matrix4().multiplyMatrices(camInv, part(view, 'cuff ' + s).matrix).multiply(byName['Guard.' + s].matrixWorld)
    const normal = new T.Vector3(guardInCam.elements[8], guardInCam.elements[9], guardInCam.elements[10]).normalize()
    assert.ok(sign * normal.x > 0.75, `${s} Guard +Z must stay strictly outward during Sigma fire gesture`)
  }

  // Mode 0 (high overhead arc) vs Mode 1 (wide side-by-side flank formation) are distinctly separated
  mesh.userData.gear.phase = 'ready'
  mesh.userData.cue = null
  const avgPodNdc = (mode) => {
    fp.update(true, {...pilotState(6), dragoonMode: mode}, [], 1 / 60, 0.12, camera, {}, false, [targetWorld])
    fp.render(renderer, camera)
    let sumAbsX = 0, sumY = 0
    for (const s of ['R', 'L']) {
      for (let i = 0; i < 4; i++) {
        const pod = part(view, 'pod' + i + ' ' + s)
        assert.equal(pod.visible, true)
        const podWorld = new T.Matrix4().multiplyMatrices(pod.matrix, byName['Plume' + i + '.' + s].matrixWorld)
        const ndc = new T.Vector3().setFromMatrixPosition(podWorld).applyMatrix4(camInv).applyMatrix4(camera.projectionMatrix)
        assert.ok(Math.abs(ndc.x) <= 0.88 && Math.abs(ndc.y) <= 0.88)
        sumAbsX += Math.abs(ndc.x)
        sumY += ndc.y
      }
    }
    return { absX: sumAbsX / 8, y: sumY / 8 }
  }
  const followAvg = avgPodNdc(0)
  const swarmReadyAvg = avgPodNdc(1)
  assert.ok(followAvg.y > swarmReadyAvg.y + 0.35, `Mode 0 overhead arc (y=${followAvg.y.toFixed(2)}) must sit high above Mode 1 flank (y=${swarmReadyAvg.y.toFixed(2)})`)
  assert.ok(swarmReadyAvg.absX > followAvg.absX + 0.15, `Mode 1 side flank (|x|=${swarmReadyAvg.absX.toFixed(2)}) must spread wider than Mode 0 overhead arc (|x|=${followAvg.absX.toFixed(2)})`)

  // Hide all 8 floating 1P pods while Swarm is deployed, on Swarm cooldown, or active in state.dragoonPods
  for (const [label, meExtra, stateArg] of [
    ['dragoonSwarmLeft', { dragoonSwarmLeft: 3.2 }, null],
    ['dragoonSwarmCd', { dragoonSwarmCd: 4.5 }, null],
    ['state.dragoonPods', {}, { dragoonPods: [{ owner: 0, mode: 1, hp: 28, index: 0 }] }]
  ]) {
    fp.update(true, {...pilotState(6), ...meExtra}, [], 1 / 60, 0.2, camera, {}, false, [targetWorld], 0, stateArg)
    fp.render(renderer, camera)
    for (const s of ['R', 'L']) {
      for (let i = 0; i < 4; i++) {
        assert.equal(part(view, 'pod' + i + ' ' + s).visible, false, `${label}: 1P pod${i}${s} must stay hidden while Swarm pods are deployed`)
      }
    }
  }
})

test('1P E guard locks forearm & shield axes forward, clears center aiming reticle, and flashes on blocked hit', () => {
  const world = new T.Scene(), camera = new T.PerspectiveCamera(68, 16 / 9, .08, 300)
  camera.position.set(12, 18, -24)
  camera.rotation.set(-.08, .31, 0, 'YXZ')
  camera.updateMatrixWorld()
  const camInv = camera.matrixWorld.clone().invert()
  const root = new T.Group(), bones = [], byName = {}, anchors = {}
  root.scale.setScalar(.392)
  const add = (name, p) => {
    const b = new T.Bone(); b.name = name; p.add(b); byName[name] = b; bones.push(b); return b
  }
  const hub = add('ZGMF-X20A', root)
  for (const s of ['R', 'L']) {
    const elbow = add('Elbow.' + s, add('Upper arm.' + s, hub))
    const wrist = add('Wrist.' + s, elbow)
    wrist.position.set(0, -1.034, 0)
    const guard = add('Guard.' + s, elbow)
    guard.position.set(0, -.073, .229)
    const halo = add('Halo.' + s, guard)
    halo.position.set(0, -.281, .236)
    halo.scale.setScalar(.0001)
    add('Set.' + s, wrist).scale.setScalar(0)
  }
  root.updateMatrixWorld(true)
  const pos = [], skin = [], weight = [], idx = []
  bones.forEach((_, i) => {
    pos.push(i, 0, 0, i + .1, 0, 0, i, .1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  const asset = {links: bones.map(b => [b.name]), lod: [geo]}, mesh = new T.Group()
  mesh.skeleton = new T.Skeleton(bones)
  mesh.userData.gear = {id: 'twin', phase: 'ready', panels: {L: 0, R: 0}, draw: 1, shield: 0}
  mesh.userData.cue = null
  const pilot = {root, mesh, byName, anchors, asset, mat: {userData: {edgeLight: {value: new T.Vector3()}}}}
  const fp = firstPerson(world, [asset], {pilot: () => pilot, anchor: () => null})
  let view
  const renderer = {autoClear: true, clearDepth(){}, render(s){view = s}}
  const step = (ev = [], passive = 0, t = 0) => {
    fp.update(true, pilotState(2), ev, 1 / 60, t, camera, {}, false, [], passive)
    fp.render(renderer, camera)
    return view
  }

  // OFF: authentic stage/iris.js shields stay strictly hidden, and synthetic hex arc overlay must NOT exist.
  const off = step([], 0, 0)
  assert.equal(off.getObjectByName('First person guard arc'), undefined, 'synthetic hex guardArc overlay must be removed')
  for (const s of ['L', 'R']) {
    const halo = off.getObjectByName('First person Halo.' + s)
    const optical = halo.getObjectByName('Optical layer')
    assert.ok(optical, `1P ${s} must attach authentic stage/iris.js Optical layer`)
    assert.equal(optical.material.side, T.DoubleSide)
    assert.equal(optical.geometry.type, 'PlaneGeometry')
    assert.ok(Math.abs(optical.geometry.parameters.width - 2.84) < 1e-4)
    assert.ok(Math.abs(optical.geometry.parameters.height - 4.79) < 1e-4)
    assert.ok(optical.material.fragmentShader.includes('aperture'), '1P shield must use authentic stage/iris.js shader')
    assert.equal(optical.material.fragmentShader.includes('hexDist'), false, '1P shield must NEVER use synthetic hexDist shader')
    assert.equal(halo.getObjectByName('BeamShieldField.' + s), undefined)
    assert.equal(optical.visible, false)
  }

  // Active E Guard (dual): forearms & authentic iris shields rise cleanly, shield normals point decisively forward (-Z),
  // and center aiming reticle (|ndcX| < 0.35 && |ndcY| < 0.35) stays 100% unobstructed.
  Object.assign(mesh.userData.gear, {phase: 'guard', panels: {L: 1, R: 1}, shield: 1})
  const on = step([], 0, 0.25)
  for (const s of ['L', 'R']) {
    const sign = s === 'R' ? 1 : -1
    const hand = part(on, 'hand ' + s)
    const cuff = part(on, 'cuff ' + s)
    const halo = on.getObjectByName('First person Halo.' + s)
    const optical = halo.getObjectByName('Optical layer')
    assert.equal(optical.visible, true)
    assert.ok(optical.material.uniforms.strength.value > 0.72)

    // Camera-space bone local axes for Wrist & Guard & Halo (Canon B upright-V aligned with 3P 1.92x)
    const wristInCam = new T.Matrix4().multiplyMatrices(camInv, hand.matrix).multiply(byName['Wrist.' + s].matrixWorld)
    const basis = new T.Matrix3().setFromMatrix4(wristInCam)
    const fingers = new T.Vector3(0, -1, 0).applyMatrix3(basis).normalize()
    const shieldAxis = new T.Vector3(0, 0, -1).applyMatrix3(basis).normalize()
    const thumb = new T.Vector3(s === 'L' ? 1 : -1, 0, 0).applyMatrix3(basis).normalize()
    assert.ok(shieldAxis.z < -0.85, `${s} wrist shield axis must face forward (-Z), got ${shieldAxis.z}`)
    assert.ok(fingers.y > 0.80, `${s} wrist fingers must stand upright (+Y), got ${fingers.y}`)
    assert.ok(fingers.z < -0.3, `${s} wrist fingers must lean forward (-Z), got ${fingers.z}`)
    assert.ok(sign * thumb.x > 0.85, `${s} wrist thumb must orient outward, got x=${thumb.x}`)

    const guardInCam = new T.Matrix4().multiplyMatrices(camInv, cuff.matrix).multiply(byName['Guard.' + s].matrixWorld)
    const guardN = new T.Vector3(0, 0, 1).transformDirection(guardInCam).normalize()
    assert.ok(guardN.z < -0.85, `${s} Guard +Z emitter must face forward (-Z) on E guard, got ${guardN.z}`)

    const haloInCam = new T.Matrix4().multiplyMatrices(camInv, halo.matrix)
    const haloPos = new T.Vector3().setFromMatrixPosition(haloInCam)
    const haloNdc = haloPos.clone().applyMatrix4(camera.projectionMatrix)
    const wristPos = new T.Vector3().setFromMatrixPosition(wristInCam)
    const wristNdc = wristPos.clone().applyMatrix4(camera.projectionMatrix)
    assert.ok(sign * haloNdc.x > 0.55, `${s} shield must flank center reticle X, got ndcX=${haloNdc.x}`)
    assert.ok(haloNdc.y < -0.45 && haloNdc.y > -0.75, `${s} shield emitter must anchor cleanly at lower-side cockpit height, got ndcY=${haloNdc.y}`)
    assert.ok(sign * wristNdc.x > 0.55, `${s} hand must stay clear of center reticle X, got ndcX=${wristNdc.x}`)
    // Verify towering upright kite corners stay in front of near plane and reach upper skyline like 3P 1.92x.
    const corners = [
      new T.Vector3(-1.42, -0.479 - 2.395, 0),
      new T.Vector3( 1.42, -0.479 - 2.395, 0),
      new T.Vector3(-1.42, -0.479 + 2.395, 0),
      new T.Vector3( 1.42, -0.479 + 2.395, 0)
    ]
    let minAbsX = Infinity
    let maxY = -Infinity
    for (const c of corners) {
      const pCam = c.applyMatrix4(haloInCam)
      assert.ok(pCam.z < -camera.near, `${s} Halo corner must stay in front of near plane, got z=${pCam.z}`)
      const pNdc = pCam.clone().applyMatrix4(camera.projectionMatrix)
      minAbsX = Math.min(minAbsX, sign * pNdc.x)
      maxY = Math.max(maxY, pNdc.y)
    }
    assert.ok(minAbsX >= 0.04, `${s} Halo outer feather must keep center crosshair open (|ndcX| >= 0.04), got ${minAbsX.toFixed(3)}`)
    assert.ok(maxY >= 0.55, `${s} Halo towering upright kite must rise into upper viewport like 3P 1.92x, got maxY=${maxY.toFixed(3)}`)
  }

  // Regression guard: raising E guard during a weapon swap (draw < 1) must NOT drop hands behind bottom HUD.
  Object.assign(mesh.userData.gear, {id: 'twin', phase: 'guard', panels: {L: 1, R: 1}, draw: 0.1, shield: 1})
  const midSwapGuard = step([], 0, 0.30)
  for (const s of ['L', 'R']) {
    const wristInCam = new T.Matrix4().multiplyMatrices(camInv, part(midSwapGuard, 'hand ' + s).matrix).multiply(byName['Wrist.' + s].matrixWorld)
    const wristNdc = new T.Vector3().setFromMatrixPosition(wristInCam).applyMatrix4(camera.projectionMatrix)
    assert.ok(wristNdc.y > -0.55, `${s} guarded wrist must stay raised even when draw=0.1, got ndcY=${wristNdc.y.toFixed(3)}`)
  }
  Object.assign(mesh.userData.gear, {draw: 1})

  // Blocked hit flashes authentic stage/iris.js seed & strength uniforms on forearm shields
  // above the steady held glow (after deploy flash decays).
  let steadyView = on
  for (let i = 0; i < 45; i++) steadyView = step([], 0, 0.30 + i / 60)
  const baseStrength = steadyView.getObjectByName('First person Halo.L').getObjectByName('Optical layer').material.uniforms.strength.value
  const blocked = step([{type: 'hit', id: 1, target: 0, blocked: 1}], 0, 1.1)
  const hitOptical = blocked.getObjectByName('First person Halo.L').getObjectByName('Optical layer')
  assert.ok(hitOptical.material.uniforms.seed.value > 0.9, 'blocked hit must trigger authentic iris shield impact seed pulse')
  assert.ok(hitOptical.material.uniforms.strength.value > baseStrength + 0.12, 'blocked hit must boost authentic iris shield glow')

  // Passive G shield in 1P displays authentic stage/iris.js shield 100% coplanar with Guard
  // (0 deg detachment, matching E!), smoothly ramped via gear.passive, and hidden on shieldBroken / shieldHp<=0.
  Object.assign(mesh.userData.gear, {phase: 'ready', panels: {L: 0, R: 0}, passive: {L: 1, R: 1}, shield: 0})
  const passiveView = step([], 3, 0.45)
  for (const s of ['L', 'R']) {
    const sign = s === 'R' ? 1 : -1
    const halo = passiveView.getObjectByName('First person Halo.' + s)
    const cuff = passiveView.getObjectByName('First person cuff ' + s)
    const optical = halo.getObjectByName('Optical layer')
    assert.equal(optical.visible, true, `1P G passive ${s} authentic iris shield must be visible`)
    const haloInCam = new T.Matrix4().multiplyMatrices(camInv, halo.matrix)
    const guardInCam = new T.Matrix4().multiplyMatrices(camInv, new T.Matrix4().multiplyMatrices(cuff.matrix, byName['Guard.' + s].matrixWorld))
    const pos = new T.Vector3().setFromMatrixPosition(haloInCam)
    const ndc = pos.clone().applyMatrix4(camera.projectionMatrix)
    assert.ok(Math.abs(ndc.x) <= 0.90 && ndc.y >= -0.78, `1P passive ${s} emitter in viewport, got (${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`)
    const normal = new T.Vector3(0, 0, 1).transformDirection(haloInCam).normalize()
    const guardNormal = new T.Vector3(0, 0, 1).transformDirection(guardInCam).normalize()
    assert.ok(normal.dot(guardNormal) > 0.999, `1P passive ${s} Halo must stay 100% coplanar with real forearm Guard emitter`)
    const viewDir = pos.clone().normalize()
    assert.ok(sign * normal.x > 0.85 && normal.y >= 0, `1P passive ${s} default shield must face outer SIDE (not under), got (${normal.x.toFixed(2)},${normal.y.toFixed(2)},${normal.z.toFixed(2)})`)
    assert.ok(Math.abs(viewDir.dot(normal)) >= 0.50, `1P passive ${s} broad side facing angle`)
    const kiteUp = new T.Vector3(0, -1, 0).transformDirection(haloInCam).normalize()
    assert.ok(kiteUp.y > 0.20, `1P passive ${s} kite blade rises naturally along side forearm, got ${kiteUp.y.toFixed(2)}`)
    const scaleMag = new T.Vector3().setFromMatrixScale(haloInCam).x
    assert.ok(scaleMag > 0.30 && scaleMag < 0.52, `1P passive ${s} scale should match ~1.08x baseScale, got ${scaleMag.toFixed(3)}`)
  }
  // Smooth deploy ramp via gear.passive (mid-deploy strictly smaller than full deploy)
  Object.assign(mesh.userData.gear, {passive: {L: 0.45, R: 0}})
  const halfPassive = step([], 1, 0.47)
  const halfScaleL = new T.Vector3().setFromMatrixScale(halfPassive.getObjectByName('First person Halo.L').matrix).x
  assert.equal(halfPassive.getObjectByName('First person Halo.L').getObjectByName('Optical layer').visible, true)
  assert.equal(halfPassive.getObjectByName('First person Halo.R').getObjectByName('Optical layer').visible, false)
  Object.assign(mesh.userData.gear, {passive: {L: 1, R: 0}})
  const fullPassiveL = step([], 1, 0.49)
  const fullScaleL = new T.Vector3().setFromMatrixScale(fullPassiveL.getObjectByName('First person Halo.L').matrix).x
  assert.ok(halfScaleL < fullScaleL * 0.75, `expected smoothstep deploy ramp (${halfScaleL.toFixed(3)} < ${fullScaleL.toFixed(3)})`)
  // Broken shield gate hides passive shields
  fp.update(true, {...pilotState(2), shieldBroken: true, shieldHp: 0}, [], 1 / 60, 0.50, camera, {}, false, [], 3)
  fp.render(renderer, camera)
  for (const s of ['L', 'R']) {
    assert.equal(view.getObjectByName('First person Halo.' + s).getObjectByName('Optical layer').visible, false, `broken shield hides 1P passive ${s}`)
  }
  delete mesh.userData.gear.passive

  // All 8 OW emotes animate distinct, reticle-safe 1P hand gestures without NaN or triggering shields.
  Object.assign(mesh.userData.gear, {phase: 'ready', panels: {L: 0, R: 0}, shield: 0, emote: null, emoteElapsed: 0, emoting: 0, emoteOpts: null})
  const readyView = step([], 0, 0.5)
  const wristCamPos = (v, s) => new T.Vector3().setFromMatrixPosition(
    new T.Matrix4().multiplyMatrices(camInv, part(v, 'hand ' + s).matrix).multiply(byName['Wrist.' + s].matrixWorld)
  )
  const readyPosR = wristCamPos(readyView, 'R')
  const readyPosL = wristCamPos(readyView, 'L')
  const emoteSamples = {}
  for (const id of ['hello', 'salute', 'thanks', 'understood', 'group', 'heal', 'ult', 'gg']) {
    Object.assign(mesh.userData.gear, {
      phase: 'ready', panels: {L: 0, R: 0}, shield: 0,
      emote: id, emoteElapsed: 0.65, emoting: 1, emoteOpts: {ultPct: 100}
    })
    const v = step([], 0, 0.65)
    for (const s of ['L', 'R']) {
      assert.equal(v.getObjectByName('First person Halo.' + s).getObjectByName('Optical layer').visible, false, `1P ${id} must not falsely show ${s} shield`)
      const pCam = wristCamPos(v, s)
      assert.ok(Number.isFinite(pCam.x) && Number.isFinite(pCam.y) && Number.isFinite(pCam.z), `1P ${id} ${s} wrist must be finite`)
      const pNdc = pCam.clone().applyMatrix4(camera.projectionMatrix)
      assert.ok(Math.abs(pNdc.x) >= 0.20 || pNdc.y <= -0.22, `1P ${id} ${s} hand must keep center reticle clear, got ndc=(${pNdc.x.toFixed(2)}, ${pNdc.y.toFixed(2)})`)
    }
    const pR = wristCamPos(v, 'R')
    const pL = wristCamPos(v, 'L')
    assert.ok(pR.distanceTo(readyPosR) > 0.08 || pL.distanceTo(readyPosL) > 0.08, `1P ${id} must visibly move hand(s) from ready stance`)
    if (id === 'heal' || id === 'ult' || id === 'gg') {
      assert.ok(pL.distanceTo(readyPosL) > 0.12, `1P ${id} must actively animate left foreground hand`)
    }
    emoteSamples[id] = {pR, pL, mR: part(v, 'hand R').matrix.clone(), mL: part(v, 'hand L').matrix.clone()}
  }
  assert.ok(emoteSamples.hello.pR.y > readyPosR.y + 0.25, `1P hello emote should lift right wrist clearly above ready (${readyPosR.y.toFixed(2)}), got y=${emoteSamples.hello.pR.y.toFixed(2)}`)
  assert.ok(emoteSamples.salute.pR.distanceTo(emoteSamples.thanks.pR) > 0.15, '1P salute and thanks must be visually distinct')
  assert.ok(emoteSamples.ult.pL.distanceTo(emoteSamples.gg.pL) > 0.12, '1P ult and gg must be visually distinct')
})
