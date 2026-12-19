/*! 3D Visualisation Map. © The Government of the Hong Kong Special
 * Administrative Region, Lands Department and relevant organisations.
 * Source: CSDI Portal, https://portal.csdi.gov.hk/csdi-webpage/doc/TNC
 * Simplified horizontal sections of the shipped survey. Coordinates in
 * game units. Each row starts with the upper elevation of its band. */
// Retain the original podium footprint and fixed damage IDs. Above a
// setback the subtracted space is real air, including the Bank's sloping
// shoulders and the narrowing fins at the top of Two IFC.
export const sections = {
  ifc: [
    [13],
    [45,-155.45,127.84,-154.79,125.39,-152.06,121.07,-150.33,119.61,-148.13,120.13,-143.54,122.98,-142.09,124.72,-142.63,126.97,-145.48,131.52,-147.22,132.98,-149.4,132.43,-154,129.58],
    [57,-155.2,127.79,-154.79,125.39,-152.06,121.07,-150.28,119.85,-148.13,120.13,-143.89,122.69,-142.36,124.76,-142.63,126.93,-145.48,131.51,-147.26,132.7,-149.4,132.43,-154,129.58],
    [67,-154.96,127.72,-154.45,125.3,-152.3,121.76,-150.21,120.11,-147.77,120.58,-143.66,123.19,-142.57,124.84,-142.87,126.77,-145.72,131.36,-147.34,132.45,-149.43,132.1,-153.43,129.68],
    [73,-154.35,127.59,-154.31,126.01,-151.95,122.02,-150.07,120.7,-148.01,120.97,-144.51,123.11,-143.18,124.98,-143.44,127.04,-145.59,130.53,-147.47,131.87,-149.53,131.6,-153.03,129.46],
    [75.6,-154.23,126.07,-151.76,121.94,-149.96,121.15,-148.07,121.06,-144.43,123.31,-143.62,125.08,-143.52,126.99,-145.77,130.62,-147.58,131.42,-149.48,131.51,-153.11,129.27],
    [78,-153.55,125.87,-150.91,121.77,-148.35,121.5,-144.72,123.78,-143.98,126.63,-145.97,130,-146.79,130.69,-148.68,131.3,-153.17,128.25],
    [79.6,-153,126.38,-150.91,122.89,-148.91,122.08,-144.94,124.53,-144.59,126.23,-146.98,130.09,-148.73,130.42,-152.55,128],
    [80.7,-152.71,126.49,-150.49,123.09,-149.16,122.41,-145.09,124.78,-144.92,126.05,-147.21,129.88,-148.54,130.2,-152.39,127.75],
    [81.4,-152.1,126.27,-150.26,123.29,-148.71,123.01,-145.81,124.79,-145.43,126.29,-147.28,129.26,-148.81,129.55,-151.74,127.69],
  ],
  icc: [
    [20],
    [64,-137.26,-274.37,-130.12,-281.98,-129.06,-282.11,-121.41,-275.03,-121.32,-273.91,-128.43,-266.3,-129.5,-266.16,-137.12,-273.3],
    [84,-136.6,-274.58,-130.29,-281.32,-128.85,-281.46,-122.04,-275.23,-121.97,-273.7,-128.27,-266.96,-129.71,-266.82,-136.46,-273.14],
    [91,-136.2,-274.71,-130.41,-280.88,-128.72,-281.05,-122.53,-275.25,-122.38,-273.57,-128.17,-267.37,-129.84,-267.22,-136.04,-273.04],
    [95.8,-135.9,-274.8,-130.5,-280.57,-128.63,-280.75,-122.82,-275.32,-122.67,-273.48,-128.1,-267.67,-129.94,-267.52,-135.75,-272.96],
  ],
  bank: [
    [25.9],
    [27.2,-107.97,263.51,-104.81,254.09,-95.14,256.33,-97.99,266.34],
    [28.6,-107.97,263.51,-103.78,255.94,-95.14,256.33,-97.99,266.34],
    [30,-107.97,263.51,-102.75,257.78,-95.14,256.33,-97.99,266.34],
    [31.2,-107.97,263.51,-102,259.14,-95.14,256.33,-97.99,266.34],
    [36.4,-107.97,263.51,-95.14,256.33,-97.99,266.33],
    [37.8,-107.97,263.51,-95.87,256.73,-97.99,266.33],
    [39.2,-107.97,263.51,-97.85,257.84,-97.99,266.33],
    [40.6,-107.97,263.51,-99.58,258.81,-97.99,266.33],
    [41.6,-107.97,263.51,-100.94,259.58,-97.99,266.33],
    [57.2,-107.97,263.51,-101.57,259.93,-97.99,266.33],
    [58.4,-106.99,262.96,-101.57,259.93,-98.54,265.35],
    [59.4,-105.77,262.28,-101.57,259.93,-99.23,264.13],
    [60.4,-104.54,261.59,-101.57,259.93,-99.91,262.9],
    [62.38,-103.76,261.28,-101.57,259.93,-100.47,262.27],
    [63.2,-103.75,261.2,-102.55,260.51,-101.11,260.8,-100.42,262.05,-100.42,262.28,-103.75,261.46],
  ],
}

