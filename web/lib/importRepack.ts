// Makes a large M4A/MP4/WAV safe for the cloud import (transcribe-audio).
//
// The edge function cuts any file over 20 MiB at raw byte offsets and sends
// each piece to Whisper on its own. That is fine for MP3, WebM and OGG, whose
// frames resync mid-file, but an M4A/MP4 keeps its index at the end and a WAV
// keeps its header at the start, so every piece after a cut was unreadable and
// the lecture came back with no transcript at all (reproduced 2026-12-13: a
// 37 MB, 45 minute M4A gave 0 characters; the same audio as MP3 gave 33,557).
//
// So the browser decodes the file and writes it back as several complete
// mu-law WAVs laid end to end, each exactly WHISPER_SLICE bytes long except
// the last. The function's byte cuts then land exactly on the joins, and every
// piece it sends is a whole WAV with its own header. This works with the
// function as it is deployed, with no change on the server.
//
// mu-law at 16 kHz is 16,000 bytes a second: speech quality, half the size of
// 16-bit PCM, and both Groq and OpenAI Whisper read it (checked 2026-12-14).
import { decodeToMono16k } from '@/lib/nativeImport'

// MUST equal WHISPER_SLICE in backend/supabase/functions/transcribe-audio.
export const WHISPER_SLICE = 20 * 1024 * 1024
// Stay under the storage upload limit (50 MB) with room to spare.
const MAX_OUTPUT = 48 * 1024 * 1024
const HEADER = 58 // RIFF + fmt (18 bytes, as mu-law requires) + fact + data
const FULL_RATE = 16000
// Below this, speech gets muddy enough to cost Whisper words.
const MIN_RATE = 8000

export function needsRepack(file: File): boolean {
  return file.size > WHISPER_SLICE && /\.(m4a|mp4|wav)$/i.test(file.name)
}

export class RepackError extends Error {}

/** A free upload longer than its limit. `minutes` is the recording's length. */
export class TooLongError extends Error {
  constructor(readonly minutes: number) { super('Recording too long') }
}

// Read from the file's own index, so a three hour lecture is not decoded just
// to be refused. Null when the browser cannot tell.
function quickSeconds(file: File): Promise<number | null> {
  return new Promise(resolve => {
    const el = new Audio(), url = URL.createObjectURL(file)
    const end = (s: number | null) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(s) }
    const timer = setTimeout(() => end(null), 5000)
    el.preload = 'metadata'
    el.onloadedmetadata = () => end(Number.isFinite(el.duration) ? el.duration : null)
    el.onerror = () => end(null)
    el.src = url
  })
}

/** maxMinutes: a free upload. The result is then one WAV at 16,000 bytes a
 *  second, the only thing transcribe-audio accepts from people who do not pay. */
export async function repackForImport(file: File, onProgress?: (pct: number) => void, maxMinutes?: number): Promise<Blob> {
  const check = (seconds: number | null) => {
    if (maxMinutes && seconds && seconds > maxMinutes * 60 + 4) throw new TooLongError(Math.ceil(seconds / 60))
  }
  if (maxMinutes) check(await quickSeconds(file))
  let pcm: Float32Array
  try {
    pcm = await decodeToMono16k(file, onProgress)
  } catch {
    throw new RepackError('This browser could not open that recording. Try Chrome or Edge, or convert it to MP3 first.')
  }
  if (!pcm.length) throw new RepackError('That recording has no audio in it.')
  check(pcm.length / FULL_RATE)

  // A long recording at 16 kHz would not fit, so lower the rate just enough.
  const pieces = (samples: number) => Math.ceil(samples / (WHISPER_SLICE - HEADER))
  let rate = FULL_RATE
  const bytesAt = (r: number) => {
    const n = Math.ceil(pcm.length * r / FULL_RATE)
    return n + pieces(n) * HEADER
  }
  if (bytesAt(FULL_RATE) > MAX_OUTPUT) {
    rate = Math.floor(FULL_RATE * MAX_OUTPUT / bytesAt(FULL_RATE))
    if (rate < MIN_RATE) {
      throw new RepackError('That recording is too long to import in one go. Split it into parts of about an hour and a half each.')
    }
    pcm = downsample(pcm, FULL_RATE / rate)
  }
  onProgress?.(20)

  const perPiece = WHISPER_SLICE - HEADER
  const parts: BlobPart[] = []
  for (let i = 0; i < pcm.length; i += perPiece) {
    const n = Math.min(perPiece, pcm.length - i)
    const piece = new Uint8Array(HEADER + n)
    writeHeader(new DataView(piece.buffer), n, rate)
    for (let j = 0; j < n; j++) piece[HEADER + j] = mulaw(pcm[i + j])
    parts.push(piece)
  }
  onProgress?.(25)
  return new Blob(parts, { type: 'audio/wav' })
}

function downsample(input: Float32Array, ratio: number): Float32Array {
  const out = new Float32Array(Math.floor(input.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(Math.floor((i + 1) * ratio), input.length)
    let sum = 0
    for (let j = start; j < end; j++) sum += input[j]
    out[i] = end > start ? sum / (end - start) : 0
  }
  return out
}

// G.711 mu-law, from a float sample in [-1, 1].
function mulaw(x: number): number {
  let s = Math.max(-32768, Math.min(32767, Math.round(x * 32767)))
  const sign = s < 0 ? 0x80 : 0
  if (sign) s = -s
  if (s > 32635) s = 32635
  s += 0x84
  let exp = 7
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1) { /* find exponent */ }
  const mantissa = (s >> (exp + 3)) & 0x0f
  return ~(sign | (exp << 4) | mantissa) & 0xff
}

function writeHeader(v: DataView, n: number, rate: number) {
  const str = (at: number, s: string) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, HEADER - 8 + n, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 18, true)
  v.setUint16(20, 7, true)        // WAVE_FORMAT_MULAW
  v.setUint16(22, 1, true)        // mono
  v.setUint32(24, rate, true)
  v.setUint32(28, rate, true)     // bytes per second
  v.setUint16(32, 1, true)        // block align
  v.setUint16(34, 8, true)        // bits per sample
  v.setUint16(36, 0, true)        // no extra format bytes
  str(38, 'fact'); v.setUint32(42, 4, true); v.setUint32(46, n, true)
  str(50, 'data'); v.setUint32(54, n, true)
}
