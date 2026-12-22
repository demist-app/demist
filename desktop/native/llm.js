// On-device term detection via a local LLM (node-llama-cpp / llama.cpp).
// Replaces the OpenAI detect-terms edge function for desktop app users.
//
// Three model tiers, matching the Profile setting the web app exposes:
//   tiny:  Qwen2.5-1.5B, the default under 10GB of RAM. Matches the small
//          tier's term recall in testing at ~1.1GB less memory.
//   small: Llama-3.2-3B, the default on larger machines
//   large: meaningfully more accurate, needs ~8GB+ free RAM, opt-in download
//
// Term detection deliberately does NOT use grammar-constrained JSON decoding
// (unlike summarize() below). Confirmed by direct testing: with a
// {"terms": [...]} schema, the small tier emitted an empty array for
// essentially every input, including excerpts stuffed with obvious jargon
// ("Bayesian ridge regularization", "chemiosmosis", etc). Forcing
// minItems:1 on that same schema made it produce good terms every time,
// proving the model itself is capable; the grammar's empty array is simply
// the shortest, always-legal completion, and small quantized models under
// constrained decoding gravitate hard toward whatever's shortest, regardless
// of content. minItems:1 isn't a fix either: it would force a hallucinated
// term on genuinely mundane excerpts. The free-form "TERM: x | DEFINITION: y
// | CONTEXT: z" / "NONE" format below has no such trivial escape hatch (NONE
// is just as short as a real answer), and direct testing confirmed it
// correctly returns real terms for termful excerpts and NONE for mundane
// ones. This is a real fix for a real bug: it doesn't remove the small
// tier's separate, genuine accuracy tradeoff against GPT-4o-mini (missing
// or misjudging some terms), it removes a failure mode that was producing
// close to zero terms ever, on any input.

const path = require('path')
const os = require('os')
const fs = require('fs')
const { makeProgressLogger } = require('./progressLog')
const { isEverydayWord } = require('./common-words')
const { explainModelDownloadFailure } = require('./networkBlock')
const llamaServer = require('./llamaServer')

const MODEL_DIR = path.join(os.homedir(), '.demist', 'llm-models')
const MODEL_URI = {
  tiny: 'hf:bartowski/Qwen2.5-1.5B-Instruct-GGUF:Q4_K_M',
  small: 'hf:bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M',
  large: 'hf:bartowski/Meta-Llama-3.1-8B-Instruct-GGUF:Q4_K_M',
}
const TIER_FILE = path.join(MODEL_DIR, 'tier.json')

// The default tier ships INSIDE the app (scripts/fetch-models.mjs puts it in
// models/llm, asarUnpack'd), so term detection needs no first-run download:
// that download failed on networks that block Hugging Face and made every new
// student wait for 1GB before their first card. Other tiers still download on
// first use, if chosen in Settings.
const BUNDLED_MODEL_FILE = { tiny: 'hf_bartowski_Qwen2.5-1.5B-Instruct.Q4_K_M.gguf' }
function bundledModelPath(tier) {
  const file = BUNDLED_MODEL_FILE[tier]
  if (!file) return null
  const p = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), '..', 'models', 'llm', file)
  return fs.existsSync(p) ? p : null
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    synopsis: { type: 'string' },
  },
  required: ['synopsis'],
}

// "What does this mean?" for a phrase the user has SELECTED, rather than a
// term the model went looking for. Deliberately a separate schema and a
// separate prompt from detectTerms: that path exists to decide whether
// something is worth flagging at all, and every filter on it (everyday words,
// course-admin words, the not-in-the-transcript check) is there to keep
// unasked-for cards out. Applied to a phrase someone has highlighted and
// tapped, those same filters produce "no explanation available" for perfectly
// reasonable requests - the user has already made the judgement the filters
// exist to make.
//
// A grammar is safe here in a way it was not for term extraction: the failure
// mode there was that an empty array is the shortest always-legal completion
// under a list schema, so the model took it every time. A single required
// string has no such shortcut, and summarize() below has run on the same
// schema shape and the same models without it.
const EXPLAIN_SCHEMA = {
  type: 'object',
  properties: {
    definition: { type: 'string' },
  },
  required: ['definition'],
}

// One section of lecture notes (noteChunk below).
const NOTES_SCHEMA = {
  type: 'object',
  properties: {
    heading: { type: 'string' },
    points: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string' } },
  },
  required: ['heading', 'points'],
}

// A second, deliberately trivial question asked about each candidate term
// before it becomes a card. See verifyTerm below for why this exists and what
// it measured.
const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    technical: { type: 'boolean' },
  },
  required: ['technical'],
}

// Cap the LLM context window, sized against the machine. Left unset,
// node-llama-cpp allocates the model's FULL trained context - Llama 3.2 is
// trained at 131072 tokens - and that KV cache measured at +4222MB on top of
// the model weights, i.e. ~7GB resident for term detection alone. On a 16GB
// machine with Whisper and the translation model also loaded, that pushed
// the Electron process to 16.6GB committed against only 4.4GB resident: the
// models were largely paged out, so merely touching the transcribe worker to
// start a session faulted ~1GB of Whisper weights back in from disk. That is
// what made startSession take 50-70s in real sessions while the worker itself
// reported doing its work in 1ms.
//
// Measured cost of the KV cache alone: 2048 -> +212MB, 4096 -> +436MB,
// 8192 -> +885MB, default (131072) -> +4222MB. Even 2048 is several times
// more than anything this app sends: detectTerms gets one transcript chunk
// plus ~300 chars of context, summarize gets at most SUMMARY_MAX_TERMS
// entries, and resetChatHistory() runs before every prompt so nothing
// accumulates across calls.
const CONTEXT_SIZE = os.totalmem() / (1024 ** 3) < 10 ? 2048 : 4096
// Bounds the largest prompt so it cannot outgrow CONTEXT_SIZE on a long
// lecture; termRows was previously passed through unbounded.
const SUMMARY_MAX_TERMS = 60

let llama, model, context, session, summaryGrammar, verdictGrammar, explainGrammar, notesGrammar, loadedTier, loadingPromise

// Which term-detection model a machine gets by default, decided by its RAM.
// Measured through the real detectTerms path on the same five excerpts
// (four jargon-heavy, one deliberately mundane):
//
//   tiny  Qwen2.5-1.5B   1413MB   710ms/call   relevant terms on 4/4
//   small Llama-3.2-3B   2502MB   867ms/call   relevant terms on 4/4
//
// Qwen2.5-1.5B matches the 3B's recall for ~1.1GB less, which is what makes
// term detection viable at all on an 8GB laptop: with the 3B, Whisper plus
// the LLM plus translation come to ~4.5GB and the machine pages. It is
// slightly looser about mundane text (it flagged "chapter" and "tutorial"
// where the 3B returned nothing), which ADMIN_WORDS above exists to catch.
//
// Llama-3.2-1B was tested first and rejected on measurement, not instinct:
// same harness, it found relevant terms on only 1/4 excerpts, returning
// nothing at all for the clearest biology, ML and economics jargon. Model
// size matters enormously for this task, so do not swap this for something
// smaller without re-running that comparison.
// Decided on what the machine can actually SPARE, not just what it has. A
// 16GB machine with a browser and an editor open has repeatedly been measured
// with under 3GB free, and total RAM cannot see that: this app was observed at
// 7458MB committed against 4471MB resident, i.e. Windows had paged ~3GB of it
// out, which is what turns a 1ms startSession into a 60s one and a 2s
// inference into a 23s one.
//
// The 3B is only worth its extra 1.1GB when that 1.1GB is genuinely spare.
// Per the measurements above it matches the 1.5B on recall and is merely
// tighter about mundane text, so trading it away under memory pressure costs
// very little and buys back the headroom that keeps transcription - the thing
// a lecture actually depends on - running at real time.
//
// freemem() is a snapshot and will fluctuate; that is fine, because this only
// picks a DEFAULT at load time and an explicit choice in Settings still wins.
// The threshold is deliberately generous: 'small' needs ~2.5GB resident for
// itself, on top of Whisper's ~2.3GB and translation's ~0.4GB.