for(const rows of Object.values(sections)) {
  let low=-Infinity
  for(let i=0;i<rows.length;i++) {
    const [high,...pairs]=rows[i]
    const outline=[]
    for(let j=0;j<pairs.length;j+=2) outline.push([pairs[j],pairs[j+1]])
    rows[i]={low,high,outline}
    low=high
  }
}

// The two aerials are separate. A convex hull of the whole upper slice
// would put a ten-unit-high invisible wall between them.
for(const [x,z] of [[-103.64,261.33],[-100.55,262.22]]) {
  const r=.105
  sections.bank.push({low:63.2,high:72.48,outline:[[x-r,z-r],[x+r,z-r],[x+r,z+r],[x-r,z+r]]})
}

// The floor query and the projectile test share the same setbacks.
export function roofAtProfile(bands,x,z,pad) {
  outer:for(let i=bands.length-1;i>=0;i--) {
    const {outline,high}=bands[i]
    for(let j=outline.length-1,k=0;k<outline.length;j=k++) {
      const a=outline[j], b=outline[k], nx=a[1]-b[1], nz=b[0]-a[0]
      if((x-a[0])*nx+(z-a[1])*nz+pad*(Math.abs(nx)+Math.abs(nz))< -1e-9) continue outer
    }
    return high
  }
  return -Infinity
}

// Clip against the convex survey bands after the cheap slab rejection.
// Everything lies inside the original grid so no route or cell is renumbered.
export function profileTime(bands,x,y,z,dx,dy,dz,start=0,stop=1,pad=0) {
  let first=Infinity
  for(const {low,high,outline} of bands) {
    let t=start,end=Math.min(stop,first)
    if(dy===0) {
      if(y<low-pad || y>high+pad) continue
    } else {
      t=Math.max(t,((dy>0?low-pad:high+pad)-y)/dy)
      end=Math.min(end,((dy>0?high+pad:low-pad)-y)/dy)
    }
    if(t>end+1e-9) continue
    for(let j=outline.length-1,i=0;i<outline.length;j=i++) {
      const a=outline[j], b=outline[i], nx=a[1]-b[1], nz=b[0]-a[0]
      const offset=(x-a[0])*nx+(z-a[1])*nz+pad*(Math.abs(nx)+Math.abs(nz)), speed=dx*nx+dz*nz
      if(speed>0) t=Math.max(t,-offset/speed)
      else if(speed<0) end=Math.min(end,-offset/speed)
      else if(offset< -1e-9) {t=Infinity;break}
      if(t>end+1e-9) break
    }
    if(t<=end+1e-9) first=Math.min(first,t,stop)
  }
  return first
}
