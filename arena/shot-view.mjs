// The authoritative event stream stays intact for the HUD, world and score.
// A local press has a hand or a prime, never an endpoint, target or damage.
const immediate = new Set(['shot', 'missile', 'shield', 'heal', 'overdrive', 'ultCharge'])
const matches = (event, id, seen) => event.id === id && seen.has(event) &&
  (event.type === 'prime' || immediate.has(event.type))

export function shotView(state, id, events, previews, seen, stance) {
  let me = state.players[id]
  if (stance && (me.weapon !== stance.weapon || me.guard !== stance.guard || me.stow)) {
    me = {...me, weapon: stance.weapon, guard: stance.guard, stow: false}
    const players = state.players.slice()
    players[id] = me
    state = {...state, players}
  }

  let cues = events, fx = events
  if (events.some(e => matches(e, id, seen))) {
    cues = []
    fx = []
    for (const e of events) {
      if (matches(e, id, seen)) {
        if (immediate.has(e.type)) fx.push({...e, confirmation: true})
      } else {
        cues.push(e)
        fx.push(e)
      }
    }
  }
  if (previews.length) {
    if (cues === events) cues = fx = events.slice()
    for (const {type, weapon, hand, combo, seq, scoped} of previews) {
      if (type !== 'prime' && type !== 'lower' && !immediate.has(type)) continue
      const item = scoped
        ? {type, id, weapon, hand, combo, preview: true, seq, scoped: true}
        : {type, id, weapon, hand, combo, preview: true, seq}
      cues.push(item)
      if (fx !== cues) fx.push(item)
    }
  }
  return {state, me, events: cues, fx}
}
