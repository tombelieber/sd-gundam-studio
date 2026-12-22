import {Vector3,Quaternion,Euler} from 'three'

// Always sample absolute time from the same bind pose. Reparenting during a
// seek would leave the next clip with the wrong elbow, muzzle or pod space.
function nozzles(n,side){
  // The plain Sole is a datum on two feet, an actual front port on the five-port boot.
  const toes=n.Sole0L ? ['0','1','2','3','4']
    : n.SoleRearInnerL ? ['','Inner','Outer','Rear','RearInner']
    : n.SoleInnerL ? ['Inner','Outer','Rear'] : ['']
  return toes.map(id=>'Sole'+id+side).filter(key=>n[key])
}
export function rig(model) {
  const n=Object.create(null),bind=[]
  model.traverse(o=>{
    if(o.isMesh || !o.name)return
    n[o.name]=o
    bind.push([o,o.position.clone(),o.quaternion.clone(),o.scale.clone()])
  })
  const euler=new Euler(),q=new Quaternion(),p=new Vector3(),inverse=new Quaternion()
  const axis=new Vector3(0,0,1)
  function parentFrame(o){
    o.parent.updateWorldMatrix(true,false)
    return inverse.setFromRotationMatrix(o.parent.matrixWorld).invert()
  }
  return {
    n,fire:0,
    soles:{L:nozzles(n,'L'),R:nozzles(n,'R')},
    // On the divided engine, the old parent axis passes straight through the fin.
    drives:n.JetUpperL?{L:['JetUpperL','JetLowerL'],R:['JetUpperR','JetLowerR']}:{L:['JetL'],R:['JetR']},
    reset(){
      for(const [o,p,q,s] of bind){
        o.position.copy(p);o.quaternion.copy(q);o.scale.copy(s)
      }
      this.fire=0
    },
    rot(key,x=0,y=0,z=0){
      n[key].quaternion.multiply(q.setFromEuler(euler.set(x,y,z)))
    },
    move(key,x=0,y=0,z=0){n[key].position.add(p.set(x,y,z))},
    world(key,x=0,y=0,z=0){return n[key].localToWorld(new Vector3(x,y,z))},
    place(key,target,x,y,z,rx,ry,rz,k=1){
      if(k<=0)return
      const o=n[key],anchor=n[target]
      anchor.localToWorld(p.set(x,y,z))
      o.position.lerp(o.parent.worldToLocal(p),k)
      q.setFromEuler(euler.set(rx,ry,rz))
      anchor.getWorldQuaternion(inverse)
      q.premultiply(inverse).premultiply(parentFrame(o))
      o.quaternion.slerp(q,k)
    },
    aim(key,target,k=1){
      const o=n[key]
      o.getWorldPosition(p)
      p.subVectors(target,p).normalize().applyQuaternion(parentFrame(o))
      q.setFromUnitVectors(axis,p)
      o.quaternion.slerp(q,k)
    }
  }
}
