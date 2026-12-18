import { releaseImageOnUpload } from './texture-memory.mjs'
/*! Street names © OpenStreetMap contributors, ODbL 1.0.
 * https://www.openstreetmap.org/copyright • Geofabrik HK, 2026-12-16.
 */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from 'three'

// Names projected to the elevated ways from the same survey as the roads.
// A sign identifies the road it is on; a name is omitted on unnamed ramps.
const streets=[
  ['林士街天橋','Rumsey Street Flyover',[-3791,-2216,-2743]],
  ['夏慤道天橋','Harcourt Road Flyover',[-693,-432]],
  ['分域碼頭街天橋','Fenwick Pier Street Flyover',[434]],
  ['九龍公園徑','Kowloon Park Drive',[562]],
  ['加士居道天橋','Gascoigne Road Flyover',[1956]],
  ['公主道','Princess Margaret Road',[2647]],
  ['紅磡繞道','Hung Hom Bypass',[2682,3004,3241,4091,3153,3451,3593]],
  ['堅拿道天橋','Canal Road Flyover',[2897,2899,2993,3012,3025]],
  ['維園道天橋','Victoria Park Road Flyover',[4093]],
  ['東區走廊','Island Eastern Corridor',[4177,4766,4821]],
  ['干諾道西天橋','Connaught Road West Flyover',[-4710,-4198,-3754]],
  ['巴士站','BUS STOP',[]],
  ['電車站','TRAM STOP',[]]
]
export function roadLegend({points}) {
  const key=Math.round(points[0][0]*10)
  if (key===-4245 && points[1][0]<-442) return 10
  return streets.findIndex(([, ,ids])=>ids.includes(key))
}

export function signAtlas() {
  if (typeof document==='undefined') return null
  const canvas=document.createElement('canvas')
  canvas.width=512
  canvas.height=1024
  const ctx=canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle='#000'
  ctx.fillRect(0,0,512,1024)
  ctx.fillStyle='#fff'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  for (const [i,[zh,en]] of streets.entries()) {
    ctx.font='700 31px "PingFang TC","Noto Sans CJK TC",sans-serif'
    ctx.fillText(zh,256,i*64+18,492)
    ctx.font='bold 24px Arial,sans-serif'
    ctx.fillText(en,256,i*64+48,492)
  }
  const tex=new CanvasTexture(canvas)
  tex.name='Hong Kong • road lettering'
  tex.magFilter=LinearFilter
  tex.minFilter=LinearMipmapLinearFilter
  tex.anisotropy=2
  return releaseImageOnUpload(tex)
}
