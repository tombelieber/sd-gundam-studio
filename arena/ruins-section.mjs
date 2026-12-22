import { covers } from './pier-contact.mjs'
import { channels } from './impact-channel.mjs'
import { finish, randomFor } from './ruins-mesh.mjs'

import { sections } from './impact-profiles.mjs'

// Keep broken office walls behind the real setbacks. The same cross-sections
// are available before the first streamed mesh arrives, even on the server.
function recessed(outline,k) {
  let x=0,z=0
  for(const p of outline) { x+=p[0];z+=p[1] }
  x/=outline.length;z/=outline.length
  return outline.map(([u,v])=>[x+(u-x)*k,z+(v-z)*k])
}

export function crossSection(cell,shape) {
  const {site}=shape, band=shape.bands[0]
  const key=site.landmark?.key
  const levels=sections[key]
  if(!levels) return shape
  // HKCEC's curved seagull roof canopy is a hollow vaulted shell above y=5.5m;
  // cap interior office cutaways below the eaves so no rectangular box ever pokes through the roof.
  const ceilingCap=key==='convention' ? 5.5 : Infinity
  const bands=[]
  for (const {low,high,outline:ring} of levels) {
    const top=Math.min(high,ceilingCap)
    if(low>=cell.y+cell.h/2 || top<=cell.y-cell.h/2 || top<=low) continue
    if(!ring.length) {
      bands.push({...band,high:top})
      continue
    }
    const outline=recessed(ring,.87), triangles=[]
    for(let i=1;i+1<outline.length;i++) triangles.push([0,i,i+1])
    bands.push({...band,base:band.low,low,high:top,outline,triangles})
  }
  return {site,bands}
}

// Sweep a broken inner return down the projectile axis. Every facet must
// fit inside both the surveyed outline and the cell. There is no end cap
// between adjoining holes. Fine rods lie in the same two ruin batches.
export function lining(mesh,cell,list,section,fine) {
  const minX=cell.x-cell.w/2+.02, maxX=cell.x+cell.w/2-.02
  const minY=cell.y-cell.h/2+.02, maxY=cell.y+cell.h/2-.02
  const minZ=cell.z-cell.d/2+.02, maxZ=cell.z+cell.d/2-.02
  const clampPoint=([x,y,z])=>[
    Math.max(minX,Math.min(maxX,x)),
    Math.max(minY,Math.min(maxY,y)),
    Math.max(minZ,Math.min(maxZ,z))
  ]
  const inside=([x,y,z])=>{
    if(Math.abs(x-cell.x)>cell.w/2 || Math.abs(z-cell.z)>cell.d/2 ||
        Math.abs(y-cell.y)>cell.h/2) return false
    for(const band of section.bands) {
      if(y>=band.low && y<=band.high && covers(band.outline,x,z)) return true
    }
    return false
  }
  for(const a of channels(cell,list)) {
    if(!a.through || a.span<.22) continue
    const rand=randomFor(cell.id^Math.round(a.x*19+a.y*37+a.z*61))
    const slope=Math.hypot(a.dx,a.dz)
    const ux=slope>.001 ? a.dz/slope : 1,uz=slope>.001 ? -a.dx/slope : 0
    const vx=a.dy*uz,vy=a.dz*ux-a.dx*uz,vz=-a.dy*ux
    const steps=Math.min(9,Math.ceil(a.span/.88))
    const sectors=a.radius>1.8 ? 22 : 14
    const ring=(i,j,depth,rad)=>{
      const r=a.radius*rad,angle=2*Math.PI*j/sectors
      const u=r*Math.cos(angle), v=r*Math.sin(angle), h=a.span*(i+depth)/steps
      return [a.x+ux*u+vx*v+a.dx*h,a.y+vy*v+a.dy*h,a.z+uz*u+vz*v+a.dz*h]
    }
    let prev
    const minRad2=1.03*a.radius*a.radius
    for(let i=0;i<=steps;i++) {
      const row=[]
      for(let j=0;j<sectors;j++) {
        const p=clampPoint(ring(i,j,i===steps || !i ? 0 : .36*(rand()-.5),1.02+.14*rand()))
        if(!inside(p)) {
          row.push(null)
          continue
        }
        const qx=p[0]-a.x,qy=p[1]-a.y,qz=p[2]-a.z
        const h=qx*a.dx+qy*a.dy+qz*a.dz
        const rx=qx-a.dx*h,ry=qy-a.dy*h,rz=qz-a.dz*h
        row.push(rx*rx+ry*ry+rz*rz>=minRad2?p:null)
      }
      if(prev) for(let j=0;j<sectors;j++) {
        const next=(j+1)%sectors
        const p=prev[j],q=prev[next],r=row[next],s=row[j]
        const k=rand(),bend=rand(),shade=rand()
        if(!p||!q||!r||!s) continue
        if(fine) {
          if(k>.21) continue
          const anchor=clampPoint(ring(i,j,-.6,1.03)), end=clampPoint(ring(i,j+.54,-.48,.94-.19*bend))
          end[1]=Math.max(minY,end[1]-(.07+.23*shade))
          if(inside(anchor)&&inside(end)) {
            mesh.wire(p,anchor,.018,finish.steel)
            mesh.wire(anchor,end,.012,finish.rust)
          }
        } else {
          mesh.face(k<.15?finish.carbon:finish.concrete,.41+shade*.57,p,q,r,s)
          if(k<.28) mesh.beam(p,q,.031,finish.steel,.8,1.7)
        }
      }
      prev=row
    }
  }
}
