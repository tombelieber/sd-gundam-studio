import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {sleeve} from './sleeve.mjs';

const apply = sleeve();
const mkMat = (r, s, t) => new T.Matrix4().compose(new T.Vector3(...t), new T.Quaternion().setFromEuler(new T.Euler(...r)), new T.Vector3(s, s, s));
const node = (x, y, z) => ({matrixWorld: new T.Matrix4().makeTranslation(x, y, z)});
const pos = (n, m) => new T.Vector3().setFromMatrixPosition(n.matrixWorld).applyMatrix4(m);
const near = (a, b, e = 1e-5) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < e);

function check(mat, s, root, joint, target) {
  const out = new T.Matrix4(), jG = pos(joint, mat);
  assert.equal(apply(out, mat, root, joint, target), out);
  assert.ok(out.elements.every(Number.isFinite));
  const jO = pos(joint, out), rO = pos(root, out), p = new T.Vector3(), q = new T.Quaternion(), sc = new T.Vector3();
  assert.ok(jO.distanceTo(jG) < 1e-5);
  out.decompose(p, q, sc);
  near(sc.x, s); near(sc.y, s); near(sc.z, s); near(out.determinant(), s ** 3, 1e-4 * s ** 3);
  return {out, jG, jO, rO};
}

test('sleeve aligns elbow across rotations, non-axis, and opposite target', () => {
  const cases = [
    [mkMat([0.4, -0.7, 1.1], 1.75, [3, -2, 5]), 1.75, node(1, 2, -1), node(2, 0.5, 1), new T.Vector3(-4, 7, -3)],
    [mkMat([-1.3, 0.9, -0.5], 0.4, [-5, 4, 2]), 0.4, node(-2, 1, 3), node(0, -1, 1), new T.Vector3(6, -1, 4)],
    [mkMat([2.1, -1.6, 0.8], 2.5, [1, 3, -4]), 2.5, node(0, 0, 2), node(1, 2, 0), null],
  ];
  for (const [mat, s, root, joint, raw] of cases) {
    const jG = pos(joint, mat), rG = pos(root, mat), target = raw ?? jG.clone().sub(rG.clone().sub(jG));
    const {jO, rO} = check(mat, s, root, joint, target);
    assert.ok(rO.clone().sub(jO).normalize().distanceTo(target.clone().sub(jG).normalize()) < 1e-5);
  }
});

test('sleeve handles coincident root/joint and target fallbacks', () => {
  const mat = mkMat([0.6, -1.2, 0.9], 1.5, [2, -3, 4]), joint = node(1, -2, 3);
  for (const [root, target] of [[node(1, -2, 3), new T.Vector3(5, 6, 7)], [node(3, 1, -1), pos(joint, mat)]])
    check(mat, 1.5, root, joint, target).out.elements.forEach((v, i) => near(v, mat.elements[i]));
});
