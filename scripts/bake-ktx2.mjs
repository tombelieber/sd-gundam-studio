import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveArenaCacheDir } from './harness-lib.mjs'

export const KTX2_MAGIC = Uint8Array.of(
  0xAB, 0x4B, 0x54, 0x58, 0x20, 0x32, 0x30, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A
)

export const DEFAULT_UASTC_LEVEL = 2
export const DEFAULT_UASTC_RDO_LAMBDA = 2.5
export const DEFAULT_ETC1S_QUALITY = 192
export const DEFAULT_ETC1S_COMP_LEVEL = 2
export const ENCODER_PROFILE = 'hybrid-uastc-l2-rdo2.5-etc1s-q192-mipmap-srgb-yflip-mult4-v2'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function hasKtx2Magic(bytes) {
  if (!bytes || bytes.byteLength < KTX2_MAGIC.length) return false
  const view = bytes instanceof Uint8Array
    ? bytes
    : ArrayBuffer.isView(bytes)
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes)
  for (let i = 0; i < KTX2_MAGIC.length; i++) {
    if (view[i] !== KTX2_MAGIC[i]) return false
  }
  return true
}

function commandWorks(bin, args) {
  try {
    const res = spawnSync(bin, args, { stdio: 'ignore' })
    return res.status === 0
  } catch {
    return false
  }
}

export function hasBasisu(bin = 'basisu') {
  return commandWorks(bin, ['-version'])
}

export function hasFfmpeg(bin = 'ffmpeg') {
  return commandWorks(bin, ['-version'])
}

export function hasFfprobe(bin = 'ffprobe') {
  return commandWorks(bin, ['-version'])
}

