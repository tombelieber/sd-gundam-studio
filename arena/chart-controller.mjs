import { mapView, nextMarker } from './chart-view.mjs'
import { drawChart } from './chart-surface.mjs'
import { stops } from './flight-stops.mjs'
import { skylineIcons } from './chart-icons.mjs'
import { placeLabels } from './chart-labels.mjs'
import { isZhLocale, normalizeLocale } from './locale.mjs'

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_STOP_ID = 'peak-tower';
const METERS_PER_UNIT = 5;
const SEA_LEVEL_OFFSET = 3;
const FULL_CIRCLE = 360;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;
const MAX_DPR = 2;
const MAX_PIXELS = 3_000_000;
const LEADER_MIN_PX = 2;
const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const STYLE = {
  courseColor: '#ffc360',
  courseWidth: 1.65,
  courseDash: [8, 6],
  leaderColor: 'rgba(248, 250, 252, 0.65)',
  leaderWidth: 1.25,
  activeLeaderWidth: 2,
  anchorRadius: 2.5,
  activeAnchorRadius: 3.5,
  pilotFill: '#44ebff',
  pilotStroke: '#082f49',
  pilotStrokeWidth: 1.75,
  pilotArrow: [[0, -11], [8, 9], [0, 4.5], [-8, 9]],
};
const COPY = {
  en: {
    marks: 'Chart waypoints',
    setCourse: 'Set course',
    clearCourse: 'Clear course',
    metrics: (r, a, h) => `${r} m   ·   ALT ${a} m   ·   BRG ${h}°`,
    pin: (n, r, a, h, wp) => `${n}, ${r} m, altitude ${a} m, heading ${h}°${wp ? ', active waypoint' : ''}`,
  },
  'zh-HK': {
    marks: '目的地',
    setCourse: '設定目的地',
    clearCourse: '取消導航',
    metrics: (r, a, h) => `${r} 米  ·  海拔 ${a} 米  ·  方位 ${h}°`,
    pin: (n, r, a, h, wp) => `${n}，直線距離 ${r} 米，海拔 ${a} 米，航向 ${h}°${wp ? '，現時航點' : ''}`,
  },
  'zh-TW': {
    marks: '目的地',
    setCourse: '設定目的地',
    clearCourse: '取消導航',
    metrics: (r, a, h) => `${r} 公尺  ·  海拔 ${a} 公尺  ·  方位 ${h}°`,
    pin: (n, r, a, h, wp) => `${n}，直線距離 ${r} 公尺，海拔 ${a} 公尺，航向 ${h}°${wp ? '，目前航點' : ''}`,
  },
  'zh-CN': {
    marks: '目的地',
    setCourse: '设为目的地',
    clearCourse: '取消导航',
    metrics: (r, a, h) => `${r} 米  ·  海拔 ${a} 米  ·  方位 ${h}°`,
    pin: (n, r, a, h, wp) => `${n}，直线距离 ${r} 米，海拔 ${a} 米，航向 ${h}°${wp ? '，当前航点' : ''}`,
  },
  ja: {
    marks: '目的地一覧',
    setCourse: '目的地に設定',
    clearCourse: 'ナビ解除',
    metrics: (r, a, h) => `${r} m  ·  高度 ${a} m  ·  方位 ${h}°`,
    pin: (n, r, a, h, wp) => `${n}、距離 ${r} m、高度 ${a} m、方位 ${h}°${wp ? '、現在の目的地' : ''}`,
  },
  ko: {
    marks: '목적지 목록',
    setCourse: '목적지 설정',
    clearCourse: '경로 해제',
    metrics: (r, a, h) => `${r} m  ·  고도 ${a} m  ·  방위 ${h}°`,
    pin: (n, r, a, h, wp) => `${n}, 거리 ${r} m, 고도 ${a} m, 방위 ${h}°${wp ? ', 현재 목적지' : ''}`,
  },
  th: {
    marks: 'จุดหมายบนแผนที่',
    setCourse: 'ตั้งเป็นจุดหมาย',
    clearCourse: 'ยกเลิกนำทาง',
    metrics: (r, a, h) => `${r} ม.  ·  สูง ${a} ม.  ·  ทิศ ${h}°`,
    pin: (n, r, a, h, wp) => `${n}, ระยะ ${r} ม., ความสูง ${a} ม., ทิศ ${h}°${wp ? ', จุดหมายปัจจุบัน' : ''}`,
  },
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function createIcon(pathData) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'chart-icon');
  svg.setAttribute('viewBox', '0 0 48 40');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (typeof pathData === 'string' && pathData) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData);
    svg.append(path);
  }
  return svg;
}

