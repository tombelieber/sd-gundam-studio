/*! Selected roof positions derived from Lands Department CSDI Building and 3D Visualisation Map.
 * © The Government of the Hong Kong Special Administrative Region and relevant organisations.
 * https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1671676915450_88604
 * https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158
 * https://portal.csdi.gov.hk/csdi-webpage/doc/TNC */
// Marker XYZ is above the surveyed roof or the mooring field. View XYZ is the camera eye.
const freezeStop = (id, en, zh, x, y, z, view) => Object.freeze({
  id, name: Object.freeze([en, zh]), x, y, z, view: Object.freeze(view)
})

export const stops = Object.freeze([
  freezeStop("western-wholesale", "Western Wholesale Food Market", "西區副食品批發市場", -601.114, 3.734, 37.02, { x: -638, y: 22, z: -13, yaw: 2.734337, pitch: -0.355158 }),
  freezeStop("peak-tower", "Peak Tower", "凌霄閣", -340.641, 87.025, 437.765, { x: -367, y: 103, z: 415, yaw: 2.391894, pitch: -0.50685 }),
  freezeStop("western-market", "Western Market", "西港城", -332.36, 4.164, 81.733, { x: -327, y: 16, z: 60, yaw: -2.899757, pitch: -0.576443 }),
  freezeStop("ifc", "Two IFC", "國際金融中心二期", -148.782, 83.655, 126.283, { x: -84, y: 54, z: 33, yaw: -2.534589, pitch: -0.096557 }),
  freezeStop("icc", "ICC", "環球貿易廣場", -129.299, 97.78, -274.177, { x: -74, y: 70, z: -154, yaw: -0.431257, pitch: -0.157426 }),
  freezeStop("west-kowloon", "Hong Kong Palace Museum", "香港故宮文化博物館", -236.011, 10.864, -234.169, { x: -260, y: 18, z: -210, yaw: 0.785398, pitch: -0.36578 }),
  freezeStop("clock-tower", "Clock Tower", "尖沙咀鐘樓", 62.585, 10.056, -57.437, { x: 45, y: 8, z: -62, yaw: 1.824589, pitch: -0.203616 }),
  freezeStop("east-tst", "East Tsim Sha Tsui", "尖沙咀東", 190.489, 56.95, -86.23, { x: 230, y: 56, z: -20, yaw: -0.537884, pitch: -0.348272 }),
  freezeStop("hkcec", "HKCEC", "香港會議展覽中心", 134.932, 13.734, 177.009, { x: 107, y: 28, z: 106, yaw: 2.69849, pitch: -0.311116 }),
  freezeStop("typhoon-shelter", "Causeway Bay Typhoon Shelter", "銅鑼灣避風塘", 397.956, 3.151, 130.308, { x: 360, y: 25, z: 91, yaw: 2.356194, pitch: -0.440511 }),
  freezeStop("north-point", "North Point Ferry Piers", "北角渡輪碼頭", 686.899, 3.75, -64.251, { x: 670, y: 20, z: -97, yaw: 2.430134, pitch: -0.46063 }),
]);
