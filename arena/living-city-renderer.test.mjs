import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createLivingCityRenderer } from './living-city-renderer.mjs'

test('createLivingCityRenderer mounts <= 7 InstancedMesh pools, updates traffic/MTR/rain umbrellas, and disposes cleanly', () => {
  const scene = new THREE.Scene()
  const city = createLivingCityRenderer(scene, THREE)
  assert.equal(city.prewarmRoots().length, 1)
  assert.equal(city.root.children.length, 7)

  // Step around Kai Tak in rainy night conditions
  city.update(636, -692, 0.016, { night: 1, rain: 1 }, 4.2)
  const st = city.getStats()
  assert.equal(st.drawCalls, 7)
  assert.equal(st.mtrTrains, 3)
  assert.ok(st.neonSignCount >= 24)
  assert.ok(st.activeVehicles > 0)
  assert.ok(st.activeUmbrellas > 0)

  // Hazard panic affects both vehicles and pedestrians without throwing
  city.triggerHazard(636, -692, 50)
  city.hide()
  assert.equal(city.root.visible, false)
  city.dispose()
  assert.equal(city.root.parent, null)
})
