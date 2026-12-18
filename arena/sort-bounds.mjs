import { Box3, Sphere } from 'three'

// The full body, all index-only LODs and the cockpit parts share the
// same immutable rest positions. Keep one scan per loaded asset.
const restBoxes = new WeakMap()

// Three reads the sphere centre for sorting even when frustumCulled
// is false. Visibility and hit tests use the game's own world bounds.
// Give each mesh a separate sphere to avoid skinning the entire shared
// position buffer on its first draw.
export function setSortBounds(mesh) {
  const pos = mesh?.geometry?.attributes?.position
  if (!pos?.count || typeof pos.getX !== 'function') return
  let box = restBoxes.get(pos)
  if (!box) {
    box = new Box3().setFromBufferAttribute(pos)
    restBoxes.set(pos, box)
  }
  const sphere = box.getBoundingSphere(new Sphere())
  if (!sphere.isEmpty() && Number.isFinite(sphere.radius)) mesh.boundingSphere = sphere
}
