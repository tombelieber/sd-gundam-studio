// Browser-only stub used by arena/pack.mjs so startup JS never duplicates
// base64 copies of sim_core.wasm, unit_table.bin, or pro_bot_weights.bin.
// Binary assets load via HTTP fetch from paths.simCoreWasm / unitTable / proBotWeights.
// Node tests and Cloudflare Workers continue using sim-core-embedded.mjs directly.

export const SIM_CORE_WASM_BYTES = 0
export const UNIT_TABLE_BYTES = 0
export const PRO_BOT_WEIGHTS_BYTES = 0
export const SIM_CORE_WASM_B64 = ''
export const UNIT_TABLE_B64 = ''
export const PRO_BOT_WEIGHTS_B64 = ''

export function decodeB64ToUint8Array() {
  return new Uint8Array(0)
}
