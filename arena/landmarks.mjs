// Building data © The Government of the Hong Kong Special Administrative Region,
// Lands Department and relevant organisations. Source: CSDI Portal, Building.
// https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158
// https://portal.csdi.gov.hk/csdi-webpage/doc/TNC
// Simplified for gameplay. The wheel is located from the HKSAR district guide.
// Positions and footprints use five metres per unit. Heights include crowns,
// aerials and podiums where represented. Ground is -1, h is the absolute top.
// id links the sorted local survey records, with -1 for the wheel.
export const landmarks = [
  { key: 'ifc', id: 1, x: -148.78, z: 126.28, w: 11.64, d: 11.62, h: 81.4 },
  { key: 'icc', id: 0, x: -129.33, z: -274.14, w: 13.88, d: 13.48, h: 95.8 },
  { key: 'bank', id: 3, x: -101.58, z: 259.90, w: 11.20, d: 11.29, h: 72.48 },
  { key: 'plaza', id: 2, x: 145.94, z: 240.69, w: 14.58, d: 16.81, h: 73.8 },
  { key: 'centre', id: 4, x: -242.49, z: 141.48, w: 8.51, d: 8.56, h: 68.2 },
  { key: 'convention', id: 2333, x: 135.33, z: 175.82, w: 36.90, d: 65.52, h: 12.34 },
  { key: 'clock', id: 5117, x: 62.59, z: -57.43, w: 1.40, d: 1.43, h: 7.8 },
  { key: 'museum', id: 16787, x: 109.86, z: -71.94, w: 16.72, d: 10.2, h: 4.0 },
  { key: 'hsbc', id: 44, x: -143.26, z: 237.11, w: 13.41, d: 10.61, h: 34.8 },
  { key: 'k11', id: 9, x: 190.49, z: -86.20, w: 9.88, d: 12.67, h: 53.76, slots: 8 },
  { key: 'wheel', id: -1, x: -98.65, z: 125.87, w: 12, d: 3.4, h: 11 },
  { key: 'hopewell', id: 68, x: 104.78, z: 361.70, w: 9.07, d: 9.05, h: 43.4 },
]
