export const DECK_X = 48
export const DECK_Z = 64

// One side and its half-turn. Keep the objective, centerline, flank crossovers
// and spawn row clear. Rendering and both authorities use these same footprints.
const south = [
  ['cargo',   -35, 36, 12, 6, 4],
  ['cargo',   -18, 38, 6, 12, 8],
  ['cargo',   -12, 38, 6, 12, 4],
  ['cargo',    17, 38, 12, 6, 8],
  ['cargo',    35, 29, 6, 12, 8],
  ['barrier', -34, 26, 8, 2, 2.3],
  ['cargo',   -26, 17, 6, 12, 4],
  ['bunker',  -17, 17, 12, 14, 8],
  ['cargo',    20, 23, 12, 6, 4],
  ['bunker',   18, 14, 12, 12, 8],
  ['barrier',   9, 19, 6, 2, 2.3],
  ['cargo',    35,  6, 12, 6, 8],
  ['barrier',  17,  0, 8, 2, 2.3],
]

export const boxes = south.flatMap(([kind, x, z, w, d, h]) =>
  [1, -1].map(sign => ({kind, x:x*sign, z:z*sign, w, d, h})))
