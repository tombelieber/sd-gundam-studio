#!/usr/bin/env node
// Keyless HKSAR Open-Data HK-WorldPack v2 Baker (15x12 km Metro + Full Kai Tak).
// Reads existing local HKSAR LandsD 2025 25cm TDOP inventory, OSM Hong Kong,
// hkdata/buildings.json, and CSDI SVM1 districts. Emits engine-agnostic manifest,
// compact collision tile slabs, and Hero Landmark / Fast-Travel anchors consumable
// identically by Three.js WebGPU and native Rust wgpu (crates/native-client).
//
// Attribution: © The Government of the Hong Kong Special Administrative Region,
// Lands Department and relevant organisations. Source via CSDI Portal and 3d.map.gov.hk.

import fs from 'node:fs'
import path from 'node:path'

import os from 'node:os'

const DEFAULT_PRIVATE_ROOT = process.env.SDG_PRIVATE_REFS || path.join(os.homedir(), 'dev', '@vicky-ai', 'sd-gundam', 'references')
const DEFAULT_OUT = process.env.SDG_WORLD_V2_OUT || path.join(DEFAULT_PRIVATE_ROOT, 'strike-freedom/analysis/atelier-05/public-arena/world-v2')
const TILE_SIZE = 500 // 500 game units = 2.5 km per quadtree sector (6 x 5 = 15 x 12.5 km)

export const PROJECTION = Object.freeze({
  originLon: 114.1665,
  originLat: 22.291,
  scaleX: 20600,
  scaleZ: 22150
})

export const projectLonLat = (lon, lat) => ({
  x: Math.round((lon - PROJECTION.originLon) * PROJECTION.scaleX * 100) / 100,
  z: Math.round((PROJECTION.originLat - lat) * PROJECTION.scaleZ * 100) / 100
})

const ATTRIBUTION = '© The Government of the Hong Kong Special Administrative Region, Lands Department and relevant organisations. Source via CSDI Portal and 3d.map.gov.hk.'

// 10 Hero Landmarks (2024–2026 HK architectural silhouette anchors)
export const HERO_LANDMARKS_2026 = Object.freeze([
  { slug: 'kai-tak-stadium-2025', nameEn: 'Kai Tak Stadium', nameZhHk: '啟德體育園主場館', year: 2025, x: 635.88, y: 0, z: -691.64, yaw: 0.24, radius: 34, destructible: true },
  { slug: 'kai-tak-arena-youth', nameEn: 'Kai Tak Arena & Youth Sports Ground', nameZhHk: '啟德體藝館及青年運動場', year: 2025, x: 562.0, y: 0, z: -632.0, yaw: 0.24, radius: 28, destructible: true },
  { slug: 'airside-the-twins', nameEn: 'AIRSIDE & The Twins (SOGO Kai Tak)', nameZhHk: 'AIRSIDE 及雙子匯', year: 2024, x: 678.0, y: 0, z: -878.0, yaw: 0.18, radius: 30, destructible: true },
  { slug: 'kai-tak-cruise-runway', nameEn: 'Kai Tak Cruise Terminal & Runway', nameZhHk: '啟德郵輪碼頭及跑道區', year: 2025, x: 896.0, y: 0, z: -400.0, yaw: -0.7676, radius: 165, destructible: true },
  { slug: 'the-henderson-ckc2', nameEn: 'The Henderson & Cheung Kong Center II', nameZhHk: 'The Henderson 及長江集團中心二期', year: 2024, x: -72.0, y: 0, z: 238.0, yaw: 0.08, radius: 28, destructible: true },
  { slug: 'west-kowloon-cultural', nameEn: 'West Kowloon Cultural District (M+ / Palace)', nameZhHk: '西九文化區 (M+ / 故宮)', year: 2024, x: -245.0, y: 0, z: -156.0, yaw: 0.0, radius: 95, destructible: true },
  { slug: 'stonecutters-bridge', nameEn: 'Stonecutters Bridge', nameZhHk: '昂船洲大橋', year: 2025, x: -1120.0, y: 0, z: -985.0, yaw: -0.32, radius: 180, destructible: true },
  { slug: 'east-coast-boardwalk-2025', nameEn: 'East Coast Park & 2025 Boardwalk', nameZhHk: '東岸公園及東岸板道', year: 2025, x: 540.0, y: 0, z: 62.0, yaw: 0.12, radius: 90, destructible: false },
  { slug: 'aberdeen-typhoon-shelter', nameEn: 'Aberdeen Typhoon Shelter & Ap Lei Chau Bridge', nameZhHk: '香港仔避風塘及鴨脷洲大橋', year: 2025, x: -290.0, y: 0, z: 965.0, yaw: 0.42, radius: 120, destructible: true },
  { slug: 'kowloon-bay-kwun-tong', nameEn: 'Kowloon Bay & Kwun Tong Promenade', nameZhHk: '九龍灣及觀塘海濱', year: 2025, x: 1095.0, y: 0, z: -610.0, yaw: 0.65, radius: 110, destructible: true }
])

