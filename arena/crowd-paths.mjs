/*! Walking routes follow the harbourfront and paving derived from
 * © OpenStreetMap contributors | ODbL 1.0 https://www.openstreetmap.org/copyright
 */
const tau = Math.PI * 2
function district(name, y, radius, pace, segments) {
  return segments.map(([x,z,a,b,count]) => {
    const length = Math.hypot(a - x, b - z)
    const dx = (a - x) / length, dz = (b - z) / length
    const perimeter = 2 * length + tau * radius
    const wave = tau * Math.max(1,Math.round(perimeter * .42 / tau)) / perimeter
    const drift = radius>.4 ? .37 : radius>.16 ? .062 : radius<.1 ? .005 : .015
    return { name, x, z, dx, dz, y, count, length, radius, pace, perimeter, wave, drift }
  })
}

// Heights match the finished walking surfaces, including the sheltered
// footbridges and different paver courses on either side of the harbour.
export const routes = [
  ...district('Avenue', -.976, .167, .226, [
    [64.715,-43.28,87.385,-45.1,33], [94.416,-47.604,118.206,-49.536,36],
    [130.44,-51.837,137.04,-59.687,12], [169.921,-60.854,181.421,-61.874,14]
  ]),
  // Through traffic keeps to the landward half of the arcade.
  // Ferry gangways and their turquoise handrails occupy the other half.
  ...district('Pier', -.957, .098, .263, [
    [-208.605,67.333,-190.631,71.961,29], [-181.289,74.139,-176.786,75.298,10],
    [-171.603,77.104,-166.65,78.62,13], [-164.04,79.01,-160.359,80.136,10],
    [-156.287,81.822,-127.987,90.852,37], [-105.44,98.52,-96.4,102.15,22]
  ]),
  ...district('Pier', -.957, .071, .263, [
    [-126.356,91.43,-106.706,98.39,29]
  ]),
  ...district('Footbridge', .427, .2, .258, [
    [-110.665,103.896,-114.051,111.584,12], [-178.824,85.598,-178.322,92.65,16]
  ]),
  ...district('Market', -.985, .59, .21, [
    [-94.51,152.34,-65.72,162.4,42]
  ]),
  ...district('Fair', -.985, 1.87, .167, [
    [-94.26,152.42,-65.54,162.49,34]
  ]),
  ...district('Events', -.98, .126, .225, [
    [-78.398,142.733,-70.788,147.363,15], [-64.295,150.931,-60.455,156.771,11],
    [-93.03,138.33,-83.477,134.933,16]
  ]),
  ...district('Tamar', -.965, .13, .239, [
    [-34.5,168.91,-36.09,179.11,11], [-27.71,186.31,-22.72,173.44,12],
    [-16.47,174.19,-16.92,186.27,14], [-.65,177.92,-6.5,192.55,16],
    [-19.62,183.37,-17.45,184.95,5], [6.95,179.25,15.87,180.15,10]
  ]),
  ...district('Nathan', -.965, .133, .269, [
    [115.65,-123.71,113.61,-156.81,50],
    [118.97,-145.98,119.81,-133.63,25],
    [119.96,-130.3,120.72,-120.77,18],
    [116.24,-113.64,116.24,-109.91,6]
  ]),
  ...district('Nathan', -.965, .077, .248, [
    [121.38,-111.61,121.62,-108.12,6]
  ])
]

function random(seed) {
  const x = Math.sin(seed * 7.773 + 195.386) * 18679.621
  return x - Math.floor(x)
}

function person(seed, traits) {
  const a = random(seed + 5), b = random(seed + 11)
  return { ...traits, seed, scale: .93 + random(seed + 2) * .14,
    breadth: .86 + .26 * b, stride: 1.155 + random(seed + 4) * .224,
    style: Math.floor(random(seed*3.41+35)*5),
    accessory: a < .23 ? 'pack' : a < .48 ? 'tote' : null,
    hair: random(seed + 63) > .60, cap: b < .13, jacket: random(seed + 3) > .67,
    rain: .07 + .91 * random(seed + 8), focus: random(seed + 9) }
}

