import { coast } from './shore-data.mjs'
import { roadLines } from './roads-data.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { freeLimits, southLimit } from './flight-limits.mjs'
import { paintHills } from './chart-relief.mjs'

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const SCALE_STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10000];

function buildRingsPath(rings, s10, ox, oy, close) {
  const path = new Path2D();
  if (!Array.isArray(rings)) return path;
  for (let r = 0; r < rings.length; r++) {
    const pts = rings[r];
    if (!pts || pts.length < 4) continue;
    path.moveTo(pts[0] * s10 + ox, pts[1] * s10 + oy);
    for (let i = 2; i < pts.length - 1; i += 2) path.lineTo(pts[i] * s10 + ox, pts[i + 1] * s10 + oy);
    if (close) path.closePath();
  }
  return path;
}

function traceFlightLimit(path, sx, sy) {
  const {x,z}=freeLimits
  path.moveTo(sx(-x),sy(-z))
  path.lineTo(sx( x),sy(-z))
  for(let v=x;v>=-x;v-=5)path.lineTo(sx(v),sy(southLimit(v,freeLimits)))
  path.closePath()
}

function drawRoads(scale,ox,oy){
  const path = new Path2D()
  for (const road of roadLines) {
    if (road.lanes < 2 && !road.elevated) continue
    for(let i=0; i<road.points.length; i++){
      const [x,z] = road.points[i]
      const u=x*scale+ox, v=z*scale+oy
      if(i)path.lineTo(u,v)
      else path.moveTo(u,v)
    }
  }
  return path
}

// Reuse the photo already decoded for the terrain. An ImageBitmap is
// stored bottom-up for the GPU, the HTMLImageElement fallback is not.
function drawPhoto(ctx,photo,sx,sy,scale){
  const image=photo?.chartImage ?? photo?.texture?.image
  if(!image?.width)return false
  const [west,north,w,h]=photo.rect
  ctx.save()
  try {
    ctx.translate(sx(west), sy(north))
    if(typeof ImageBitmap!=='undefined' && image instanceof ImageBitmap){
      ctx.translate(0,h*scale)
      ctx.scale(1,-1)
    }
    ctx.drawImage(image,0,0,w*scale,h*scale)
    return true
  } catch {
    return false
  } finally {
    ctx.restore()
  }
}