// Resolved ONCE per process. freemem() moves constantly, so re-deriving the
// default on every getTier() call let a single run answer 'small' at preload
// and 'tiny' minutes later - and each answer loads its own multi-GB model, so
// the process ended up holding BOTH (3.0GB of models where one was wanted).
// Observed directly in a test run: "term-detection model (small): model ready"
// followed moments later by "term-detection model (tiny): downloading".
let resolvedDefaultTier = null

function defaultTier() {
  if (resolvedDefaultTier) return resolvedDefaultTier
  resolvedDefaultTier = pickDefaultTier()
  return resolvedDefaultTier
}

// The 'tiny' tier is no longer a default for anyone with a usable amount of
// RAM, and this is the floor below which it is still the only option.
//
// It used to be the default for every machine under 10GB, and separately for
// any machine whose freemem() dipped at the wrong moment. Measured with the
// current filters on the suite in test/term-precision.js:
//
//   tiny  (Qwen2.5-1.5B)  2 of 7 mundane excerpts produced cards, 0 missed
//   small (Llama-3.2-3B)  0 of 7 mundane excerpts produced cards, 0 missed
//
// The tiny tier's failures were "Take care" from a goodbye and "settle" from
// "give it five or six seconds and it should settle down" - i.e. it puts
// ordinary conversation into the user's flashcard deck, which is worse than
// having no term detection at all. No word list fixes that in general; the
// two above are simply the ones this suite happens to catch.
//
// And it was not even buying what it claimed. Whisper ALREADY drops from its
// 2332MB tier to its 1027MB one below 10GB of RAM (see whisper.js), so a
// small machine has 1.3GB more headroom than a large one right where it
// matters - more than the 1.1GB the bigger LLM costs. Totals with the 3B:
// 3.9GB of models on an 8GB machine against 5.2GB on a 16GB one. The small
// machine was being given the worse model to save memory it had already saved
// somewhere else.
//
// Below 8GB the sum genuinely does not fit, so 'tiny' remains the default
// there, and it remains selectable in Settings on any machine.
// 'tiny' for every machine since 2026-10-21, and BUNDLED in the app.
//
// It used to be 'small' (Llama 3.2 3B) on machines with 8GB+ of RAM, on the
// measurement that the 1.5B put everyday phrases into flashcard decks. That
// was the open-ended extraction pipeline. With candidates-first detection on
// llama-server (defineCandidates), the same grading on test/define-precision.js:
//
//   tiny   0/7 false positives, 0/5 missed, 0/3 mis-hearings, 4.1s per window
//   small  0/7 false positives, 0/5 missed, 0/3 mis-hearings, 8.5s per window
//
// and tiny's definitions were the more accurate of the two (small explained
// ATP synthase as using "the difference in salt concentration to make
// electricity"). So the better model is also the smaller and faster one, which
// is what makes it shippable inside the app: no first-run download, term
// cards on a blocked school network from the first lecture, and the same
// experience on an 8GB laptop as on a workstation. 'small' and 'large' stay
// selectable in Settings for anyone who wants them.
function pickDefaultTier() {
  return 'tiny'
}

// Says WHERE the answer came from, once per distinct answer. A real run
// loaded 'small' and then loaded 'tiny' as well, and nothing anywhere
// recorded which of the two possible sources - an explicit choice saved in
// tier.json, or the memory-derived default - had produced either one, so the
// flip could not be explained from the log at all.
let lastReportedTier = null
function reportTier(tier, why) {
  if (tier !== lastReportedTier) {
    lastReportedTier = tier
    console.log(`[demist] term-detection tier resolved to '${tier}' (${why})`)
  }
  return tier
}

function getTier() {
  // Test-only override, so a harness can pin a tier WITHOUT writing the shared
  // tier.json. It used to call setTier() for this, and that file is read live
  // by whatever app happens to be running: a background precision run flipped
  // a real session from 'small' to 'tiny' mid-lecture, which is what produced
  // the "why did this use both?" log. A test must never mutate user state.
  const override = process.env.DEMIST_LLM_TIER
  if (override && MODEL_URI[override]) return reportTier(override, 'DEMIST_LLM_TIER override (testing)')
  try {
    const tier = JSON.parse(fs.readFileSync(TIER_FILE, 'utf8')).tier
    if (MODEL_URI[tier]) return reportTier(tier, `explicitly chosen in Settings, saved in ${TIER_FILE}`)
    return reportTier(defaultTier(), `${TIER_FILE} held an unknown tier ${JSON.stringify(tier)}`)
  } catch {
    return reportTier(defaultTier(), `no saved choice; ${(os.totalmem() / 1024 ** 3).toFixed(1)}GB total RAM`)
  }
}

function setTier(tier) {
  if (!MODEL_URI[tier]) throw new Error(`Unknown model tier "${tier}"`)
  fs.mkdirSync(MODEL_DIR, { recursive: true })
  fs.writeFileSync(TIER_FILE, JSON.stringify({ tier }))
  // Next detectTerms() call reloads with the new tier: don't reload eagerly
  // here, since "large" may not be downloaded yet and this call should
  // return immediately rather than block on a multi-GB download.
  session = null
  return tier
}

// Which engine the loaded model runs on: 'server' (llama-server.exe) or
// 'inproc' (node-llama-cpp in this process, the fallback).
let engine = null

// The server engine presented with the two things the rest of this file uses
// from node-llama-cpp: session.prompt()/resetChatHistory() and grammar.parse().
// Every prompt is a single independent turn here anyway (resetChatHistory runs
// before each), and a JSON schema constrains the reply exactly as the grammar
// did, so the callers do not change.
const serverSession = {
  resetChatHistory() {},
  prompt(text, { grammar, system, maxTokens, timeoutMs } = {}) {
    return llamaServer.complete(text, { schema: grammar?.schema, system, maxTokens: maxTokens ?? 512, timeoutMs })
  },
}
function serverGrammar(schema) {
  return { schema, parse: (text) => JSON.parse(text) }
}

async function ensureLoaded(emitProgress, calledBy = 'unknown') {
  const tier = getTier()
  // A server that has died (Windows ends processes when memory runs out) leaves
  // `session` set, so without this check it was never started again and every
  // later explanation in the lecture failed silently.
  const serverDied = engine === 'server' && !llamaServer.running()
  if (session && loadedTier === tier && !serverDied) return
  // Without this, overlapping detectTerms() calls (e.g. several buffered
  // audio chunks resolving in a burst right after startup, before the first
  // load finishes) each saw `session` still unset and started their own
  // full model load in parallel: confirmed by real testing, three
  // concurrent loads each trying to allocate their own multi-GB KV cache
  // buffer, exhausting RAM and forcing repeated shrink-and-retry. Callers
  // that arrive mid-load now just await the same in-flight load instead.
  if (loadingPromise) return loadingPromise

  // Chained onto `queue` - the same promise chain runDetectOnce/explain/
  // summarize use to serialize session.prompt() calls - rather than run
  // immediately. A tier switch (setTier() nulls `session`, so the very next
  // ensureLoaded lands here on the mismatch) used to dispose the model/
  // context completely outside that queue: if a detectTerms() call's
  // session.prompt() was still mid-generation on the OLD context (measured
  // at 40-60s on the tiny tier) when the switch landed, the dispose() calls
  // inside doLoad freed native memory that in-flight generation was still
  // reading from - a use-after-dispose inside llama.cpp's native binding,
  // not a JS-catchable error, and the likely cause of the terms worker
  // crashing mid-lecture on a tier change. Queuing the load means it simply
  // waits its turn behind whatever generation is already running, the same
  // as any other caller of session.prompt() has to.
  loadingPromise = queue.then(() => doLoad(tier, emitProgress, calledBy))
  queue = loadingPromise.catch(() => {})

  try {
    await loadingPromise
  } finally {
    loadingPromise = null
  }
}

