const encoder = new TextEncoder()

/** Align a byte length upward to the next 4-byte boundary. */
export const align4 = bytes => (bytes + 3) & ~3

/**
 * Pad UTF-8 JSON header bytes with trailing ASCII spaces so (4 + headerLen)
 * stays 4-byte aligned for zero-copy TypedArray views over binary payloads.
 */
export function padJsonHeader(jsonText) {
  const raw = encoder.encode(jsonText)
  const paddedLength = align4(4 + raw.byteLength) - 4
  if (paddedLength === raw.byteLength) return raw
  const padded = new Uint8Array(paddedLength)
  padded.set(raw)
  padded.fill(0x20, raw.byteLength)
  return padded
}

/**
 * Zero-copy mmap-style TypedArray view directly into `buffer` when aligned,
 * falling back to a minimal aligned copy only for unaligned legacy payloads.
 */
export function viewTypedArray(Type, buffer, byteOffset, length) {
  const elemBytes = Type.BYTES_PER_ELEMENT
  const byteLength = length * elemBytes
  if (!Number.isInteger(byteOffset) || !Number.isInteger(length) ||
      byteOffset < 0 || length < 0 || byteOffset + byteLength > buffer.byteLength) {
    throw new RangeError('Binary view out of bounds')
  }
  if (byteOffset % elemBytes === 0) return new Type(buffer, byteOffset, length)
  const aligned = new Type(length)
  new Uint8Array(aligned.buffer).set(new Uint8Array(buffer, byteOffset, byteLength))
  return aligned
}

/**
 * Allocate one contiguous ArrayBuffer slab and return 4-byte-aligned TypedArray
 * views for each `[Type, length]` spec so related mesh streams stay cache-local.
 */
export function createArenaSlab(specs) {
  const offsets = new Array(specs.length)
  let totalBytes = 0
  for (let i = 0; i < specs.length; i++) {
    const [Type, length] = specs[i]
    const align = Math.max(4, Type.BYTES_PER_ELEMENT)
    totalBytes = (totalBytes + align - 1) & ~(align - 1)
    offsets[i] = totalBytes
    totalBytes += length * Type.BYTES_PER_ELEMENT
  }
  const buffer = new ArrayBuffer(align4(totalBytes))
  const views = new Array(specs.length)
  for (let i = 0; i < specs.length; i++) {
    const [Type, length] = specs[i]
    views[i] = new Type(buffer, offsets[i], length)
  }
  return { buffer, views }
}

/** Fast scalar fixed-point Int16 dequantization (exact bit parity for power-of-2 scales). */
export function dequantizeInt16(src, dst, invScale = 1 / 1024) {
  for (let i = 0, n = src.length; i < n; i++) dst[i] = src[i] * invScale
  return dst
}

/** Mark only the active `[0, count)` element slice for GPU bufferSubData upload. */
export function uploadRange(attr, count) {
  if (!attr || count <= 0) return false
  attr.clearUpdateRanges?.()
  attr.addUpdateRange?.(0, count)
  attr.needsUpdate = true
  return true
}

/** Sync a WebGPU StorageBufferAttribute mirror when an InstancedMesh matrix updates. */
export function syncInstStorage(mesh, count) {
  const st = mesh?.userData?._wgInstStorage
  if (!st || !mesh?.instanceMatrix) return false
  if (st.array !== mesh.instanceMatrix.array) st.array = mesh.instanceMatrix.array
  if (Number.isFinite(count) && count > 0) return uploadRange(st, count)
  st.clearUpdateRanges?.()
  st.needsUpdate = true
  return true
}
