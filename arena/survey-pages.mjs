// Keep the original triangle sequence. A range of consecutive triangles can
// be hidden at either end of a district without copying or changing its index
// buffer, splitting the draw, or changing the geometry used for a collapse.
export const pageSize=3*256

// Run alongside mesh decompression in the streaming worker. Bounds are in
// the same normalized uint16 coordinates as the interleaved positions.
export function surveyPages(positions,indices) {
  if (indices.length<pageSize*16) return
  const pages=new Uint16Array(6*Math.ceil(indices.length/pageSize))
  for(let i=0,offset=0;i<indices.length;offset+=6) {
    const end=Math.min(i+pageSize,indices.length)
    let ax=65535,ay=65535,az=65535,bx=0,by=0,bz=0
    for(;i<end;i++) {
      const k=indices[i]*6
      const x=positions[k],y=positions[k+1],z=positions[k+2]
      if(x===undefined) return
      ax=Math.min(x,ax);ay=Math.min(y,ay);az=Math.min(z,az)
      bx=Math.max(x,bx);by=Math.max(y,by);bz=Math.max(z,bz)
    }
    pages[offset]=ax;pages[offset+1]=ay;pages[offset+2]=az
    pages[offset+3]=bx;pages[offset+4]=by;pages[offset+5]=bz
  }
  return pages
}