async function doLoad(tier, emitProgress, calledBy) {
  // Names the operation that triggered a load. A real run loaded 'small' and
  // then loaded 'tiny' as well with nothing in the log to say what asked for
  // the second one, which left the cause unidentifiable after the fact.
  console.log(`[demist] term-detection: loading tier '${tier}' because ${calledBy} asked for it`
    + `${loadedTier ? ` (previously loaded: '${loadedTier}')` : ''}`)
  {
    const { getLlama, LlamaChatSession, resolveModelFile } = await import('node-llama-cpp')

    // This step was previously silent, so a multi-GB first-run download and
    // an actual stall looked identical from the outside: no console output
    // either way. Logging at 10% steps makes that distinction visible; the
    // shared logger also pushes to the renderer when a preload caller wants
    // visible progress (see preload() below).
    const label = `term detection (${tier})`
    const logger = makeProgressLogger(label, emitProgress)
    logger({ status: 'initiate', file: MODEL_URI[tier] })
    // Unlike whisper.js's models, these are NOT bundled - they are fetched
    // from Hugging Face on first use, so this is the call that dies on a
    // filtered school network and leaves the record button locked forever.
    let modelPath = bundledModelPath(tier)
    if (modelPath) console.log(`[demist] term detection (${tier}): using the copy bundled with the app`)
    else try {
      modelPath = await resolveModelFile(MODEL_URI[tier], {
        directory: MODEL_DIR,
        onProgress: ({ totalSize, downloadedSize }) => {
          const progress = totalSize ? (downloadedSize / totalSize) * 100 : 0
          logger({ status: 'progress', file: MODEL_URI[tier], progress })
        },
      })
    } catch (err) {
      console.error(`[demist] term-detection model download failed (${MODEL_URI[tier]}):`, err?.message ?? err)
      throw explainModelDownloadFailure(err, 'Term detection')
    }
    console.log('[demist] term-detection model downloaded, loading into memory...')

    // llama.cpp's own server first (see native/llamaServer.js and
    // scripts/fetch-llama-server.mjs: about 10x faster than node-llama-cpp
    // in-process on a CPU). Everything below this block is the previous
    // in-process engine, kept as the fallback if the server cannot start.
    if (llamaServer.available()) {
      try {
        // A fallback in-process model from earlier must not stay resident
        // alongside the server's copy.
        try { await context?.dispose() } catch { /* best-effort */ }
        try { await model?.dispose() } catch { /* best-effort */ }
        context = null
        model = null
        await llamaServer.start(modelPath, { contextSize: CONTEXT_SIZE })
        session = serverSession
        summaryGrammar = serverGrammar(SUMMARY_SCHEMA)
        verdictGrammar = serverGrammar(VERDICT_SCHEMA)
        explainGrammar = serverGrammar(EXPLAIN_SCHEMA)
        notesGrammar = serverGrammar(NOTES_SCHEMA)
        engine = 'server'
        loadedTier = tier
        console.log(`[demist] term-detection: tier '${tier}' running on llama-server (${llamaServer.threadCount()} threads)`)
        logger({ status: 'ready' })
        return
      } catch (e) {
        console.error('[demist] llama-server could not start; using in-process term detection instead:', e?.message ?? e)
        llamaServer.stop()
      }
    }
    engine = 'inproc'

    // Try GPU first: direct testing measured ~4x faster inference on a
    // dedicated GPU (12s vs 40-60s per detectTerms call on the same
    // prompt), which matters a lot given detectTerms is the slow step users
    // actually notice as "term detection is delayed". This used to be
    // hard-disabled (gpu: false) for everyone, because GPU offload had
    // previously failed outright on a machine without much dedicated VRAM
    // ("context size ... too large for the available VRAM") - but that
    // traded away a large speed win for every user with a real GPU, just to
    // protect users without one. Falling back to CPU on any failure here
    // covers both instead of picking one at the cost of the other.
    if (!llama) {
      try {
        // DEMIST_LLM_GPU=off pins CPU, for measuring what a laptop without a
        // dedicated GPU pays (test/footprint-8gb.js).
        if (process.env.DEMIST_LLM_GPU === 'off') throw new Error('GPU disabled by DEMIST_LLM_GPU=off')
        // build: 'never' - the packaged app ships prebuilt CPU binaries only
        // (the CUDA/Vulkan packages were dropped in 1.0.7, see
        // electron-builder.yml), and node-llama-cpp's default would try to
        // download and compile llama.cpp on a student's machine instead.
        llama = await getLlama({ gpu: 'auto', build: 'never' })
        model = await llama.loadModel({ modelPath })
        context = await model.createContext({ contextSize: CONTEXT_SIZE })
      } catch (e) {
        console.warn('[demist] GPU load for term-detection model failed, falling back to CPU:', e?.message ?? e)
        try { await context?.dispose() } catch { /* best-effort cleanup */ }
        try { await model?.dispose() } catch { /* best-effort cleanup */ }
        llama = await getLlama({ gpu: false, build: 'never' })
        model = await llama.loadModel({ modelPath })
        context = await model.createContext({ contextSize: CONTEXT_SIZE })
      }
    } else {
      // Reused across tier switches: whichever GPU/CPU mode succeeded the
      // first time is kept, rather than re-attempting GPU (and possibly
      // re-failing) on every switch between "small" and "large".
      //
      // The OLD model has to go first. Reassigning `model` and `context` only
      // drops this file's JS references - llama.cpp is holding the weights
      // natively and frees them when the handle is disposed, not when a
      // variable stops pointing at it. So every tier switch left the previous
      // model fully resident and loaded the next one alongside it: a switch
      // from 'small' to 'tiny' meant 2502MB + 1413MB of term-detection models
      // in a process that was switching precisely because memory was tight.
      // Reported from a real run - both "(small): model ready" and "(tiny):
      // model ready" in one session, hence "why did this use both?".
      try { await context?.dispose() } catch { /* best-effort */ }
      try { await model?.dispose() } catch { /* best-effort */ }
      session = null
      context = null
      model = null
      model = await llama.loadModel({ modelPath })
      context = await model.createContext({ contextSize: CONTEXT_SIZE })
    }
    session = new LlamaChatSession({ contextSequence: context.getSequence() })
    summaryGrammar = await llama.createGrammarForJsonSchema(SUMMARY_SCHEMA)
    verdictGrammar = await llama.createGrammarForJsonSchema(VERDICT_SCHEMA)
    explainGrammar = await llama.createGrammarForJsonSchema(EXPLAIN_SCHEMA)
    notesGrammar = await llama.createGrammarForJsonSchema(NOTES_SCHEMA)

    // Pays a large one-time cost here, during preload (while the app shows
    // "loading models..." before the user ever starts recording), instead
    // of during the first real detectTerms()/summarize() call mid-lecture.
    // Confirmed by direct, repeated testing: on CPU, the first real
    // generation call in a session consistently took 30-40s longer than
    // every subsequent call in that same session (which settled to ~4-5s).
    // Same class of cost already fixed for native/whisper.js's ONNX
    // pipeline; this was the missing equivalent for the LLM. Also confirmed
    // by testing: a short generic warm-up prompt only partly pays this down
    // (the first *real* call afterwards was still ~15-17s); using the same
    // template detectTerms actually sends, just with placeholder content,
    // brought the first real call down to the normal ~4-10s range instead.
    try {
      await session.prompt(
        buildDetectPrompt('This is placeholder text used only to warm up the model.', '', null, null),
        { maxTokens: 20 },
      )
    } catch (e) {
      console.warn('[demist] term-detection model warm-up call failed (non-fatal):', e?.message ?? e)
    }
    session.resetChatHistory()

    loadedTier = tier
    logger({ status: 'ready' })
  }
}

