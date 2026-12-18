import assert from 'node:assert/strict'
import test from 'node:test'
import {fadePreview} from './shot-sound.mjs'

test('rejection cancels only the originating voice and pending echoes, with a short fade', () => {
  for (const held of [true,false]) {
    const events = []
    const gain = {
      cancelAndHoldAtTime: held && (t => events.push(['hold',t])),
      cancelScheduledValues: t => events.push(['cancel',t]),
      setTargetAtTime: (...args) => events.push(['ramp',...args])
    }
    const voice = {preview:21, end:3, source:{stop:t => events.push(['stop',t])}}
    fadePreview(voice,gain,1,22)
    assert.equal(events.length,0)
    fadePreview(voice,gain,1,21)
    fadePreview(voice,gain,1.01)
    assert.deepEqual(events, [[held ? 'hold' : 'cancel',1], ['ramp',0,1,.003], ['stop',1.016]])
    assert.equal(voice.source,null)
    assert.equal(voice.end,1.016)
    fadePreview({end:8},gain,2)
    assert.equal(events.length,3)
  }
})
