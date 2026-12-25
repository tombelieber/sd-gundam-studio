// Declarative UnitManifest registry (Contract v1.1) for the 4 Wave 0 SEED Arena units.
// Canon-faithful to arena/arsenal.mjs and studio rig manifests.

import { arsenal } from './arsenal.mjs'
import { validateUnitSpec } from './unit-registry.mjs'

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}

const DEFAULT_LOD_POLICY = Object.freeze({
  heroMinLod: 0,
  desktopRivalMinLod: 1,
  mobileRivalMinLod: 2
})

function arsenalSlot(slot, id, behavior, arsenalIndex, damageKind, ammoMode, extra = {}) {
  const entry = arsenal[arsenalIndex]
  return {
    slot,
    id,
    behavior,
    arsenalIndex,
    damageKind,
    ammoMode,
    cost: entry.cost,
    range: entry.range,
    windup: entry.windup,
    recovery: entry.recovery,
    power: entry.power,
    maxAmmo: entry.maxAmmo ?? 0,
    reloadSec: entry.reloadSec ?? 0,
    reloadDelay: entry.reloadDelay ?? 0,
    ...(entry.flight ? { flight: entry.flight } : {}),
    ...extra
  }
}

export const DEFAULT_UNIT_ID = 0

const STRIKE_FREEDOM_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 0,
  slug: 'strike-freedom',
  code: 'ZGMF-X20A',
  shortTag: 'SF',
  entityRole: 'playable',
  synergyTags: ['seed', 'eternal', 'orb', 'dragoon'],
  lodPolicy: DEFAULT_LOD_POLICY,
  name: {
    en: 'Strike Freedom Gundam',
    'zh-HK': '突擊自由高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.92,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Helmet',
    mobilityMod: {
      dashAccel: 1.0,
      wolTopSpeed: 1.0,
      meleeLunge: 1.0
    }
  },
  armorTrait: 'vps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: true,
    subArms: false,
    tail: false,
    pods: 8
  },
  defense: {
    type: 'beam',
    activeE: { clip: 'guard', emitter: 'Halo' },
    passiveG: { toggle: true, emitter: 'Halo' },
    passiveF: { toggle: true, emitter: 'Halo' },
    shieldBreakMult: 1.0,
    hasCounter: true,
    hidePassiveSlot: false
  },
  defaultUltId: 'himat-full-burst',
  forms: [
    {
      id: 'heavy',
      trigger: 'toggle',
      label: { en: 'HEAVY', 'zh-HK': '重砲型態' },
      shortLabel: { en: 'HVY', 'zh-HK': '重砲' },
      banks: [
        arsenalSlot(1, 'twin-rifles', 'beam-bolt', 2, 'beam', 'capacitor', {
          glyphId: 'rifle',
          label: { en: 'Twin Rifles', 'zh-HK': '雙聯步槍' },
          shortLabel: { en: 'RIFLE', 'zh-HK': '步槍' },
          downValue: 18,
          staggerSec: 0,
          shieldBreakMult: 1.0,
          knockback: 2.0,
          splashRadius: 0,
          destructPower: 1.0,
          scope: false,
          altMode: {
            id: 'twin-salvo',
            cost: 2,
            power: 68,
            downValue: 34,
            knockback: 3.5,
            glyphId: 'salvo',
            label: { en: 'Twin Salvo', 'zh-HK': '雙槍齊射' },
            shortLabel: { en: 'SALVO', 'zh-HK': '齊射' }
          }
        }),
        arsenalSlot(2, 'linked-sniper', 'hitscan-sniper', 5, 'beam', 'capacitor', {
          glyphId: 'sniper',
          label: { en: 'Linked Rifle', 'zh-HK': '連結長距離步槍' },
          shortLabel: { en: 'SNIPE', 'zh-HK': '狙擊' },
          downValue: 55,
          staggerSec: 0.25,
          shieldBreakMult: 1.25,
          knockback: 6.0,
          splashRadius: 0,
          destructPower: 1.5,
          scope: true
        }),
        arsenalSlot(3, 'railguns', 'beam-bolt', 7, 'physical', 'capacitor', {
          glyphId: 'rail',
          label: { en: 'Paired Railguns', 'zh-HK': '雙聯磁軌砲' },
          shortLabel: { en: 'RAIL', 'zh-HK': '磁軌' },
          downValue: 40,
          staggerSec: 0.35,
          shieldBreakMult: 1.5,
          knockback: 7.5,
          splashRadius: 1.4,
          destructPower: 1.8,
          scope: false
        })
      ],
      ultId: 'himat-full-burst'
    },
    {
      id: 'wings-of-light',
      trigger: 'toggle',
      label: { en: 'WINGS OF LIGHT', 'zh-HK': '光之翼' },
      shortLabel: { en: 'WOL', 'zh-HK': '光翼' },
      deployClip: 'Aurora',
      retractClip: 'Aurora',
      banks: [
        arsenalSlot(1, 'super-dragoon', 'remote-pod', 6, 'beam', 'capacitor', {
          glyphId: 'dragoon',
          label: { en: 'Super DRAGOON', 'zh-HK': '超級龍騎兵' },
          shortLabel: { en: 'PODS', 'zh-HK': '龍騎' },
          podCount: 8,
          downValue: 22,
          staggerSec: 0,
          shieldBreakMult: 1.0,
          knockback: 2.5,
          splashRadius: 0,
          destructPower: 1.0,
          scope: false,
          altMode: {
            id: 'dragoon-swarm',
            cost: 8,
            recovery: 1.1,
            power: 192,
            downValue: 65,
            staggerSec: 0.3,
            knockback: 6.0,
            podCount: 8,
            glyphId: 'swarm',
            label: { en: 'DRAGOON Swarm', 'zh-HK': '龍騎齊射' },
            shortLabel: { en: 'SWARM', 'zh-HK': '齊射' }
          }
        }),
        arsenalSlot(2, 'super-lacerta', 'melee-combo', 1, 'melee', 'none', {
          glyphId: 'saber',
          label: { en: 'Super Lacerta', 'zh-HK': '雙持光束軍刀' },
          shortLabel: { en: 'BLADE', 'zh-HK': '軍刀' },
          downValue: 30,
          staggerSec: 0.25,
          shieldBreakMult: 1.1,
          knockback: 4.0,
          splashRadius: 0,
          destructPower: 1.2,
          scope: false,
          comboSteps: [
            { power: 65, downValue: 30, range: 12, windup: 0.08, recovery: 0.17, staggerSec: 0.22, knockback: 3.0 },
            { power: 80, downValue: 30, range: 12.5, windup: 0.08, recovery: 0.20, staggerSec: 0.25, knockback: 4.0 },
            { power: 115, downValue: 45, range: 13, windup: 0.10, recovery: 0.32, staggerSec: 0.35, knockback: 11.0 }
          ],
          dashHeavy: { power: 95, downValue: 55, cooldown: 1.1, range: 14, windup: 0.09, recovery: 0.28, staggerSec: 0.35, knockback: 10.0 }
        }),
        arsenalSlot(3, 'callidus', 'close-burst', 8, 'beam', 'capacitor', {
          glyphId: 'chest',
          label: { en: 'Callidus Cannon', 'zh-HK': '複列位相砲' },
          shortLabel: { en: 'CORE', 'zh-HK': '胸砲' },
          downValue: 75,
          staggerSec: 0.45,
          shieldBreakMult: 1.5,
          knockback: 12.0,
          splashRadius: 3.6,
          destructPower: 2.5,
          scope: false
        })
      ],
      ultId: 'himat-full-burst'
    }
  ],
  ults: {
    'himat-full-burst': {
      category: 'group-barrage',
      inPlace: true,
      fastDuration: 3.0,
      fullDuration: 3.0,
      studioClip: 'Corona',
      arsenalIndex: 4,
      power: arsenal[4].power,
      waves: 3,
      range: arsenal[4].range,
      chargeCost: 1650,
      label: { en: 'HiMAT FULL BURST', 'zh-HK': '全彈發射' },
      shortLabel: { en: 'BURST', 'zh-HK': '全彈' }
    }
  }
})