// Loads the model outside of (ahead of) an actual detectTerms() call, used
// to warm this up as soon as the app opens rather than mid-lecture, the same
// role native/whisper.js's preload() plays for transcription.
async function preload(emitProgress) {
  await ensureLoaded(emitProgress, 'preload')
  return getTier()
}

// Serializes detectTerms calls: a single LlamaChatSession carries its
// conversation state in one context sequence, so two overlapping
// session.prompt() calls would interleave into the same sequence rather
// than running as independent requests (confirmed the overlap itself
// happens in practice, see ensureLoaded above). Chaining onto this promise
// queues each call behind whichever is already running instead of racing it.
let queue = Promise.resolve()

// Matches "TERM: x | DEFINITION: y | CONTEXT: z" lines from detectTerms'
// free-form prompt below. Anything that doesn't match (stray commentary,
// blank lines, "NONE") is silently skipped rather than treated as an error:
// the model occasionally adds a line of preamble even when told not to, and
// that's fine as long as the real lines still match.
// Two accepted shapes, because the model reliably produces both and only one
// of them was ever parsed. Observed verbatim from Llama-3.2-3B on a real
// lecture, with DEMIST_LLM_DEBUG=1:
//
//   arithmetic logic unit: A hardware component within a CPU that performs
//   mathematical and logical operations. | CONTEXT: different CPU registers...
//
// The term and the definition are both correct and useful. It simply dropped
// the "TERM:" label and used a colon where the template said "| DEFINITION:".
// The strict regex threw that away, so a lecture full of obvious jargon
// produced no cards at all and looked like the model had found nothing.
//
// CANONICAL is the format the prompt asks for. LABELLESS accepts the drift,
// still anchored on "| CONTEXT:" so it cannot match ordinary prose - a line
// only qualifies if it carries the context marker the template demands.
const TERM_LINE_CANONICAL = /^\s*(?:[-*]\s*)?TERM:\s*(.+?)\s*\|\s*DEFINITION:\s*(.+?)\s*\|\s*CONTEXT:\s*(.+?)\s*$/i
const TERM_LINE_LABELLESS = /^\s*(?:[-*]\s*)?(?:TERM:\s*)?([^|:]{2,60}?)\s*[:|]\s*(.+?)\s*\|\s*CONTEXT:\s*(.+?)\s*$/i

function matchTermLine(line) {
  return line.match(TERM_LINE_CANONICAL) || line.match(TERM_LINE_LABELLESS)
}

function normalize(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

// Edit distance, abandoned as soon as it provably exceeds `max`. Bounded
// because it runs per candidate term against every same-length window of the
// transcript, and an unbounded O(nm) there would be doing real work to answer a
// question that is almost always "no, not remotely close".
function editDistanceWithin(a, b, max) {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = new Array(b.length + 1)
  let cur = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    let best = cur[0]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      if (cur[j] < best) best = cur[j]
    }
    if (best > max) return max + 1
    const t = prev; prev = cur; cur = t
  }
  return prev[b.length]
}

// How far off a transcript's spelling of a term is allowed to be. Whisper
// mis-hears technical vocabulary constantly - measured on this app's own test
// fixture, "chemiosmosis" came back as "chemisimosis" and "chemisomosis" in the
// same recording - and roughly a fifth of the characters is the scale of that
// error, while being far too tight to let one real term match a different one.
const spellingSlack = (term) => Math.min(3, Math.max(1, Math.round(term.length * 0.2)))

// Below this length, only an EXACT match counts.
//
// Edit distance is meaningless on short strings: at three characters a slack of
// one lets "Rit" match "Ritz", "writ", "rich" or "it", so a fragment the model
// invented finds a partner in almost any transcript. That is not hypothetical -
// a real session produced a card reading "Rit — Not a recognized term in the
// context of the provided excerpt", i.e. the model said outright that it had
// nothing, and the fuzzy check waved it through anyway.
//
// Six characters is where a one-or-two character difference stops being most of
// the word. Everything the fuzzy path exists for - chemiosmosis, regularisation,
// mitochondrial - is far longer than this, so nothing it was built for is lost.
const MIN_FUZZY_LENGTH = 6

// Did the lecturer actually say this, allowing for the transcriber getting the
// spelling wrong?
//
// The exact-substring version of this check was a real anti-hallucination win
// and a real bug at the same time. The model, which knows the subject, spells
// the term CORRECTLY; the transcript, which only heard it, often does not. So
// the check dropped precisely the terms most worth having - the unfamiliar,
// hard-to-spell ones the whole feature exists for - and was measured doing it
// four times in a single 11-second test recording, while the mis-spelled
// version of the same word sailed through on a later call and became the
// flashcard. Exact match is still tried first and is still what passes almost
// always; this only decides what happens when it fails.
function saidInTranscript(haystack, term) {
  const needle = normalize(term)
  if (!needle) return false
  // Word-boundary, NOT bare substring. `haystack.includes(needle)` meant any
  // short fragment the model invented found a host word and passed: production
  // shipped cards for "sy" (inside "system"), "sis" (inside "analysis"),
  // "ials" (inside "materials") and "orum" (inside "forum"). The whole point of
  // this check is to prove the lecturer said the term, and a substring of some
  // other word is not the term being said.
  //
  // Matched on the word array rather than with a regex so the needle needs no
  // escaping: both sides are already normalized to lowercase words separated
  // by single spaces.
  const hayWords = haystack.split(' ').filter(Boolean)
  const needleWords = needle.split(' ').filter(Boolean)
  for (let i = 0; i + needleWords.length <= hayWords.length; i++) {
    let hit = true
    for (let j = 0; j < needleWords.length; j++) {
      if (hayWords[i + j] !== needleWords[j]) { hit = false; break }
    }
    if (hit) return true
  }
  // Short terms get no slack at all - see MIN_FUZZY_LENGTH.
  if (needle.replace(/\s/g, '').length < MIN_FUZZY_LENGTH) return false
  const words = haystack.split(' ').filter(Boolean)
  const span = needle.split(' ').length
  const max = spellingSlack(needle)
  for (let i = 0; i + span <= words.length; i++) {
    if (editDistanceWithin(words.slice(i, i + span).join(' '), needle, max) <= max) return true
  }
  return false
}

