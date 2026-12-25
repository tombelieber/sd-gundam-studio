// 6 Instant Fast-Travel Landmark Spawns for 100p Open-World (15x12 km HK Metro).
import { createFloatingOrigin } from './floating-origin.mjs'

export const FAST_TRAVEL_SPAWNS = Object.freeze([
  {
    id: 'kai-tak-sports-park',
    x: 560, y: 38, z: -560, yaw: 0.52, pitch: -0.22,
    label: { en: 'Kai Tak Sports Park', 'zh-HK': '啟德體育園', 'zh-TW': '啟德體育園', 'zh-CN': '启德体育园', ja: '啓徳スポーツパーク', ko: '카이탁 스포츠 파크', th: 'สวนกีฬาไคตั๊ก' }
  },
  {
    id: 'kai-tak-cruise-terminal',
    x: 760, y: 34, z: -310, yaw: 0.99, pitch: -0.16,
    label: { en: 'Kai Tak Cruise Terminal', 'zh-HK': '啟德郵輪碼頭', 'zh-TW': '啟德郵輪碼頭', 'zh-CN': '启德邮轮码头', ja: '啓徳クルーズターミナル', ko: '카이탁 크루즈 터미널', th: 'ท่าเรือสำราญไคตั๊ก' }
  },
  {
    id: 'central-ifc',
    x: -165, y: 62, z: 22, yaw: 2.99, pitch: -0.18,
    label: { en: 'Central IFC', 'zh-HK': '中環 IFC', 'zh-TW': '中環 IFC', 'zh-CN': '中环 IFC', ja: '中環 IFC', ko: '센트럴 IFC', th: 'เซ็นทรัล IFC' }
  },
  {
    id: 'tst-neon-strip',
    x: 85, y: 26, z: -185, yaw: -2.91, pitch: -0.06,
    label: { en: 'TST Neon Strip', 'zh-HK': '尖沙咀霓虹街', 'zh-TW': '尖沙咀霓虹街', 'zh-CN': '尖沙咀霓虹街', ja: '尖沙咀ネオン街', ko: '침사추이 네온 거리', th: 'ถนนนีออนจิมซาจุ่ย' }
  },
  {
    id: 'stonecutters-bridge',
    x: -980, y: 54, z: -840, yaw: -0.77, pitch: -0.16,
    label: { en: 'Stonecutters Bridge', 'zh-HK': '昂船洲大橋', 'zh-TW': '昂船洲大橋', 'zh-CN': '昂船洲大桥', ja: 'ストーンカッターズ橋', ko: '스톤커터스 대교', th: 'สะพานสโตนคัตเตอร์ส' }
  },
  {
    id: 'victoria-peak',
    x: -340, y: 128, z: 465, yaw: 0.63, pitch: -0.26,
    label: { en: 'Victoria Peak', 'zh-HK': '太平山頂', 'zh-TW': '太平山頂', 'zh-CN': '太平山顶', ja: 'ビクトリア・ピーク', ko: '빅토리아 피크', th: 'วิคตอเรียพีค' }
  }
])

export function getFastTravelSpawn(id) {
  return FAST_TRAVEL_SPAWNS.find(s => s.id === id) || null
}

export function applyFastTravel(pilot, spawnId, floatingOrigin = null, worldRoot = null) {
  const sp = getFastTravelSpawn(spawnId)
  if (!sp || !pilot) return { ok: false, reset: false }
  pilot.x = sp.x
  pilot.y = sp.y
  pilot.z = sp.z
  pilot.vx = 0
  pilot.vy = 0
  pilot.vz = 0
  pilot.yaw = sp.yaw
  pilot.pitch = sp.pitch
  const fo = floatingOrigin || createFloatingOrigin()
  const rebase = fo.update(sp.x, sp.z, worldRoot)
  return { ok: true, reset: true, spawn: sp, rebase }
}
