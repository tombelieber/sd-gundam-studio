import { move } from './sim-flight.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { groundAt, floorAt, obstruction, ceilingAt } from './map.mjs';
import { railPose, tramLengths } from './tram-motion.mjs';
import { nearRailDeck, railDeck, railSoffit, railTouches } from './tram-plinth.mjs';

import { freeAirspace } from './free-airspace.mjs'
const flight=freeAirspace()
const hit = Number.isFinite;
const pose = (lane, s) => railPose(lane, s, {});
const fl = (x, z, opts) => floorAt(x, z, 0, undefined, Infinity, 3.2, { ...flight, ...opts });
const rdAt = (p, d, pad = 0) => railDeck(p.x + p.rx * d, p.z + p.rz * d, pad);
const onDeck = (p, d, pad = 0, y = rdAt(p, d, pad)) => assert.ok(hit(y) && Math.abs(y - (p.y - 0.003)) <= 0.018);

test('lane 0 rail deck bounds, padding, and broadphase', () => {
  assert.ok(tramLengths);
  let flat = 0;
  for (let s = 10; s <= 250; s += 1) {
    if (s >= 50 && s <= 151) continue;
    const [p, pr, nx] = [pose(0, s), pose(0, s - 1), pose(0, s + 1)];
    for (const d of [0, -0.295, 0.295]) onDeck(p, d);
    if (s>=240 && s<=242) {
      for (const d of [-.54,.54]) assert.ok(Math.abs(rdAt(p,d) - p.y + .078)<.01);
      continue;
    }
    const straight = Math.hypot(nx.rx - pr.rx, nx.rz - pr.rz) < 0.02;
    // Abutments flare to .38u at the foot.
    for (const d of [-.395,.395]) assert.ok(!hit(rdAt(p, d)));
    if (!straight) continue;
    flat += 1;
    for (const d of [-0.44, 0.44]) { assert.ok(!hit(rdAt(p, d))); onDeck(p, d, 0.16); }
  }
  assert.ok(flat > 0);
  for (const [x, z] of [[-213, 455], [-213, 520], [600, 600], [-600, -600]]) {
    const base = fl(x, z, {});
    assert.ok(!hit(railDeck(x, z, 0)) && !hit(railDeck(x, z, 0.16)) && !nearRailDeck({ x, y: hit(base) ? base : 0, z }));
    assert.equal(fl(x, z, { peak: true }), base);
  }
});

test('lane 1 passing loop, nearRailDeck, and exposed trestle', () => {
  assert.equal(nearRailDeck(null), false);
  let exposed = 0;
  for (let s = 70; s <= 133; s += 1) {
    const p1 = pose(1, s);
    for (const d of [0, -0.295, 0.295]) onDeck(p1, d);
    assert.equal(nearRailDeck({ x: p1.x, y: p1.y, z: p1.z }), true);
    assert.equal(nearRailDeck({ x: p1.x, y: p1.y + 4.2, z: p1.z }), false);
    if (s < 80 || s > 120) continue;
    const p0 = pose(0, s);
    for (const [p, q] of [[p0, p1], [p1, p0]]) {
      const [rd, off, on] = [railDeck(p.x, p.z, 0), fl(p.x, p.z, {}), fl(p.x, p.z, { peak: true })];
      assert.ok(hit(rd) && on >= off);
      if (rd - off >= 0.5) { exposed += 1; assert.equal(on, rd); }
      const d = (q.x - p.x) * p.rx + (q.z - p.z) * p.rz >= 0 ? -1.65 : 1.65;
      const [x, z] = [p.x + p.rx * d, p.z + p.rz * d];
      assert.ok(!hit(railDeck(x, z, 0)) && fl(x, z, { peak: true }) === fl(x, z, {}));
    }
  }
  assert.ok(exposed >= 4);
});

