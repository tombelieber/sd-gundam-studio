import test from 'node:test'
import assert from 'node:assert/strict'
import {replayRequest} from './replay-api.mjs'

function makeEnv(records = {}, blobs = {}) {
  return {
    PILOTS: {
      idFromName: n => n,
      get: () => ({
        listPublicReplays: async ({mode, sort, limit}) => Object.values(records)
          .filter(r => r.isPublic && (mode === 'all' || r.mode === mode))
          .slice(0, limit)
          .map(({r2Key, roomRaw, ...pub}) => ({...pub, sort})),
        getReplay: async (code, _gm, includeKey) => {
          const r = records[code]
          if (!r) return null
          if (includeKey) return {code: r.code, isPublic: r.isPublic, r2Key: r.r2Key}
          const {r2Key, roomRaw, ...pub} = r
          return pub
        }
      })
    },
    REPLAYS: {
      get: async key => (blobs[key] ? {body: blobs[key]} : null)
    }
  }
}

test('replay API validates codes, serves public metadata without secrets, and streams R2 bytes', async () => {
  const env = makeEnv({
    HK7F2Q: {
      code: 'HK7F2Q',
      mode: 'pvp',
      roomLabel: 'Victoria Harbour PvP',
      roomRaw: 'ffa-r0-secret',
      r2Key: 'replays/HK7F2Q.sgrep.gz',
      isPublic: true,
      peakHumans: 10
    },
    PRV222: {
      code: 'PRV222',
      mode: 'pvp',
      roomLabel: 'Private PvP',
      roomRaw: 'ffa-r0-privatehex',
      r2Key: 'replays/PRV222.sgrep.gz',
      isPublic: false,
      peakHumans: 2
    }
  }, {
    'replays/HK7F2Q.sgrep.gz': new Uint8Array([0x1f, 0x8b, 1, 2, 3])
  })

  const postRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/recent', {method: 'POST'}), env)
  assert.equal(postRes.status, 405)

  const recentRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/recent?mode=pvp&sort=kills&limit=10'), env)
  assert.equal(recentRes.status, 200)
  const recent = await recentRes.json()
  assert.equal(recent.replays.length, 1)
  assert.equal(recent.replays[0].code, 'HK7F2Q')
  assert.equal(recent.replays[0].roomRaw, undefined)

  const badRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/bad!!'), env)
  assert.equal(badRes.status, 400)

  const missRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/ZZZZZZ'), env)
  assert.equal(missRes.status, 404)

  const privRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/PRV222'), env)
  assert.equal(privRes.status, 404)

  const privDataRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/PRV222/data'), env)
  assert.equal(privDataRes.status, 404)

  const dataRes = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/HK7F2Q/data'), env)
  assert.equal(dataRes.status, 200)
  assert.equal(dataRes.headers.get('Content-Type'), 'application/octet-stream')
  assert.equal(dataRes.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.match(dataRes.headers.get('Cache-Control') || '', /immutable/)
  const buf = new Uint8Array(await dataRes.arrayBuffer())
  assert.deepEqual([...buf], [0x1f, 0x8b, 1, 2, 3])

  let got429 = false
  for (let i = 0; i < 65; i++) {
    const r = await replayRequest(new Request('https://sd-gundam-studio.tomtang3.ai/api/replays/recent', {
      headers: {'CF-Connecting-IP': '198.51.100.88'}
    }), env)
    if (r.status === 429) { got429 = true; break }
  }
  assert.equal(got429, true)
})
