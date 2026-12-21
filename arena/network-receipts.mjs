// Only the originating pilot gets a sequence number. Team-filtered pings
// can change event indices, so count only this pilot's weapon effects.
const kinds = new Set(['prime', 'shot', 'missile', 'dragoon', 'slash', 'burst', 'ultCharge', 'overdrive'])
const effective = (guard, weapon) => guard === 1 || guard === 2 ? 8 + guard : weapon

export function shotReceipts() {
  let held = 0, sampled = 0, primed
  const marks = []
  return {
    // Run before the authoritative control queue coalesces a later aim.
    note(input) {
      if (!input.fire) held = 0
      else input.fireSeq = held ||= input.seq
    },
    sample(input, state, id, start) {
      const events = state.events
      const trigger = input.fire && input.fireSeq > sampled ? input.fireSeq : 0
      if (trigger) sampled = trigger
      if (input.guard || state.players[id].stow) primed = undefined
      let seq = 0
      for (let i = start; i < events.length; i++) {
        const e = events[i]
        if (e.id !== id || !kinds.has(e.type)) continue
        if (e.type === 'prime') {
          primed = {seq: trigger, weapon: e.weapon}
          seq = trigger
        } else if (primed) {
          seq = primed.weapon === e.weapon ? primed.seq : 0
          primed = undefined
        } else if (!seq && effective(input.guard, input.weapon) === e.weapon) seq = trigger
        marks.push(seq)
      }
      if (!state.players[id].hp) primed = undefined
    },
    packet(frame, ack) {
      // One shared snapshot, with just this pilot's acknowledgement and shot receipts.
      const count = marks.some(Boolean) ? marks.length : 0
      const head = 5 + 4 * count
      const bytes = new Uint8Array(head + frame.byteLength)
      const view = new DataView(bytes.buffer)
      view.setUint32(0, ack, true)
      view.setUint8(4, count)
      for (let i = 0; i < count; i++) view.setUint32(5 + 4 * i, marks[i], true)
      bytes.set(frame, head)
      marks.length = 0
      return bytes
    },
    tail() {
      if (!marks.length) return ''
      const suffix = marks.some(Boolean) ? ',' + JSON.stringify(marks) : ''
      marks.length = 0
      return suffix
    }
  }
}

export const edgeCode = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : ''

// A cumulative input ACK can acknowledge a release or a later camera
// turn. Only an echo of an accepted firing edge proves shot duration.
export function shotClock() {
  const pending = new Map()
  let held = false, confirmed = null, confirmedAt = -Infinity, deaths
  function reset() {
    pending.clear()
    confirmed = null
    return null
  }
  return {
    reset,
    send(packet, now) {
      const bits = packet[5], fire = !!(bits & 1)
      if (fire && !held) {
        const weapon = effective((bits >> 6) & 3, packet[6])
        pending.set(packet[0], {weapon, at: now})
        if (pending.size > 32) pending.delete(pending.keys().next().value)
        confirmed = null
      }
      held = fire
    },
    frame(state, id, ack, marks, now) {
      const p = state.players[id]
      if (!p?.hp || (deaths !== undefined && p.deaths !== deaths) ||
        state.events.some(e => e.id === id && e.type === 'spawn')) reset()
      deaths = p?.deaths
      if (now - confirmedAt > 5000) confirmed = null
      for (const [seq, record] of pending) {
        if (now - record.at <= 1500) break
        pending.delete(seq)
      }
      if (!p?.hp || !Array.isArray(marks)) return confirmed
      const effects = state.events.filter(e => e.id === id && kinds.has(e.type))
      if (marks.length !== effects.length || !Number.isSafeInteger(ack)) return reset()
      let result
      for (let i = 0; i < effects.length; i++) {
        const seq = marks[i], e = effects[i]
        if (seq === 0) continue
        const action = pending.get(seq)
        if (!Number.isSafeInteger(seq) || seq > ack || !action ||
          e.weapon !== action.weapon || now < action.at) return reset()
        if (e.type === 'shot') {
          if (result !== undefined) return reset()
          result = Math.round(now - action.at)
        }
      }
      for (let i = 0; i < effects.length; i++) {
        effects[i].fireSeq = marks[i] || undefined
        if (effects[i].type !== 'prime') pending.delete(marks[i])
      }
      if (result !== undefined) {
        confirmed = result
        confirmedAt = now
      }
      return confirmed
    }
  }
}