test('open spans have solid slabs and clear lower channels', () => {
  const air = { ...flight, peak: true };
  const near = (a, b, tol, msg) =>
    assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);
  let open = 0;
  for (const k of [0, 1]) {
    for (let i = 0; i <= 75; i++) {
      const s = +(87 + i * 0.2).toFixed(1);
      const { x, y, z } = railPose(k, s, {});
      const deck = railDeck(x, z, 0);
      near(deck, y - 0.003, 0.02, `deck k=${k} s=${s}`);
      const ground = groundAt(x, z, 0, air);
      if (ground < deck - 3.5 && !railTouches(x, z, 0, deck - 0.5)) {
        open++;
        near(floorAt(x, z, 0, [], ground, 3.2, air), ground, 0.02, `floor k=${k} s=${s}`);
        const soffit = railSoffit(x, z, 0, ground);
        near(soffit, y - 0.282, 0.04, `soffit k=${k} s=${s}`);
        near(ceilingAt(x, z, 0, [], ground, air), y - 0.282, 0.04, `ceiling k=${k} s=${s}`);
        const top = { x, y: deck + 0.6, z }, bot = { x, y: ground, z };
        const fDown = obstruction(top, bot, 0, [], air);
        assert.ok(typeof fDown === 'number' && fDown > 0 && fDown < 1, `down frac k=${k} s=${s}: ${fDown}`);
        near(top.y + (bot.y - top.y) * fDown, deck, 0.025, `down hit k=${k} s=${s}`);
        const under = { x, y: deck - 0.65, z };
        const fUp = obstruction(under, top, 0, [], air);
        assert.ok(typeof fUp === 'number' && fUp > 0 && fUp < 1, `up frac k=${k} s=${s}: ${fUp}`);
        near(under.y + (top.y - under.y) * fUp, soffit, 0.025, `up hit k=${k} s=${s}`);
      }
    }
  }
  assert.ok(open >= 60, `expected >= 60 elevated open samples, got ${open}`);
  for (const k of [0, 1]) {
    for (let i = 0; i <= 10; i++) {
      const s = 240 + i * .2 + tramLengths[k] - tramLengths[0];
      const { x, y, z, rx, rz } = railPose(k, s, {});
      assert.ok(!railTouches(x, z, 0, y - 0.55), `kennedy open k=${k} s=${s}`);
      const ox = x + 0.44 * rx, oz = z + 0.44 * rz;
      assert.ok(!railTouches(ox, oz, 0, y - 0.55), `kennedy offset open k=${k} s=${s}`);
      near(railDeck(ox, oz, 0), y - 0.078, 0.025, `kennedy offset top k=${k} s=${s}`);
    }
  }
})

test('flight lands on each span, clears open underside and leaves shoulder height intact', () => {
  const active = { ...flight, peak:true }, chunks=[];
  const {x,z,y,rx,rz} = railPose(0,93.1,{});
  const ground=groundAt(x,z,0,active);
  const crown=ceilingAt(x,z,.92,chunks,ground,active);
  assert.ok(crown-ground > 3.2 && crown < y - .24);
  for (const hz of [30,60,120]) {
    for (const deck of [railPose(0,93.1,{}),railPose(1,94.2,{}),railPose(0,241,{})]) {
      const p={x:deck.x,z:deck.z,y:deck.y+4,yaw:0,vx:0,vy:0,vz:0,boost:100};
      const target=floorAt(p.x,p.z,.92,chunks,Infinity,3.2,active);
      assert.ok(Math.abs(target-deck.y)<.02);
      for (let i=0;i<hz/2;i++) {
        move(p,{pitch:0,yaw:0,dive:true},1/hz,true,chunks,active);
        assert.ok(p.y>=target);
      }
      assert.equal(p.y,target);
      assert.equal(p.vy,0);
    }
    const p={x,z,y:ground,yaw:0,vx:0,vy:0,vz:0,boost:100};
    for (let i=0;i<hz/2;i++) {
      move(p,{pitch:0,yaw:0,jump:true},1/hz,true,chunks,active);
      assert.ok(p.y+3.2 <= crown+1e-6);
    }
    assert.ok(Math.abs(p.y+3.2-crown)<1e-5);
  }
  for (const d of [-3.2,3.2]) {
    const qx=x+d*rx,qz=z+d*rz;
    const f=air=>floorAt(qx,qz,.92,chunks,Infinity,3.2,air);
    assert.equal(railDeck(qx,qz,.92),-Infinity);
    assert.equal(f(active),f(flight));
  }
});