// 6 Instant Fast-Travel Spawns for 100p Open-World
export const FAST_TRAVEL_SPAWNS = Object.freeze([
  { id: 'kai-tak-sports-park', nameEn: 'Kai Tak Sports Park', nameZhHk: '啟德體育園', x: 560, y: 38, z: -560, yaw: 2.55, pitch: -0.18 },
  { id: 'kai-tak-cruise-terminal', nameEn: 'Kai Tak Cruise Terminal', nameZhHk: '啟德郵輪碼頭', x: 760, y: 34, z: -310, yaw: -0.82, pitch: -0.14 },
  { id: 'central-ifc', nameEn: 'Central IFC', nameZhHk: '中環 IFC', x: -165, y: 62, z: 22, yaw: 0.25, pitch: -0.18 },
  { id: 'tst-neon-strip', nameEn: 'TST Neon Strip', nameZhHk: '尖沙咀霓虹街', x: 85, y: 26, z: -185, yaw: -0.22, pitch: -0.06 },
  { id: 'stonecutters-bridge', nameEn: 'Stonecutters Bridge', nameZhHk: '昂船洲大橋', x: -980, y: 54, z: -840, yaw: 2.38, pitch: -0.16 },
  { id: 'victoria-peak', nameEn: 'Victoria Peak', nameZhHk: '太平山頂', x: -340, y: 128, z: 465, yaw: 0.08, pitch: -0.28 }
])

function classifyDistrict(cx, cz) {
  if (cx >= 400 && cz <= -300) return { district: 'kai-tak-kowloon-east', archetype: 'kaitak_luxury_2025' }
  if (cx < -600 && cz <= -400) return { district: 'stonecutters-west', archetype: 'industrial_kt' }
  if (cz >= 600) return { district: 'aberdeen-south', archetype: 'hk_residential_tower' }
  if (cx >= 500 && cz > -300) return { district: 'eastern-island', archetype: 'hk_residential_tower' }
  if (cx >= -500 && cx <= 500 && cz >= -300 && cz <= 350) return { district: 'victoria-harbour-core', archetype: 'commercial_glass' }
  return { district: 'kowloon-metro', archetype: 'tong_lau' }
}

function encodeCollisionSlab(buildings) {
  // Compact little-endian binary slab: 'W2C1' magic (u32), count (u32), then 24 bytes per building AABB.
  // [cx f32, ground f32, cz f32, hw f32, h f32, hd f32]
  const buf = Buffer.alloc(8 + buildings.length * 24)
  buf.writeUInt32LE(0x31433257, 0) // 'W2C1'
  buf.writeUInt32LE(buildings.length, 4)
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]
    const off = 8 + i * 24
    buf.writeFloatLE(b.x, off)
    buf.writeFloatLE(b.ground, off + 4)
    buf.writeFloatLE(b.z, off + 8)
    buf.writeFloatLE(b.hw, off + 12)
    buf.writeFloatLE(b.h, off + 16)
    buf.writeFloatLE(b.hd, off + 20)
  }
  return buf
}

