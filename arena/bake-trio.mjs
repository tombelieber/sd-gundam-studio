// Local CLI for baking Trio rigid-hierarchy GLB units into Arena v3 .bin rigs.
// Always accepts source paths via --trio-root or TRIO_ROOT env var; never
// embeds machine-local paths in the public repository.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { bakeRig } from './bake-rig.mjs'

export const TRIO_UNITS = ['destiny', 'infinite-justice', 'legend']

function parseHeader(packed) {
  const data = gunzipSync(packed)
  const headerLen = data.readUInt32LE(0)
  const head = JSON.parse(data.subarray(4, 4 + headerLen).toString('utf8'))
  return { head, uncompressedBytes: data.byteLength }
}

function parseArgs(argv) {
  let trioRoot = process.env.TRIO_ROOT || ''
  let outDir = 'output/trio-baked'
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--trio-root' && argv[i + 1]) trioRoot = argv[++i]
    else if (arg.startsWith('--trio-root=')) trioRoot = arg.slice('--trio-root='.length)
    else if (arg === '--out' && argv[i + 1]) outDir = argv[++i]
    else if (arg.startsWith('--out=')) outDir = arg.slice('--out='.length)
  }
  return { trioRoot, outDir }
}

export async function bakeTrioUnits(trioRoot, outDir = 'output/trio-baked', options = {}) {
  if (!trioRoot) throw Error('Missing trio root directory (pass --trio-root <dir> or set TRIO_ROOT)')
  const resolvedRoot = path.resolve(trioRoot)
  const resolvedOut = path.resolve(outDir)
  fs.mkdirSync(resolvedOut, { recursive: true })
  const units = options.units ?? TRIO_UNITS
  const results = []
  for (const unit of units) {
    const src = path.join(resolvedRoot, unit, 'model.glb')
    if (!fs.existsSync(src)) throw Error(`Missing trio model for "${unit}"`)
    const packed = await bakeRig(src, { profile: 'trio', quiet: true })
    const dest = path.join(resolvedOut, `${unit}.bin`)
    const tmp = `${dest}.${process.pid}`
    fs.writeFileSync(tmp, packed)
    fs.renameSync(tmp, dest)
    const { head, uncompressedBytes } = parseHeader(packed)
    const [lod0, lod1, lod2, lod3] = head.counts.slice(4, 8).map(n => n / 3)
    results.push({
      unit,
      file: `${unit}.bin`,
      bytes: packed.byteLength,
      mb: +(packed.byteLength / (1024 * 1024)).toFixed(2),
      rawMb: +(uncompressedBytes / (1024 * 1024)).toFixed(2),
      links: head.links.length,
      lod0,
      lod1,
      lod2,
      lod3,
      height: +(head.top - head.bottom).toFixed(4)
    })
  }
  return results
}

function printSummary(results) {
  const header = ['Unit', 'MB', 'Links', 'LOD0', 'LOD1', 'LOD2', 'LOD3', 'Height']
  const rows = results.map(r => [
    r.unit,
    r.mb.toFixed(2),
    String(r.links),
    String(r.lod0),
    String(r.lod1),
    String(r.lod2),
    String(r.lod3),
    r.height.toFixed(3)
  ])
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map(row => row[i].length)))
  const fmt = row => row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join('  ')
  console.log(fmt(header))
  console.log(widths.map(w => '-'.repeat(w)).join('  '))
  for (const row of rows) console.log(fmt(row))
  console.log(JSON.stringify(results, null, 2))
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  const { trioRoot, outDir } = parseArgs(process.argv.slice(2))
  const results = await bakeTrioUnits(trioRoot, outDir)
  printSummary(results)
}
