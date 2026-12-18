// © HKSAR Government, Lands Department and relevant organisations.
// Adapted from CSDI 3D Visualisation Map (Individualised models), sheet 11-SW-13C, TERRAIN(TB).
// Source https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1671676915450_88604
import { terrainHeight } from './terrain-height.mjs'
const X0 = -430, X1 = -400, Z0 = 400, Z1 = 428, COLS = 31, ROWS = 29, STEP = 0.04
const B64 = `
//////////////////////////////////////////8CAgICAgEBAQH/////////////////////////////AQUFBgYH
CAcFAgL//////////wH///////8CAgH///8DBQcICQ0ODgsJA///////AQcKDf//AwIECAUC//8BBAIEBQcJDAwHB///
////BA0RFQUHBAYGCgwIA///AQQD/wEHCQkICQcC////BwkUFgkLCgkGCQ0OCQP//wEFBP8CBQUFCwwHA///ChIKDxwR
Dg4ODAcPEAoD//8CBwYEBggGCg4QCAUIBRASEQ8iIhISEhILDBIMBP//AQYJCAsNEw3/DBQQCwwPEhQWESUmFRUVEg4O
DQT//wIGCQoNDxP/CQwODw0MDhASERElJRcVFRUQCQcE//8BBQkMDhAQCw4NDg8PDhASEhERESUmFA0FAgEDAv////8K
CgwNFQULEhERERATEhERERERGv//////////////Cw8LCwMGCRIVFCESEhERERERFgX//////////////wgREw4LCw8Q
FBYWFBQUFBEREREF//8JHQ///////wEIEBESEA4PEREVGBgXFxQREREODv///wIgCf///wEECw0PEBIOEhMTExsaGhgU
EREOGR0S////Cg4B////AwUIBwMMDhQUFRceHBkYFREOCjI8QCH//wMPAv///wEDBQb/BBEVFhgcHB0aFxQRG0JAREca
//8OEQH//////wH//wcKCg4bHBwjHSYURUhHR0dKMv//JBD///////////8DBwoNGBwgJSYnR0hJSkpKTUw4NSMO////
//////////8BBhAbJCYqO0tIS0tMSklGRjMfBf//////////////AgYQGSMoMDY+T09PTkhJST4wHQX/////////////
//8DDRYYGiMuNT1CRk5FRDsxJRAD////////////////AQkLDQ8VHiwxNz44NSwnIBoH////////////////////AQMF
Cg8bKDM0NCkhGhMMA///////////////////AgMFBwsOFCUwOzsuHxYRC////////////////////wIEBQUHCAwSGSAl
IBYNCf////////////////////8BAgEBAQIDBggKDAwJBgH/////////////////////////////////////////////
//8=
`
let field
function load() {
  if (field) return field
  const d = Int8Array.from(atob(B64.replace(/\s+/g, '')), c => c.charCodeAt(0))
  field = new Float32Array(COLS * ROWS)
  let r = 0
  while (r < ROWS) {
    let c = 0
    const z = Z0 + r
    while (c < COLS) {
      const i = r * COLS + c
      field[i] = terrainHeight(X0 + c, z) + d[i] * STEP
      c++
    }
    r++
  }
  return field
}
export function austinGrade(x, z) {
  if (!(x >= X0 && x < X1 && z >= Z0 && z < Z1)) return terrainHeight(x, z)
  const f = load()
  const u = x - X0, v = z - Z0
  const c = Math.floor(u), r = Math.floor(v)
  const a = u - c, b = v - r, i = r * COLS + c
  const nw = f[i], ne = f[i + 1], sw = f[i + COLS]
  if (a + b <= 1) return nw * (1 - a - b) + ne * a + sw * b
  return f[i + COLS + 1] * (a + b - 1) + ne * (1 - b) + sw * (1 - a)
}