const DESTINY_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 1,
  slug: 'destiny',
  code: 'ZGMF-X42S',
  shortTag: 'DES',
  entityRole: 'playable',
  synergyTags: ['seed', 'zaft', 'ace', 'wings'],
  lodPolicy: DEFAULT_LOD_POLICY,
  name: {
    en: 'Destiny Gundam',
    'zh-HK': '命運高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.92,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Eye1P',
    mobilityMod: {
      dashAccel: 1.12,
      wolTopSpeed: 1.08,
      meleeLunge: 1.10
    }
  },
  armorTrait: 'ps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: true,
    subArms: false,
    tail: false,
    pods: 0
  },
  defense: {
    type: 'hybrid',
    activeE: { clip: 'guard_active', studioClip: 'solidus', emitter: 'Solidus' },
    passiveG: { clip: 'guard_passive', studioClip: 'shieldLong', node: 'Shield' },
    passiveF: { clip: 'guard_passive', studioClip: 'shieldLong', node: 'Shield' },
    shieldBreakMult: 1.15,
    hasCounter: true,
    hidePassiveSlot: false
  },
  defaultUltId: 'arondight-palma-ex',
  forms: [
    {
      id: 'standard',
      trigger: 'toggle',
      label: { en: 'STANDARD', 'zh-HK': '標準武裝' },
      shortLabel: { en: 'STD', 'zh-HK': '標準' },
      banks: [
        {
          slot: 1,
          id: 'rifle',
          behavior: 'beam-bolt',
          altId: 'vulcan',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 1,
          range: 74,
          windup: 0,
          recovery: 0.27,
          power: 38,
          maxAmmo: 10,
          reloadSec: 0.9,
          reloadDelay: 0.45,
          downValue: 20,
          staggerSec: 0,
          shieldBreakMult: 1.0,
          knockback: 2.2,
          splashRadius: 0,
          destructPower: 1.0,
          scope: false,
          glyphId: 'rifle',
          label: { en: 'Beam Rifle', 'zh-HK': '光束步槍' },
          shortLabel: { en: 'RIFLE', 'zh-HK': '步槍' },
          altMode: {
            id: 'vulcan',
            behavior: 'beam-bolt',
            cost: 1,
            range: 46,
            windup: 0,
            recovery: 0.14,
            power: 16,
            downValue: 6,
            knockback: 0.8,
            glyphId: 'vulcan',
            label: { en: 'CIWS Vulcan', 'zh-HK': '頭部火神砲' },
            shortLabel: { en: 'CIWS', 'zh-HK': '火神' }
          }
        },
        {
          slot: 2,
          id: 'cannon',
          behavior: 'hitscan-sniper',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 1,
          range: 124,
          windup: 0.05,
          recovery: 0.56,
          power: 108,
          maxAmmo: 4,
          reloadSec: 2.2,
          reloadDelay: 0.55,
          downValue: 60,
          staggerSec: 0.35,
          shieldBreakMult: 1.45,
          knockback: 8.5,
          splashRadius: 1.5,
          destructPower: 2.0,
          scope: true,
          studioClip: 'cannon',
          glyphId: 'cannon',
          label: { en: 'M2000GX Cannon', 'zh-HK': '長射程光束砲' },
          shortLabel: { en: 'M2000', 'zh-HK': '長砲' }
        },
        {
          slot: 3,
          id: 'flash',
          behavior: 'boomerang',
          damageKind: 'beam',
          ammoMode: 'cooldown',
          cost: 1,
          range: 48,
          windup: 0.10,
          recovery: 0.45,
          power: 52,
          maxAmmo: 2,
          reloadSec: 3.4,
          reloadDelay: 0.3,
          flight: 0.65,
          downValue: 28,
          staggerSec: 0.30,
          shieldBreakMult: 1.15,
          knockback: 4.5,
          splashRadius: 0,
          destructPower: 1.1,
          scope: false,
          studioClip: 'flash',
          glyphId: 'boomerang',
          label: { en: 'Flash Edge 2', 'zh-HK': '光束迴力鏢' },
          shortLabel: { en: 'EDGE', 'zh-HK': '迴鏢' }
        }
      ],
      ultId: 'm2000gx-pierce'
    },
    {
      id: 'wings-of-light',
      trigger: 'toggle',
      label: { en: 'WINGS OF LIGHT', 'zh-HK': '光之翼' },
      shortLabel: { en: 'WOL', 'zh-HK': '光翼' },
      deployClip: 'mode_deploy',
      retractClip: 'mode_retract',
      studioDeployClip: 'light',
      studioRetractClip: 'folded',
      banks: [
        {
          slot: 1,
          id: 'arondight',
          behavior: 'melee-combo',
          damageKind: 'melee',
          ammoMode: 'none',
          cost: 0,
          range: 14,
          windup: 0.10,
          recovery: 0.24,
          power: 78,
          maxAmmo: 0,
          reloadSec: 0,
          reloadDelay: 0,
          downValue: 30,
          staggerSec: 0.30,
          shieldBreakMult: 1.35,
          knockback: 5.5,
          splashRadius: 0,
          destructPower: 1.6,
          scope: false,
          studioClip: 'arondight',
          glyphId: 'greatsword',
          label: { en: 'Arondight', 'zh-HK': '亞隆戴特斬艦刀' },
          shortLabel: { en: 'SWORD', 'zh-HK': '斬艦' },
          comboSteps: [
            { power: 78, downValue: 30, range: 14, windup: 0.10, recovery: 0.20, staggerSec: 0.28, knockback: 4.5 },
            { power: 92, downValue: 30, range: 14.5, windup: 0.10, recovery: 0.24, staggerSec: 0.32, knockback: 6.0 },
            { power: 128, downValue: 45, range: 15, windup: 0.12, recovery: 0.36, staggerSec: 0.40, knockback: 13.0 }
          ],
          dashHeavy: { power: 112, downValue: 60, cooldown: 1.25, range: 16, windup: 0.10, recovery: 0.32, staggerSec: 0.40, knockback: 12.0 }
        },
        {
          slot: 2,
          id: 'palma',
          behavior: 'close-burst',
          damageKind: 'beam',
          ammoMode: 'cooldown',
          cost: 1,
          range: 22,
          windup: 0.16,
          recovery: 0.62,
          power: 145,
          maxAmmo: 2,
          reloadSec: 4.2,
          reloadDelay: 0.4,
          downValue: 70,
          staggerSec: 0.45,
          shieldBreakMult: 1.6,
          knockback: 13.5,
          splashRadius: 2.8,
          destructPower: 2.4,
          scope: false,
          studioClip: 'palma',
          glyphId: 'palm',
          label: { en: 'Palma Fiocina', 'zh-HK': '掌心光束砲' },
          shortLabel: { en: 'PALMA', 'zh-HK': '掌砲' }
        },
        {
          slot: 3,
          id: 'flashSaber',
          behavior: 'melee-combo',
          damageKind: 'melee',
          ammoMode: 'none',
          cost: 0,
          range: 12,
          windup: 0.07,
          recovery: 0.17,
          power: 62,
          maxAmmo: 0,
          reloadSec: 0,
          reloadDelay: 0,
          downValue: 30,
          staggerSec: 0.22,
          shieldBreakMult: 1.15,
          knockback: 3.5,
          splashRadius: 0,
          destructPower: 1.2,
          scope: false,
          studioClip: 'flashSaber',
          glyphId: 'saber',
          label: { en: 'Flash Saber', 'zh-HK': '雙光束短刀' },
          shortLabel: { en: 'SABER', 'zh-HK': '短刀' },
          comboSteps: [
            { power: 62, downValue: 30, range: 12, windup: 0.07, recovery: 0.16, staggerSec: 0.22, knockback: 3.0 },
            { power: 74, downValue: 30, range: 12.5, windup: 0.08, recovery: 0.18, staggerSec: 0.24, knockback: 4.0 },
            { power: 102, downValue: 45, range: 13, windup: 0.09, recovery: 0.28, staggerSec: 0.34, knockback: 10.5 }
          ],
          dashHeavy: { power: 88, downValue: 50, cooldown: 1.0, range: 13.5, windup: 0.08, recovery: 0.25, staggerSec: 0.32, knockback: 9.0 }
        }
      ],
      ultId: 'arondight-palma-ex'
    }
  ],
  ults: {
    'm2000gx-pierce': {
      category: 'map-cannon',
      inPlace: true,
      fastDuration: 3.2,
      fullDuration: 6.1,
      studioClip: 'cannon',
      chargeCost: 1800,
      power: 260,
      waves: 1,
      range: 140,
      corridorRadius: 4.5,
      telegraphSec: 0.7,
      destructPower: 3.0,
      label: { en: 'M2000GX PIERCE', 'zh-HK': '長射程貫通砲' },
      shortLabel: { en: 'PIERCE', 'zh-HK': '貫通' }
    },
    'arondight-palma-ex': {
      category: 'single-combo',
      inPlace: true,
      fastDuration: 3.5,
      fullDuration: 12.0,
      studioClip: 'arondightEX',
      chargeCost: 1800,
      power: 340,
      waves: 4,
      range: 16,
      label: { en: 'ARONDIGHT PALMA EX', 'zh-HK': '斬艦掌砲連擊' },
      shortLabel: { en: 'PALMA EX', 'zh-HK': '斬掌' }
    }
  }
})

