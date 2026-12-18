import {southFoot,southLimit,southSlope} from './flight-limits.mjs'
import {Vector3} from 'three'
import {plate,type,gold,ink,blue} from './instruments.mjs'

const clamp=x=>Math.min(1,Math.max(0,x))
const point=new Vector3()

// Fast approaches get roughly 1.3 seconds of warning before the stopping
// distance. Parallel passes get a quiet reminder only near the perimeter.
function strength(gap,speed) {
  const band=18+Math.max(0,speed)*1.16
  const f=clamp((band-gap)/Math.max(1,band*.59))
  return f*f*(3-2*f)
}

// These chevrons are fixed to the map's survey interval and scroll past
// the pilot. Leave the reticle, cockpit fascia and radar unobstructed.
function boundaryTicks(g,w,h,p,camera,xSide,limit,alpha,region) {
  if(alpha<=.01) return
  const across=xSide?p.z:p.x
  const origin=Math.round(across/16)
  g.save()
  g.globalAlpha=alpha*.72
  g.strokeStyle=gold
  g.lineWidth=1.65
  g.beginPath()
  for(let k=origin-8;k<=origin+8;k++) {
    const q=k*16
    if(Math.abs(q)>(xSide?region.z:region.x))continue
    const edge=!xSide&&limit>0?southLimit(q,region):limit
    point.set(xSide?limit:q,p.y-5,xSide?q:edge).project(camera)
    if(point.z<=0||point.z>=1||Math.abs(point.x)>.96||Math.abs(point.y)>.36) continue
    if(Math.hypot(point.x,point.y)<.23)continue
    const x=(point.x+1)*w/2,y=(1-point.y)*h/2
    const size=k%2?3:5
    g.moveTo(x-size,y-size*.55)
    g.lineTo(x,y)
    g.lineTo(x+size,y-size*.55)
  }
  g.stroke()
  g.restore()
}

export function flightWarning(g,w,h,p,cam,region,zh) {
  const x=region.x-Math.abs(p.x),y=region.y-p.y
  const sx=Math.sign(p.x),sz=Math.sign(p.z)
  let z=region.z-Math.abs(p.z),nx=0,nz=sz
  if(region.south&&p.z>region.z-120) {
    const q=southFoot(p.x,p.z,region)
    const m=southSlope(q,region)
    z=Math.hypot(q-p.x,southLimit(q,region)-p.z)
    nz=1/Math.sqrt(1+m*m)
    nx=-m*nz
  }
  const a=strength(x,p.vx*sx),b=strength(z,p.vx*nx+p.vz*nz),c=strength(y,p.vy)
  const alpha=Math.max(a,b,c)
  if(alpha<.01)return
  const ceiling=c===alpha && (c>Math.max(a,b)||y<Math.min(x,z))
  const gap=ceiling?y:a>b?x:b>a?z:Math.min(x,z)
  const returning=gap<12
  const caption=ceiling?(zh?'下降':'DESCEND'):returning?(zh?'返回空域':'TURN BACK'):(zh?'空域邊界':'BOUNDARY')
  const yaw=ceiling?Math.PI:Math.atan2(-sx*a-nx*b,nz*b)-p.yaw
  const meters=Math.round(Math.max(0,gap)*5)
  g.save()
  if(!ceiling) {
    boundaryTicks(g,w,h,p,cam,true,sx*region.x,a,region)
    boundaryTicks(g,w,h,p,cam,false,sz*region.z,b,region)
  }
  g.globalAlpha=alpha
  g.translate(Math.round(w/2),Math.round(h*.29))
  const tint=returning?gold:blue
  plate(g,-91,-15,178,30,ink)
  plate(g,-91,14,178*clamp(1-gap/100),2,tint,0)
  type(g,caption,-54,0,14,tint,'left',78)
  type(g,meters+' m',76,0,15,'white','right',48)
  g.translate(-72,0)
  g.rotate(yaw)
  g.beginPath()
  g.moveTo(0,-8)
  g.lineTo(6,6)
  g.lineTo(0,3)
  g.lineTo(-6,6)
  g.fillStyle=tint
  g.fill()
  g.restore()
}
