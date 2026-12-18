// Centre and flight envelope in the same coordinates as the city survey.
export const clashSite = Object.freeze({ x: 128, z: -120, y: 27, halfX: 76, halfZ: 86, top: 80 })
const {x,z,halfX,halfZ,top} = clashSite
export const clashBounds = Object.freeze({
  clash: true, west: x - halfX, north: z - halfZ, x: x + halfX, z: z + halfZ, y: top
})