// Course-admin vocabulary is not lecture jargon. Smaller models are much
// looser about this: measured on a deliberately mundane excerpt ("the reading
// is chapter four and the tutorial is on Thursday"), Llama 3.2 3B correctly
// returned nothing while Qwen2.5 1.5B flagged "chapter" and "tutorial". Since
// the tiny tier exists precisely so low-memory machines still get term
// detection, filter the handful of words that show up in every lecture's
// housekeeping rather than accept a stream of useless cards.
const ADMIN_WORDS = new Set([
  'chapter', 'tutorial', 'lecture', 'seminar', 'lab', 'workshop', 'module',
  'homework', 'assignment', 'coursework', 'essay', 'exam', 'quiz', 'test',
  'reading', 'textbook', 'handout', 'slides', 'notes', 'syllabus',
  'semester', 'term', 'deadline', 'submission', 'revision', 'office hours',
  'question', 'answer', 'example', 'problem', 'exercise', 'chapter four',
])

// A definition that says, in words, that there is nothing to define.
//
// Asked for terms when an excerpt has none, the model sometimes complies with
// the FORMAT while refusing the substance: a real session produced
// "Rit — Not a recognized term in the context of the provided excerpt", which
// parsed perfectly and became a flashcard. The model is answering "no" and the
// parser was reading it as "yes". Cheaper and far more reliable than trying to
// stop it happening through prompt wording.
const NON_DEFINITION = /^\s*(not (a|an)\b|no\b|n\/a\b|unknown\b|unclear\b|cannot\b|can't\b|this (is not|isn't)\b|there is no\b|does not (appear|refer)\b|undefined\b)/i

function parseTermLines(response, transcript, recentContext) {
  // Checked against transcript AND recentContext together, not just
  // transcript: the prompt itself explicitly hands the model both (see
  // buildDetectPrompt below) and allows it to draw on recent context, so a
  // term said right at the boundary of the previous detection window (now
  // sitting in recentContext, not this call's transcript) is legitimate, not
  // hallucinated. Confirmed by real usage: "packet switching" and "network
  // adapter" were both genuinely said but dropped here before this fix,
  // because they'd landed in recentContext rather than the current chunk.
  const normalizedHaystack = normalize(`${recentContext ?? ''} ${transcript}`)
  // Course-admin housekeeping, phrase-aware for the same reason
  // isEverydayWord is (see common-words.js): an exact-match set could only
  // ever catch a bare "reading", never "the reading" or "this week's reading",
  // which is the form the model actually emits most of the time.
  const isAdmin = (t) => {
    const term = t.trim().toLowerCase()
    if (ADMIN_WORDS.has(term)) return true
    const words = term.split(/[\s-]+/).filter(Boolean)
    // Every word ordinary or administrative, and at least one of them
    // administrative - otherwise this would just duplicate isEverydayWord.
    return words.length > 1
      && words.some(w => ADMIN_WORDS.has(w))
      && words.every(w => ADMIN_WORDS.has(w) || isEverydayWord(w))
  }
  const out = []
  for (const line of response.split('\n')) {
    const m = matchTermLine(line)
    if (!m) continue
    // The model is asked to only extract terms actually said, verbatim, but
    // isn't grammar-constrained to guarantee that (see file header): direct
    // testing surfaced it inventing a plausible-sounding but never-actually-
    // said term ("Algorithm") once nearby context was full of related
    // jargon, and separately producing a real term with "context": "None",
    // i.e. admitting it had no real anchor for it. Requiring the term
    // itself to actually appear in what was said (this chunk or recent
    // context) is a cheap, direct check against both.
    if (NON_DEFINITION.test(m[2])) {
      console.warn(`[demist] dropped "${m[1]}": the model's own definition says it is not a term (${JSON.stringify(m[2].slice(0, 60))})`)
      continue
    }
    if (!saidInTranscript(normalizedHaystack, m[1])) {
      console.warn('[demist] dropped likely-hallucinated term (not found in transcript or recent context, even allowing for misspelling):', m[1])
      continue
    }
    if (isAdmin(m[1])) {
      console.warn('[demist] dropped course-admin word, not lecture jargon:', m[1])
      continue
    }
    // The small models find jargon reliably but are poor at DECLINING
    // ordinary speech: measured 5/5 mundane excerpts producing cards,
    // including "raspberry" from "did you put the raspberry ones in the bag"
    // and "bye" from a goodbye. Prompt wording alone did not fix it. Applies
    // to single everyday words only, so multi-word jargon and genuine
    // one-word jargon (chemiosmosis, datagram, enthalpy) are untouched - see
    // common-words.js for why frequency-ranked lists are the wrong tool here.
    if (isEverydayWord(m[1])) {
      console.warn('[demist] dropped everyday word, not lecture jargon:', m[1])
      continue
    }
    // The same term twice in one response is not two cards. Measured on the
    // tiny tier: a single mundane excerpt returned ["settle", "settle"], which
    // would have produced two identical flashcards from one sentence.
    if (out.some(o => normalize(o.term) === normalize(m[1]))) continue
    out.push({ term: m[1], definition: m[2], context: m[3] })
    if (out.length >= 2) break
  }
  return out
}

function buildDetectPrompt(transcript, recentContext, subject, year, knownTerms) {
  const who = subject ? `a ${year ? `Year ${year} ` : ''}${subject} student` : 'a university student'
  // What has already been carded this session. Detection windows overlap by
  // design (recentContext is deliberately fed back in), so without this the
  // model re-finds the same concept and phrases it slightly differently each
  // time - measured on one 11-second recording producing BOTH "proton motive"
  // and "proton motive force" as separate cards with near-identical
  // definitions. The cloud detect-terms function has always taken a
  // known_terms list for exactly this reason; the on-device path simply never
  // had one, and the renderer's exact-string dedupe cannot catch a rephrasing.
  const already = (knownTerms ?? []).slice(-40).filter(Boolean)
  const exclusions = already.length
    ? `\nThese have already been explained to this student. Do not return them again, and do not return a longer or shorter wording of the same thing:\n${already.map(t => `- ${t}`).join('\n')}\n`
    : ''
  return `You are a study assistant. From the lecture excerpt below, identify at most 2 subject-specific technical terms ${who} is unlikely to know and would need explained to follow the lecture. Ignore common English words and anything already understood from context.
${exclusions}
${recentContext ? `Recent context: ${recentContext}\n\n` : ''}Lecture excerpt:
${transcript}

Respond with each term on its own line in exactly this format, keeping every label:
TERM: <term> | DEFINITION: <one-sentence plain-English definition, specific to how it was used above> | CONTEXT: <the exact sentence it appeared in, verbatim>

Example of a correctly formatted line:
TERM: mitochondrial matrix | DEFINITION: The fluid-filled space inside the inner membrane of a mitochondrion, where the Krebs cycle takes place. | CONTEXT: the reactions occur in the mitochondrial matrix.

If nothing in the excerpt qualifies, respond with exactly: NONE`
}

// Which tiers have to double-check themselves. Measured on
// test/term-precision.js, false positives on 7 mundane excerpts:
//
//   tiny  without verification  2/7      with verification  0/7
//   small without verification  0/7
//
// So this runs only where it is needed. It is not free - it costs one extra
// (very short) generation per candidate, and on the chemistry excerpt it
// talked itself out of "catalyst", a real term, though that excerpt still
// produced "enthalpy change" so nothing was missed outright. Paying a little
// recall to stop ordinary conversation reaching a flashcard deck is the right
// trade on the weak model and the wrong one on a model that does not need it.
// Was new Set(['tiny']), on the measurement that the larger tiers do not need
// help DECLINING ordinary speech. That measurement stands, but it answered a
// different question from the one this pass now asks. Mis-transcribed jargon
// ("Patriarchs" for Purkinje, "Epikartic" for nothing at all) sounds technical
// by construction, so it sails past every tier's own judgement, and the 2026-09
// production audit found the garbled cards spread across tiers rather than
// concentrated on tiny. Recognising a real term is knowledge, not capacity to
// refuse, so every tier is asked.
const NEEDS_VERIFICATION = new Set(['tiny', 'small', 'large'])

