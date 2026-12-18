import {southFoot,southLimit,southSlope} from './flight-limits.mjs'
import {Vector3} from 'three'
import {plate,type,gold,ink,blue} from './instruments.mjs'

const clamp=x=>Math.min(1,Math.max(0,x))
const point=new Vector3()

// Fast approaches get roughly 1.3 seconds of warning before the stopping
// distance. Parallel passes get a quiet reminder only near the perimeter.
function strength(gap,speed,clash) {
  // Keep the smaller district quiet at midfield. A full boost still
  // gets 67 units of notice before a 43-unit braking run.
  const band=clash?8+Math.max(0,speed)*.85:18+Math.max(0,speed)*1.16
  const f=clamp((band-gap)/Math.max(1,band*.59))
  return f*f*(3-2*f)
}

// These chevrons are fixed to the map's survey interval and scroll past
// the pilot. Leave the reticle, cockpit fascia and radar unobstructed.
function boundaryTicks(g,w,h,p,camera,xSide,limit,alpha,region) {
  if(alpha<=.01) return
  const across=xSide?p.z:p.x
  const low=xSide?(region.north??-region.z):(region.west??-region.x)
  const high=xSide?region.z:region.x
  const origin=Math.round(across/16)
  g.save()
  g.globalAlpha=alpha*.72
  g.strokeStyle=gold
  g.lineWidth=1.65
  g.beginPath()
  for(let k=origin-8;k<=origin+8;k++) {
    const q=k*16
    if(q<low||q>high)continue
    const edge=!xSide&&region.south&&limit===region.z?southLimit(q,region):limit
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

export function flightWarning(g,w,h,p,cam,region,zh,minimumY=0) {
  if(p.hp===0)return
  const west=region.west??-region.x,north=region.north??-region.z
  const sx=p.x-west<region.x-p.x?-1:1,sz=p.z-north<region.z-p.z?-1:1
  const edgeX=sx<0?west:region.x,edgeZ=sz<0?north:region.z
  const x=(edgeX-p.x)*sx,y=region.y-p.y
  let z=(edgeZ-p.z)*sz,nx=0,nz=sz
  if(region.south&&p.z>region.z-120) {
    const q=southFoot(p.x,p.z,region)
    const m=southSlope(q,region)
    z=Math.hypot(q-p.x,southLimit(q,region)-p.z)
    nz=1/Math.sqrt(1+m*m)
    nx=-m*nz
  }
  const a=strength(x,p.vx*sx,region.clash)
  const b=strength(z,p.vx*nx+p.vz*nz,region.clash)
  const c=strength(y,p.vy,region.clash)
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
    boundaryTicks(g,w,h,p,cam,true,edgeX,a,region)
    boundaryTicks(g,w,h,p,cam,false,edgeZ,b,region)
  }
  g.globalAlpha=alpha
  const tint=returning?gold:blue
  if(minimumY>h/2-40) {
    // A short touch screen may have no space between armor and reticle.
    // Keep a bearing and distance in the gap beside the sight.
    g.translate(Math.round(w/2)+38,Math.round(h/2))
    plate(g,-10,-12,67,24,ink,3)
    type(g,meters+' m',52,0,14,'white','right',43)
  }else{
    g.translate(Math.round(w/2),Math.round(Math.max(h*.29,minimumY)))
    plate(g,-91,-15,178,30,ink)
    plate(g,-91,14,178*clamp(1-gap/100),2,tint,0)
    type(g,caption,-54,0,14,tint,'left',78)
    type(g,meters+' m',76,0,15,'white','right',48)
    g.translate(-72,0)
  }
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
