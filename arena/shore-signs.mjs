import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from 'three'

// The lamp batch carries the lit fascia of each ferry gate. There is one
// white row for plain lights, then numbered rows for piers 2 through 10.
function signSheet() {
  const sheet = globalThis.document?.createElement('canvas')
    ?? (typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(768,1664))
  if (!sheet) return null
  sheet.width = 768
  sheet.height = 1664
  const paint = sheet.getContext('2d')
  if (!paint) return null
  paint.fillStyle = '#fff'
  paint.fillRect(0,0,768,1664)
  paint.textAlign = 'center'
  paint.textBaseline = 'middle'
  for (let number = 2; number <= 10; number++) {
    const top = (number - 1) * 102
    paint.fillStyle = number >= 7 ? '#10312f' : '#103246'
    paint.fillRect(0,top,768,102)
    paint.fillStyle = '#cbb88b'
    paint.fillRect(3,top+6,762,3)
    paint.fillRect(3,top+93,762,3)
    paint.fillStyle = '#efe9d2'
    paint.fillRect(330,top+9,108,84)
    paint.fillStyle = '#142933'
    paint.font = '900 77px "Helvetica Neue",Arial,sans-serif'
    paint.fillText(number.toString(),384,top+56,92)
    paint.fillStyle = '#fffcde'
    paint.font = '700 55px "PingFang HK","Microsoft JhengHei",sans-serif'
    paint.fillText('中 環 碼 頭',166,top+54,284)
    paint.font = '800 38px "Helvetica Neue",Arial,sans-serif'
    paint.fillText('CENTRAL PIER',601,top+55,286)
  }
  dial(paint)
  marquee(paint)
  const texture = new CanvasTexture(sheet)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return releaseImageOnUpload(texture)
}

// Keep all four faces identical. This dial is a separate lens set inside
// a cast bezel, so its porcelain can stay lit after dark.
function dial(ctx) {
  ctx.save()
  ctx.translate(384,1280)
  ctx.clearRect(-258,-256,516,512)
  const face = ctx.createRadialGradient(-45,-82,20,0,0,240)
  face.addColorStop(0,'#fffeef')
  face.addColorStop(.9,'#f5f0de')
  face.addColorStop(1,'#c6bda0')
  ctx.fillStyle = face
  ctx.strokeStyle = '#24252a'
  for (const [r,w] of [[240,6],[172,5]]) {
    ctx.beginPath()
    ctx.arc(0,0,r,0,Math.PI*2)
    if (r===240) ctx.fill()
    ctx.lineWidth = w
    ctx.stroke()
  }
  ctx.fillStyle = '#18191e'
  ctx.font = 'bold 40px Georgia, serif'
  const hour = ['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI']
  for (let i=0;i<60;i++) {
    const major = i%5===0
    ctx.fillRect(major ? -3 : -1,-238,major ? 6 : 2,major ? 14 : 6)
    if (major) ctx.fillText(hour[i/5],0,-198,79)
    ctx.rotate(Math.PI/30)
  }
  for(const [angle,length,w] of [[-1.07,138,12],[1.05,193,8]]) {
    ctx.save()
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.moveTo(-w,31)
    ctx.lineTo(-w,-length*.55)
    ctx.lineTo(-w*1.51,-length*.71)
    ctx.lineTo(0,-length)
    ctx.lineTo(w*1.51,-length*.71)
    ctx.lineTo(w,-length*.55)
    ctx.lineTo(w,31)
    ctx.fill()
    ctx.restore()
  }
  ctx.beginPath()
  ctx.arc(0,0,17,0,Math.PI*2)
  ctx.fill()
  ctx.restore()
}

function marquee(ctx){
  ctx.save()
  ctx.fillStyle='#e8dfcb'
  ctx.fillRect(0,1536,768,128)
  ctx.fillStyle='#bc382b'
  ctx.font='bold 51px "PingFang HK","Microsoft JhengHei",sans-serif'
  ctx.fillText('中   環   碼   頭',384,1576)
  ctx.font='900 45px "Helvetica Neue",sans-serif'
  ctx.fillText('C E N T R A L    P I E R',384,1630)
  ctx.restore()
}

export function quayLights() {
  const sheet = signSheet()
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const material = new WebGPU.MeshBasicNodeMaterial({ map: sheet, alphaTest: 0.5 })
    if (sheet) {
      const gate = TSL.attribute('gate', 'float')
      const baseUV = TSL.uv()
      const nLocal = TSL.normalLocal
      const remappedUV = TSL.select(
        gate.equal(11),
        TSL.vec2(baseUV.x.sub(0.5).mul(0.646).add(0.5), TSL.float(1).sub(TSL.float(1528).sub(baseUV.y.mul(496)).div(1664))),
        TSL.select(
          gate.equal(12),
          TSL.vec2(baseUV.x, TSL.float(1).sub(TSL.float(1660).sub(baseUV.y.mul(120)).div(1664))),
          TSL.select(
            gate.greaterThan(1).and(TSL.abs(nLocal.z).greaterThan(0.9)),
            TSL.vec2(baseUV.x, TSL.float(1).sub(gate.sub(1).mul(102).add(97).sub(baseUV.y.mul(92)).div(1664))),
            TSL.vec2(0.5, 0.975)
          )
        )
      ).toVarying('vSignUV')
      const sampled = TSL.texture(sheet, remappedUV)
      const col = sampled.rgb.mul(TSL.materialColor.rgb)
      const gain = TSL.select(
        remappedUV.y.lessThan(0.375),
        TSL.max(1.0, TSL.materialColor.r.mul(1.48)),
        TSL.select(remappedUV.y.lessThan(0.95), TSL.max(1.0, TSL.materialColor.r.mul(0.73)), TSL.float(1.0))
      )
      material.colorNode = TSL.vec4(col.div(gain), sampled.a)
    }
    return material
  }
  const material = new MeshBasicMaterial({ map: sheet, alphaTest:.5 })
  if (material.map) {
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float gate;\n' + shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        if (gate == 11.) {
          vMapUv = vec2(.5+(uv.x-.5)*.646, 1.-(1528.-496.*uv.y)/1664.);
        } else if (gate == 12.) {
          vMapUv = vec2(uv.x, 1.-(1660.-120.*uv.y)/1664.);
        } else if (gate > 1. && abs(normal.z) > .9) {
          vMapUv.y = 1. - ((gate - 1.) * 102. + 97. - uv.y * 92.) / 1664.;
        } else {
          vMapUv = vec2(.5, .975);
        }
      `)
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        // Keep the backlit glazing readable under the lamp batch's night gain.
        if (vMapUv.y < .375) outgoingLight /= max(1., 1.48 * diffuse.r);
        else if (vMapUv.y < .95) outgoingLight /= max(1., .73 * diffuse.r);
        #include <opaque_fragment>
      `)
    }
  }
  return material
}
