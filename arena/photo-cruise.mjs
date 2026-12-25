// HUD-off Photo & Street-Cruise Mode controller.
// Provides cinematic free camera toggle ('P'), time-of-day/weather presets,
// GTA 6 Ultra (q=3) toggle, and snapshot/video capture entrypoints.

export const PHOTO_TIMES = Object.freeze(['dawn', 'day', 'golden', 'neon-night'])
export const PHOTO_WEATHERS = Object.freeze(['clear', 'wet', 'typhoon'])

export function createPhotoCruiseController({ onChange = null } = {}) {
  let active = false
  let timeOfDay = 'golden'
  let weather = 'wet'
  let quality = 3 // GTA 6 Ultra default in Photo Mode

  function snapshot() {
    return { active, timeOfDay, weather, quality, hudHidden: active }
  }

  function emit() {
    onChange?.(snapshot())
    return snapshot()
  }

  return {
    toggle() {
      active = !active
      return emit()
    },
    setActive(v) {
      active = Boolean(v)
      return emit()
    },
    setTimeOfDay(t) {
      if (PHOTO_TIMES.includes(t)) timeOfDay = t
      return emit()
    },
    setWeather(w) {
      if (PHOTO_WEATHERS.includes(w)) weather = w
      return emit()
    },
    setQuality(q) {
      if (q === 0 || q === 1 || q === 2 || q === 3) quality = q
      return emit()
    },
    getState: snapshot,
    capturePngDataUrl(canvas) {
      return canvas?.toDataURL?.('image/png') || null
    }
  }
}
