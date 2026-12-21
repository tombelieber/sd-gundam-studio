// Shared between the authoritative clock, weapon readouts and rig cues.
// All durations in seconds. Cost draws on the 12-round capacitor. Power is
// manual damage, before damage reduction and any multi-hit distribution.
const weapon = (cost, range, windup, recovery, power, lockPower = power, flight = 0) =>
  Object.freeze({ cost, range, windup, recovery, power, lockPower, flight })

export const arsenal = Object.freeze([
  null,
  weapon(0, 8, .08, 5 / 30, 60),          // blades, first cut (combo 60/75/105)
  weapon(1, 76, 0, .28, 34, 34),          // alternating rifles
  weapon(0, 60, 0, .32, 112, 112, .25),   // role skill, striker salvo
  weapon(0, 63, .23, .47, 180),            // full burst
  weapon(3, 120, .2, 2 / 3, 132, 106),    // linked rifle (scoped stays 0ms hitscan)
  weapon(4, 64, .1, .9, 144, 144, .4),    // eight remote DRAGOON beams (follow / swarm 8x)
  weapon(2, 54, .1, .5, 65, 65),          // paired rails (stagger + 1.5x shield break)
  weapon(4, 42, .3, 26 / 30, 150, 125),  // chest cannon
  weapon(1, 66, 0, 1 / 3, 34, 28),       // right hand
  weapon(1, 66, 0, 1 / 3, 34, 28)        // left hand
])
