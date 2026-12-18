import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {movingSky} from './moving-sky.mjs';

function makeRenderer() {
  let rt = null, face = 0, mip = 0;
  return {
    autoClear: true, draws: 0, fail: false,
    extensions: {has: () => true},
    getRenderTarget: () => rt,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    setRenderTarget(t, f = 0, m = 0) { rt = t; face = f; mip = m; },
    render() { this.draws++; if (this.fail) throw new Error('boom'); },
  };
}

const state = (r) => [r.getRenderTarget(), r.getActiveCubeFace(), r.getActiveMipmapLevel(), r.autoClear];
const unit = (v) => assert.ok(v >= 0 && v <= 1);

test('movingSky cadence, resets, disable, and renderer restoration', () => {
  const r = makeRenderer(), prevRt = {id: 'prev'};
  r.setRenderTarget(prevRt, 3, 2);
  r.autoClear = false;
  const dome = {}, sky = movingSky(r, new ArrayBuffer(48 ** 3 * 2), dome);
  const sun = new T.Vector3(1, 1, 0), eye = new T.Vector3(), far = new T.Vector3(40, 0, 0);
  const env = (cloud = 0.35, night = 0) => ({cloud, sun, night});

  sky.setQuality(2);
  sky.update(eye, 0, env());
  assert.ok(r.draws > 0 && dome.bank0.value);
  assert.equal(dome.bank0.value, dome.bank1.value);
  unit(dome.frontBlend.value);
  assert.deepEqual(state(r), [prevRt, 3, 2, false]);

  const d = r.draws;
  sky.update(eye, 0.04, env());
  assert.equal(r.draws, d);
  unit(dome.frontBlend.value);
  sky.update(eye, 0.1, env());
  assert.equal(r.draws, d + 1);
  unit(dome.frontBlend.value);

  const resets = [[eye, 0.05, env()], [far, 0.06, env()], [far, 0.07, env(0.9, 0)], [far, 0.08, env(0.9, 1)]];
  for (const [pos, t, cfg] of resets) {
    const before = r.draws;
    sky.update(pos, t, cfg);
    assert.ok(r.draws > before);
    assert.equal(dome.bank0.value, dome.bank1.value);
    unit(dome.frontBlend.value);
  }

  r.fail = true;
  assert.throws(() => sky.update(far, 0.5, env(0.9, 1)), /boom/);
  assert.deepEqual(state(r), [prevRt, 3, 2, false]);
  r.fail = false;
  sky.setQuality(0);
  sky.update(far, 0.6, env(0.9, 1));
  assert.equal(dome.frontBlend.value, -1);
});