export function drawChart(ctx, width, height, view, world) {
  if (!ctx || !(width > 0) || !(height > 0) || !view || !(view.scale > 0)) return;
  const { scale, ox, oy } = view;
  const s10 = scale * 0.1;
  const sx = (x) => x * scale + ox;
  const sy = (z) => z * scale + oy;
  const landPath = buildRingsPath(coast, s10, ox, oy, true);
  const roadsPath = drawRoads(scale,ox,oy);

  ctx.save();

  // Deep blue sea base & subtle atmospheric shading
  const seaGrad = ctx.createLinearGradient(0, 0, 0, height);
  seaGrad.addColorStop(0, '#0c222e');
  seaGrad.addColorStop(0.55, '#0e2735');
  seaGrad.addColorStop(1, '#081e27');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, 0, width, height);

  const atmo = ctx.createRadialGradient(width * 0.5, height * 0.45, Math.min(width, height) * 0.12, width * 0.5, height * 0.5, Math.hypot(width, height) * 0.65);
  atmo.addColorStop(0, 'rgba(34, 111, 122, 0.14)');
  atmo.addColorStop(1, 'rgba(2, 6, 14, 0.34)');
  ctx.fillStyle = atmo;
  ctx.fillRect(0, 0, width, height);

  // Bathymetric false-color contour bands around coastline (seaward only)
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const bathy = [
    [clamp(scale * 22, 10, 34), 'rgba(24, 92, 126, 0.24)'],
    [clamp(scale * 13, 6, 20), 'rgba(42, 146, 178, 0.24)'],
    [clamp(scale * 6, 3, 10), 'rgba(90, 204, 226, 0.28)'],
  ];
  for (const [lw, color] of bathy) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = color;
    ctx.stroke(landPath);
  }

  // Land mass: vector fallback + grayscale orthophoto + midnight-navy overlay + roads
  ctx.save();
  ctx.clip(landPath, 'evenodd');
  const landGrad = ctx.createLinearGradient(0, 0, 0, height);
  landGrad.addColorStop(0, '#18283a');
  landGrad.addColorStop(1, '#111e2e');
  ctx.fillStyle = landGrad;
  ctx.fillRect(0, 0, width, height);

  if (drawPhoto(ctx,world,sx,sy,scale)) {
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = '#000'
    ctx.fillRect(0,0,width,height)
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = 'rgba(8,35,45,.60)'
    ctx.fillRect(0,0,width,height)
  } else {
    // Crisp vector topographical hatching fallback when orthophoto is absent
    ctx.strokeStyle = 'rgba(128, 178, 208, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let d = -height; d < width; d += 12) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + height, height);
    }
    ctx.stroke();
  }

  paintHills(ctx,view,terrainHeight)

  // Preserved road outlines (dark casing + pale cyan-white hairline)
  ctx.lineWidth = clamp(scale * 1.5, 1.4, 3.2);
  ctx.strokeStyle = 'rgba(2, 22, 29, 0.55)';
  ctx.stroke(roadsPath);
  ctx.lineWidth = clamp(scale * 0.65, 0.65, 1.4);
  ctx.strokeStyle = 'rgba(194, 221, 217, 0.49)';
  ctx.stroke(roadsPath);
  ctx.restore();

  // Crisp white-cyan multi-stroke coastline
  ctx.lineWidth = 2.1;
  ctx.strokeStyle = 'rgba(104, 222, 244, 0.45)';
  ctx.stroke(landPath);
  ctx.lineWidth = 0.95;
  ctx.strokeStyle = 'rgba(232, 250, 255, 0.92)';
  ctx.stroke(landPath);

  // Fine 1 km (200 world units at 5 m/u) engineering grid + crosshair ticks
  const step = 200;
  const x0 = Math.floor(-ox / scale / step) * step;
  const x1 = Math.ceil((width - ox) / scale / step) * step;
  const z0 = Math.floor(-oy / scale / step) * step;
  const z1 = Math.ceil((height - oy) / scale / step) * step;

  ctx.strokeStyle = 'rgba(136, 202, 236, 0.11)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let x = x0; x <= x1; x += step) {
    const px = Math.round(sx(x)) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
  }
  for (let z = z0; z <= z1; z += step) {
    const py = Math.round(sy(z)) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(width, py);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(176, 230, 252, 0.36)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let x = x0; x <= x1; x += step) {
    const px = Math.round(sx(x)) + 0.5;
    for (let z = z0; z <= z1; z += step) {
      const py = Math.round(sy(z)) + 0.5;
      ctx.moveTo(px - 3.5, py);
      ctx.lineTo(px + 3.5, py);
      ctx.moveTo(px, py - 3.5);
      ctx.lineTo(px, py + 3.5);
    }
  }
  ctx.stroke();

  // Dim outside flight limit [-710..710] x [-440..south(x)] & letterpress border
  const limitPath = new Path2D();
  traceFlightLimit(limitPath, sx, sy);
  const maskPath = new Path2D();
  maskPath.rect(0, 0, width, height);
  traceFlightLimit(maskPath, sx, sy);
  ctx.fillStyle = 'rgba(3, 16, 21, 0.36)';
  ctx.fill(maskPath, 'evenodd');

  ctx.strokeStyle = 'rgba(164, 224, 248, 0.52)';
  ctx.lineWidth = 1;
  ctx.stroke(limitPath);

  // Compass and metric scale on the south-east edge.
  const nx = width - 24, ny = height - 17
  ctx.save()
  ctx.fillStyle = '#dbf1f4'
  ctx.beginPath()
  ctx.moveTo(nx, ny-13)
  ctx.lineTo(nx + 4.2, ny+2)
  ctx.lineTo(nx, ny-2)
  ctx.lineTo(nx - 4.2, ny+2)
  ctx.fill()
  ctx.font = '700 12px Drive, sans-serif'
  ctx.textAlign='center'
  ctx.textBaseline='bottom'
  ctx.fillText('N', nx, ny - 14)
  ctx.restore()
  ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace'
  const pxPerM = scale / 5;
  let distM = SCALE_STEPS[0];
  for (const d of SCALE_STEPS) {
    distM = d;
    if (d * pxPerM >= (width<520?42:72)) break;
  }
  const barW = Math.round(distM * pxPerM);
  const bx = width - 50 - barW;
  const by = height - 18;
  const segs = 4;
  const segW = barW / segs;
  for (let i = 0; i < segs; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(232, 250, 255, 0.9)' : 'rgba(18, 44, 68, 0.85)';
    ctx.fillRect(bx + i * segW, by - 4, segW, 4);
  }
  ctx.strokeStyle = 'rgba(196, 236, 252, 0.78)';
  ctx.lineWidth = 0.85;
  ctx.strokeRect(bx + 0.5, by - 4.5, barW, 5);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(232, 250, 255, 0.9)';
  ctx.fillText(distM >= 1000 ? `${distM / 1000} km` : `${distM} m`, bx, by - 7);

  ctx.restore();
}