export function population() {
  let id = 1
  return routes.map(route => {
    const people = []
    const { length, name, radius, count, perimeter } = route
    // Unequal gaps create clusters arriving separately. A minimum spacing
    // preserves the approach to the ends when two umbrellas are side by side.
    const gaps = Array.from({length:count},(_,i)=>random(id+i+19)**2)
    const extra = (perimeter - .51 * count) / gaps.reduce((s,x)=>s+x,0)
    let along = random(id+11) * perimeter
    for (const gap of gaps) {
      const start = along % perimeter
      along += .51 + extra * gap
      const paired = radius >= .16 && random(id + 21) < .27
      const step = id * 1.77
      const traits = {start, step, pair: paired ? -1 : 0}
      people.push(person(id++, traits))
      if (paired) {
        // Share trajectory and speed. A slight stagger lets companions
        // chat side by side and share one canopy without marching in step.
        const friend = person(id++, {start: start - .036, step, pair: 1})
        friend.rain = 2
        people.push(friend)
      }
    }
    if (name === 'Avenue' || name === 'Market') {
      const n = Math.floor(length / 2.2)
      for (let j = 0; j < n; j++) {
        const u = (j + .5 + .78 * (random(id) - .5)) * length / n
        const side = name === 'Market' ? (j % 2 ? 3.65 : -3.65)
          : .38 + random(id+7) * .009
        const rest = person(id++, {u, side, pair: 0, still: true})
        rest.photo = name === 'Avenue' && rest.focus < .59
        people.push(rest)
        if (name==='Avenue' && random(id+12)<.42 && u<length-.5) {
          people.push(person(id++,{u:u+.257,side:side+.004,pair:0,still:true}))
        }
      }
    }
    return {route, people}
  })
}

// A continuous two-way footpath with curved ends. Animation is driven by
// integrated distance rather than an independent timer to keep feet planted.
export function travel(route, person, t, out) {
  const {x,z,y,dx,dz,length,perimeter,radius,pace} = route
  const {pair,start,step,seed,still} = person
  let u, side, a, b, speed, distance
  if (still) {
    u = person.u
    side = person.side
    const turn = .31 * Math.sin(seed + .37 * t)
    a = Math.sin(turn)
    b = Math.cos(turn) * Math.sign(side)
    speed = distance = 0
  } else {
    const angle = t * .79 + step
    // The same low-frequency pulse must meet itself at the loop seam.
    // Otherwise two neighbours could occupy the same turning point.
    const flow = (start + (pair===1 ? .036 : 0)) * route.wave + t*.272
    distance = start + pace * t + .062 * Math.sin(angle) + .186*Math.sin(flow)
    speed = pace + .04898 * Math.cos(angle) + .050592*Math.cos(flow)
    const s = ((distance % perimeter) + perimeter) % perimeter
    const rev = s > perimeter / 2 ? -1 : 1
    const h = s - (rev < 0 ? perimeter / 2 : 0)
    const theta = Math.max(0,h - length) / radius
    const width = pair && radius<.4 ? .013 : route.drift
    const lane = radius + pair * .077 + width * Math.sin(step + t * .53)
    u = Math.min(length,h) + lane * Math.sin(theta)
    if (rev < 0) u = length - u
    side = -rev * lane * Math.cos(theta)
    a = rev * Math.cos(theta)
    b = rev * Math.sin(theta)
  }
  out.x = x + dx * u - dz * side
  out.z = z + dz * u + dx * side
  out.y = y
  out.fx = dx * a - dz * b
  out.fz = dz * a + dx * b
  out.speed = speed
  out.phase = distance * 5 / (person.stride * person.scale) + seed * .17
  return out
}
