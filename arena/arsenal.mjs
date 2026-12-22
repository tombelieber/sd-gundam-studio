// Shared between the authoritative clock, weapon readouts and rig cues.
// All durations in seconds. Each ranged weapon owns an independent magazine
// (`maxAmmo`, `reloadSec`, `reloadDelay`) and cooldown slot (`weaponCd[id]`).
// Power is manual damage, before damage reduction and any multi-hit distribution.
const weapon = (
  cost,
  range,
  windup,
  recovery,
  power,
  lockPower = power,
  flight = 0,
  extra = null
) => Object.freeze({
  cost,
  range,
  windup,
  recovery,
  power,
  lockPower,
  flight,
  maxAmmo: 0,
  reloadSec: 0,
  reloadDelay: 0,
  ...(extra || null)
})

export const AMMO_SLOTS = Object.freeze([2, 5, 6, 7, 8])

export function ammoSlotOf(id) {
  return id === 9 || id === 10 ? 2 : id
}

export const arsenal = Object.freeze([
  null,
  weapon(0, 12, .08, 5 / 30, 65, 65, 0, { maxAmmo: 0, reloadSec: 0, reloadDelay: 0, heavySlashCd: 1.1 }), // dual blades (LMB 65/80/115 combo; Dash+LMB heavy slash 95, 1.1s CD)
  weapon(1, 76, 0, .26, 34, 34, 0, { maxAmmo: 12, reloadSec: 0.75, reloadDelay: 0.45 }),                   // twin rifles (12 rounds, LMB 1 / Twin Salvo 2)
  weapon(0, 60, 0, .25, 0, 0, .25, { maxAmmo: 0, reloadSec: 0, reloadDelay: 0 }),                          // role skill (F instant-cast: Overdrive / Barrier / Repair)
  weapon(0, 90, .4, .47, 120, 120, 0, { maxAmmo: 0, reloadSec: 0, reloadDelay: 0 }),                       // HiMAT Full Burst (Q instant-cast: 3x120 = 360 dmg, 90u, 68 deg)
  weapon(1, 120, 0, .48, 96, 96, 0, { maxAmmo: 6, reloadSec: 1.9, reloadDelay: 0.5 }),                     // linked heavy rifle (6 rounds, LMB projectile 96; RMB 0ms hitscan scope)
  weapon(2, 64, .1, .9, 144, 144, .4, { maxAmmo: 8, reloadSec: 1.5, reloadDelay: 0.5 }),                   // 8x Super DRAGOON (8 rounds: Follow cost 2 / Swarm consumes all + 10s CD)
  weapon(1, 54, .1, .5, 65, 65, 0, { maxAmmo: 6, reloadSec: 1.6, reloadDelay: 0.5 }),                      // paired rails (6 rounds, 65 dmg + 0.35s stagger + 1.5x shield break)
  weapon(1, 42, .3, 26 / 30, 165, 165, 0, { maxAmmo: 3, reloadSec: 3.0, reloadDelay: 0.6 }),               // core cannon (3 rounds, 165 dmg, splash + cover destruction, 1.5x shield break)
  weapon(1, 66, 0, 1 / 3, 34, 28, 0, { maxAmmo: 12, reloadSec: 0.75, reloadDelay: 0.45, ammoSlot: 2 }),    // right guard counter (shares w2 magazine)
  weapon(1, 66, 0, 1 / 3, 34, 28, 0, { maxAmmo: 12, reloadSec: 0.75, reloadDelay: 0.45, ammoSlot: 2 })     // left guard counter (shares w2 magazine)
])

export function maxAmmoFor(id) {
  return arsenal[ammoSlotOf(id)]?.maxAmmo ?? 0
}