const INFINITE_JUSTICE_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 2,
  slug: 'infinite-justice',
  code: 'ZGMF-X19A',
  shortTag: 'IJ',
  entityRole: 'playable',
  synergyTags: ['seed', 'eternal', 'orb', 'melee'],
  lodPolicy: DEFAULT_LOD_POLICY,
  name: {
    en: 'Infinite Justice Gundam',
    'zh-HK': '無限正義高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.90,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Eye1P',
    mobilityMod: {
      dashAccel: 1.08,
      wolTopSpeed: 1.04,
      meleeLunge: 1.15
    }
  },
  armorTrait: 'vps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: true,
    subArms: false,
    tail: false,
    pods: 0
  },
  defense: {
    type: 'hybrid',
    activeE: { clip: 'guard_active', emitter: 'Guard' },
    passiveG: { clip: 'guard_passive', node: 'Shield' },
    passiveF: { clip: 'guard_passive', node: 'Shield' },
    shieldBreakMult: 1.1,
    hasCounter: true,
    hidePassiveSlot: false
  },
  defaultUltId: 'griffon-combo-ex',
  forms: [
    {
      id: 'standard',
      trigger: 'toggle',
      label: { en: 'STANDARD', 'zh-HK': '標準武裝' },
      shortLabel: { en: 'STD', 'zh-HK': '標準' },
      banks: [
        {
          slot: 1,
          id: 'rifle',
          behavior: 'beam-bolt',
          altId: 'vulcan',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 1,
          range: 72,
          windup: 0,
          recovery: 0.27,
          power: 35,
          maxAmmo: 10,
          reloadSec: 0.85,
          reloadDelay: 0.45,
          downValue: 18,
          staggerSec: 0,
          shieldBreakMult: 1.0,
          knockback: 2.0,
          splashRadius: 0,
          destructPower: 1.0,
          scope: false,
          glyphId: 'rifle',
          label: { en: 'Beam Rifle', 'zh-HK': '光束步槍' },
          shortLabel: { en: 'RIFLE', 'zh-HK': '步槍' },
          altMode: {
            id: 'vulcan',
            behavior: 'beam-bolt',
            cost: 1,
            range: 44,
            windup: 0,
            recovery: 0.14,
            power: 15,
            downValue: 6,
            knockback: 0.8,
            glyphId: 'vulcan',
            label: { en: 'CIWS Vulcan', 'zh-HK': '頭部火神砲' },
            shortLabel: { en: 'CIWS', 'zh-HK': '火神' }
          }
        },
        {
          slot: 2,
          id: 'edge',
          behavior: 'boomerang',
          damageKind: 'beam',
          ammoMode: 'cooldown',
          cost: 1,
          range: 46,
          windup: 0.10,
          recovery: 0.42,
          power: 50,
          maxAmmo: 2,
          reloadSec: 3.2,
          reloadDelay: 0.3,
          flight: 0.62,
          downValue: 26,
          staggerSec: 0.28,
          shieldBreakMult: 1.15,
          knockback: 4.0,
          splashRadius: 0,
          destructPower: 1.1,
          scope: false,
          studioClip: 'edge',
          glyphId: 'boomerang',
          label: { en: 'Shining Edge', 'zh-HK': '光束迴旋刃' },
          shortLabel: { en: 'EDGE', 'zh-HK': '迴刃' }
        },
        {
          slot: 3,
          id: 'grapple',
          behavior: 'tethered',
          damageKind: 'physical',
          ammoMode: 'cooldown',
          cost: 1,
          range: 34,
          windup: 0.12,
          recovery: 0.55,
          power: 58,
          maxAmmo: 1,
          reloadSec: 4.5,
          reloadDelay: 0.3,
          flight: 0.45,
          downValue: 35,
          staggerSec: 0.45,
          shieldBreakMult: 1.35,
          knockback: -6.0,
          splashRadius: 0,
          destructPower: 1.3,
          scope: false,
          studioClip: 'grapple',
          glyphId: 'anchor',
          label: { en: 'Grapple Stinger', 'zh-HK': '線控鉤爪' },
          shortLabel: { en: 'HOOK', 'zh-HK': '鉤爪' }
        }
      ],
      ultId: 'fatum-volley-ex'
    },
    {
      id: 'griffon-assault',
      trigger: 'mount-ride',
      label: { en: 'GRIFFON', 'zh-HK': '獅鷲突擊' },
      shortLabel: { en: 'GRF', 'zh-HK': '獅鷲' },
      deployClip: 'mode_deploy',
      retractClip: 'mode_retract',
      studioDeployClip: 'ride',
      studioRetractClip: 'spread',
      banks: [
        {
          slot: 1,
          id: 'lacerta',
          behavior: 'melee-combo',
          altId: 'staff',
          damageKind: 'melee',
          ammoMode: 'none',
          cost: 0,
          range: 13,
          windup: 0.08,
          recovery: 0.18,
          power: 68,
          maxAmmo: 0,
          reloadSec: 0,
          reloadDelay: 0,
          downValue: 30,
          staggerSec: 0.25,
          shieldBreakMult: 1.2,
          knockback: 4.5,
          splashRadius: 0,
          destructPower: 1.3,
          scope: false,
          studioClip: 'lacerta',
          glyphId: 'saber',
          label: { en: 'Super Lacerta', 'zh-HK': '超漆黑光束刀' },
          shortLabel: { en: 'BLADE', 'zh-HK': '雙刀' },
          comboSteps: [
            { power: 68, downValue: 30, range: 13, windup: 0.08, recovery: 0.17, staggerSec: 0.24, knockback: 3.5 },
            { power: 82, downValue: 30, range: 13.5, windup: 0.08, recovery: 0.19, staggerSec: 0.26, knockback: 4.5 },
            { power: 118, downValue: 45, range: 14, windup: 0.10, recovery: 0.30, staggerSec: 0.36, knockback: 11.5 }
          ],
          dashHeavy: { power: 98, downValue: 55, cooldown: 1.05, range: 14.5, windup: 0.08, recovery: 0.26, staggerSec: 0.36, knockback: 10.5 },
          altMode: {
            id: 'staff',
            behavior: 'melee-combo',
            range: 14.5,
            power: 72,
            downValue: 30,
            shieldBreakMult: 1.3,
            glyphId: 'staff',
            label: { en: 'Twin Staff', 'zh-HK': '連結薙刀' },
            shortLabel: { en: 'STAFF', 'zh-HK': '薙刀' }
          }
        },
        {
          slot: 2,
          id: 'griffon',
          behavior: 'melee-combo',
          damageKind: 'melee',
          ammoMode: 'cooldown',
          cost: 1,
          range: 13.5,
          windup: 0.09,
          recovery: 0.26,
          power: 74,
          maxAmmo: 1,
          reloadSec: 3.0,
          reloadDelay: 0.25,
          downValue: 30,
          staggerSec: 0.32,
          shieldBreakMult: 1.4,
          knockback: 6.5,
          splashRadius: 0,
          destructPower: 1.4,
          scope: false,
          studioClip: 'griffon',
          glyphId: 'kick',
          label: { en: 'Griffon Kick', 'zh-HK': '獅鷲光束腳刀' },
          shortLabel: { en: 'KICK', 'zh-HK': '腳刀' },
          comboSteps: [
            { power: 74, downValue: 30, range: 13.5, windup: 0.09, recovery: 0.20, staggerSec: 0.28, knockback: 5.0 },
            { power: 88, downValue: 30, range: 14, windup: 0.09, recovery: 0.22, staggerSec: 0.30, knockback: 6.5 },
            { power: 122, downValue: 45, range: 14.5, windup: 0.11, recovery: 0.32, staggerSec: 0.38, knockback: 12.5 }
          ],
          dashHeavy: { power: 108, downValue: 58, cooldown: 1.15, range: 15, windup: 0.09, recovery: 0.28, staggerSec: 0.38, knockback: 12.0 }
        },
        {
          slot: 3,
          id: 'hyper',
          behavior: 'beam-bolt',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 1,
          range: 84,
          windup: 0.08,
          recovery: 0.50,
          power: 76,
          maxAmmo: 4,
          reloadSec: 2.0,
          reloadDelay: 0.5,
          downValue: 42,
          staggerSec: 0.28,
          shieldBreakMult: 1.35,
          knockback: 6.5,
          splashRadius: 1.6,
          destructPower: 1.8,
          scope: false,
          studioClip: 'hyper',
          glyphId: 'cannon',
          label: { en: 'Hyper Fortis', 'zh-HK': '飛行組件加農' },
          shortLabel: { en: 'FORTIS', 'zh-HK': '機砲' }
        }
      ],
      ultId: 'griffon-combo-ex'
    }
  ],
  ults: {
    'fatum-volley-ex': {
      category: 'group-barrage',
      inPlace: true,
      fastDuration: 3.4,
      fullDuration: 8.38,
      studioClip: 'fatum',
      chargeCost: 1800,
      power: 310,
      waves: 3,
      range: 88,
      label: { en: 'FATUM VOLLEY EX', 'zh-HK': '命運之翼齊射' },
      shortLabel: { en: 'FATUM', 'zh-HK': '齊射' }
    },
    'griffon-combo-ex': {
      category: 'single-combo',
      inPlace: true,
      fastDuration: 3.6,
      fullDuration: 14.2,
      studioClip: 'justiceEX',
      chargeCost: 1800,
      power: 345,
      waves: 4,
      range: 16,
      label: { en: 'GRIFFON COMBO EX', 'zh-HK': '獅鷲亂舞連擊' },
      shortLabel: { en: 'GRF EX', 'zh-HK': '亂舞' }
    }
  }
})

