// Opens the BUILT Demist.app and uses it the way a lecture does: the app's own
// window, bridge, permission handling and worker processes, with a recorded
// voice standing in for the microphone.
//   node test/mac-app.mjs path/to/Demist.app [direct|store]
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const [appPath, flavour = 'direct'] = process.argv.slice(2)
const store = flavour === 'store'
const EXE = path.join(path.resolve(appPath), 'Contents/MacOS/Demist')
// Inside the sandbox only the app's own files can be read, so the re-signed
// copy carries the recording with it (mac-resign-adhoc.sh).
const WAV = store ? path.join(path.resolve(appPath), 'Contents/Resources/speech.wav') : path.join(HERE, 'fixtures/speech.wav')
const SHOTS = path.join(HERE, '..', 'dist', 'mac-test'); fs.mkdirSync(SHOTS, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
let failed = 0
const check = (ok, label, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? '::notice::ok' : '::error::FAIL'} [${flavour}] ${label}${detail ? `  ${String(detail).replace(/\s+/g, ' ').slice(0, 400)}` : ''}`)
}

async function open(url, port, extra = []) {
  const log = []
  const child = spawn(EXE, [`--remote-debugging-port=${port}`, ...extra], { env: { ...process.env, DEMIST_DEBUG: '1', ...(url ? { DEMIST_DESKTOP_URL: url } : {}) }, stdio: ['ignore', 'pipe', 'pipe'] })
  const keep = (b) => { log.push(String(b)); process.stdout.write(String(b).replace(/^::/gm, ': :')) }
  child.stdout.on('data', keep); child.stderr.on('data', keep)
  let exited = null
  child.on('exit', (c, s) => { exited = `${c ?? s}` })
  let target = null
  for (let i = 0; i < 90 && !target && exited === null; i++) {
    await sleep(1000)
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url !== 'about:blank') } catch { /* not up yet */ }
  }
  if (!target) { child.kill('SIGKILL'); throw new Error(`the app window never opened (exit: ${exited})\n${log.join('').slice(-3000)}`) }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0; const waiting = new Map()
  ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id) }
  const send = (method, params = {}) => new Promise(res => { waiting.set(++id, res); ws.send(JSON.stringify({ id, method, params })) })
  const run = async (expression, ms = 300_000) => {
    const r = await Promise.race([send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true, userGesture: true }), sleep(ms).then(() => ({ error: { message: `no answer in ${ms / 1000}s` } }))])
    if (r.error || r.result?.exceptionDetails) throw new Error(r.error?.message ?? r.result.exceptionDetails.exception?.description ?? 'page error')
    return r.result.result.value
  }
  // The window is listed before its page and the app's bridge are in it.
  for (let i = 0; i < 60; i++) { if (await run(`return !!window.demistNative && document.readyState === 'complete'`, 5000).catch(() => false)) break; await sleep(500) }
  const shot = async (name) => { const r = await send('Page.captureScreenshot'); if (r.result?.data) fs.writeFileSync(path.join(SHOTS, `${flavour}-${name}.png`), Buffer.from(r.result.data, 'base64')) }
  const close = async () => { child.kill('SIGTERM'); for (let i = 0; i < 20 && exited === null; i++) await sleep(500); const clean = exited !== null; if (!clean) child.kill('SIGKILL'); ws.close(); return clean }
  return { run, shot, close, log }
}
const attempt = async (label, fn) => { try { await fn() } catch (e) { check(false, label, e.message) } }

// 1. The real website inside the app, signed out.
await attempt('opens the real site', async () => {
  const a = await open(null, 9333)
  await sleep(8000)
  const page = await a.run(`return { url: location.href, text: document.body.innerText.slice(0, 600), native: !!window.demistNative }`)
  check(page.url.includes('demist.app') && page.native, 'opens the real site with the desktop bridge', page.url)
  check(/without an account/i.test(page.text), 'the sign-in screen offers starting without an account', page.text)
  await a.shot('site'); check(await a.close(), 'quits when asked')
})

// 2. A lecture, against a blank local page standing in for the site.
const server = http.createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>test</title>') })
await new Promise(r => server.listen(0, '127.0.0.1', r))
await attempt('a lecture', async () => {
  const a = await open(`http://127.0.0.1:${server.address().port}`, 9334, ['--use-fake-device-for-media-stream', '--disable-features=AudioServiceSandbox' /* or Chromium may not read the file */, `--use-file-for-fake-audio-capture=${WAV}`])
  const timed = async (code, ms) => { const t = Date.now(); const v = await a.run(code, ms); return { v, s: ((Date.now() - t) / 1000).toFixed(1) } }
  const flags = await a.run(`return { platform: demistNative.platform, store: demistNative.macAppStore }`)
  check(flags.platform === 'darwin' && flags.store === store, 'knows which build it is', JSON.stringify(flags))

  const w = await timed(`return await demistNative.preloadWhisper()`); check(!!w.v, 'transcription loads', `${w.v} in ${w.s}s`)
  const t = await timed(`return await demistNative.preloadTermDetection()`); check(!!t.v, 'explanations load', `${t.v} in ${t.s}s`)
  check(/running on llama-server/.test(a.log.join('')), 'explanations use the fast engine, not the slow fallback')

  const live = await a.run(`
    const said = []; let peak = 0
    demistNative.onEvent(m => { if (m.event === 'transcript') said.push(m.payload.text) })
    await demistNative.startSession()
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false })
    const ctx = new AudioContext({ sampleRate: 16000 }); await ctx.resume()
    const src = ctx.createMediaStreamSource(stream), node = ctx.createScriptProcessor(2048, 1, 1); let seq = 0
    node.onaudioprocess = e => { const d = new Float32Array(e.inputBuffer.getChannelData(0)); for (const x of d) peak = Math.max(peak, Math.abs(x)); demistNative.sendPcm(d.buffer, ++seq) }
    src.connect(node); node.connect(ctx.destination)
    await new Promise(r => setTimeout(r, 40000))
    node.disconnect(); stream.getTracks().forEach(t => t.stop())
    await demistNative.stopSession(); await new Promise(r => setTimeout(r, 1500))
    return { text: said.join(' '), peak, seq }`)
  check(live.peak > 0.01, 'the microphone path carries sound', `peak ${live.peak.toFixed(3)}, ${live.seq} frames`)
  check(live.text.split(/\s+/).length > 40 && /proton|membrane|motive/i.test(live.text), 'a live lecture becomes text', live.text)

  const d = await timed(`return await demistNative.defineCandidates([{ term: 'loss function', sentence: 'We minimise the loss function with gradient descent.' }], 'Machine Learning', 2, [])`)
  check(d.v?.length === 1, 'a term gets its explanation', `${d.s}s ${JSON.stringify(d.v)}`)
  const e = await timed(`return await demistNative.explain('chemiosmosis', 'Biology', 1)`); check((e.v ?? '').length > 25, 'a tapped word is explained', `${e.s}s ${e.v}`)
  const n = await timed(`return await demistNative.noteChunk(${JSON.stringify(live.text || 'Chemiosmosis moves protons across a membrane and drives ATP synthase.')}, 'Biology', 'English')`); check(JSON.stringify(n.v ?? '').length > 40, 'lecture notes are written', `${n.s}s ${JSON.stringify(n.v)}`)
  const tr = await timed(`return await demistNative.translate('The mitochondria is the powerhouse of the cell.', 'es')`); check(/mitocondria/i.test(tr.v ?? ''), 'translation works', `${tr.s}s ${tr.v}`)
  const u = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'].map(x => JSON.stringify(x))
  await attempt('listen back', async () => {
    const back = await a.run(`const A = demistNative.lectureAudio; await A.begin(${u[0]}, ${u[1]}); await A.append(${u[0]}, ${u[1]}, new Uint8Array(5000).fill(7).buffer); await A.finish(${u[0]}, ${u[1]}, ${u[2]}, {}); const r = await A.read(${u[0]}, ${u[2]}); await A.removeAll(${u[0]}); return r?.audio?.byteLength ?? JSON.stringify(r)`)
    check(back === 5000, 'lecture sound is saved and read back', back)
  })
  check(await a.close(), 'quits after a lecture')
  await sleep(3000)
  let left = ''; try { left = execFileSync('pgrep', ['-fl', 'llama-server'], { encoding: 'utf8' }) } catch { /* none, as it should be */ }
  check(!left.trim(), 'nothing is left running after quitting', left)
})
server.close()
console.log(failed ? `\n${failed} FAILED` : '\nthe packaged Mac app works end to end')
process.exit(failed ? 1 : 0)
