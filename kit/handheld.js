import * as T from 'three'
export const boards=[['pair','雙槍'],['flash','單發'],['link','合體瞬間'],['joined','長槍'],['burst','長槍光束']]
export const graphic=s=>s.plate==='L'&&!s.part&&boards.some(([key])=>s.mode===key)
export const joined=s=>graphic(s)&&['link','joined','burst'].includes(s.mode)
export const composite=s=>joined(s)||(!s.part&&s.mode==='long'&&['*','L'].includes(s.plate))
export const longIds=['L01L','L02L','L03R','L05R']
export const glowing=s=>graphic(s)&&!s.clay&&!s.split&&['flash','link','burst'].includes(s.mode)
const V=(...a)=>new T.Vector3(...a)
export function display(j,s){
  const long=composite(s)
  const worn=s.context||s.mode==='long'
  if(!long&&(!graphic(s)||worn))return
  const root=j['Set.R']
  root.updateWorldMatrix(true,false)
  const base=root.matrixWorld.clone().scale(V(1,.881,1))
  const [az,el]=(s.angle||[0,0]).map(T.MathUtils.degToRad)
  const up=V(-Math.sin(az)*Math.sin(el),Math.cos(el),-Math.cos(az)*Math.sin(el))
  for(const tag of ['L','R']){
    const o=j['Set.'+tag],left=tag==='L'
    const m=new T.Matrix4().makeBasis(V(0,0,1),V(-1,0,0),V(0,-1,0))
    const pos=V(1.28,-.24,0)
    if(long){
      pos.set(left?2.58:0,-.375,0)
      if(left){
        m.scale(V(1,.77,1))
        const accent=j['Clasp.L']
        accent.position.y=-1.652
        accent.position.z=(-.32845+.179)/.802
        accent.scale.set(.958,.96/(.881*.77),.925/.802)
      }else{
        j['Slide.R'].position.z-=.105
        if(j['Panorama.R'])j['Panorama.R'].scale.setScalar(1)
      }
      if(left){
        m.scale(V(1,1,.802))
        pos.y+=.179
      }
    }else pos.addScaledVector(up,(left?1:-1)*(Math.abs(el)>1.4?.59:.858))
    o.parent.updateWorldMatrix(true,false)
    if(worn)m.copy(base).multiply(new T.Matrix4().makeTranslation(0,left?-2.58:0,left?-.179:0).scale(left?V(1,.77,.802):V(1,1,1)))
    else m.setPosition(pos)
    m.premultiply(o.parent.matrixWorld.clone().invert()).decompose(o.position,o.quaternion,o.scale)
  }
}
export function radiance(fx,j,s,t){
  const seam=s.mode==='link',large=s.mode==='burst'
  const node=seam?j['Set.R']:j[large?'Slide.R':'Slide.L']
  const pos=(v,r=0,theta=0)=>V(r*Math.sin(theta),seam?-.58+v:.76+v,(seam?-.49:.136)+r*Math.cos(theta)).applyMatrix4(node.matrixWorld)
  const end=large?2.28:2.42
  if(t===undefined)return seam?[]:[pos(end)]
  const c=seam?[1,.32,.045]:[.026,1,.325],hot=seam?[1,.88,.52]:[.65,1,.86]
  const pulse=1+.092*Math.sin(t*9.2)
  const src=pos(0)
  if(seam){
    for(const sign of [1,-1]){
      const origin=pos(0,sign*.26,1.57)
      fx.glow(origin,1.12,c,1.25*pulse,t,.18)
      for(let k=0;k<10;k++){
        const a=k*2.4+.09*t,r=.25+.23*Math.cos(k*4.5)**2
        const dst=V(sign*.28,-.58+Math.cos(a)*r,-.49+Math.sin(a)*r).applyMatrix4(node.matrixWorld)
        fx.stroke(origin,dst,k%3?.013:.027,k%3?c:hot,pulse,t,k,.062)
      }
    }
    return
  }
  fx.glow(src,large?1.78:1.03,c,1.27*pulse,t,.32)
  fx.glow(src,large?.92:.51,hot,1.47*pulse,t,.26)
  if(!seam){
    for(const [width,col,strength] of [[.29,c,.8],[.153,c,1.1],[.071,hot,1.3]])
      fx.stroke(src,pos(end),width*(large?1.84:1)*pulse,col,strength,t,.38,.29)
  }
  for(let i=0;i<26;i++){
    const a=2.39996*i+.28*t,h=(t*1.53+i*.618)%1
    const pt=k=>pos(.98*k,(.12+.42*k)*Math.sin(i*7),a)
    fx.stroke(pt(h),pt(h+.12),.014,i%3?c:hot,Math.sin(h*Math.PI)*1.43,t,i,.071)
  }
}