const LEGEND_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 3,
  slug: 'legend',
  code: 'ZGMF-X666S',
  shortTag: 'LEG',
  entityRole: 'playable',
  synergyTags: ['seed', 'zaft', 'ace', 'dragoon'],
  lodPolicy: DEFAULT_LOD_POLICY,
  name: {
    en: 'Legend Gundam',
    'zh-HK': '傳說高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.94,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Eye1P',
    mobilityMod: {
      dashAccel: 1.0,
      wolTopSpeed: 1.0,
      meleeLunge: 0.98
    }
  },
  armorTrait: 'vps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: false,
    subArms: false,
    tail: false,
    pods: 10
  },
  defense: {
    type: 'beam',
    activeE: { clip: 'guard_active', emitter: 'GuardL' },
    passiveG: { clip: 'guard_passive', studioClip: 'aegis', emitter: 'GuardR' },
    passiveF: { clip: 'guard_passive', studioClip: 'aegis', emitter: 'GuardR' },
    shieldBreakMult: 1.05,
    hasCounter: true,
    hidePassiveSlot: false
  },
  defaultUltId: 'dragoon-system-ex',
  forms: [
    {
      id: 'standard',
      trigger: 'toggle',
      label: { en: 'STANDARD', 'zh-HK': '標準武裝' },
      shortLabel: { en: 'STD', 'zh-HK': '標準' },
      banks: [
        {
          slot: 1,
          id: 'rifle',
          behavior: 'beam-bolt',
          altId: 'vulcan',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 1,
          range: 76,
          windup: 0,
          recovery: 0.28,
          power: 36,
          maxAmmo: 12,
          reloadSec: 0.9,
          reloadDelay: 0.45,
          downValue: 18,
          staggerSec: 0,
          shieldBreakMult: 1.0,
          knockback: 2.0,
          splashRadius: 0,
          destructPower: 1.0,
          scope: false,
          glyphId: 'rifle',
          label: { en: 'High-Energy Rifle', 'zh-HK': '高出力步槍' },
          shortLabel: { en: 'RIFLE', 'zh-HK': '步槍' },
          altMode: {
            id: 'vulcan',
            behavior: 'beam-bolt',
            cost: 1,
            range: 46,
            windup: 0,
            recovery: 0.14,
            power: 15,
            downValue: 6,
            knockback: 0.8,
            glyphId: 'vulcan',
            label: { en: 'CIWS Vulcan', 'zh-HK': '頭部火神砲' },
            shortLabel: { en: 'CIWS', 'zh-HK': '火神' }
          }
        },
        {
          slot: 2,
          id: 'mounted',
          behavior: 'beam-bolt',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 2,
          range: 88,
          windup: 0.08,
          recovery: 0.48,
          power: 82,
          maxAmmo: 6,
          reloadSec: 1.8,
          reloadDelay: 0.5,
          downValue: 38,
          staggerSec: 0.25,
          shieldBreakMult: 1.3,
          knockback: 6.0,
          splashRadius: 1.0,
          destructPower: 1.5,
          scope: false,
          studioClip: 'mounted',
          glyphId: 'cannon',
          label: { en: 'Mounted Spikes', 'zh-HK': '肩載龍騎齊射' },
          shortLabel: { en: 'MOUNT', 'zh-HK': '肩砲' }
        },
        {
          slot: 3,
          id: 'staff',
          behavior: 'melee-combo',
          altId: 'sabers',
          damageKind: 'melee',
          ammoMode: 'none',
          cost: 0,
          range: 13.5,
          windup: 0.09,
          recovery: 0.22,
          power: 64,
          maxAmmo: 0,
          reloadSec: 0,
          reloadDelay: 0,
          downValue: 30,
          staggerSec: 0.25,
          shieldBreakMult: 1.15,
          knockback: 4.0,
          splashRadius: 0,
          destructPower: 1.2,
          scope: false,
          studioClip: 'staff',
          glyphId: 'staff',
          label: { en: 'Beam Javelin', 'zh-HK': '光束標槍' },
          shortLabel: { en: 'STAFF', 'zh-HK': '標槍' },
          comboSteps: [
            { power: 64, downValue: 30, range: 13.5, windup: 0.09, recovery: 0.19, staggerSec: 0.22, knockback: 3.5 },
            { power: 78, downValue: 30, range: 14, windup: 0.09, recovery: 0.22, staggerSec: 0.26, knockback: 4.5 },
            { power: 110, downValue: 45, range: 14.5, windup: 0.10, recovery: 0.32, staggerSec: 0.34, knockback: 11.0 }
          ],
          dashHeavy: { power: 94, downValue: 54, cooldown: 1.1, range: 14.5, windup: 0.09, recovery: 0.28, staggerSec: 0.34, knockback: 10.0 },
          altMode: {
            id: 'sabers',
            behavior: 'melee-combo',
            range: 12,
            power: 60,
            downValue: 30,
            glyphId: 'saber',
            label: { en: 'Dual Sabers', 'zh-HK': '雙持軍刀' },
            shortLabel: { en: 'SABER', 'zh-HK': '雙刀' }
          }
        }
      ]
    },
    {
      id: 'all-range',
      trigger: 'toggle',
      label: { en: 'DRAGOON', 'zh-HK': '全方位龍騎' },
      shortLabel: { en: 'DRG', 'zh-HK': '龍騎' },
      deployClip: 'mode_deploy',
      retractClip: 'mode_retract',
      studioDeployClip: 'formation',
      studioRetractClip: 'disc',
      banks: [
        {
          slot: 1,
          id: 'dragoon',
          behavior: 'remote-pod',
          damageKind: 'beam',
          ammoMode: 'capacitor',
          cost: 2,
          range: 70,
          windup: 0.10,
          recovery: 0.80,
          power: 150,
          maxAmmo: 10,
          reloadSec: 1.6,
          reloadDelay: 0.5,
          flight: 0.38,
          downValue: 22,
          staggerSec: 0,
          shieldBreakMult: 1.1,
          knockback: 2.5,
          splashRadius: 0,
          destructPower: 1.1,
          scope: false,
          podCount: 10,
          studioClip: 'dragoon',
          glyphId: 'dragoon',
          label: { en: '10× DRAGOON', 'zh-HK': '十門龍騎兵' },
          shortLabel: { en: 'PODS', 'zh-HK': '龍騎' }
        },
        {
          slot: 2,
          id: 'crossFire',
          behavior: 'remote-pod',
          damageKind: 'beam',
          ammoMode: 'cooldown',
          cost: 4,
          range: 76,
          windup: 0.14,
          recovery: 0.95,
          power: 175,
          maxAmmo: 2,
          reloadSec: 6.5,
          reloadDelay: 0.4,
          flight: 0.42,
          downValue: 48,
          staggerSec: 0.30,
          shieldBreakMult: 1.25,
          knockback: 5.5,
          splashRadius: 0,
          destructPower: 1.4,
          scope: false,
          podCount: 8,
          studioClip: 'crossFire',
          glyphId: 'swarm',
          label: { en: 'Cross Fire', 'zh-HK': '十字交叉火力' },
          shortLabel: { en: 'CROSS', 'zh-HK': '交叉' }
        },
        {
          slot: 3,
          id: 'spikes',
          behavior: 'remote-pod',
          damageKind: 'beam',
          ammoMode: 'cooldown',
          cost: 2,
          range: 64,
          windup: 0.10,
          recovery: 0.65,
          power: 120,
          maxAmmo: 2,
          reloadSec: 4.5,
          reloadDelay: 0.35,
          flight: 0.36,
          downValue: 35,
          staggerSec: 0.25,
          shieldBreakMult: 1.35,
          knockback: 5.0,
          splashRadius: 0,
          destructPower: 1.6,
          scope: false,
          podCount: 2,
          studioClip: 'spikes',
          glyphId: 'spike',
          label: { en: 'Spike Beams', 'zh-HK': '突擊光束砲' },
          shortLabel: { en: 'SPIKE', 'zh-HK': '突刺' }
        }
      ],
      ultId: 'dragoon-system-ex'
    }
  ],
  ults: {
    'dragoon-system-ex': {
      category: 'group-barrage',
      inPlace: true,
      fastDuration: 3.5,
      fullDuration: 15.2,
      studioClip: 'legendEx',
      chargeCost: 1650,
      power: 330,
      waves: 4,
      range: 92,
      label: { en: 'DRAGOON SYSTEM EX', 'zh-HK': '全方位龍騎齊射' },
      shortLabel: { en: 'DRG EX', 'zh-HK': '龍騎EX' }
    }
  }
})

