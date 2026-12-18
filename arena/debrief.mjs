export function debrief() {
  let frozen = null
  let lastTime = -Infinity
  let lastId = null

  // The event and its pilot must come from the same authoritative tick.
  // Freeze the position on that tick, never follow a live enemy after death.
  const clear = () => { frozen = null }

  const observe = (state, id) => {
    const time = state?.time
    if (!Number.isFinite(time) || id == null) return clear()
    const rollback = time < lastTime
    lastTime = time
    if (rollback || id !== lastId) {
      frozen = null
      lastId = id
      if (rollback) return
    }
    const me = state.players[id]
    if (!me || me.hp !== 0 || !Number.isFinite(me.deaths)) return clear()
    if (frozen && me.deaths !== frozen.deaths) frozen = null
    const events = state.events
    if (!events?.length) return
    for (let i=0; i<events.length; i++) {
      const ev = events[i]
      if (ev?.type === 'spawn' && ev.id === id) frozen = null
      else if (ev?.type === 'kill' && ev.target === id) {
        const k = state.players[ev.id]
        if (frozen || !k || k.id !== ev.id || k.team === me.team || !k.name ||
            ![0, 1, 2].includes(k.role) || !Number.isInteger(ev.weapon) ||
            ev.weapon < 1 || ev.weapon > 10) continue
        const prev = events[i - 1]
        const hit = prev?.type === 'hit' && prev.id === ev.id && prev.target === id &&
          prev.weapon === ev.weapon && Number.isInteger(prev.amount) && prev.amount > 0
        frozen = Object.freeze({
          name: k.name, bot: k.bot, role: k.role, weapon: ev.weapon,
          final: hit ? prev.amount : 0, x: k.x, y: k.y, z: k.z, deaths: me.deaths
        })
      }
    }
  }

  return { read: () => frozen, clear, observe }
}
