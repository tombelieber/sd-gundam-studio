import test from 'node:test'
import assert from 'node:assert/strict'
import { clock } from './instruments.mjs'

const makeCtx = () => {
  const calls = []
  const grad = { addColorStop() {} }
  const target = {
    canvas: { width: 1280, height: 720 },
    fillText(text, x, y) { calls.push({ text: String(text), x, y }); },
    createLinearGradient: () => grad,
    measureText: (t) => ({ width: String(t).length * 7 }),
  }
  return { calls, g: new Proxy(target, { get: (o, k) => (k in o ? o[k] : () => {}) }) }
}

const makeState = (over = {}) => ({
  clash: true, remaining: 180, time: 0,
  players: Array.from({ length: 10 }, (_, id) => ({ id, team: id < 5 ? 0 : 1, hp: 420, maxHp: 420, alive: true })),
  score: [0, 0], owner: -1, contested: false, capture: 0, ...over,
})

const draw = (over, pid = 0, zh = false) => {
  const { g, calls } = makeCtx()
  const s = makeState(over)
  clock(g, s, s.players[pid], zh)
  return calls
}

const has = (calls, sub) => calls.some((c) => c.text.includes(sub))
const assertOrder = (calls, left, right) => {
  const a = calls.find((c) => c.text.includes(left))
  const b = calls.find((c) => c.text.includes(right))
  assert.ok(a && b, `expected ${left} and ${right}`)
  assert.ok(a === b ? a.text.indexOf(left) < a.text.indexOf(right) : a.x < b.x)
}

test('clash tied shows arena, tied label, no percentages or capture labels', () => {
  for (const [zh, area, tied] of [[false, 'TSIM SHA TSUI', 'CLASH · TIED'], [true, '尖沙咀', '九龍激戰 · 平手']]) {
    for (const pid of [0, 6]) {
      const calls = draw({ owner: 0, contested: true, capture: 60 }, pid, zh)
      assert.ok(has(calls, area) && has(draw({time:5},pid,zh), tied))
      assert.ok(calls.every((c) => !c.text.includes('%') && !/capture|contest|佔領|爭奪/i.test(c.text)))
    }
  }
})

test('clash orders actual scores >100 by player team with lead/down', () => {
  for (const [zh, lead, down] of [[false, 'LEAD 25', 'DOWN 25'], [true, '領先 25', '落後 25']]) {
    const t0 = draw({ time: 123, score: [120, 95] }, 0, zh)
    const t1 = draw({ time: 123, score: [120, 95] }, 6, zh)
    assertOrder(t0, '120', '95')
    assertOrder(t1, '95', '120')
    assert.ok(has(t0, lead) && has(t1, down))
  }
})

test('clash overtime shows OT and next-lead-wins cue in en and zh', () => {
  const en = draw({ remaining: 0, time: 181, overtime: true, score: [110, 110] }, 0, false)
  const zh = draw({ remaining: 0, time: 181, overtime: true, score: [110, 110] }, 6, true)
  assert.ok(has(en, 'OVERTIME') && has(en, 'NEXT LEAD WINS'))
  assert.ok(has(zh, '下一隊領先就贏'))
})

test('legacy normal mode still renders percentage scores', () => {
  for (const zh of [false, true]) {
    const calls = draw({ clash: false, score: [45, 70] }, 0, zh)
    assert.ok(has(calls, '45%') && has(calls, '70%'))
  }
})
