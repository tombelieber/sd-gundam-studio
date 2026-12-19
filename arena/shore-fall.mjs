import { Matrix4, Vector3 } from 'three'
import { STEM_BASE, STEM_END, stemById } from './shore-stems.mjs'
import { channels } from './impact-channel.mjs'
import { damageRow } from './impact-body.mjs'
import { descent, sinceHit } from './impact-support.mjs'

// Modify only the instance that lost its root. Dormant trees retain their
// settled matrix until repair, even across LOD, reflection and camera swaps.
function write(mesh,slot,matrix) {
  mesh.setMatrixAt(slot,matrix)
  const attr=mesh.instanceMatrix, start=slot*16
  const pending=attr.updateRanges[0]
  if(pending) {
    const end=Math.max(start+16,pending.start+pending.count)
    pending.start=Math.min(start,pending.start)
    pending.count=end-pending.start
  } else attr.addUpdateRange(start,16)
  attr.needsUpdate=true
}

export function fallenTrees(trees,shade,shadows,sites) {
  const records=new Map(), active=new Set(), pose=new Matrix4()
  let previous
  return (rows,time)=>{
    let changed=false
    if(previous!==rows) {
      previous=rows
      for(const [id,rec] of records) {
        const next=damageRow(rows,id)
        if(next && next[1]>=rec.c.hp && next[2]===rec.row[2] && next[3]===rec.row[3])continue
        write(trees,rec.c.slot,rec.rest)
        if(rec.shadow)write(shade,rec.index,rec.shadow)
        changed=true
        records.delete(id)
        active.delete(rec)
      }
      if(rows?.length && rows.at(-1)[0]>=STEM_BASE && rows[0][0]<STEM_END) {
        for(const row of rows) {
          const id=row[0]
          if(id<STEM_BASE) continue
          if(id>=STEM_END)break
          if(records.has(id))continue
          const c=stemById(id)
          if(!c || row[1]<c.hp)continue
          const {slot}=c, site=sites[slot]
          const hit=row[2] && channels(c,row[2]).at(-1)
          const angle=hit && Math.hypot(hit.dx,hit.dz)>.05 ? Math.atan2(hit.dx,hit.dz) : site.yaw
          const index=shadows[slot]
          const rec={c,row,site,index,axis:new Vector3(Math.cos(angle),0,-Math.sin(angle)),
            rest:new Matrix4(),shadow:shadows[slot+1]===index ? null:new Matrix4()}
          trees.getMatrixAt(slot,rec.rest)
          if(rec.shadow)shade.getMatrixAt(index,rec.shadow)
          active.add(rec)
          records.set(id,rec)
        }
      }
    }
    for(const rec of active) {
      const {site,c,row,rest,shadow,index,axis}=rec
      const flight=row[3]==null ? Infinity : sinceHit(row,time)
      const fraction=descent(site.height,flight)/site.height
      const angle=fraction*1.36
      pose.makeRotationAxis(axis,angle).multiply(rest).setPosition(site.x,site.y,site.z)
      write(trees,c.slot,pose)
      if(shadow) {
        const arm=Math.sin(angle)*site.height*.49
        pose.copy(shadow)
        pose.elements[12]-=axis.z*arm
        pose.elements[14]+=axis.x*arm
        write(shade,index,pose)
      }
      changed=true
      if(fraction>=1)active.delete(rec)
    }
    return changed
  }
}
