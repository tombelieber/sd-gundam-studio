// Selectable 5v5 Clash Battlefields.
// Default remains 'kowloon' so perf:gate / bench:5v5 baselines remain strictly comparable.

export const DEFAULT_CLASH_ARENA = 'kowloon'

export const CLASH_ARENAS = Object.freeze([
  {
    id: 'kowloon',
    bounds: { west: -560, east: 560, north: -440, south: 440, ceiling: 155 },
    label: {
      en: 'Kowloon Clash (Classic)',
      'zh-HK': '九龍維港經典戰場',
      'zh-TW': '九龍維港經典戰場',
      'zh-CN': '九龙维港经典战场',
      ja: '九龍クラッシュ（クラシック）',
      ko: '구룡 클래식 전장',
      th: 'เกาลูนคลาสสิก'
    },
    blueSpawn: { x: -120, y: 24, z: -180, yaw: 0.4 },
    redSpawn: { x: 120, y: 24, z: 160, yaw: -2.7 }
  },
  {
    id: 'kaitak',
    bounds: { west: 360, east: 1080, north: -960, south: -240, ceiling: 195 },
    label: {
      en: 'Kai Tak Sports Park & Runway',
      'zh-HK': '啟德體育園＆跑道',
      'zh-TW': '啟德體育園＆跑道',
      'zh-CN': '启德体育园＆跑道',
      ja: '啓徳スポーツパーク＆滑走路',
      ko: '카이탁 스포츠 파크 & 활주로',
      th: 'สวนกีฬาไคตั๊ก & รันเวย์'
    },
    blueSpawn: { x: 560, y: 30, z: -560, yaw: 2.35 },
    redSpawn: { x: 820, y: 30, z: -460, yaw: -0.78 }
  }
])

export function resolveClashArena(id) {
  return CLASH_ARENAS.find(a => a.id === id) || CLASH_ARENAS[0]
}
