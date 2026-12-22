// Three may defer active uniform discovery until the first use of a linked
// variant. Spend only time the browser offers during the hangar fade-in.
export function preparePrograms(renderer, idle, host = window, budgetMs = 260) {
  if (!host.requestIdleCallback || renderer.getContext?.()?.isContextLost?.()) return
  const programs = renderer.info?.programs?.slice()
  if (!programs?.length) return
  const end = host.performance.now() + budgetMs
  let next = 0
  function advance(deadline) {
    const now = host.performance.now()
    if (!idle() || host.document.hidden || now >= end || renderer.getContext?.()?.isContextLost?.()) return
    const cutoff = Math.min(now + 2, end)
    while (next < programs.length && deadline.timeRemaining() > 3 && host.performance.now() < cutoff) {
      if (renderer.getContext?.()?.isContextLost?.()) return
      const program = programs[next++]
      if (renderer.info.programs?.includes(program) && program.isReady?.()) program.getUniforms?.()
    }
    if (next < programs.length) host.requestIdleCallback(advance)
  }
  host.requestIdleCallback(advance)
}
