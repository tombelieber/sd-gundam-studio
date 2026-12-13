import * as T from 'three'
export const boards=[['pair','雙槍'],['flash','單發'],['link','合體瞬間'],['joined','長槍'],['burst','長槍光束']]
// The retained five-row drawing keeps its original row numbers.
export const playlist=[...boards.slice(0,2),['volley','雙槍齊射'],...boards.slice(2)]
export const graphic=s=>s.plate==='L'&&!s.part&&playlist.some(([key])=>s.mode===key)
export const joined=s=>graphic(s)&&['link','joined','burst'].includes(s.mode)
export const composite=s=>joined(s)||(!s.part&&s.mode==='long'&&['*','L'].includes(s.plate))
export const longIds=['L01L','L02L','L03R','L05R']
export const glowing=s=>graphic(s)&&!s.clay&&!s.split&&['flash','volley','link','burst'].includes(s.mode)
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