// Ask the model whether a candidate is really jargon, one term at a time,
// with the answer constrained to a single boolean.
//
// This exists so that how good a machine is stops deciding how good the term
// cards are. Extraction is an open-ended generative task and small models
// over-produce at it - asked to find terms, they find something, which is why
// the 1.5B put "Take care" and "settle" into a flashcard deck. Judging one
// candidate is a closed binary question, which is a far easier task for the
// same weights, and the grammar removes the model's ability to waffle instead
// of answering.
//
// Deliberately NOT given the definition the model just wrote: that definition
// is the model's own justification for the term, and including it just invites
// it to agree with itself. It gets the term and the subject, and nothing else
// (the sentence was dropped on 2026-11-03, see below).
//
// The lowest probability of "true" that keeps a candidate (llama-server only).
// 0.2, not 0.5: see the measurement in verifyTerm. Mis-hearings still land far
// below it ("dechloridation" scores 0.000) and everyday words near 0.
const VERIFY_MIN_PROBABILITY = 0.2
async function verifyTerm(term, sentence, subject) {
  // Rewritten 2026-10-18. The previous wording was almost entirely about when
  // to say no ("answer false if you do not recognise it, if it looks like a
  // mis-transcription, if it is ordinary English..."), and the 3B model took
  // the hint: on test/term-precision.js it rejected EVERY candidate on all 5
  // technical excerpts, ATP synthase and activation energy included. Since
  // 8c59724 (2026-09-20) widened verification to every tier, that meant
  // desktop users on 'small' got almost no term cards for four weeks; in
  // production, 506 detections with 0 errors produced 0 terms. Ask the
  // question plainly, show what yes and no look like, and keep the
  // mis-hearing examples that are the reason this pass exists.
  const who = subject ? `in ${subject}` : 'in an academic subject'
  // Fixed text FIRST, the sentence and candidate LAST (reordered 2026-10-20).
  // llama.cpp reuses whatever start of the prompt is already evaluated in the
  // context, so with this order each check after the first only reads the
  // new sentence and word, not the ~150 tokens of instructions and examples
  // again. On a CPU, reading those was most of each check's ~15s.
  // The question is asked again AFTER the candidate: with it only before, the
  // 1.5B model turned much stricter (test/define-precision.js: 3 of 5
  // technical excerpts lost, "income effect" and "datagram" among them). The
  // short repeated question costs a few tokens; the examples stay reusable.
  //
  // 2026-11-03: the lecture sentence is no longer shown, and on llama-server
  // the answer is the model's probability of "true", kept at
  // VERIFY_MIN_PROBABILITY rather than at its one-word reply. Measured on
  // seven real desktop lectures (physiotherapy, bioinformatics, law, English,
  // philosophy, history, computer science; 59 hand-labelled real terms among
  // 560 candidates): the old check kept 19 real terms and 26 non-terms; this
  // one, with the site's common-word filter (lib/vocabulary.ts), keeps 34 and
  // 28. Real speech-recognition sentences are run-on and noisy, and showing
  // one made the 1.5B model LESS willing to call "plagiarism", "derivative"
  // or "DNA" a term, not more; most real terms then scored 0.2-0.5, which a
  // yes/no reply rounds to no. Paying desktop users were getting zero cards
  // from whole lectures. `sentence` stays in the signature for defineOne.
  void sentence
  const prompt = `Answer with JSON only: {"technical": true} or {"technical": false}.

You will be asked whether a candidate is a recognised technical or academic term ${who}.

Yes, true: genuine terms, including well-known ones. Examples: "ATP synthase", "catalyst", "datagram", "income effect", "activation energy", "loss function".
No, false: everyday words or phrases ("take care", "jacket", "five or six seconds"), and words speech recognition mis-heard, which sound technical but are not real terms. Examples: "Patriarchs fibres" (really "Purkinje fibres"), "S-mode" (really "SA node"), "dechloridation" (really "depolarisation").

Candidate: "${term}"

Is "${term}" a recognised technical or academic term ${who}?`
  if (engine === 'server') {
    try {
      const p = await llamaServer.verdictProbability(prompt, 'technical', DEFINE_CALL_TIMEOUT_MS)
      if (p !== null) return p >= VERIFY_MIN_PROBABILITY
    } catch (e) {
      // Out of time: the machine is struggling, so asking again would only
      // add to it. This candidate gets no card; the batch budget does the rest.
      if (e?.name === 'AbortError') return false
      console.error('[demist] term verification (probability) failed, asking for a plain answer:', e?.message ?? e)
    }
  }
  try {
    session.resetChatHistory()
    const response = await session.prompt(prompt, { grammar: verdictGrammar })
    return verdictGrammar.parse(response)?.technical === true
  } catch (e) {
    // A failed verification must not silently delete a real term: fall back to
    // keeping the candidate, which is exactly the behaviour before this pass
    // existed.
    console.error('[demist] term verification failed, keeping the candidate:', e?.message ?? e)
    return true
  }
}

async function runDetectOnce(transcript, recentContext, subject, year, knownTerms) {
  const prompt = buildDetectPrompt(transcript, recentContext, subject, year, knownTerms)
  const run = queue.then(async () => {
    // Each call is independent: recentContext/transcript above already
    // carry everything the prompt needs. LlamaChatSession accumulates
    // conversation history by design (it's built for multi-turn chat), so
    // without this reset every call over a session left the previous
    // exchange in context: the window grew every single call, made each
    // one slower than the last, and eventually overflowed the context
    // entirely, which is consistent with "gets slow over time" and "term
    // detection stops working" both being the same underlying bug.
    session.resetChatHistory()
    const response = await session.prompt(prompt)
    // The raw model output, before any parsing or filtering. Without this,
    // "no term cards appeared" is unattributable: the model returning NONE,
    // the model returning something matchTermLine cannot parse, and every
    // candidate being filtered out all look identical from outside.
    if (process.env.DEMIST_LLM_DEBUG === '1') {
      console.log(`[demist] --- raw model output (${loadedTier}) ---
${response}
--- end ---`)
    }
    const candidates = parseTermLines(response, transcript, recentContext)
    if (!candidates.length || !NEEDS_VERIFICATION.has(loadedTier)) return candidates
    // Inside the queue on purpose: verifyTerm drives the same
    // LlamaChatSession, so it cannot run concurrently with anything else.
    const kept = []
    for (const c of candidates) {
      if (await verifyTerm(c.term, c.context || transcript, subject)) kept.push(c)
      else console.warn(`[demist] dropped "${c.term}": the model itself judged it not a technical term`)
    }
    return kept
  })
  // Swallow so one failed call doesn't poison the queue for calls behind it.
  queue = run.catch(() => {})
  try {
    return await run
  } catch (e) {
    console.error('[demist] detectTerms generation failed:', e?.message ?? e)
    return []
  }
}

