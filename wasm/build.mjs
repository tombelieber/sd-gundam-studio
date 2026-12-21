import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const manifestPath = path.join(__dirname, 'Cargo.toml')
// Keep Rust build artifacts inside gitignored output/ to keep wasm/ clean.
const targetDir = path.join(repoRoot, 'output', 'wasm-target')
const rawWasmPath = path.join(targetDir, 'wasm32-unknown-unknown', 'release', 'arena_simd.wasm')
const outDir = path.join(repoRoot, 'arena', 'wasm')
const outWasmPath = path.join(outDir, 'arena_simd.wasm')
const MAX_WASM_BYTES = 40 * 1024

function readLebU32(buf, offset) {
  let result = 0
  let shift = 0
  let pos = offset
  while (pos < buf.length) {
    const byte = buf[pos++]
    result |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return { value: result >>> 0, next: pos }
    shift += 7
    if (shift > 35) throw new Error('Invalid LEB128 varuint32 in WASM binary')
  }
  throw new Error('Truncated LEB128 varuint32 in WASM binary')
}

function inspectSimdOpcodes(bytes) {
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error('Invalid WebAssembly magic header')
  }
  let pos = 8
  let codeBytes = 0
  let simdPrefixCount = 0
  while (pos < bytes.length) {
    const sectionId = bytes[pos++]
    const { value: sectionLen, next } = readLebU32(bytes, pos)
    const sectionEnd = next + sectionLen
    if (sectionEnd > bytes.length) throw new Error('Corrupt WASM section length')
    if (sectionId === 10) {
      codeBytes += sectionLen
      for (let i = next; i < sectionEnd; i++) {
        if (bytes[i] === 0xfd) simdPrefixCount++
      }
    }
    pos = sectionEnd
  }
  return { codeBytes, simdPrefixCount }
}

function runCargoBuild() {
  const env = {
    ...process.env,
    RUSTFLAGS: [process.env.RUSTFLAGS, '-C target-feature=+simd128', '-C link-arg=-zstack-size=65536']
      .filter(Boolean)
      .join(' '),
  }
  const res = spawnSync(
    'cargo',
    [
      'build',
      '--manifest-path',
      manifestPath,
      '--release',
      '--target',
      'wasm32-unknown-unknown',
      '--target-dir',
      targetDir,
    ],
    { env, stdio: 'inherit', cwd: repoRoot },
  )
  if (res.status !== 0) {
    throw new Error(`cargo build failed with status ${res.status ?? 'signal'}`)
  }
}

function maybeRunWasmOpt(srcPath, dstPath) {
  const probe = spawnSync('wasm-opt', ['--version'], { stdio: 'ignore' })
  if (probe.status !== 0) return false
  const opt = spawnSync('wasm-opt', ['-O3', '--enable-simd', srcPath, '-o', dstPath], {
    stdio: 'inherit',
  })
  return opt.status === 0
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  runCargoBuild()
  if (!fs.existsSync(rawWasmPath)) {
    throw new Error(`Expected compiled WASM artifact missing: ${rawWasmPath}`)
  }

  const tmpPath = `${outWasmPath}.${process.pid}.tmp`
  const optimized = maybeRunWasmOpt(rawWasmPath, tmpPath)
  if (!optimized) fs.copyFileSync(rawWasmPath, tmpPath)

  const bytes = fs.readFileSync(tmpPath)
  if (bytes.byteLength >= MAX_WASM_BYTES) {
    fs.unlinkSync(tmpPath)
    throw new Error(`arena_simd.wasm exceeds budget: ${bytes.byteLength} >= ${MAX_WASM_BYTES} bytes`)
  }
  const { codeBytes, simdPrefixCount } = inspectSimdOpcodes(bytes)
  if (simdPrefixCount < 20) {
    fs.unlinkSync(tmpPath)
    throw new Error(`Expected genuine v128 SIMD opcodes in code section, found only ${simdPrefixCount}`)
  }

  // Validate instantiation and exported ABI in current runtime.
  const mod = await WebAssembly.compile(bytes)
  const inst = await WebAssembly.instantiate(mod, {})
  const required = [
    'memory',
    'arena_simd_version',
    'arena_simd_features',
    'arena_simd_heap_base',
    'arena_simd_page_bytes',
    'batch_aabb_hit_test',
    'batch_frustum_distance_lod',
    'batch_interpolate_states',
  ]
  for (const name of required) {
    if (!(name in inst.exports)) {
      fs.unlinkSync(tmpPath)
      throw new Error(`Missing required WASM export: ${name}`)
    }
  }

  const heapBase = inst.exports.arena_simd_heap_base()
  const memBytes = inst.exports.memory.buffer.byteLength
  if (heapBase < 1024 || heapBase > memBytes) {
    fs.unlinkSync(tmpPath)
    throw new Error(`Invalid heapBase=${heapBase} for memory=${memBytes}`)
  }

  fs.renameSync(tmpPath, outWasmPath)
  const sha256 = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
  console.log(
    JSON.stringify({
      artifact: path.relative(repoRoot, outWasmPath),
      bytes: bytes.byteLength,
      budgetBytes: MAX_WASM_BYTES,
      codeBytes,
      simdPrefixCount,
      heapBase,
      initialMemoryBytes: memBytes,
      version: inst.exports.arena_simd_version(),
      features: inst.exports.arena_simd_features(),
      wasmOpt: optimized,
      sha256,
    }),
  )
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