export const UNIT_SPECS = Object.freeze([
  STRIKE_FREEDOM_SPEC,
  DESTINY_SPEC,
  INFINITE_JUSTICE_SPEC,
  LEGEND_SPEC
])

const BUILTIN_IDS = new Set(UNIT_SPECS.map(s => s.unitId))
const specsById = new Map()
const specsBySlug = new Map()
const specsByCode = new Map()

function indexSpec(spec) {
  specsById.set(spec.unitId, spec)
  specsBySlug.set(spec.slug, spec)
  specsByCode.set(spec.code.toUpperCase(), spec)
}

for (const spec of UNIT_SPECS) {
  indexSpec(spec)
}

export function getUnitSpec(idOrSlug) {
  if (typeof idOrSlug === 'number') {
    return Number.isInteger(idOrSlug) ? (specsById.get(idOrSlug) ?? null) : null
  }
  if (typeof idOrSlug === 'string') {
    const trimmed = idOrSlug.trim()
    if (!trimmed) return null
    if (/^\d+$/.test(trimmed)) {
      return specsById.get(Number(trimmed)) ?? null
    }
    const lower = trimmed.toLowerCase()
    if (specsBySlug.has(lower)) return specsBySlug.get(lower)
    return specsByCode.get(trimmed.toUpperCase()) ?? null
  }
  return null
}

export function listUnitSpecs() {
  return Array.from(specsById.values())
}

export function registerUnitSpec(spec, opts = {}) {
  const result = validateUnitSpec(spec)
  if (!result.ok) {
    throw new Error(`Invalid UnitManifest: ${result.errors.join('; ')}`)
  }
  if ((specsById.has(spec.unitId) || specsBySlug.has(spec.slug)) && !opts.override) {
    throw new Error(`UnitManifest unitId=${spec.unitId} or slug="${spec.slug}" is already registered`)
  }
  const frozen = deepFreeze(structuredClone(spec))
  indexSpec(frozen)
  return frozen
}

export function unregisterUnitSpec(idOrSlug) {
  const spec = getUnitSpec(idOrSlug)
  if (!spec) return false
  if (BUILTIN_IDS.has(spec.unitId)) {
    throw new Error(`Cannot unregister built-in unit "${spec.slug}"`)
  }
  specsById.delete(spec.unitId)
  specsBySlug.delete(spec.slug)
  specsByCode.delete(spec.code.toUpperCase())
  return true
}
