'use client'

// A real end-to-end check of on-device transcription, run when a student is
// about to record (decided 2026-12-01: lock the record button until the
// engine is warm). It transcribes a five-second spoken sentence
// (public/warmup.wav, made with Windows speech synthesis) through the same
// transcribeBuffer call imports use, so it needs no new desktop release.
//
// Why: the desktop app warms its model at launch and every 30s while idle
// (desktop/main.js), yet 17 students still waited 25-100s+ for their first
// words, mostly with the window hidden or the machine short of memory. Warm,
// this check takes about 2s (measured on the shipping model, 2026-12-01);
// cold, it takes as long as the first words would have, so the wait happens
// on a "Getting ready" button instead of an empty transcript mid-lecture.
import { getDemistNative } from '@/lib/electronNative'
import { decodeToMono16k } from '@/lib/nativeImport'

// Set once a student has done or skipped the first-recording setup test.
export const SETUP_TEST_KEY = 'demist_setup_test_done'

let clip: Promise<Float32Array> | null = null

function loadClip(): Promise<Float32Array> {
  clip ??= fetch('/warmup.wav')
    .then(r => { if (!r.ok) throw new Error(`warmup.wav ${r.status}`); return r.arrayBuffer() })
    .then(buf => {
      // 16 kHz mono 16-bit PCM. Walk the RIFF chunks to "data" rather than
      // assume a 44-byte header: this file's fmt chunk is 18 bytes, not 16.
      const head = new DataView(buf)
      let at = 12
      while (at + 8 <= buf.byteLength && head.getUint32(at, false) !== 0x64617461 /* "data" */) at += 8 + head.getUint32(at + 4, true)
      if (at + 8 > buf.byteLength) throw new Error('warmup.wav has no data chunk')
      const view = new DataView(buf, at + 8, Math.min(head.getUint32(at + 4, true), buf.byteLength - at - 8))
      const out = new Float32Array(view.byteLength >> 1)
      for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768
      return out
    })
    .catch(err => { clip = null; throw err })
  return clip
}

export function engineCheckSupported(): boolean {
  return typeof getDemistNative()?.transcribeBuffer === 'function'
}

// Resolves with how long transcription took and whether it produced words.
// null when this build cannot run the check (browser, or an old desktop app).
export async function runEngineCheck(): Promise<{ ms: number; ok: boolean } | null> {
  const native = getDemistNative()
  if (!native?.transcribeBuffer) return null
  const pcm = await loadClip()
  const t = performance.now()
  // A copy: the buffer crosses the process boundary.
  const text = await native.transcribeBuffer(pcm.slice().buffer as ArrayBuffer)
  return { ms: Math.round(performance.now() - t), ok: !!text?.trim() }
}

// The first-recording setup test: what did Demist hear in this recording?
export async function transcribeTestRecording(blob: Blob): Promise<string | null> {
  const native = getDemistNative()
  if (!native?.transcribeBuffer) return null
  const pcm = await decodeToMono16k(blob)
  if (!pcm.length) return ''
  return (await native.transcribeBuffer(pcm.buffer as ArrayBuffer))?.trim() ?? ''
}