function stopMetrics(stop, pilot) {
  const dx = stop.x - (pilot?.x ?? 0);
  const dy = stop.y - (pilot?.y ?? 0);
  const dz = stop.z - (pilot?.z ?? 0);
  const range = Math.round(Math.hypot(dx, dy, dz) * METERS_PER_UNIT);
  const altitude = Math.round((stop.y + SEA_LEVEL_OFFSET) * METERS_PER_UNIT);
  const rawDeg = Math.atan2(dx, -dz) * RAD_TO_DEG;
  const deg = ((Math.round(rawDeg) % FULL_CIRCLE) + FULL_CIRCLE) % FULL_CIRCLE;
  return { range, altitude, heading: String(deg).padStart(3, '0') };
}

function drawOverlay(ctx, view, pilot, selectedStop) {
  let selectedMarker = null;
  for (const m of view.markers) {
    if (selectedStop && m.id === selectedStop.id) selectedMarker = m;
    const px = m.px ?? m.x;
    const py = m.py ?? m.y;
    if (Math.hypot(m.x - px, m.y - py) > LEADER_MIN_PX) {
      const active = selectedStop?.id === m.id;
      ctx.save();
      ctx.strokeStyle = active ? STYLE.courseColor : STYLE.leaderColor;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = active ? STYLE.activeLeaderWidth : STYLE.leaderWidth;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, active ? STYLE.activeAnchorRadius : STYLE.anchorRadius, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }
  }
  const origin = pilot && view.project ? view.project(pilot) : null;
  const target = selectedMarker
    ? { x: selectedMarker.px ?? selectedMarker.x, y: selectedMarker.py ?? selectedMarker.y }
    : (selectedStop && view.project ? view.project(selectedStop) : null);
  if (origin && target) {
    ctx.save();
    ctx.strokeStyle = STYLE.courseColor;
    ctx.lineWidth = STYLE.courseWidth;
    ctx.lineCap = 'round';
    ctx.setLineDash(STYLE.courseDash);
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.restore();
  }
  if (origin) {
    ctx.save();
    ctx.translate(origin.x, origin.y);
    ctx.rotate(pilot.yaw || 0);
    ctx.fillStyle = STYLE.pilotFill;
    ctx.strokeStyle = STYLE.pilotStroke;
    ctx.lineWidth = STYLE.pilotStrokeWidth;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    STYLE.pilotArrow.forEach(([ax, ay], i) => (i ? ctx.lineTo(ax, ay) : ctx.moveTo(ax, ay)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function openChart(root,signal,{pilot,region,photo},lang,resume){
  const waypoint=region.waypoint
  function choose(stop){
    if(signal.aborted)return
    if(stop)region.waypoint=stop
    else delete region.waypoint
    resume()
  }
  const code = normalizeLocale(lang) || 'en';
  const isZh = isZhLocale(code);
  const text = COPY[code] || (isZh ? COPY['zh-HK'] : COPY.en);
  const iconData=skylineIcons;
  const listenOpts = signal ? { signal } : undefined;
  const byId = new Map(stops.map((s) => [s.id, s]));
  const waypointId = typeof waypoint === 'string' ? waypoint : waypoint?.id ?? null;
  const stopName = (stop) => (Array.isArray(stop.name) ? stop.name[isZh ? 1 : 0] : stop.name) || stop.id;
  let selectedId = (waypointId && byId.has(waypointId) && waypointId)
    || (byId.has(DEFAULT_STOP_ID) && DEFAULT_STOP_ID) || stops[0]?.id || null;
  let view = null;
  let lastW = 0;
  let lastH = 0;
  let rafId = 0;

  const field = el('div', 'chart-field')
  const canvas = el('canvas', 'chart-canvas')
  const overlay = el('canvas')
  overlay.setAttribute('aria-hidden','true')
  canvas.setAttribute('aria-hidden', 'true');
  const marks = el('div', 'chart-marks');
  marks.setAttribute('role', 'group');
  marks.setAttribute('aria-label', text.marks);
  const readout = el('div', 'chart-readout');
  const info = el('div', 'chart-info');
  const nameEl = el('strong', 'chart-name');
  const rangeEl = el('span', 'chart-range');
  const portrait = createIcon(iconData[selectedId])
  info.setAttribute('aria-live','polite')
  const confirmBtn = el('button', 'chart-set', text.setCourse)
  confirmBtn.id='setCourse'
  confirmBtn.type = 'button';
  info.append(nameEl, rangeEl);
  readout.append(portrait,info,confirmBtn);
  if (waypointId) {
    const clearBtn = el('button', 'chart-action chart-clear', text.clearCourse);
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => choose(null), listenOpts);
    clearBtn.id='clearCourse'
    readout.append(clearBtn);
  }


  const buttons = new Map();
  for (const stop of stops) {
    const btn = el('button', 'chart-pin');
    btn.type = 'button';
    btn.dataset.id = stop.id;
    if (stop.id === waypointId) btn.dataset.waypoint = 'true';
    const { range, altitude, heading } = stopMetrics(stop, pilot);
    const label = stopName(stop);
    btn.setAttribute('aria-label', text.pin(label, range, altitude, heading, stop.id === waypointId));
    btn.append(createIcon(iconData[stop.id]));
    btn.addEventListener('click', () => select(stop.id, true), listenOpts);
    buttons.set(stop.id, btn);
    marks.append(btn);
  }

  marks.addEventListener('keydown', (e) => {
    if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
    if(e.key==='Enter'){
      e.preventDefault()
      if(!e.repeat)choose(byId.get(selectedId))
      return
    }
    if (!ARROW_KEYS.has(e.key) || !view?.markers?.length || !selectedId) return;
    e.preventDefault();
    const fromId = e.target?.closest?.('.chart-pin')?.dataset.id || selectedId;
    const next = nextMarker(view.markers, fromId, e.key);
    const nextId = typeof next === 'string' ? next : next?.id;
    if (nextId && byId.has(nextId)) select(nextId, true);
  }, listenOpts);

  confirmBtn.addEventListener('click', () => {
    const stop = byId.get(selectedId);
    if (stop)choose(stop);
  }, listenOpts);

  function syncSelection() {
    for (const [id, btn] of buttons) {
      const active = id === selectedId;
      btn.setAttribute('aria-pressed', String(active));
      btn.tabIndex = active ? 0 : -1;
    }
    const stop = byId.get(selectedId);
    confirmBtn.disabled = !stop;
    if (!stop) return;
    const { range, altitude, heading } = stopMetrics(stop, pilot);
    portrait.querySelector('path').setAttribute('d', iconData[selectedId])
    nameEl.textContent = stopName(stop);
    rangeEl.textContent = text.metrics(range, altitude, heading);
  }

  function context(canvas,w,h){
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(MAX_PIXELS / (w*h)))
    canvas.width=Math.round(w*dpr)
    canvas.height=Math.round(h*dpr)
    const g=canvas.getContext('2d')
    g.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
    return g
  }
  function base(w,h){
    const total=canvas.clientHeight
    const g=context(canvas,w,total)
    drawChart(g,w,total,view,photo)
    const {x,y}=view.project(pilot)
    placeLabels(g,view.markers,stops,isZh,w,h,[
      {x:x-22,y:y-22,w:44,h:44}, {x:0,y:0,w:w*.30,h:130},
      {x:w-84,y:0,w:84,h:82}, {x:w-228,y:total-51,w:228,h:51}
    ])
    context(overlay,w,h)
  }
  function paint() {
    if(!view)return
    const g=overlay.getContext('2d')
    g.clearRect(0,0,lastW,lastH)
    drawOverlay(g,view,pilot,byId.get(selectedId))
  }

  function measureAndRender(force = false) {
    const box = field.getBoundingClientRect();
    const w = Math.round(box.width);
    const h = Math.round(box.height);
    if (w <= 0 || h <= 0) return;
    if (force || w !== lastW || h !== lastH) {
      lastW = w;
      lastH = h;
      view = mapView(w, h, stops, pilot);
      base(w,h);
      const placed = new Set();
      for (const m of view.markers) {
        const btn = buttons.get(m.id);
        if (!btn) continue;
        placed.add(m.id);
        btn.hidden = false;
        btn.style.left = `${m.x}px`;
        btn.style.top = `${m.y}px`;
      }
      for (const [id, btn] of buttons) btn.hidden = !placed.has(id);
    }
    paint();
  }

  function select(id, focusPin = false) {
    if (!byId.has(id)) return;
    selectedId = id;
    syncSelection();
    paint();
    if (focusPin) buttons.get(id)?.focus({ preventScroll: true });
  }

  field.append(canvas,overlay,marks)
  root.append(field, readout);
  syncSelection();
  measureAndRender(true);
  if (selectedId) buttons.get(selectedId)?.focus({ preventScroll: true });

  const observer = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
        if (rafId || signal?.aborted) return;
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (!signal?.aborted) measureAndRender(false);
        });
      })
    : null;
  observer?.observe(field);

  signal?.addEventListener('abort', () => {
    observer?.disconnect();
    if (rafId) cancelAnimationFrame(rafId);
    field.remove();
    readout.remove();
  }, { once: true });
}
