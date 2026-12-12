import {graphic} from './handheld'
// Static plate arrangements from this model's Crosslight and Arrival gestures.
// The original F hands and both L families stay on their own wrist pivots.
export const rearSpread = 90
export const paired = s => !s.part && s.plate==='L' && (graphic(s)||['twin','long','rear'].includes(s.mode))
export const canUncap = s => !s.part && (s.plate==='K' || (s.mode==='rear' && ['L','*'].includes(s.plate)))

const twin = {
  L:[[-24.62886,-3.2464,44.09245],[29.16241,123.8607,-21.20301],[-16.37014,179.45765,-1.84673]],
  R:[[-26.37115,-3.2464,-44.09245],[31.35776,-119.31865,21.15846],[-16.99603,179.98137,-.06098]]
}

// Calibrated from motionlab/attachment.py together() before the fingers open.
// These two rigid chains share a single line in model space.
const joined = {
  L:[[-63.11666,21.98482,65.81328],[93.673,160.47214,-8.52377],[-15.45349,-140.29633,-42.74242]],
  R:[[-71.44131,-1.05369,-3.07521],[5.98563,-19.52659,-56.66248],[24.38088,124.0869,7.78977]]
}

export function costume(joints,state,rot){
  if(state.part || (state.plate!=='*' && state.plate!=='L'))return
  const long=state.mode==='long'
  if(!long && state.mode!=='twin')return
  for(const side of ['L','R']){
    const j=name=>joints[name+'.'+side]
    const [upper,elbow,wrist]=(long?joined:twin)[side]
    j('Upper arm').quaternion.copy(rot(upper))
    j('Elbow').quaternion.copy(rot(elbow))
    j('Wrist').quaternion.copy(rot(wrist))
    if(long){
      const left=side==='L'
      j('Upper arm').position.fromArray(left?[1.3289,.04088,.06737]:[-1.299697,.052284,.033589])
      j('Shoulder').position.set(left?1.26505:-1.26517,.1781,-.101)
      j('Shoulder').quaternion.copy(rot(left?[-13.71414,10.1419,13.42471]:[-12.29964,10.06559,-7.34117]))
      if(left)j('Slide').position.y-=.738
      else{
        // Roll the cuff without changing the wrist's direction or the pose of the fingers.
        const roll=rot([0,-3.5,0])
        j('Elbow').quaternion.multiply(roll)
        j('Wrist').quaternion.premultiply(roll.invert())
      }
    }else{
      j('Wrist').position.set(side==='L'?-.037:.037,-1.051,-.013)
    }
  }
}