function probeDimensions(file, ffprobeBin = 'ffprobe') {
  const out = execFileSync(
    ffprobeBin,
    [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,pix_fmt',
      '-of', 'csv=p=0',
      file
    ],
    { encoding: 'utf8' }
  ).trim()
  const [wStr, hStr, pixFmt = ''] = out.split(',')
  const width = Number.parseInt(wStr, 10)
  const height = Number.parseInt(hStr, 10)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Unable to read image dimensions for ${path.basename(file)}: ${out}`)
  }
  return { width, height, pixFmt }
}

function alignMultipleOf4(n) {
  return Math.max(4, Math.floor(n / 4) * 4)
}

function webpHasAlpha(bytes) {
  // Fast RIFF VP8X/ALPH inspection so opaque assets encode RGB (allowing 4bpp ETC2/BC1 fallback)
  // while alpha assets keep full RGBA.
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const buf = Buffer.from(view.buffer, view.byteOffset, view.byteLength)
  const vp8x = buf.indexOf('VP8X')
  if (vp8x >= 0 && vp8x + 8 < buf.length && (buf[vp8x + 8] & 0x10) !== 0) return true
  return buf.indexOf('ALPH') >= 0
}

export function computeKtx2CacheKey(sourceHash, options = {}) {
  const mode = options.mode === 'etc1s' ? 'etc1s' : 'uastc'
  const profile = JSON.stringify({
    encoder: ENCODER_PROFILE,
    mode,
    flipY: options.flipY !== false,
    level: mode === 'uastc' ? (options.level ?? DEFAULT_UASTC_LEVEL) : undefined,
    rdoLambda: mode === 'uastc' ? (options.rdoLambda ?? DEFAULT_UASTC_RDO_LAMBDA) : undefined,
    quality: mode === 'etc1s' ? (options.quality ?? DEFAULT_ETC1S_QUALITY) : undefined,
    compLevel: mode === 'etc1s' ? (options.compLevel ?? DEFAULT_ETC1S_COMP_LEVEL) : undefined,
    srgb: options.srgb !== false,
    mipmap: options.mipmap !== false
  })
  return sha256(`${sourceHash}|${profile}`)
}

export function mipChainCount(width, height) {
  return Math.floor(Math.log2(Math.max(1, width, height))) + 1
}

export function estimateCompressedMipBytes(width, height, bytesPerBlock = 16, mipmaps = true) {
  let w = Math.max(1, width)
  let h = Math.max(1, height)
  let total = 0
  for (;;) {
    total += Math.ceil(w / 4) * Math.ceil(h / 4) * bytesPerBlock
    if (!mipmaps || (w === 1 && h === 1)) break
    w = Math.max(1, w >> 1)
    h = Math.max(1, h >> 1)
  }
  return total
}

export function estimateRgba8MipBytes(width, height, mipmaps = true) {
  let w = Math.max(1, width)
  let h = Math.max(1, height)
  let total = 0
  for (;;) {
    total += w * h * 4
    if (!mipmaps || (w === 1 && h === 1)) break
    w = Math.max(1, w >> 1)
    h = Math.max(1, h >> 1)
  }
  return total
}

export function bakeTextureToKtx2({
  srcPath,
  sourceHash,
  cacheDir,
  label = path.basename(srcPath),
  mode = 'uastc',
  flipY = true,
  level = DEFAULT_UASTC_LEVEL,
  rdoLambda = DEFAULT_UASTC_RDO_LAMBDA,
  quality = DEFAULT_ETC1S_QUALITY,
  compLevel = DEFAULT_ETC1S_COMP_LEVEL,
  srgb = true,
  mipmap = true,
  basisuBin = 'basisu',
  ffmpegBin = 'ffmpeg',
  ffprobeBin = 'ffprobe'
}) {
  if (!srcPath || !cacheDir) throw new Error('bakeTextureToKtx2 requires srcPath and cacheDir')
  const srcBytes = fs.readFileSync(srcPath)
  const actualHash = sha256(srcBytes)
  if (sourceHash && actualHash !== sourceHash) {
    throw new Error(`Unapproved arena asset ${path.basename(srcPath)}`)
  }
  fs.mkdirSync(cacheDir, { recursive: true })
  const cacheKey = computeKtx2CacheKey(actualHash, { mode, flipY, level, rdoLambda, quality, compLevel, srgb, mipmap })
  const cachedPath = path.join(cacheDir, `${cacheKey}.ktx2`)
  const metaPath = path.join(cacheDir, `${cacheKey}.json`)

  if (fs.existsSync(cachedPath)) {
    const cachedBytes = fs.readFileSync(cachedPath)
    if (hasKtx2Magic(cachedBytes)) {
      let meta = null
      if (fs.existsSync(metaPath)) {
        try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) } catch {}
      }
      return {
        label,
        path: cachedPath,
        bytes: cachedBytes,
        cacheKey,
        cached: true,
        sourceBytes: srcBytes.byteLength,
        width: meta?.width ?? null,
        height: meta?.height ?? null,
        origWidth: meta?.origWidth ?? null,
        origHeight: meta?.origHeight ?? null,
        hasAlpha: meta?.hasAlpha ?? webpHasAlpha(srcBytes),
        resized: meta?.resized ?? false
      }
    }
  }

  const orig = probeDimensions(srcPath, ffprobeBin)
  const width = alignMultipleOf4(orig.width)
  const height = alignMultipleOf4(orig.height)
  const resized = width !== orig.width || height !== orig.height
  const hasAlpha = webpHasAlpha(srcBytes) || orig.pixFmt.includes('a')

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ktx2-bake-'))
  try {
    const stem = path.basename(srcPath, path.extname(srcPath)).replace(/[^a-zA-Z0-9_-]/g, '_') || 'tex'
    const pngPath = path.join(tmpDir, `${stem}.png`)
    const outPath = path.join(tmpDir, `${stem}.ktx2`)

    const ffArgs = ['-y', '-loglevel', 'error', '-i', srcPath]
    if (resized) {
      ffArgs.push('-vf', `scale=${width}:${height}:flags=lanczos`)
    }
    ffArgs.push('-pix_fmt', hasAlpha ? 'rgba' : 'rgb24', pngPath)
    execFileSync(ffmpegBin, ffArgs, { stdio: ['ignore', 'pipe', 'inherit'] })

    const basisuArgs = mode === 'etc1s'
      ? [
          '-ktx2',
          '-q', String(quality),
          '-comp_level', String(compLevel),
          srgb ? '-srgb' : '-linear',
          '-file', pngPath,
          '-output_path', tmpDir
        ]
      : [
          '-ktx2',
          '-uastc',
          '-uastc_level', String(level),
          '-uastc_rdo_l', String(rdoLambda),
          srgb ? '-srgb' : '-linear',
          '-file', pngPath,
          '-output_path', tmpDir
        ]
    if (mipmap) basisuArgs.push('-mipmap')
    if (flipY) basisuArgs.push('-y_flip')

    execFileSync(basisuBin, basisuArgs, { stdio: ['ignore', 'pipe', 'pipe'] })

    const ktx2Bytes = fs.readFileSync(outPath)
    if (!hasKtx2Magic(ktx2Bytes)) {
      throw new Error(`Encoded file for ${label} failed KTX2 magic check`)
    }

    const nonce = `${process.pid}.${Math.random().toString(36).slice(2, 8)}`
    const tmpDest = `${cachedPath}.${nonce}`
    fs.writeFileSync(tmpDest, ktx2Bytes)
    fs.renameSync(tmpDest, cachedPath)

    const meta = {
      label,
      cacheKey,
      sourceHash: actualHash,
      sourceBytes: srcBytes.byteLength,
      ktx2Bytes: ktx2Bytes.byteLength,
      origWidth: orig.width,
      origHeight: orig.height,
      width,
      height,
      resized,
      hasAlpha,
      mode,
      flipY,
      srgb,
      mipmap,
      level,
      rdoLambda,
      quality,
      compLevel,
      encoderProfile: ENCODER_PROFILE
    }
    const tmpMeta = `${metaPath}.${nonce}`
    fs.writeFileSync(tmpMeta, JSON.stringify(meta, null, 2))
    fs.renameSync(tmpMeta, metaPath)

    return {
      label,
      path: cachedPath,
      bytes: ktx2Bytes,
      cacheKey,
      cached: false,
      sourceBytes: srcBytes.byteLength,
      width,
      height,
      origWidth: orig.width,
      origHeight: orig.height,
      hasAlpha,
      resized
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

export const CORE_TEXTURES = Object.freeze([
  { key: 'sky', file: 'sky.webp', hash: '3d3cf519c19477b64ec0d2b0fec796db2dee80aa384f39133c7e8dec6004f94d' },
  { key: 'pavement', file: 'pavement.webp', hash: 'ea99dc0b84e67f2b21b4ab9390256892f91ec31c7add59c05889a08cd634298d' }
])

export async function bakeArenaKtx2({
  assetsDir,
  geography,
  cacheDir = path.join(resolveArenaCacheDir(), 'ktx2'),
  flipY = true,
  level = DEFAULT_UASTC_LEVEL,
  rdoLambda = DEFAULT_UASTC_RDO_LAMBDA,
  basisuBin = 'basisu',
  ffmpegBin = 'ffmpeg',
  ffprobeBin = 'ffprobe',
  logger = console
} = {}) {
  if (!hasBasisu(basisuBin) || !hasFfmpeg(ffmpegBin) || !hasFfprobe(ffprobeBin)) {
    logger?.warn?.('[ktx2] basisu/ffmpeg/ffprobe unavailable — skipping KTX2 bake, keeping WebP fallback.')
    return null
  }
  const geo = geography ?? JSON.parse(fs.readFileSync(path.resolve('arena/geography.json'), 'utf8'))
  const results = { sky: null, pavement: null, ortho: {}, items: [] }

  for (const spec of CORE_TEXTURES) {
    const srcPath = path.join(assetsDir, spec.file)
    const entry = bakeTextureToKtx2({
      srcPath,
      sourceHash: spec.hash,
      cacheDir,
      label: spec.key,
      mode: 'uastc',
      flipY,
      level,
      rdoLambda,
      srgb: true,
      mipmap: true,
      basisuBin,
      ffmpegBin,
      ffprobeBin
    })
    results[spec.key] = entry
    results.items.push(entry)
  }

  for (const [key, spec] of Object.entries(geo.ortho || {})) {
    if (!/^[0-9a-f]{64}$/.test(spec.hash)) throw new Error(`Invalid geography key for ortho.${key}`)
    const srcPath = path.join(assetsDir, 'hk', `${spec.hash}.webp`)
    const entry = bakeTextureToKtx2({
      srcPath,
      sourceHash: spec.hash,
      cacheDir,
      label: `ortho.${key}`,
      mode: 'etc1s',
      flipY,
      quality: DEFAULT_ETC1S_QUALITY,
      compLevel: DEFAULT_ETC1S_COMP_LEVEL,
      srgb: true,
      mipmap: true,
      basisuBin,
      ffmpegBin,
      ffprobeBin
    })
    results.ortho[key] = entry
    results.items.push(entry)
  }

  return results
}

function parseCliArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--assets' && argv[i + 1]) opts.assetsDir = path.resolve(argv[++i])
    else if (arg === '--cache' && argv[i + 1]) opts.cacheDir = path.resolve(argv[++i])
    else if (arg === '--level' && argv[i + 1]) opts.level = Number.parseInt(argv[++i], 10)
    else if (arg === '--rdo-lambda' && argv[i + 1]) opts.rdoLambda = Number.parseFloat(argv[++i])
    else if (arg === '--no-flip-y') opts.flipY = false
    else if (arg === '--json') opts.json = true
  }
  return opts
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2))
  const assetsDir = opts.assetsDir || path.resolve(process.env.STUDIO_ARENA || 'public-arena')
  const cacheDir = opts.cacheDir || path.join(resolveArenaCacheDir(), 'ktx2')
  const baked = await bakeArenaKtx2({
    assetsDir,
    cacheDir,
    flipY: opts.flipY !== false,
    level: Number.isFinite(opts.level) ? opts.level : DEFAULT_UASTC_LEVEL,
    rdoLambda: Number.isFinite(opts.rdoLambda) ? opts.rdoLambda : DEFAULT_UASTC_RDO_LAMBDA
  })
  if (!baked) process.exit(0)
  const summary = baked.items.map(item => {
    const w = item.width || 0
    const h = item.height || 0
    const rgbaBytes = estimateRgba8MipBytes(w, h, true)
    const astcBytes = estimateCompressedMipBytes(w, h, 16, true)
    const etc2RgbBytes = item.hasAlpha ? astcBytes : estimateCompressedMipBytes(w, h, 8, true)
    return {
      label: item.label,
      cached: item.cached,
      orig: `${item.origWidth}x${item.origHeight}`,
      encoded: `${w}x${h}`,
      resized: item.resized,
      hasAlpha: item.hasAlpha,
      webpKB: +(item.sourceBytes / 1024).toFixed(1),
      ktx2KB: +(item.bytes.byteLength / 1024).toFixed(1),
      rgba8MipsMB: +(rgbaBytes / 1048576).toFixed(2),
      astc4x4MipsMB: +(astcBytes / 1048576).toFixed(2),
      etc2RgbMipsMB: +(etc2RgbBytes / 1048576).toFixed(2),
      vramSavingPct: rgbaBytes > 0 ? +(((rgbaBytes - astcBytes) / rgbaBytes) * 100).toFixed(1) : 0
    }
  })
  if (opts.json) {
    console.log(JSON.stringify({ cacheDir, encoderProfile: ENCODER_PROFILE, summary }, null, 2))
  } else {
    console.table(summary)
    const totWebp = baked.items.reduce((s, i) => s + i.sourceBytes, 0)
    const totKtx2 = baked.items.reduce((s, i) => s + i.bytes.byteLength, 0)
    const totRgba = summary.reduce((s, i) => s + i.rgba8MipsMB, 0)
    const totAstc = summary.reduce((s, i) => s + i.astc4x4MipsMB, 0)
    console.log(
      `Total: WebP ${(totWebp / 1048576).toFixed(2)} MB | KTX2 ${(totKtx2 / 1048576).toFixed(2)} MB | ` +
      `VRAM RGBA8+mips ${totRgba.toFixed(2)} MB -> ASTC4x4/BC7+mips ${totAstc.toFixed(2)} MB ` +
      `(${(((totRgba - totAstc) / totRgba) * 100).toFixed(1)}% saved)`
    )
  }
}
