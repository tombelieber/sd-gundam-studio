import { finish as f } from './skyline-structure-style.mjs'

// U follows the outside edge, V points into the building. All lengths are
// world dimensions. Faces shared with walls or roof decks are left open.
export class Section {
  constructor(batch,x,z,ux,uz,seed,cut) {
    this.batch=batch
    this.x=x
    this.z=z
    this.ux=ux
    this.uz=uz
    this.seed=seed
    this.cut=cut
  }

  face(a,b,c,d,style) {
    const {x,z,ux,uz} = this
    this.batch.panel(
      x+a[0]*ux-a[2]*uz,a[1],z+a[0]*uz+a[2]*ux,
      x+b[0]*ux-b[2]*uz,b[1],z+b[0]*uz+b[2]*ux,
      x+c[0]*ux-c[2]*uz,c[1],z+c[0]*uz+c[2]*ux,
      x+d[0]*ux-d[2]*uz,d[1],z+d[0]*uz+d[2]*ux,
      style,this.seed,this.cut)
  }

  front(u,v,d,y,h,style) {
    this.face([u,y,d],[u,h,d],[v,h,d],[v,y,d],style)
  }

  deck(u,v,a,b,y,style) {
    this.face([u,y,a],[u,y,b],[v,y,b],[v,y,a],style)
  }

  // Provide a non-zero underside only for overhangs. A detached volume
  // also needs the back wall, while an attached fin needs only the returns.
  box(u,v,a,b,y,h,style,cap=style,back=false,underside=0) {
    if (u>=v || a>=b || y>=h) return
    this.front(u,v,a,y,h,style)
    this.face([v,y,a],[v,h,a],[v,h,b],[v,y,b],style)
    this.face([u,y,b],[u,h,b],[u,h,a],[u,y,a],style)
    if (back) this.front(v,u,b,y,h,style)
    if (cap) this.deck(u,v,a,b,h,cap)
    if (underside) this.deck(u,v,b,a,y,underside)
  }

  // Folded metal cover with diagonal cheeks, typical of cooling plant,
  // bay windows and the projecting hoods above Hong Kong shop fronts.
  bay(u,v,depth,y,h,style,trim=f.alloy,bevel=.08) {
    const lip=Math.min((v-u)*.22,bevel)
    const a=u+lip, b=v-lip
    this.front(a,b,-depth,y,h,style)
    this.face([u,y,0],[u,h,0],[a,h,-depth],[a,y,-depth],trim)
    this.face([b,y,-depth],[b,h,-depth],[v,h,0],[v,y,0],trim)
    this.face([a,h,-depth],[u,h,0],[v,h,0],[b,h,-depth],trim)
    this.face([u,y,0],[a,y,-depth],[b,y,-depth],[v,y,0],f.soffit)
  }
}
