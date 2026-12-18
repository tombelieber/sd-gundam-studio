// A thin shock at the listening point. The muzzle behind it keeps its own
// weapon timbre and falloff. This pass always shares the attacker's azimuth.
export function airfoil(s) {
  s.wash(.008, .152, .31, 320, 95, .024)
  s.flow(0, 3.2, 1.01, [
    [0, 1750, 0], [.026, 3650, 1], [.082, 2600, .46], [.155, 1600, 0]
  ], .24)
  s.flow(.025, 2.8, .77, [
    [0, 1250, 0], [.004, 1250, 1], [.018, 1250, .35], [.048, 1250, 0]
  ], .08)
  s.grit(.024, .052, 14, .53, .68)
}

// Brief steering corrections vent an already spinning turbine. The sound
// travels with the direction of thrust and leaves the next launch audible.
export function inertial(s) {
  const blowdown = (duration, from, to, rate, attack) =>
    Array.from({ length: 7 }, (_, i) => {
      const t = duration * (i / 6) ** 1.4
      const p = (1 + rate * t) ** -1.4
      return [t, to + (from - to) * p, i === 6 ? 0 : (1 - Math.exp(-t / attack)) * p]
    })
  s.flow(0, 3.1, 1.15, [
    [0, 790, 0], [.014, 670, 1], [.048, 410, .44], [.105, 235, .08], [.145, 175, 0]
  ], .14)
  s.grit(.004, .055, 7, .5, .34)
  s.flow(.022, 2.5, 1.22, blowdown(.41, 540, 150, 9.5, .018), .36)
  s.flow(.014, 1.8, 1.53, blowdown(.43, 295, 118, 7.2, .022), .26)
  s.wash(.01, .42, .78, 640, 135, .024)
  s.grit(.055, .16, 11, .29, .22)
}

export function linkPressure(s) {
  for (const [t, f] of [[0, 125], [.095, 108]]) {
    s.flow(t, 1.7, 1.41, [
      [0, f + 45, 0], [.014, f, 1], [.06, f - 18, .45], [.13, f - 24, 0]
    ], .32)
    s.grit(t, .055, 7, .55, .14)
  }
  s.wash(.02, .56, .88, 225, 118, .04)
  s.flow(.03, 1.35, 1.43, [
    [0, 165, 0], [.08, 235, .9], [.28, 195, .75], [.54, 120, 0]
  ], .48)
}

export function wingPressure(s) {
  s.wash(0, .19, .96, 210, 96, .015)
  s.flow(0, 1.3, 1.2, [
    [0, 145, 0], [.035, 190, 1], [.12, 128, .45], [.21, 92, 0]
  ], .36)
  for (const [t, f, d] of [[.09, 255, .22], [.16, 230, .25], [.24, 205, .27], [.33, 180, .26]]) {
    s.flow(t, 1.85, .96, [
      [0, f, 0], [.03, f - 22, .85], [d * .6, f - 48, .4], [d, f - 72, 0]
    ], .42)
    s.grit(t + .01, .09, 6, .52, .18)
  }
}

export function fanPressure(s) {
  for (const [t, f, g] of [[0, 128, 1.02], [.032, 108, .93], [.068, 94, .86]]) {
    s.flow(t, 1.5, g, [
      [0, f + 38, 0], [.025, f, 1], [.18, f - 10, .72], [.39, 84, 0]
    ], .4)
    s.wash(t, .41, .78, f + 72, 92, .02)
  }
  s.flow(.015, 1.25, .92, [
    [0, 155, 0], [.07, 195, .95], [.26, 138, .82], [.46, 88, 0]
  ], .5)
  s.grit(.01, .18, 12, .66, .12)
  s.flow(.179, 1.63, 2.14, [
    [0, 202, 0], [.112, 182, .58], [.237, 141, 1], [.327, 112, .89], [.55, 84, 0]
  ], .35)
}
