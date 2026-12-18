import { junctionGrade, nearJunction } from './findlay-junction.mjs'
/*! 芬梨徑 Findlay Path. OpenStreetMap way 85201030 © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
 * Ground adapted from the Lands Department, Hong Kong SAR via CSDI. Path width and fittings are visual estimates. */
const findlayPath = [
  [-335.457,441.983],[-335.343,441.208],[-334.041,441.523],[-333.271,441.649],
  [-332.764,441.698],[-331.738,441.695],[-331.44,441.762],[-331.131,441.877],
  [-327.651,443.396],[-327.394,443.472],[-327.142,443.518],[-326.914,443.534],
  [-326.671,443.512],[-326.407,443.454],[-326.147,443.354],[-325.727,443.128],
  [-325.439,442.998],[-325.111,442.876],[-324.695,442.783],[-324.16,442.723],
  [-323.618,442.728],[-323.101,442.785],[-322.643,442.874],[-322.095,443.058],
  [-317.17,445.013],[-316.735,445.228],[-316.336,445.468],[-316.027,445.687],
  [-315.524,446.097],[-315.306,446.234],[-315.075,446.349],[-314.834,446.449],
  [-310.751,447.875],[-309.95,447.29],[-309.15,447.355],[-303.01,448.721]
]

const U = [-0.21, -0.14, -0.07, 0, 0.07, 0.14, 0.21];
function walkRows(path, ground) {
  if (!path || !path.length) return [];
  const rows = [{ s: 0, x: path[0][0], z: path[0][1], rx: 0, rz: 0, y: 0 }];
  let sAcc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [x0, z0] = path[i], [x1, z1] = path[i + 1], dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    if (!len) continue;
    const steps = Math.max(1, Math.ceil(len / 0.235));
    for (let k = 1, t; k <= steps; k++) rows.push({ s: sAcc + len * (t = k / steps), x: k === steps ? x1 : x0 + dx * t, z: k === steps ? z1 : z0 + dz * t, rx: 0, rz: 0, y: 0 });
    sAcc += len;
  }
  const n = rows.length, m = Math.max(1, n - 1), nx = new Float64Array(m), nz = new Float64Array(m);
  nx[0] = 1;
  for (let i = 0; i < n - 1; i++) {
    const dx = rows[i + 1].x - rows[i].x, dz = rows[i + 1].z - rows[i].z, l = Math.hypot(dx, dz) || 1;
    nx[i] = -dz / l; nz[i] = dx / l;
  }
  const req = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = i ? i - 1 : 0, b = i < n - 1 ? i : m - 1;
    const mx = nx[a] + nx[b], mz = nz[a] + nz[b], ml = Math.hypot(mx, mz);
    const sc = ml > 1e-6 ? Math.min(1.32 / ml, 2 / (ml * ml)) : 0;
    const rx = (rows[i].rx = sc ? mx * sc : nx[b]), rz = (rows[i].rz = sc ? mz * sc : nz[b]);
    let hi = -Infinity;
    for (let k = 0; k < 7; k++) hi = Math.max(hi, ground(rows[i].x + U[k] * rx, rows[i].z + U[k] * rz));
    req[i] = y[i] = hi + (rows[i].s > 31.1 && rows[i].s < 33.7 ? .047 : .025);
  }
  const G = 0.29 - 1e-9, Gc = G - 1e-9, R = 0.65;
  const grade = (a) => {
    for (let i = 1; i < n; i++) a[i] = Math.max(a[i], a[i - 1] - G * (rows[i].s - rows[i - 1].s));
    for (let i = n - 2; i >= 0; i--) a[i] = Math.max(a[i], a[i + 1] - G * (rows[i + 1].s - rows[i].s));
  };
  grade(y);
  const sm = new Float64Array(n), y0 = y[0], y1 = y[n - 1], sEnd = rows[n - 1].s;
  for (let i = 0; i < n; i++) {
    const si = rows[i].s, edge = Math.min(si, sEnd - si);
    let num = y[i], den = 1;
    for (let j = i - 1; j >= 0 && si - rows[j].s < R; j--) { const w = 1 - (si - rows[j].s) / R; num += w * y[j]; den += w; }
    for (let j = i + 1; j < n && rows[j].s - si < R; j++) { const w = 1 - (rows[j].s - si) / R; num += w * y[j]; den += w; }
    const avg = y[i] + Math.min(1, edge / R) * (num / den - y[i]);
    sm[i] = i === 0 ? y0 : i === n - 1 ? y1 : Math.max(req[i], Math.min(avg, y0 + Gc * si, y1 + Gc * (sEnd - si)));
  }
  grade(sm);
  for (let i = 0; i < n; i++) rows[i].y = sm[i];
  return rows;
}

