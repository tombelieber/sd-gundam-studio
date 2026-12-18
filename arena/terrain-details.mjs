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
    let low=floor, high=floor
    for (let k=0;k<8;k++) {
      const a=k*Math.PI/4, y=terrainHeight(x+Math.sin(a)*1.5,z+Math.cos(a)*1.5)
      if (y<low) low=y
      if (y>high) high=y
    }
    const baseY=low-.75, deck=high+.12, topY=deck+.052
    paint(new T.CylinderGeometry(1.42,1.54,deck-baseY,8).translate(x,(baseY+deck)*.5,z),0x5c605a)
    paint(new T.CylinderGeometry(1.44,1.44,.022,8).translate(x,deck-.045,z),0x3e413d)
    paint(new T.CylinderGeometry(1.45,1.45,.044,8).translate(x,deck-.012,z),0xdca642)
    paint(new T.CylinderGeometry(1.36,1.38,.042,8).translate(x,deck+.031,z),0x4d514c)
    function point(j,i) {
      const u=j/8, a=i*Math.PI*2/3, r=(1.2-u)*.76
      return new T.Vector3(x+Math.sin(a)*r,floor-.5+h*u,z+Math.cos(a)*r)
    }
    const uDeck=Math.min(.7,Math.max(0,(topY-(floor-.5))/h)), rDeck=(1.2-uDeck)*.76
    for (let i=0;i<3;i++) {
      const a=i*Math.PI*2/3, px=x+Math.sin(a)*rDeck, pz=z+Math.cos(a)*rDeck
      paint(new T.BoxGeometry(.36,.14,.36).rotateY(a).translate(px,topY+.07,pz),0x6e7169)
      paint(new T.BoxGeometry(.28,.036,.28).rotateY(a).translate(px,topY+.158,pz),0x3e4347)
      const sa=Math.sin(a), ca=Math.cos(a)
      for (const sx of [-.095,.095]) for (const sz of [-.095,.095]) {
        paint(new T.BoxGeometry(.036,.028,.036).rotateY(a)
          .translate(px+sx*ca+sz*sa,topY+.19,pz-sx*sa+sz*ca),0x26292c)
      }
    }
    const cx=x+.06, cz=z-.1
    paint(new T.BoxGeometry(.44,.05,.32).translate(cx,topY+.025,cz),0x383c40)
    paint(new T.BoxGeometry(.42,.52,.3).translate(cx,topY+.31,cz),0x7a7d75)
    paint(new T.BoxGeometry(.46,.04,.34).translate(cx,topY+.58,cz),0x4b5054)
    for (const ly of [.34,.41,.48]) {
      paint(new T.BoxGeometry(.28,.032,.024).translate(cx,topY+ly,cz+.156),0x32363a)
    }
    const upperY=point(6,0).y, riserH=upperY-(topY+.56)
    if (riserH>.2) paint(new T.BoxGeometry(.058,riserH,.058).translate(x+.08,topY+.56+riserH*.5,z-.06),0x2d3135)
    const ladH=upperY-topY
    if (ladH>.6) {
      const lz=z+.11, rungs=Math.min(10,Math.max(6,Math.round(ladH/.6)))
      for (const rx of [-.09,.09]) paint(new T.BoxGeometry(.036,ladH,.042).translate(x+rx,topY+ladH*.5,lz),0x666c70)
      for (let r=1;r<=rungs;r++) {
        paint(new T.BoxGeometry(.18,.036,.036).translate(x,topY+ladH*(r/(rungs+1)),lz),0x82888a)
      }
    }
    for (let j=0;j<8;j++) {
      const paintCode=j%2?0xdc4a34:0xffedd6
      for (let i=0;i<3;i++) {
        const a=point(j,i)
        strut(a,point(j+1,i),.086,paintCode)
        strut(a,point(j+1,(i+1)%3),.04,0x919795)
        strut(a,point(j,(i+1)%3),.046,paintCode)
        if (j===1||j===4) {
          const b=point(j+1,i), p=a.clone().lerp(b,.52)
          paint(new T.BoxGeometry(.18,.71,.1).rotateY(i*Math.PI*2/3).translate(p.x,p.y,p.z),0xd8dcd4)
        }
      }
      if (j===3||j===6) {
        const py=point(j,0).y, dy=py+.57, dz=z-.47, tilt=-Math.PI*.48
        paint(new T.CylinderGeometry(.78,.8,.16,10).translate(x,py,z),0x434d56)
        paint(new T.BoxGeometry(.07,.54,.07).translate(x,py+.33,dz+.08),0x3b4147)
        paint(new T.CylinderGeometry(.47,.32,.24,12).rotateX(tilt).translate(x,dy,dz),0xd3d7cb)
        paint(new T.CylinderGeometry(.485,.485,.045,12).translate(0,.105,0).rotateX(tilt).translate(x,dy,dz),0xb8bfc1)
        paint(new T.CylinderGeometry(.026,.034,.22,6).translate(0,.2,0).rotateX(tilt).translate(x,dy,dz),0x34383d)
        paint(new T.CylinderGeometry(.066,.054,.064,6).translate(0,.31,0).rotateX(tilt).translate(x,dy,dz),0x25282c)
      }
    }
    paint(new T.CylinderGeometry(.05,.09,1.55,6).translate(x,floor+h,z),0xe1e7df)
    paint(new T.SphereGeometry(.18,6,4).translate(x,floor+h+.78,z),0xff4328,bulbs)
  }
  const tower=new T.Mesh(mergeGeometries(pieces),new T.MeshLambertMaterial({vertexColors:true}))
  tower.name='Peak transmitters'
  tower.castShadow=true
  tower.receiveShadow=true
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
    surveyPeak:canopy.surveyPeak,
    update(t,camera,weather) {
      const blink=Math.cos(t*4.6) > .31
      beacons.material.color.setScalar((blink?3:.075)*(1+(weather?.night??0)))
      canopy.update(t,camera,weather)
    }
  }
}
