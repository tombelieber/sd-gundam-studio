const HALF = 22, GAP = 7, EDGE = 8;
const CIVIC = /\b(pier|central|civic|hall|plaza|square|station|terminal|ferry|harbou?r|promenade|park|tower|market|museum|hospital|airport|island)\b|碼頭|廣場|大會堂|中心|車站|站|渡輪|公園|海濱|市政|政府|博物館|醫院|機場/i;
const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const pad = (b, p) => ({ x: b.x - p, y: b.y - p, w: b.w + p * 2, h: b.h + p * 2 });
const inBounds = (b, w, h) => b.x >= EDGE && b.y >= EDGE && b.x + b.w <= w - EDGE && b.y + b.h <= h - EDGE;

export function placeLabels(ctx, markers, stops, zh, w, h, reserved = []) {
  if (!ctx || !markers?.length || !stops?.length || w <= 0 || h <= 0) return;
  if (w < 560 || h < 280) return;
  const narrow = w < 715;
  const byId = new Map(stops.map((s, i) => [s.id, { s, i }]));
  const boxes = (reserved || []).filter((r) => r?.w > 0 && r?.h > 0).map((r) => pad(r, 4));
  const items = [];

  for (const m of markers) {
    const cx = m.x;
    const cy = m.y;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
    boxes.push({ x: cx - HALF - 2, y: cy - HALF - 2, w: HALF * 2 + 4, h: HALF * 2 + 4 });
    if (cx < -HALF || cy < -HALF || cx > w + HALF || cy > h + HALF) continue;
    const entry = byId.get(m.id);
    const raw = (entry?.s?.name?.[zh ? 1 : 0] ?? entry?.s?.name?.[0] ?? '').trim();
    if (!raw) continue;
    const civic = Boolean(entry.s.civic || entry.s.major || CIVIC.test(`${entry.s.name?.[0] ?? ''} ${raw}`));
    const priority = Number.isFinite(entry.s.priority) ? entry.s.priority : Number(civic);
    items.push({ cx, cy, civic, priority, order: entry.i, selected: Boolean(m.selected || entry.s.selected), text: zh ? raw : raw.toUpperCase() });
  }

  items.sort((a, b) => b.priority - a.priority || a.order - b.order);
  const civicOnly = narrow && items.length > 4 && items.some((it) => it.civic);
  const limit = narrow ? (w < 400 ? 3 : 5) : Math.min(10, Math.max(4, Math.floor((w * h) / 70000)));
  const th = zh ? 14 : 15, gap = narrow ? 10 : 6;

  ctx.save();
  Object.assign(ctx, {
    font: zh ? '500 12px "PingFang HK", "PingFang TC", sans-serif' : '700 14px "Drive", "Arial Narrow", sans-serif',
    textAlign: 'left', textBaseline: 'middle', lineWidth: 2, lineJoin: 'round', miterLimit: 2, strokeStyle: 'rgba(7, 22, 26, 0.88)',
  });
  if ('letterSpacing' in ctx) ctx.letterSpacing = zh ? '0.03em' : '0.05em';

  let count = 0;
  for (const it of items) {
    if (count >= limit) break;
    if (civicOnly && !it.civic) continue;
    const tw = Math.ceil(ctx.measureText(it.text).width);
    const placed = [
      [it.cx - tw / 2, it.cy + HALF + GAP], [it.cx - tw / 2, it.cy - HALF - GAP - th],
      [it.cx + HALF + GAP, it.cy - th / 2], [it.cx - HALF - GAP - tw, it.cy - th / 2],
    ]
      .map(([x, y]) => ({ x: Math.round(x), y: Math.round(y), w: tw, h: th }))
      .find((b) => inBounds(b, w, h) && !boxes.some((o) => hit(pad(b, 2), o)));
    if (!placed) continue;
    ctx.fillStyle = it.selected ? 'rgba(248, 252, 252, 0.94)' : it.civic ? 'rgba(232, 240, 240, 0.84)' : 'rgba(196, 210, 212, 0.72)';
    ctx.strokeText(it.text, placed.x, placed.y + th / 2);
    ctx.fillText(it.text, placed.x, placed.y + th / 2);
    boxes.push(pad(placed, gap));
    count++;
  }
  ctx.restore();
}
