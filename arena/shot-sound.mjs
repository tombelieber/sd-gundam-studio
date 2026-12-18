// Cancel the exact predicted dry source and its room reflections together.
// A scheduled echo can start after the player has already left the match.
export function fadePreview(voice, gain, now, seq) {
  if (!voice.preview || (seq != null && voice.preview !== seq)) return
  voice.preview = undefined
  if (voice.end > now && voice.source) {
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now)
    else gain.cancelScheduledValues(now)
    gain.setTargetAtTime(0, now, .003)
    voice.end = Math.min(voice.end, now + .016)
    voice.source.stop(voice.end)
  }
  voice.source = null
}
