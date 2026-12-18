export function installGameModeGuards({ canvas, doc = document, win = window, isActive, signal }) {
  const options = { signal, passive: false }
  const prevent = e => e.preventDefault()
  const preventInGame = e => {
    if (isActive()) e.preventDefault()
  }
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    doc.addEventListener(type, prevent, options)
  }
  doc.addEventListener('touchmove', e => {
    if (isActive() || e.touches?.length > 1) e.preventDefault()
  }, options)
  canvas.addEventListener('touchstart', preventInGame, options)
  for (const type of ['selectstart', 'contextmenu', 'dblclick']) {
    doc.addEventListener(type, preventInGame, options)
  }
  doc.addEventListener('dragstart', e => {
    if (isActive() || !e.target?.matches?.('input, textarea')) e.preventDefault()
  }, options)
  win.addEventListener('wheel', e => {
    if (e.ctrlKey && (isActive() || !doc.querySelector?.('dialog[open]'))) e.preventDefault()
  }, options)
}

export function setGameModeActive(active, doc = document, win = window) {
  doc.documentElement.classList.toggle('in-game', active)
  if (active) win.getSelection?.()?.removeAllRanges?.()
}