// Direct testing measured ~40-60s per call on this tier/hardware (CPU-only,
// see gpu:false above), regardless of output length (capping maxTokens
// didn't meaningfully speed it up: the model is just slow here, not
// rambling). The desktop app batches new speech into a detectTerms() call
// every 4s (see recordingSession.tsx's detectionIntervalMs), so strictly
// queuing every call in arrival order meant each one waited behind roughly
// ten others by the time it ran: term cards showing up a minute or more
// after they were actually said, and summarize() (below, sharing this same
// queue) stuck behind however large that backlog had grown by session end.
// Instead of queuing unboundedly, only one call actually runs at a time;
// anything that arrives while it's running gets merged into a single
// pending batch (transcripts concatenated) rather than queued separately,
// and that merged batch runs once as soon as the model is free. This bounds
// the worst case to "whatever's currently running, plus one merged batch"
// instead of unbounded growth, at the cost of not getting a separate pass
// over every single 4s window when the model can't keep up with that cadence.
let detectBusy = false
let pendingBatch = null
let pendingWaiters = []

async function detectTerms(transcript, recentContext, subject, year, emitProgress, knownTerms) {
  if (!transcript?.trim()) return []
  await ensureLoaded(emitProgress, 'detectTerms')

  if (detectBusy) {
    if (pendingBatch) {
      pendingBatch.transcript += ' ' + transcript
      if (recentContext) pendingBatch.context = recentContext
    } else {
      pendingBatch = { transcript, context: recentContext, subject, year, knownTerms }
    }
    return new Promise(resolve => pendingWaiters.push(resolve))
  }

  detectBusy = true
  const result = await runDetectOnce(transcript, recentContext, subject, year, knownTerms)
  // Drain whatever piled up while the call above was running. A loop, not a
  // single pass: more callers can arrive (and merge into a fresh
  // pendingBatch) while THIS drain call is itself running.
  while (pendingBatch) {
    const batch = pendingBatch
    pendingBatch = null
    const waiters = pendingWaiters
    pendingWaiters = []
    const batchResult = await runDetectOnce(batch.transcript, batch.context, batch.subject, batch.year, batch.knownTerms)
    waiters.forEach(resolve => resolve(batchResult))
  }
  detectBusy = false
  return result
}

// ── Candidates-first term detection (2026-10-20) ────────────────────────────
//
// detectTerms above asks the model to READ an excerpt and WRITE up to two
// TERM|DEFINITION|CONTEXT lines, then verifies each one. Every 4-second window
// pays for that, including the many that are greetings and admin. On a laptop
// with no graphics card a call measured 20-86s (CPU only), the renderer asks
// every ~4s, so calls merged, grew and timed out: two 8GB laptops logged about
// 240 failed detections in a single lecture each, and students got no cards.
//
// This path takes candidates already picked by the renderer's rule-based
// extractor (web/lib/extractTerms.ts, the same one the web uses, instant and
// free), so a window with no candidates never reaches the model at all. For
// the rest the model only:
//   1. answers yes/no per candidate (verifyTerm, a few output tokens), and
//   2. writes a definition for at most DEFINE_MAX_PER_WINDOW that pass.
// Writing is what costs on a CPU, and this writes one or two short
// definitions instead of whole term lines for every window. Same models, same
// device, nothing leaves the machine.
const DEFINE_MAX_CANDIDATES = 6
const DEFINE_MAX_PER_WINDOW = 2
// A batch stops checking candidates after this long, and no one model call
// may run past DEFINE_CALL_TIMEOUT_MS, so the worst batch is about 3 minutes.
// Without these, six checks at the 120s request timeout outlasted the 5-minute
// call timeout in main.js on a laptop short of memory; the term worker was
// killed mid-lecture (14 times for one student, 2026-10), each kill cost a
// model reload that made the machine slower still, and after two the crash
// guard paused terms for ten minutes.
const DEFINE_BATCH_BUDGET_MS = Number(process.env.DEMIST_DEFINE_BUDGET_MS) || 60_000
const DEFINE_CALL_TIMEOUT_MS = 45_000

async function defineOne(term, sentence, subject, year) {
  const who = subject ? `a ${year ? `Year ${year} ` : ''}${subject} student` : 'a university student'
  // Fixed text first, the variable part last, for prefix reuse (see verifyTerm).
  // "Give the standard textbook meaning..." added 2026-12-22: the model copied
  // the lecturer's example into the definition ("excluding zero") and invented
  // formulas. Dropping the sentence altogether was worse: it reversed
  // "oxidation" and lost the meaning of "consideration" in Law.
  const prompt = `Return JSON with a single field "definition": ONE short plain-English sentence, at most 25 words, explaining what the term below means as it is used in its sentence, for ${who} who has not met it before. Say what it actually is or does. Do not use the term itself as its own explanation. Give the standard textbook meaning that is true every time the term is used. The sentence only shows which meaning is intended: do not copy its particular numbers, results or examples into the definition. Do not give a formula.

Sentence from a lecture: "${sentence}"
Term: "${term}"`
  session.resetChatHistory()
  // Writing is the expensive part on a CPU (~5 tokens/s measured), so the
  // budget is tight. The 1.5B model still sometimes runs on into a second or
  // third sentence; a reply cut off mid-string is not valid JSON, and that
  // used to throw and lose the whole window ("income effect", 2026-10-20).
  const response = await session.prompt(prompt, { grammar: explainGrammar, maxTokens: 64, timeoutMs: DEFINE_CALL_TIMEOUT_MS })
  try {
    return explainGrammar.parse(response)?.definition?.trim() || null
  } catch {
    return salvageDefinition(response)
  }
}

