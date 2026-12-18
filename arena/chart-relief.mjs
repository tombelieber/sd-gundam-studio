const X0 = -720, X1 = 720, Z0 = -460, Z1 = 520, STEP = 5;
const COLS = (X1 - X0) / STEP + 1, ROWS = (Z1 - Z0) / STEP + 1;
const SEA = -3, BASE = 7, HALF = 5, RIB_SLOPE = 1.1;
const CASES = [null, [3, 2], [2, 1], [3, 1], [0, 1], null, [0, 2], [0, 3], [0, 3], [0, 2], null, [0, 1], [3, 1], [2, 1], [3, 2], null];
const SADDLE_A = [0, 3, 1, 2], SADDLE_B = [0, 1, 3, 2];
const cache = new WeakMap(), pt = new Float64Array(4);

function edgePt(e, x, z, a, b, c, d, lv, o) {
  if (e === 0) { pt[o] = x + ((lv - a) / (b - a)) * STEP; pt[o + 1] = z; }
  else if (e === 1) { pt[o] = x + STEP; pt[o + 1] = z + ((lv - b) / (c - b)) * STEP; }
  else if (e === 2) { pt[o] = x + ((lv - d) / (c - d)) * STEP; pt[o + 1] = z + STEP; }
  else { pt[o] = x; pt[o + 1] = z + ((lv - a) / (d - a)) * STEP; }
}
function addSeg(layer, usePath, e0, e1, x, z, a, b, c, d, lv) {
  edgePt(e0, x, z, a, b, c, d, lv, 0);
  edgePt(e1, x, z, a, b, c, d, lv, 2);
  if (usePath) { layer.moveTo(pt[0], pt[1]); layer.lineTo(pt[2], pt[3]); }
  else layer.push(pt[0], pt[1], pt[2], pt[3]);
}

function buildContours(heights) {
  const n = COLS * ROWS, g = new Float32Array(n);
  let maxH = SEA;
  for (let r = 0, i = 0; r < ROWS; r++) {
    const z = Z0 + r * STEP;
    for (let c = 0; c < COLS; c++, i++) {
      const v = heights(X0 + c * STEP, z);
      const h = (g[i] = Number.isFinite(v) && v > SEA ? v : SEA);
      if (h > maxH) maxH = h;
    }
  }
  const usePath = typeof Path2D === 'function', mk = () => (usePath ? new Path2D() : []);
  const res = { usePath, empty: maxH < BASE, rib: mk(), minor: mk(), major: mk() };
  if (res.empty) return res;
  const s = new Float32Array(n);
  for (let r = 0; r < ROWS; r++) {
    const r0 = (r > 0 ? r - 1 : 0) * COLS, r1 = r * COLS, r2 = (r + 1 < ROWS ? r + 1 : r) * COLS;
    for (let c = 0; c < COLS; c++) {
      const c0 = c > 0 ? c - 1 : 0, c2 = c + 1 < COLS ? c + 1 : c;
      s[r1 + c] = (g[r0 + c0] + g[r0 + c2] + g[r2 + c0] + g[r2 + c2]
        + 2 * (g[r0 + c] + g[r2 + c] + g[r1 + c0] + g[r1 + c2]) + 4 * g[r1 + c]) * 0.0625;
    }
  }
  for (let r = 0; r < ROWS - 1; r++) {
    const z = Z0 + r * STEP, row = r * COLS;
    for (let c = 0; c < COLS - 1; c++) {
      const i = row + c;
      const a = s[i], b = s[i + 1], c0 = s[i + COLS + 1], d = s[i + COLS];
      const lo = Math.min(a, b, c0, d), hi = Math.max(a, b, c0, d);
      if (hi < BASE || lo === hi) continue;
      const x = X0 + c * STEP;
      const k0 = Math.max(0, Math.ceil((lo - BASE) / HALF)), k1 = Math.floor((hi - BASE) / HALF);
      for (let k = k0; k <= k1; k++) {
        if ((k & 1) && hi - lo < RIB_SLOPE) continue;
        const lv = BASE + k * HALF;
        const m = (a >= lv ? 8 : 0) | (b >= lv ? 4 : 0) | (c0 >= lv ? 2 : 0) | (d >= lv ? 1 : 0);
        const segs = m === 5 || m === 10 ? ((m === 5) === (a + b + c0 + d >= lv * 4) ? SADDLE_A : SADDLE_B) : CASES[m];
        if (!segs) continue;
        const layer = (k & 1) ? res.rib : ((k & 3) === 2 ? res.major : res.minor);
        addSeg(layer, usePath, segs[0], segs[1], x, z, a, b, c0, d, lv);
        if (segs.length === 4) addSeg(layer, usePath, segs[2], segs[3], x, z, a, b, c0, d, lv);
      }
    }
  }
  return res;
}

function draw(ctx, layer, usePath, style, width, alpha) {
  ctx.strokeStyle = style; ctx.lineWidth = width; ctx.globalAlpha = alpha;
  if (usePath) return ctx.stroke(layer);
  if (!layer.length) return;
  ctx.beginPath();
  for (let i = 0; i < layer.length; i += 4) { ctx.moveTo(layer[i], layer[i + 1]); ctx.lineTo(layer[i + 2], layer[i + 3]); }
  ctx.stroke();
}
export function paintHills(context, view, heights) {
  if (!context || !view || typeof heights !== 'function' || !(view.scale > 0)) return;
  let data = cache.get(heights);
  if (!data) cache.set(heights, data = buildContours(heights));
  if (data.empty) return;
  const { ox = 0, oy = 0, scale } = view, baseA = context.globalAlpha ?? 1;
  const ribA = 0.14 * Math.min(1, Math.max(0.25, scale * 1.1)), etch = 0.7 / scale;
  context.save(); context.translate(ox, oy); context.scale(scale, scale);
  context.lineCap = context.lineJoin = 'round';
  context.translate(etch, etch);
  draw(context, data.minor, data.usePath, '#071b22', 1.0 / scale, baseA * 0.13);
  draw(context, data.major, data.usePath, '#071b22', 1.55 / scale, baseA * 0.22);
  context.translate(-etch, -etch);
  draw(context, data.rib, data.usePath, '#b8f0f8', 0.65 / scale, baseA * ribA);
  draw(context, data.minor, data.usePath, '#b8f0f8', 0.9 / scale, baseA * 0.28);
  draw(context, data.major, data.usePath, '#b8f0f8', 1.35 / scale, baseA * 0.48);
  context.restore();
}
