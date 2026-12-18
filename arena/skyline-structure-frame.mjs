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

  set(batch,x,z,ux,uz,seed,cut) {
    this.batch=batch
    this.x=x
    this.z=z
    this.ux=ux
    this.uz=uz
    this.seed=seed
    this.cut=cut
    return this
  }

  quad(au,ay,ad, bu,by,bd, cu,cy,cd, du,dy,dd, style) {
    const {x,z,ux,uz} = this
    this.batch.panel(
      x+au*ux-ad*uz,ay,z+au*uz+ad*ux,
      x+bu*ux-bd*uz,by,z+bu*uz+bd*ux,
      x+cu*ux-cd*uz,cy,z+cu*uz+cd*ux,
      x+du*ux-dd*uz,dy,z+du*uz+dd*ux,
      style,this.seed,this.cut)
  }

  face(a,b,c,d,style) {
    this.quad(a[0],a[1],a[2], b[0],b[1],b[2], c[0],c[1],c[2], d[0],d[1],d[2], style)
  }

  front(u,v,d,y,h,style) {
    this.quad(u,y,d, u,h,d, v,h,d, v,y,d, style)
  }

  deck(u,v,a,b,y,style) {
    this.quad(u,y,a, u,y,b, v,y,b, v,y,a, style)
  }

  // Provide a non-zero underside only for overhangs. A detached volume
  // also needs the back wall, while an attached fin needs only the returns.
  box(u,v,a,b,y,h,style,cap=style,back=false,underside=0) {
    if (u>=v || a>=b || y>=h) return
    this.front(u,v,a,y,h,style)
    this.quad(v,y,a, v,h,a, v,h,b, v,y,b, style)
    this.quad(u,y,b, u,h,b, u,h,a, u,y,a, style)
    if (back) this.front(v,u,b,y,h,style)
    if (cap) this.deck(u,v,a,b,h,cap)
    if (underside) this.deck(u,v,b,a,y,underside)
  }

  // Folded metal cover with diagonal cheeks, typical of cooling plant,
  // bay windows and the projecting hoods above Hong Kong shop fronts.
  bay(u,v,depth,y,h,style,trim=f.alloy,bevel=.08) {
    const lip=Math.min((v-u)*.22,bevel)
    const a=u+lip, b=v-lip
    const nd=-depth
    this.front(a,b,nd,y,h,style)
    this.quad(u,y,0, u,h,0, a,h,nd, a,y,nd, trim)
    this.quad(b,y,nd, b,h,nd, v,h,0, v,y,0, trim)
    this.quad(a,h,nd, u,h,0, v,h,0, b,h,nd, trim)
    this.quad(u,y,0, a,y,nd, b,y,nd, v,y,0, f.soffit)
  }
}