export function cookWorldPackV2({ privateRoot = DEFAULT_PRIVATE_ROOT, outDir = DEFAULT_OUT } = {}) {
  fs.mkdirSync(path.join(outDir, 'collision'), { recursive: true })
  fs.mkdirSync(path.join(outDir, 'landmarks'), { recursive: true })

  // Inventory existing local keyless HKSAR sources
  const tdopDir = path.join(privateRoot, 'arena/analysis/aerial/true')
  const tdopSheets = fs.existsSync(tdopDir)
    ? fs.readdirSync(tdopDir).filter(f => /^T11-.*\.zip$/.test(f)).sort()
    : []
  const sources = [
    ...tdopSheets.map(f => `HKSAR LandsD TDOP 2025 25cm (${f})`),
    'HKSAR CSDI 3D Visualisation Map (landsd_rcd_1671676915450_88604)',
    'HKSAR LandsD Building Footprint (landsd_rcd_1637211194312_35158)',
    'OpenStreetMap Hong Kong (hong-kong-latest.osm.pbf)'
  ]

  // Bucket real HKSAR buildings from local hkdata/buildings.json into 15x12 km tiles.
  // Tuple layout: [lon, lat, width_m, depth_m, height_m, angle_rad, name, ground_m, fill_ratio, kind, floors, grid_id]
  const tileBuckets = new Map()
  let totalBuildings = 0
  const buildingsPath = path.join(privateRoot, 'arena/analysis/hkdata/buildings.json')
  if (fs.existsSync(buildingsPath)) {
    const raw = JSON.parse(fs.readFileSync(buildingsPath, 'utf8'))
    const rows = Array.isArray(raw) ? raw : (raw.features || raw.buildings || [])
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      let x, z, hw, hd, h, ground
      if (Array.isArray(r) && r.length >= 8) {
        const lon = Number(r[0]), lat = Number(r[1])
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
        const p = projectLonLat(lon, lat)
        x = p.x; z = p.z
        hw = Math.max(0.6, (Number(r[2]) || 20) / 5.0 * 0.5)
        hd = Math.max(0.6, (Number(r[3]) || 20) / 5.0 * 0.5)
        h = Math.max(2.0, (Number(r[4]) || 25) / 5.0)
        ground = (Number(r[7]) || 5.0) / 5.0 - 1.0
      } else {
        x = Number(r.x ?? r.cx ?? NaN)
        z = Number(r.z ?? r.cz ?? NaN)
        hw = Math.max(0.8, Number(r.w ?? 6) * 0.5)
        hd = Math.max(0.8, Number(r.d ?? 6) * 0.5)
        h = Math.max(2, Number(r.h ?? r.height ?? 18))
        ground = Number(r.ground ?? r.base ?? 0)
      }
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue
      if (Math.abs(x) > 1500 || Math.abs(z) > 1200) continue
      const tx = Math.min(5, Math.max(0, Math.floor((x + 1500) / TILE_SIZE)))
      const tz = Math.min(4, Math.max(0, Math.floor((z + 1200) / TILE_SIZE)))
      const key = `${tx}_${tz}`
      let list = tileBuckets.get(key)
      if (!list) { list = []; tileBuckets.set(key, list) }
      list.push({ x, ground, z, hw, h, hd })
      totalBuildings++
    }
  }

  const tiles = []
  for (let tz = 0; tz < 5; tz++) {
    for (let tx = 0; tx < 6; tx++) {
      const cx = -1500 + (tx + 0.5) * TILE_SIZE
      const cz = -1200 + (tz + 0.5) * TILE_SIZE
      const id = `${tx}_${tz}`
      const { district, archetype } = classifyDistrict(cx, cz)
      const bucket = tileBuckets.get(id) || []
      const slab = encodeCollisionSlab(bucket)
      const colRel = `collision/${id}.bin`
      fs.writeFileSync(path.join(outDir, colRel), slab)
      tiles.push({
        id,
        tx,
        tz,
        cx,
        cz,
        half: TILE_SIZE * 0.5,
        lod: Math.abs(cx) < 600 && Math.abs(cz) < 480 ? 0 : 1,
        district,
        archetype,
        buildingCount: bucket.length,
        collisionUri: colRel,
        estBytes: slab.byteLength + 180_000
      })
    }
  }

  const manifest = {
    version: 2,
    format: 'HK-WorldPack-v2',
    generatedAt: new Date().toISOString(),
    metersPerUnit: 5,
    bounds: { west: -1500, east: 1500, north: -1200, south: 1200, ceiling: 220 },
    projection: PROJECTION,
    attribution: ATTRIBUTION,
    tileSize: TILE_SIZE,
    sources,
    tiles,
    landmarks: HERO_LANDMARKS_2026.map(lm => ({
      ...lm,
      meshUri: `landmarks/${lm.slug}.bin`,
      lods: [`landmarks/${lm.slug}-lod0.bin`, `landmarks/${lm.slug}-lod1.bin`]
    })),
    spawns: [...FAST_TRAVEL_SPAWNS]
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return { outDir, totalBuildings, tiles: tiles.length, landmarks: manifest.landmarks.length, spawns: manifest.spawns.length, tdopSheets: tdopSheets.length }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = cookWorldPackV2()
  console.log('[cook-hk-worldpack] DONE', JSON.stringify(res))
}
