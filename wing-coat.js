import {BufferAttribute} from 'three'
import fan from './fans.json' with {type:'json'}

// Keep the packed finish ID independent of display RGB and the glTF material order.
// The existing rig has one rigid, tapered blue shell per Plume pivot.
const finishes = [
  'Cobalt', 'Ultramarine', 'Glacier', 'Reflex'
]
const codes = new Map(finishes.map((key, i) => [key, i + 1]))

// The edge near the tip is swept. Intersect the actual triangle edges at each
// station so the highlight tracks that taper on both left and right shells.
function shellWidth(geometry,family) {
  const {position} = geometry.attributes
  const index = geometry.index
  const count = index?.count ?? position.count
  const ranges = new Map()
  // Read handedness from the hinge. Socket depth can move the bounding
  // box centre across zero without changing the correct painted face.
  const [,slot,side]=family.match(/^Plume([0-3])\.?([LR])$/)
  const mirror=(side==='L'?1:-1)*fan.flank[Number(slot)]>0
  return i => {
    const y = position.getY(i)
    if (!ranges.has(y)) {
      let lo = Infinity, hi = -Infinity
      for (let k = 0; k < count; k++) {
        const next = k % 3 === 2 ? k - 2 : k + 1
        const a = index ? index.getX(k) : k, b = index ? index.getX(next) : next
        const ya = position.getY(a), yb = position.getY(b)
        if (y < Math.min(ya, yb) || y > Math.max(ya, yb)) continue
        const xa = position.getX(a), xb = position.getX(b)
        const x = ya === yb ? xa : xa + (xb - xa) * ((y - ya) / (yb - ya))
        lo = Math.min(lo, x)
        hi = Math.max(hi, x)
      }
      ranges.set(y, [lo, hi])
    }
    const [lo, hi] = ranges.get(y)
    const u = hi > lo ? (position.getX(i) - lo) / (hi - lo) : .5
    return Math.round(255 * (mirror ? 1 - u : u))
  }
}

// A one-component zone has implicit y=0, so only the detachable shells need the three extra bytes.
// mergeGeometries concatenates vertex attributes in primitive order.
export function surfaceData(geometry, primitives, zone, family) {
  const total = geometry.attributes.position.count
  if (zone !== 7) return new BufferAttribute(new Uint8Array(total).fill(zone), 1)
  const width = shellWidth(geometry,family)
  const data = new Uint8Array(total * 4)
  let vertex = 0
  for (const {geometry: g, material: m} of primitives) {
    const code = codes.get(m.name) ?? 0
    const rough = Math.round(255 * m.roughness)
    const end = vertex + g.attributes.position.count
    for (; vertex < end; vertex++) {
      const i = vertex * 4
      data[i] = zone
      data[i + 1] = code
      data[i + 2] = rough
      data[i + 3] = width(vertex)
    }
  }
  return new BufferAttribute(data, 4)
}

// Display-referred palette in the same space as the other enamel paint.
// Separate the broad reflected sky from the narrow glint on the folded edge.
export const wingCoat = `
${finishes.map(name => 'const int coat' + name.replace(' ', '') + ' = ' + codes.get(name) + ';').join('\n')}
vec3 wingFinish(vec3 N, vec3 V, float f, float lit, float rim) {
  int paintID = int(coat.x + .5);
  float rough = coat.y;
  vec3 reflection = reflect(-V, N);
  float incidence = smoothstep(-.42, .88, f);
  float exposure = (.50 + .50 * incidence) * (.65 + .35 * lit);
  float gloss = pow(max(dot(N,normalize(key + V)),0.), mix(116.,12.,rough));
  float softbox = smoothstep(.09,.93, dot(reflection,normalize(vec3(.12,.85,.46))));
  float light = (.34+.66*lit) * (.74*gloss+.26*softbox) * (1.-rough);
  float edge = (.33+.67*lit) * rim + energy * (.11+.55*rim) + flash * .11;
  float rimLight = smoothstep(.35,.94,dot(N,normalize(vec3(.87,.51,-.12))))*(.27+.73*lit);

  // Local cross-section coordinate. The highlight shifts only within the
  // lit plane as the camera moves; shadow stays on the other side of the fold.
  float u = coat.z;
  float centre = .817 + .082 * reflection.y;
  float width = .062 + .34 * rough;
  float offset = (u-centre)/width;
  float roll = exp(-offset*offset);
  float sheen = (.18+.82*lit) * (.54+.46*incidence);
  float lacquer = smoothstep(-.57,.59,f) * (.46+.54*lit);
  float endFade = smoothstep(.28,.68,panelPoint.y) * (1.-smoothstep(2.55,3.57,panelPoint.y));
  vec3 blue;
  if (paintID == coatUltramarine) {
    blue = mix(vec3(.024,.052,.241), vec3(.074,.164,.551), .61*exposure+.39*u);
    blue += vec3(.042,.112,.247)*smoothstep(.192,.53,u)*exposure;
  } else if (paintID == coatGlacier) {
    blue = mix(vec3(.146,.260,.532),vec3(.437,.725,1.),.54*exposure+.46*lacquer);
  } else if (paintID == coatReflex) {
    blue = mix(vec3(.082,.196,.570),vec3(.306,.590,1.),lacquer);
  } else {
    blue = mix(vec3(.060,.150,.566),vec3(.122,.332,.951),.42*exposure+.58*lacquer);
    blue += vec3(.134,.310,.189)*roll*sheen*(.49+.51*endFade);
    blue += vec3(.018,.043,.072)*smoothstep(.60,.93,u)*lit;
  }
  blue += vec3(.151,.198,.110)*light + vec3(.052,.126,.191)*edge + vec3(.11,.287,.33)*rimLight;
  // Roll off bright faces before they saturate. Keep reflections on the
  // same cobalt ramp as the approved painted shells under both lighting rigs.
  blue = vec3(.073,.117,.103) + vec3(.97,.727,.716)*blue + vec3(.035,.042,0.)*blue.b;
  return min(blue,vec3(.59,.79,.953));
}
`
