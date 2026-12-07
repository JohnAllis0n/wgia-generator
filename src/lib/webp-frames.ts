/**
 * Plays an animated WebP frame by frame without ImageDecoder (which Safari,
 * and so every iPhone browser, doesn't have). The file is split into its
 * frames by hand; each frame is rewrapped as a still WebP, which every
 * browser can decode, and composited onto a canvas as the format describes.
 */

interface WebpFrame {
  x: number
  y: number
  width: number
  height: number
  durationMs: number
  /** Draw over the canvas (true) or replace that area (false). */
  blend: boolean
  /** Clear the frame's area before the next frame is drawn. */
  dispose: boolean
  /** The frame on its own, as a still WebP file. */
  file: Blob
}

export interface AnimatedWebp {
  width: number
  height: number
  frames: WebpFrame[]
}

const fourCC = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])

const uint24 = (bytes: Uint8Array, at: number) =>
  bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)

const uint32 = (bytes: Uint8Array, at: number) =>
  (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0

interface Chunk {
  id: string
  /** The whole chunk: header, data and padding. */
  bytes: Uint8Array
  data: Uint8Array
}

/** The RIFF chunks in bytes[start, end). */
function chunks(bytes: Uint8Array, start: number, end: number): Chunk[] {
  const list: Chunk[] = []
  let at = start
  while (at + 8 <= end) {
    const size = uint32(bytes, at + 4)
    const next = at + 8 + size + (size & 1)
    if (at + 8 + size > end) break
    list.push({
      id: fourCC(bytes, at),
      bytes: bytes.subarray(at, Math.min(next, end)),
      data: bytes.subarray(at + 8, at + 8 + size),
    })
    at = next
  }
  return list
}

/** A RIFF WebP file made of these chunks. */
function webpFile(parts: Uint8Array[]): Blob {
  const header = new Uint8Array(12)
  const body = parts.reduce((sum, part) => sum + part.length, 0)
  header.set([0x52, 0x49, 0x46, 0x46]) // "RIFF"
  new DataView(header.buffer).setUint32(4, body + 4, true)
  header.set([0x57, 0x45, 0x42, 0x50], 8) // "WEBP"
  return new Blob([header, ...parts] as BlobPart[], { type: 'image/webp' })
}

/** A VP8X chunk saying the image has alpha, for frames with an ALPH chunk. */
function vp8xWithAlpha(width: number, height: number) {
  const chunk = new Uint8Array(18)
  chunk.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0x10]) // "VP8X", size 10, alpha flag
  chunk.set([(width - 1) & 0xff, ((width - 1) >> 8) & 0xff, (width - 1) >> 16], 12)
  chunk.set([(height - 1) & 0xff, ((height - 1) >> 8) & 0xff, (height - 1) >> 16], 15)
  return chunk
}

/** The frames of an animated WebP, or null if it isn't one. */
export function parseAnimatedWebp(buffer: ArrayBuffer): AnimatedWebp | null {
  const bytes = new Uint8Array(buffer)
  if (bytes.length < 30 || fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'WEBP') return null
  const top = chunks(bytes, 12, Math.min(bytes.length, 8 + uint32(bytes, 4)))
  const vp8x = top.find((chunk) => chunk.id === 'VP8X')
  if (!vp8x || vp8x.data.length < 10) return null

  const frames: WebpFrame[] = []
  for (const anmf of top.filter((chunk) => chunk.id === 'ANMF')) {
    const d = anmf.data
    if (d.length < 16) continue
    const width = uint24(d, 6) + 1
    const height = uint24(d, 9) + 1
    const inner = chunks(d, 16, d.length)
    const alpha = inner.find((chunk) => chunk.id === 'ALPH')
    const image = inner.find((chunk) => chunk.id === 'VP8 ' || chunk.id === 'VP8L')
    if (!image) continue
    const file =
      alpha && image.id === 'VP8 '
        ? webpFile([vp8xWithAlpha(width, height), alpha.bytes, image.bytes])
        : webpFile([image.bytes])
    frames.push({
      x: uint24(d, 0) * 2,
      y: uint24(d, 3) * 2,
      width,
      height,
      durationMs: uint24(d, 12),
      blend: (d[15] & 0b10) === 0,
      dispose: (d[15] & 0b01) !== 0,
      file,
    })
  }
  if (frames.length < 2) return null
  return { width: uint24(vp8x.data, 4) + 1, height: uint24(vp8x.data, 7) + 1, frames }
}

/**
 * Draws the animation one frame at a time onto a canvas, which always holds
 * the current frame.
 */
export function webpCompositor({ width, height, frames }: AnimatedWebp) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available')
  let index = -1

  return {
    canvas,
    get frame() {
      return frames[index]
    },
    /** Moves on to the next frame, looping back to the first after the last. */
    async next() {
      const previous = frames[index]
      index = (index + 1) % frames.length
      const frame = frames[index]
      const bitmap = await createImageBitmap(frame.file)
      try {
        if (index === 0) ctx.clearRect(0, 0, width, height)
        else if (previous.dispose)
          ctx.clearRect(previous.x, previous.y, previous.width, previous.height)
        if (!frame.blend) ctx.clearRect(frame.x, frame.y, frame.width, frame.height)
        ctx.drawImage(bitmap, frame.x, frame.y)
      } finally {
        bitmap.close()
      }
    },
  }
}
