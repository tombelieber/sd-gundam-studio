const EDGE = 23, SEP = 44.2, PILOT_SEP = 30;
const DIRS = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1],
};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wx = p => (Array.isArray(p) ? p[0] : p.x);
const wz = p => (Array.isArray(p) ? p[1] : p.z);

export function mapView(w, h, points = [], pilot = null) {
  const pts = points || [];
  let x0 = -710, x1 = 710, z0 = -440, z1 = 510;
  for (const p of [...pts, pilot]) {
    if (!p) continue;
    const x = wx(p), z = wz(p);
    if (x < x0) x0 = x; else if (x > x1) x1 = x;
    if (z < z0) z0 = z; else if (z > z1) z1 = z;
  }
  const pad = Math.min(8, Math.min(w, h) * 0.05);
  const aw = Math.max(1, w - 2 * pad), ah = Math.max(1, h - 2 * pad);
  const scale = Math.min(aw / (x1 - x0), ah / (z1 - z0));
  const ox = w / 2 - ((x0 + x1) / 2) * scale;
  const oy = h / 2 - ((z0 + z1) / 2) * scale;
  const project = p => ({ x: ox + wx(p) * scale, y: oy + wz(p) * scale });
  const unproject = (x, y) => ({ x: (x - ox) / scale, z: (y - oy) / scale });
  const loX = Math.min(EDGE, w / 2), hiX = Math.max(w - EDGE, w / 2);
  const loY = Math.min(EDGE, h / 2), hiY = Math.max(h - EDGE, h / 2);
  const pil = pilot ? project(pilot) : null;
  const markers = pts.map((p, i) => {
    const { x: px, y: py } = project(p);
    const id = !Array.isArray(p) && p.id != null ? String(p.id) : String(i);
    return { id, px, py, x: clamp(px, loX, hiX), y: clamp(py, loY, hiY) };
  });
  const clearPilot = m => {
    let dx = m.x - pil.x, dy = m.y - pil.y, d = Math.hypot(dx, dy);
    if (d >= PILOT_SEP) return 0;
    if (d < 1e-4) { dx = w / 2 - pil.x; dy = h / 2 - pil.y; d = Math.hypot(dx, dy); }
    if (d < 1e-4) { dx = 0; dy = -1; d = 1; }
    let nx = clamp(pil.x + (dx / d) * PILOT_SEP, loX, hiX);
    let ny = clamp(pil.y + (dy / d) * PILOT_SEP, loY, hiY);
    if (Math.hypot(nx - pil.x, ny - pil.y) < PILOT_SEP - 0.1) {
      let best = Infinity;
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        const cx = clamp(pil.x + Math.cos(a) * PILOT_SEP, loX, hiX);
        const cy = clamp(pil.y + Math.sin(a) * PILOT_SEP, loY, hiY);
        if (Math.hypot(cx - pil.x, cy - pil.y) < PILOT_SEP - 0.1) continue;
        const dist = Math.hypot(cx - m.x, cy - m.y);
        if (dist < best) { best = dist; nx = cx; ny = cy; }
      }
    }
    const mv = Math.hypot(nx - m.x, ny - m.y);
    m.x = nx; m.y = ny;
    return mv;
  };
  for (let it = 0; it < 64; it++) {
    const pull = it < 24 ? 0.12 * (1 - it / 24) : 0;
    let maxMove = 0;
    if (pull > 0) for (const m of markers) {
      m.x = clamp(m.x + (m.px - m.x) * pull, loX, hiX);
      m.y = clamp(m.y + (m.py - m.y) * pull, loY, hiY);
    }
    for (let i = 0; i < markers.length; i++) {
      for (let j = i + 1; j < markers.length; j++) {
        const a = markers[i], b = markers[j];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= SEP) continue;
        if (d < 1e-4) { dx = b.px - a.px; dy = b.py - a.py; d = Math.hypot(dx, dy); }
        if (d < 1e-4) { dx = Math.cos(i * 7 + j); dy = Math.sin(i * 7 + j); d = 1; }
        const push = (SEP - d) * 0.5, ux = (dx / d) * push, uy = (dy / d) * push;
        const ax = clamp(a.x - ux, loX, hiX), ay = clamp(a.y - uy, loY, hiY);
        const bx = clamp(b.x + ux, loX, hiX), by = clamp(b.y + uy, loY, hiY);
        const lx = ax - (a.x - ux), ly = ay - (a.y - uy);
        a.x = clamp(ax - (b.x + ux - bx), loX, hiX);
        a.y = clamp(ay - (b.y + uy - by), loY, hiY);
        b.x = clamp(bx + lx, loX, hiX); b.y = clamp(by + ly, loY, hiY);
        if (push > maxMove) maxMove = push;
      }
    }
    if (pil) for (const m of markers) maxMove = Math.max(maxMove, clearPilot(m));
    if (pull === 0 && maxMove < 1e-3) break;
  }
  return { scale, ox, oy, project, unproject, markers };
}

export function nextMarker(markers, id, arrow) {
  if (!markers?.length) return "";
  const cur = id == null ? null : markers.find(m => String(m.id) === String(id));
  if (!cur) return String(markers[0].id);
  const dir = DIRS[arrow] || DIRS[String(arrow || "").toLowerCase()];
  if (!dir) return String(cur.id);
  let best = null, bestS = Infinity, fb = null, fbS = Infinity;
  for (const m of markers) {
    if (m === cur) continue;
    const dx = m.x - cur.x, dy = m.y - cur.y, fwd = dx * dir[0] + dy * dir[1];
    if (fwd <= 1e-4) continue;
    const perp = Math.abs(dx * dir[1] - dy * dir[0]), s = fwd + perp * 2;
    if (perp <= fwd * 1.5 && s < bestS) { bestS = s; best = m; }
    if (s < fbS) { fbS = s; fb = m; }
  }
  return String((best || fb || cur).id);
}
