import { bridgeLines } from './roads-flyovers.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadIndex } from './roads-index.mjs'

// Only the raised ways are needed in the authoritative simulation.
const elevated = roadIndex(streetNetwork(bridgeLines),true)

export function bridgeAt(x,z,pad=0) {
  if (Math.abs(x)+pad<50 && Math.abs(z)+pad<65) return -Infinity
  return elevated(x,z,pad)
}
