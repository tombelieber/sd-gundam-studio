import {chestPoint,enamelPoint,forward} from '../stage/spectrum'

// The short selections use the original motion clock and world-space
// attachments. Closing or interrupting a selection clears its lights on
// the next frame, just like the full scene.
export function pilotLight(clip,t,n,color,pulse){
 if(clip==='Waist')pulse.draw(t-2.423)
 else if(clip==='Link'){
   const node=n['Slide.R']
   if(node.scale.y<=.001)return
   // The intro lasts 188 ms. Fit the veil's full anticipation before the
   // existing accent, leaving the last part of the motion for the tail.
   const u=t-6.018
   color.emit('veil',enamelPoint(node),forward(node),u<0?u*(.29/.188):u,.353,3.72,.93)
 }else if(clip==='Core'){
   const node=n['ZGMF-X20A']
   color.emit('ruby',chestPoint(node),forward(node,0,.025,1),t-2.429,.865,2.87,.95)
 }
}
