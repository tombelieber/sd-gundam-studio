// Shared between the authoritative clock, weapon readouts and rig cues.
// All durations in seconds. Cost draws on the 12-round capacitor. Power is
// manual damage, before damage reduction and any multi-hit distribution.
const weapon = (cost, range, windup, recovery, power, lockPower = power, flight = 0) =>
  Object.freeze({ cost, range, windup, recovery, power, lockPower, flight })

export const arsenal = Object.freeze([
  null,
  weapon(0, 12, .08, 5 / 30, 65),          // dual blades (LMB 65/80/115 combo; RMB dash heavy slash 95)
  weapon(1, 76, 0, .26, 34, 34),           // twin rifles (LMB 34/0.26s; RMB salvo cost 2 / 62 dmg / 0.42s)
  weapon(0, 60, 0, .25, 0, 0, .25),        // role skill (G instant-cast: Overdrive / Barrier / Repair; keep legacy flight for missile FX)
  weapon(0, 90, .4, .47, 120),             // HiMAT Full Burst (Q instant-cast: 3x120 = 360 dmg, 90u, 68 deg)
  weapon(2, 120, 0, .48, 96, 96),          // linked heavy rifle (LMB projectile 96; RMB 0ms hitscan scope)
  weapon(4, 64, .1, .9, 144, 144, .4),     // 8x Super DRAGOON (LMB follow / RMB swarm 8x)
  weapon(2, 54, .1, .5, 65, 65),           // paired rails (65 dmg + 0.35s stagger + 1.5x shield break)
  weapon(4, 42, .3, 26 / 30, 165, 165),    // core cannon (165 dmg, splash + cover destruction, 1.5x shield break)
  weapon(1, 66, 0, 1 / 3, 34, 28),         // right guard counter
  weapon(1, 66, 0, 1 / 3, 34, 28)          // left guard counter
])