// Signed barycentric XZ hit test; returns interpolated y or -Infinity outside.
function triY(px, pz, x0, z0, y0, x1, z1, y1, x2, z2, y2) {
  const v0x = x1 - x0, v0z = z1 - z0, v1x = x2 - x0, v1z = z2 - z0;
  const den = v0x * v1z - v0z * v1x;
  if (den > -1e-12 && den < 1e-12) return -Infinity;
  const v2x = px - x0, v2z = pz - z0, inv = 1 / den;
  const u = (v2x * v1z - v2z * v1x) * inv, v = (v0x * v2z - v0z * v2x) * inv;
  if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) return -Infinity;
  return y0 + u * (y1 - y0) + v * (y2 - y0);
}

function installPathSurvey(rows) {
  const buckets=new Map(), cell=v=>Math.floor(v/2), key=(x,z)=>x*2048+z
  for (let i=0;i<rows.length-1;i++) {
    const a=rows[i],b=rows[i+1]
    const ax=a.x-.21*a.rx, az=a.z-.21*a.rz, bx=a.x+.21*a.rx, bz=a.z+.21*a.rz
    const cx=b.x-.21*b.rx, cz=b.z-.21*b.rz, dx=b.x+.21*b.rx, dz=b.z+.21*b.rz
    const record={ax,az,bx,bz,cx,cz,dx,dz,ay:a.y,by:b.y}
    const x1=cell(Math.max(ax,bx,cx,dx)), z1=cell(Math.max(az,bz,cz,dz))
    for(let x=cell(Math.min(ax,bx,cx,dx));x<=x1;x++)for(let z=cell(Math.min(az,bz,cz,dz));z<=z1;z++){
      const id=key(x,z), bin=buckets.get(id)
      if (bin) bin.push(record)
      else buckets.set(id,[record])
    }
  }
  return {
    treadAt(x,z) {
      const bin=buckets.get(key(cell(x),cell(z)))
      let top=-Infinity
      if(bin)for(let i=0;i<bin.length;i++){
        const r=bin[i]
        const a=triY(x,z,r.ax,r.az,r.ay,r.bx,r.bz,r.ay,r.dx,r.dz,r.by)
        const b=a===-Infinity ? triY(x,z,r.ax,r.az,r.ay,r.dx,r.dz,r.by,r.cx,r.cz,r.by) : a
        top=Math.max(top,b)
      }
      return top
    },
    nearTread(p) {
      for(let i=0;i<rows.length;i++){
        const r=rows[i],dx=p.x-r.x,dz=p.z-r.z
        if(dx*dx+dz*dz<=4 && (!Number.isFinite(p.y)||p.y<r.y+1.7))return true
      }
      return false
    }
  }
}

let survey
function lookup() {
  if (!survey) {
    const rows = walkRows(findlayPath,junctionGrade)
    survey = {rows,...installPathSurvey(rows)}
  }
  return survey
}

export function findlayRows() {
  return lookup().rows
}

export function treadAt(x,z) {
  if (x < -336 || x > -302 || z < 440 || z > 450) return -Infinity
  return lookup().treadAt(x,z)
}

export function nearTread(p) {
  return nearJunction(p) || !!p && p.x >= -338 && p.x <= -300 && p.z >= 438 && p.z <= 452 && lookup().nearTread(p)
}