// The complete sentences of a definition whose JSON was cut off, or null.
function salvageDefinition(raw) {
  const m = /"definition"\s*:\s*"([\s\S]*)/.exec(raw ?? '')
  if (!m) return null
  const text = m[1].replace(/\\"/g, '"')
  const end = text.search(/[.!?](?:\s|$)[^.!?]*$/)
  const sentence = end > 0 ? text.slice(0, end + 1).trim() : ''
  return sentence.length >= 25 ? sentence : null
}

async function runDefineOnce(candidates, subject, year, knownTerms) {
  const known = new Set((knownTerms ?? []).map(t => String(t).toLowerCase()))
  const run = queue.then(async () => {
    // All the yes/no checks first, then all the definitions: consecutive
    // prompts of the same kind share their opening, which llama.cpp reuses
    // instead of re-reading. Alternating check/define/check threw that away.
    // Extractor order is phrases first, then single words, so the most
    // specific candidates get the limited definition budget.
    const accepted = []
    const startedAt = Date.now()
    for (const c of candidates) {
      if (accepted.length >= DEFINE_MAX_PER_WINDOW) break
      if (Date.now() - startedAt > DEFINE_BATCH_BUDGET_MS) {
        console.warn('[demist] term checks are running slowly on this machine; leaving the rest of this window')
        break
      }
      if (known.has(c.term.toLowerCase())) continue
      if (await verifyTerm(c.term, c.sentence, subject)) accepted.push(c)
      else console.warn(`[demist] dropped "${c.term}": the model itself judged it not a technical term`)
    }
    const kept = []
    for (const c of accepted) {
      // One failed definition must not cost the window its other term.
      const definition = await defineOne(c.term, c.sentence, subject, year).catch((e) => {
        console.error(`[demist] defining "${c.term}" failed:`, e?.message ?? e)
        return null
      })
      if (definition) kept.push({ term: c.term, definition, context: c.sentence })
    }
    return kept
  })
  queue = run.catch(() => {})
  try {
    return await run
  } catch (e) {
    console.error('[demist] defineCandidates generation failed:', e?.message ?? e)
    return []
  }
}

// One window at a time. Windows that arrive meanwhile are MERGED (newest
// candidates kept, capped), not queued, so a slow machine falls behind by at
// most one batch instead of an ever-growing queue that ends in timeouts.
let defineBusy = false
let definePending = null
let definePendingWaiters = []

async function defineCandidates(candidates, subject, year, emitProgress, knownTerms) {
  const list = (candidates ?? [])
    .filter(c => c && typeof c.term === 'string' && c.term.trim() && typeof c.sentence === 'string')
    .slice(0, DEFINE_MAX_CANDIDATES)
  if (!list.length) return []
  await ensureLoaded(emitProgress, 'defineCandidates')

  if (defineBusy) {
    if (definePending) {
      const seen = new Set(list.map(c => c.term.toLowerCase()))
      const older = definePending.candidates.filter(c => !seen.has(c.term.toLowerCase()))
      definePending.candidates = [...list, ...older].slice(0, DEFINE_MAX_CANDIDATES)
      definePending.knownTerms = knownTerms
    } else {
      definePending = { candidates: list, subject, year, knownTerms }
    }
    return new Promise(resolve => definePendingWaiters.push(resolve))
  }

  defineBusy = true
  try {
    const result = await runDefineOnce(list, subject, year, knownTerms)
    while (definePending) {
      const batch = definePending
      definePending = null
      const waiters = definePendingWaiters
      definePendingWaiters = []
      const batchResult = await runDefineOnce(batch.candidates, batch.subject, batch.year, batch.knownTerms)
      waiters.forEach(resolve => resolve(batchResult))
    }
    return result
  } finally {
    defineBusy = false
  }
}

// On-device replacement for the detect-terms edge function's `explain_mode`,
// which is what the "select a phrase and ask what it means" popups in the
// transcript, the summary and the flashcard reader call.
//
// Those three popups were the last place the desktop app sent text a user had
// derived from their own lecture to OpenAI, which contradicted the app's own
// privacy policy outright. Everything they need is already resident in this
// worker, so routing them here costs no extra memory and no extra model - only
// the same few seconds of local generation every other call here takes.
//
// Unlike detectTerms this NEVER returns nothing on a judgement call. The user
// selected the phrase and asked; refusing to answer because the phrase looks
// ordinary would be answering a different question than the one asked.
async function explain(text, subject, year) {
  const phrase = text?.trim()
  if (!phrase) return null
  await ensureLoaded(undefined, 'explain')

  const who = subject
    ? `a ${year ? `Year ${year} ` : ''}${subject} student`
    : 'a university student'
  const prompt = `Explain what "${phrase}" means, for ${who} who has just met it in a lecture and does not know it.

Write one or two plain-English sentences. Be specific and concrete: say what it actually is or does, not that it is "a term used in this field". Do not repeat the phrase back as its own definition.

Return JSON with a single field "definition".`

  // Same queue as detectTerms/summarize: one LlamaChatSession, one context
  // sequence, so these cannot overlap.
  const run = queue.then(async () => {
    session.resetChatHistory()
    const response = await session.prompt(prompt, { grammar: explainGrammar })
    return explainGrammar.parse(response)?.definition?.trim() || null
  })
  queue = run.catch(() => {})
  try {
    return await run
  } catch (e) {
    console.error('[demist] explain generation failed:', e?.message ?? e)
    return null
  }
}

// On-device replacement for the summarize-session edge function's OpenAI
// call, so the "nothing leaves the device" guarantee (see file header)
// extends to end-of-lecture summaries too, not just live term detection.
// Shares the same LlamaChatSession/queue as detectTerms above, for the same
// reason: one context sequence, one call at a time.
async function summarize(termRows, subject) {
  if (!termRows?.length) return null
  await ensureLoaded(undefined, 'summarize')

  const context = subject ? `for a lecture on "${subject}"` : 'from a lecture'
  const termList = termRows.slice(0, SUMMARY_MAX_TERMS).map((t) => `- ${t.term}: ${t.definition}`).join('\n')
  const prompt = `These terms were extracted ${context}:

${termList}

Write a 1-2 sentence summary of what this lecture covered, based only on the terms above. Be specific. Return JSON with a single field "synopsis".`

  const run = queue.then(async () => {
    session.resetChatHistory()
    const response = await session.prompt(prompt, { grammar: summaryGrammar })
    const parsed = summaryGrammar.parse(response)
    return parsed.synopsis?.trim() || null
  })
  queue = run.catch(() => {})
  return run
}

// Lecture notes, one piece of transcript at a time (web/lib/makeNotes.ts cuts
// the lecture up and drives this, so it can stop between pieces the moment a
// new recording starts). Runs only after a lecture, never during one.
//
// Measured 2026-11-24 on the bundled 1.5B model, 4 threads: 10-13 s for 2,000
// characters of lecture, so about 5 minutes for an hour of speech on a
// mid-range computer. It stays close to the transcript but does slip (an
// invented "5-7 items"), which is why the page checks every number and name
// against the transcript before showing a point (web/lib/lectureNotes.ts).
async function noteChunk(text, subject, language) {
  const piece = String(text ?? '').trim()
  if (!piece) return null
  await ensureLoaded(undefined, 'noteChunk')
  // As a system message: the same rules in the user turn gave vaguer points
  // and textbook padding (measured 2026-11-24, same lecture, same model).
  // The subject is deliberately not given: it came back as the heading, and
  // it invites general knowledge about the subject instead of this lecture.
  const system = `You write a student's lecture notes from a transcript of part of a lecture. The transcript was made by speech recognition, so some words are misheard.
Rules:
- Use only what the transcript says. Never add facts, names, dates or examples of your own.
- Keep names, dates and numbers exactly as the lecturer said them, and use the lecturer's own terms.
- Each point is one complete, specific idea a student could revise from: definitions, reasons, evidence, examples, criticisms.
- Leave out greetings, filler and repetition. If a sentence makes no sense, leave it out.
- Write in ${language || 'the language of the transcript'}.`
  const prompt = `<lecture>
${piece}
</lecture>

Write the notes as JSON with "heading" (a few words naming this topic) and "points".`
  const run = queue.then(async () => {
    session.resetChatHistory()
    // The in-process fallback has no system option here, so it gets the rules
    // at the top of the prompt instead.
    const opts = { grammar: notesGrammar, maxTokens: 600, timeoutMs: 150_000 }
    const response = engine === 'server'
      ? await session.prompt(prompt, { ...opts, system })
      : await session.prompt(`${system}

${prompt}`, opts)
    try {
      return notesGrammar.parse(response)
    } catch {
      return salvageNotes(response)
    }
  })
  queue = run.catch(() => {})
  return run
}

// The complete points of a reply that was cut off before its JSON closed.
function salvageNotes(raw) {
  const heading = /"heading"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw ?? '')?.[1] ?? ''
  const at = (raw ?? '').indexOf('"points"')
  if (at < 0) return null
  const points = []
  for (const m of raw.slice(at + 8).matchAll(/"((?:[^"\\]|\\.)+)"\s*(?=[,\]])/g)) {
    try { points.push(JSON.parse(`"${m[1]}"`)) } catch { /* a broken escape: skip this point */ }
  }
  return points.length ? { heading, points } : null
}

// matchTermLine is exported for test/run-all.js: a parser that silently
// rejected the model's real output cost a whole lecture's term cards, and that
// is checkable in milliseconds without loading a 2GB model.
// matchTermLine and saidInTranscript are exported for test/run-all.js: a parser
// that silently rejected the model's real output cost a whole lecture's term
// cards, and a transcript check that silently rejected correctly-spelled terms
// cost the best ones. Both are checkable in milliseconds without loading a 2GB
// model, which is the only reason either bug survived as long as it did.
module.exports = { detectTerms, defineCandidates, explain, summarize, noteChunk, salvageNotes, preload, getTier, setTier, matchTermLine, saidInTranscript, normalize, engineInUse: () => engine }
