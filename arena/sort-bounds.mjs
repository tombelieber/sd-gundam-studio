import { Box3, Sphere } from 'three'

// The full body, all index-only LODs and the cockpit parts share the
// same immutable rest positions. Keep one scan per loaded asset.
const restBoxes = new WeakMap()
const restSpheres = new WeakMap()

// Compute and cache one rest-pose boundingBox + boundingSphere per shared
// position buffer so neither sorting nor WebGPU render-object bounds ever
// re-scan 1.4M vertices via geometry.computeBoundingSphere() on Frame 1.
export function getRestBounds(pos) {
  if (!pos?.count || typeof pos.getX !== 'function') return null
  let box = restBoxes.get(pos)
  if (!box) {
    box = new Box3().setFromBufferAttribute(pos)
    restBoxes.set(pos, box)
  }
  let sphere = restSpheres.get(pos)
  if (!sphere) {
    sphere = box.getBoundingSphere(new Sphere())
    restSpheres.set(pos, sphere)
  }
  return { box, sphere }
}

// Three reads the sphere centre for sorting even when frustumCulled
// is false. Visibility and hit tests use the game's own world bounds.
// Give each mesh a separate sphere while populating geometry.boundingSphere
// and geometry.boundingBox once so Three.js never falls back to a full vertex scan.
export function setSortBounds(mesh) {
  const geo = mesh?.geometry
  const pos = geo?.attributes?.position
  const bounds = getRestBounds(pos)
  if (!bounds) return
  const { box, sphere } = bounds
  if (!sphere.isEmpty() && Number.isFinite(sphere.radius)) {
    mesh.boundingSphere = sphere.clone()
    if (!geo.boundingSphere) geo.boundingSphere = sphere
  }
  if (!box.isEmpty() && !geo.boundingBox) geo.boundingBox = box
}
