import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {terrainHeight, summitMasts} from './terrain-height.mjs'
import {treetops} from './terrain-forest.mjs'

function masts(group) {
  const up=new T.Vector3(0,1,0)
  const pieces=[], bulbs=[]
  function paint(g,rgb,arr=pieces) {
    const c=new T.Color(rgb), count=g.getAttribute('position').count
    const colors=new Float32Array(count*3)
    for(let k=0;k<count;k++) c.toArray(colors,3*k)
    g.setAttribute('color',new T.BufferAttribute(colors,3))
    arr.push(g)
  }
  function strut(a,b,size,color) {
    const direction=b.clone().sub(a)
    const beam=new T.BoxGeometry(size,direction.length(),size)
    beam.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,direction.normalize()))
    const mid=a.clone().lerp(b,.5)
    paint(beam.translate(mid.x,mid.y,mid.z),color)
  }
  for (const {x,z,shaft:h} of summitMasts) {
    const floor=terrainHeight(x,z)
    paint(new T.CylinderGeometry(1.43,1.54,.72,8).translate(x,floor-.27,z),0x696d64)
    paint(new T.CylinderGeometry(1.44,1.44,.047,8).translate(x,floor+.086,z),0xf5b84a)
    paint(new T.CylinderGeometry(1.34,1.34,.042,8).translate(x,floor+.12,z),0x595c57)
    function point(j,i) {
      const u=j/8, a=i*Math.PI*2/3, r=(1.2-u)*.76
      return new T.Vector3(x+Math.sin(a)*r,floor-.5+h*u,z+Math.cos(a)*r)
    }
    for (let j=0;j<8;j++) {
      const paintCode=j%2?0xdc4a34:0xffedd6
      for (let i=0;i<3;i++) {
        const a=point(j,i)
        strut(a,point(j+1,i),.086,paintCode)
        strut(a,point(j+1,(i+1)%3),.04,0x919795)
        strut(a,point(j,(i+1)%3),.046,paintCode)
        if (j===1||j===4) {
          const b=point(j+1,i)
          const p=a.clone().lerp(b,.52)
          paint(new T.BoxGeometry(.18,.71,.1).rotateY(i*Math.PI*2/3).translate(p.x,p.y,p.z),0xd8dcd4)
        }
      }
      if (j===3||j===6) {
        paint(new T.CylinderGeometry(.78,.8,.16,10).translate(x,point(j,0).y,z),0x434d56)
        paint(new T.CylinderGeometry(.47,.32,.24,12).rotateX(Math.PI*.48)
          .translate(x,point(j,0).y+.57,z-.47),0xd3d7cb)
      }
    }
    paint(new T.CylinderGeometry(.05,.09,1.55,6).translate(x,floor+h,z),0xe1e7df)
    paint(new T.SphereGeometry(.18,6,4).translate(x,floor+h+.78,z),0xff4328,bulbs)
  }
  const tower=new T.Mesh(mergeGeometries(pieces),new T.MeshLambertMaterial({vertexColors:true}))
  tower.name='Peak transmitters'
  const beacons=new T.Mesh(mergeGeometries(bulbs),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}))
  beacons.name='Peak obstruction lights'
  group.add(tower,beacons)
  return beacons
}

export function hillDetails(group,shade,sunlight) {
  const canopy=treetops(shade,sunlight), beacons=masts(group)
  group.add(canopy.mesh)
  return {
    setQuality:canopy.setQuality,
    update(t,camera,weather) {
      const blink=Math.cos(t*4.6) > .31
      beacons.material.color.setScalar((blink?3:.075)*(1+(weather?.night??0)))
      canopy.update(t,camera,weather)
    }
  }
}
