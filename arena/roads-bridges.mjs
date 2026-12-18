import { bridgeLines } from './roads-flyovers.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadIndex } from './roads-index.mjs'

// Only the raised ways are needed in the authoritative simulation.
const elevated = roadIndex(streetNetwork(bridgeLines),true)

export function bridgeAt(x,z,pad=0,span) {
  if (Math.abs(x)+pad<50 && Math.abs(z)+pad<65) return -Infinity
  // In the explicitly modelled free-flight channel the upper deck has a
  // finite underside. Preserve any second level of ramps beneath it.
  const below=span&&x>=span.west&&x<=span.east&&z>=span.north&&z<=span.south ? span.deck : Infinity
  return elevated(x,z,pad,below)
}
