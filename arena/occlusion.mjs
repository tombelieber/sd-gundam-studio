// Bake cosine-weighted ambient visibility at pack time. The local proximity
// term favours seams and undercuts, not a permanent silhouette from an arm
// that will have moved by the next frame. No extra draw or texture at run time.
export function occlusion(positions,normals,faces,hidden,size=896,samples=42){
  const count=positions.length/3
  const shadow=new Float32Array(count),weight=new Float32Array(count)
  const u=new Float32Array(count),v=new Float32Array(count),w=new Float32Array(count)
  const depth=new Float32Array(size*size)
  let radius=0
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<count;i++){
    if(hidden[i])continue
    for(let j=0;j<3;j++){
      const d=positions[3*i+j]
      min[j]=Math.min(min[j],d)
      max[j]=Math.max(max[j],d)
    }
  }
  const [cx,cy,cz]=min.map((d,i)=>(d+max[i])/2)
  for(let i=0;i<count;i++){
    if(hidden[i])continue
    radius=Math.max(radius,(positions[i*3]-cx)**2+(positions[i*3+1]-cy)**2+(positions[i*3+2]-cz)**2)
  }
  const scale=(size*.5-3)/Math.sqrt(radius)
  for(let j=0;j<samples;j++){
    const a=j*2.39996323,y=(j+.5)*2/samples-1
    const r=Math.sqrt(1-y*y),sn=Math.sin(a),cs=Math.cos(a)
    const x=cs*r,z=sn*r
    depth.fill(-Infinity)
    for(let i=0;i<count;i++){
      const dx=(positions[3*i]-cx)*scale,dy=(positions[3*i+1]-cy)*scale,dz=(positions[3*i+2]-cz)*scale
      u[i]=dx*sn-dz*cs+size*.5
      v[i]=dy*r-y*(dx*cs+dz*sn)+size*.5
      w[i]=dx*x+dy*y+dz*z
    }
    for(let i=0;i<faces.length;i+=3){
      const A=faces[i],B=faces[i+1],C=faces[i+2]
      if(hidden[A])continue
      const ax=u[A],ay=v[A],az=w[A]
      const bx=u[B]-ax,by=v[B]-ay,bz=w[B]-az
      const ix=u[C]-ax,iy=v[C]-ay,iz=w[C]-az
      const d=bx*iy-by*ix
      if(Math.abs(d)<.05)continue
      const xmin=Math.ceil(Math.min(ax,u[B],u[C])),xmax=Math.floor(Math.max(ax,u[B],u[C]))
      const ymin=Math.ceil(Math.min(ay,v[B],v[C])),ymax=Math.floor(Math.max(ay,v[B],v[C]))
      for(let yy=ymin;yy<=ymax;yy++){
        const base=yy*size
        for(let xx=xmin;xx<=xmax;xx++){
          const b=((xx-ax)*iy-(yy-ay)*ix)/d,c=((yy-ay)*bx-(xx-ax)*by)/d
          if(b<0||c<0||b+c>1)continue
          const index=base+xx
          depth[index]=Math.max(depth[index],az+b*bz+c*iz)
        }
      }
    }
    for(let i=0;i<count;i++){
      if(hidden[i])continue
      const cosine=(x*normals[i*3]+y*normals[i*3+1]+z*normals[i*3+2])/127
      if(cosine<.09)continue
      const energy=cosine*(1+.38*y)
      weight[i]+=energy
      const behind=depth[Math.round(u[i])+size*Math.round(v[i])]-w[i]-.91/cosine
      if(behind>0)shadow[i]+=energy/(1+behind*behind*.00019)
    }
  }
  // Six bits leave enough precision after interpolation while retaining
  // runs of unoccluded vertices in the compressed stream.
  return Uint8Array.from(shadow,(a,i)=>weight[i]?Math.round(63*Math.max(0,1-a/weight[i]))*4:252)
}
