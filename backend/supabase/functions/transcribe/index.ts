import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const ALLOWED_ORIGINS = ['https://demist.app', 'https://www.demist.app', 'http://localhost:3000', 'http://localhost:3001']
const MAX_AUDIO_BYTES = 25 * 1024 * 1024 // 25 MB

// What Whisper calls every language it can hear, by the code it accepts. Also
// the allowlist for the `lang` parameter, and how the client learns which
// language a chunk was in (web/lib/otherLanguages.ts).
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'english', zh: 'chinese', de: 'german', es: 'spanish', ru: 'russian', ko: 'korean', fr: 'french',
  ja: 'japanese', pt: 'portuguese', tr: 'turkish', pl: 'polish', ca: 'catalan', nl: 'dutch', ar: 'arabic',
  sv: 'swedish', it: 'italian', id: 'indonesian', hi: 'hindi', fi: 'finnish', vi: 'vietnamese', he: 'hebrew',
  uk: 'ukrainian', el: 'greek', ms: 'malay', cs: 'czech', ro: 'romanian', da: 'danish', hu: 'hungarian', ta: 'tamil',
  no: 'norwegian', th: 'thai', ur: 'urdu', hr: 'croatian', bg: 'bulgarian', lt: 'lithuanian', la: 'latin',
  mi: 'maori', ml: 'malayalam', cy: 'welsh', sk: 'slovak', te: 'telugu', fa: 'persian', lv: 'latvian', bn: 'bengali',
  sr: 'serbian', az: 'azerbaijani', sl: 'slovenian', kn: 'kannada', et: 'estonian', mk: 'macedonian', br: 'breton',
  eu: 'basque', is: 'icelandic', hy: 'armenian', ne: 'nepali', mn: 'mongolian', bs: 'bosnian', kk: 'kazakh',
  sq: 'albanian', sw: 'swahili', gl: 'galician', mr: 'marathi', pa: 'punjabi', si: 'sinhala', km: 'khmer',
  sn: 'shona', yo: 'yoruba', so: 'somali', af: 'afrikaans', oc: 'occitan', ka: 'georgian', be: 'belarusian',
  tg: 'tajik', sd: 'sindhi', gu: 'gujarati', am: 'amharic', yi: 'yiddish', lo: 'lao', uz: 'uzbek', fo: 'faroese',
  tk: 'turkmen', nn: 'nynorsk', mt: 'maltese', lb: 'luxembourgish', my: 'myanmar', tl: 'tagalog', mg: 'malagasy',
  as: 'assamese', tt: 'tatar', ln: 'lingala', ha: 'hausa', jw: 'javanese', su: 'sundanese', yue: 'cantonese',
}
const LANGUAGE_CODES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(LANGUAGE_NAMES).map(([code, name]) => [name, code])),
  mandarin: 'zh', burmese: 'my', panjabi: 'pa', castilian: 'es', flemish: 'nl',
}

// Providers answer with a code, a plain name or a longer one (Groq's name for
// Greek matched nothing, so Greek lectures got no terms at all).
function languageCode(reported: unknown): string | null {
  const name = String(reported ?? '').trim().toLowerCase()
  if (!name) return null
  if (Object.hasOwn(LANGUAGE_NAMES, name)) return name
  if (Object.hasOwn(LANGUAGE_CODES, name)) return LANGUAGE_CODES[name]
  const word = name.split(/[^a-z]+/).find(w => w.length > 2 && Object.hasOwn(LANGUAGE_CODES, w))
  if (!word) console.warn(`transcribe: language name not recognised: ${name.slice(0, 40)}`)
  return word ? LANGUAGE_CODES[word] : null
}

// Whisper invents filler phrases on silence
const HALLUCINATION_PATTERNS = [
  /^(\s*thank you[.!]?\s*)+$/i,
  /^(\s*thanks for watching[.!]?\s*)+$/i,
  /^(\s*you[.!]?\s*)+$/i,
  /^(\s*bye[.!]?\s*)+$/i,
  /subtitles by|subscribe to|amara\.org/i,
  /^[\s.!?]*$/,
]
const isHallucination = (s: string) => HALLUCINATION_PATTERNS.some(re => re.test(s))

// Duration-weighted mean of the per-segment average log probability, so a
// long clear passage is not dragged under by one short mumble. Null when
// the provider omits segments (Groq and OpenAI both return them for
// verbose_json, but this must not become a hard dependency: a missing
// value means "unknown", and unknown is treated as confident downstream
// rather than silently suppressing every card).
// deno-lint-ignore no-explicit-any
function meanConfidence(data: any): number | null {
  let weighted = 0
  let totalDur = 0
  for (const seg of Array.isArray(data?.segments) ? data.segments : []) {
    const lp = typeof seg?.avg_logprob === 'number' ? seg.avg_logprob : null
    if (lp === null) continue
    const dur = Math.max(0.1, (Number(seg?.end) || 0) - (Number(seg?.start) || 0))
    weighted += lp * dur
    totalDur += dur
  }
  return totalDur > 0 ? weighted / totalDur : null
}

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  }
}

// ── The browser is a demo ───────────────────────────────────────────────────
// Only the website calls this function, and every call costs money. People who
// do not pay get 3 recordings of 10 minutes (web/lib/webTrial.ts). The page
// counts those; this is the limit that cannot be got round. A call is about
// 5 to 8 seconds of speech, so 360 is never reached inside the 30 minutes.
const DEMO_CALLS = 360
// Accounts from before this were promised 5 hours in their free week, and keep
// it until the week ends. Mirrors BROWSER_DEMO_START in entitlementRules.ts.
const BROWSER_DEMO_START = Date.parse('2027-01-02T00:00:00Z')
const WEEK_MS = 7 * 86_400_000

// deno-lint-ignore no-explicit-any
async function demoOver(supabase: any, userId: string, createdAt: string): Promise<boolean> {
  const created = Date.parse(createdAt)
  if (created < BROWSER_DEMO_START && created + WEEK_MS > Date.now()) return false
  const [calls, sub, profile] = await Promise.all([
    supabase.from('usage_events').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('event_type', 'transcribe'),
    supabase.from('subscriptions').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('web_trial_exempt').eq('id', userId).maybeSingle(),
  ])
  // A failed read must never cut off someone who pays.
  if (calls.error || sub.error || profile.error) { console.error('transcribe: demo check', calls.error?.code, sub.error?.code, profile.error?.code); return false }
  if ((calls.count ?? 0) < DEMO_CALLS || profile.data?.web_trial_exempt) return false
  const s = sub.data
  const pro = s?.plan === 'pro' && (!s.current_period_end || Date.parse(s.current_period_end) > Date.now())
  // Pro from a university offer keeps the browser limit, as on the page.
  return !pro || !!(s.org_code && !s.stripe_subscription_id && !s.store_transaction_id)
}

serve(async (req) => {
  const origin = req.headers.get('origin')
  const CORS = corsHeaders(origin)

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: CORS })
  }

  // Authenticate the caller
  const authHeader = req.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }
  const token = authHeader.slice(7)
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: `Bearer ${token}` } } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }

  // Rate limit: 900 requests/hour (covers ~75-min recording at 5s chunks).
  // Backed by Postgres (migration 032), not an in-process Map: this function
  // can run as several concurrent isolates, and each one having its own
  // separate 900/hour counter meant the real ceiling was 900 times however
  // many happened to be warm, not 900.
  const [{ data: rateOk }, over] = await Promise.all([
    supabase.rpc('check_rate_limit', { p_key: `transcribe:${user.id}`, p_max: 900, p_window_minutes: 60 }),
    demoOver(supabase, user.id, user.created_at),
  ])
  if (over) {
    return new Response(JSON.stringify({ error: 'demo_over' }), {
      status: 403,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }
  if (!rateOk) {
    return new Response(JSON.stringify({ error: 'rate_limited' }), {
      status: 429,
      headers: { ...CORS, 'Content-Type': 'application/json', 'Retry-After': '3600' },
    })
  }

  try {
    const url = new URL(req.url)
    const sessionId = url.searchParams.get('session_id')
    const chunkIndexParam = url.searchParams.get('chunk_index')
    const chunkIndex = chunkIndexParam !== null ? Number(chunkIndexParam) : null
    // The lecture's language so far, once the client has heard enough to tell.
    const langParam = url.searchParams.get('lang') ?? ''
    const lectureLang = Object.hasOwn(LANGUAGE_NAMES, langParam) ? langParam : null

    const contentType = req.headers.get('content-type') ?? 'audio/webm'
    const audioBytes = await req.arrayBuffer()

    if (audioBytes.byteLength < 1000) {
      return new Response(JSON.stringify({ text: '' }), {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      })
    }

    if (audioBytes.byteLength > MAX_AUDIO_BYTES) {
      return new Response(JSON.stringify({ error: 'audio_too_large' }), {
        status: 413,
        headers: { ...CORS, 'Content-Type': 'application/json' },
      })
    }

    // Whitelist extensions: never trust Content-Type from the client blindly
    const ext = contentType.includes('mp4') || contentType.includes('m4a') ? 'mp4'
      : contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3'
      : contentType.includes('ogg') ? 'ogg'
      : 'webm'
    const file = new File([audioBytes], `audio.${ext}`, { type: contentType })

    const GROQ_KEY = Deno.env.get('GROQ_API_KEY')
    const OPENAI_KEY = Deno.env.get('OPENAI_API_KEY')
    const PROVIDERS = {
      groq: { url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo', key: GROQ_KEY },
      openai: { url: 'https://api.openai.com/v1/audio/transcriptions', model: 'whisper-1', key: OPENAI_KEY },
    } as const
    type Provider = keyof typeof PROVIDERS

    const callWhisper = (p: Provider, language?: string) => {
      const form = new FormData()
      form.append('file', file)
      form.append('model', PROVIDERS[p].model)
      // verbose_json, not json, purely for segments[].avg_logprob. Whisper's own
      // confidence is the only honest signal for "did the transcriber actually
      // understand this audio", and without it the downstream term detector
      // cannot tell a clearly-heard technical word from a confident guess at
      // mush. A 2026-09 audit found cards for "Patriarchs" (Purkinje), "S-mode"
      // (SA node) and "Spontaneous dechloridation" (spontaneous depolarization):
      // real terms the transcriber mangled, then the detector defined verbatim.
      // Costs nothing extra; the field is already computed.
      form.append('response_format', 'verbose_json')
      if (language) form.append('language', language)
      return fetch(PROVIDERS[p].url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${PROVIDERS[p].key ?? ''}` },
        body: form,
      })
    }

    // Groq first (cheapest), OpenAI when Groq turns the chunk away for ANY
    // reason: its free tier is 10 requests a minute and 100 a day for the whole
    // account (cut 2026-12-14), and a paid account that reaches its monthly
    // spend limit answers 400, not 429. OpenAI costs ~$0.36/hour against Groq's
    // ~$0.08 but keeps every student transcribing; usage_events records which
    // provider actually served each chunk.
    let provider: Provider = GROQ_KEY ? 'groq' : 'openai'
    let response = await callWhisper(provider)
    if (!response.ok && provider === 'groq' && OPENAI_KEY) {
      // The body names the limit that was hit (per minute, per day or spend).
      const reason = (await response.text().catch(() => '')).slice(0, 300)
      console.warn(`transcribe: groq ${response.status}, falling back to openai: ${reason}`)
      provider = 'openai'
      response = await callWhisper(provider)
    }

    if (!response.ok) {
      const err = await response.text()
      console.error('Whisper error:', response.status, err)
      // Same reasoning as detect-terms: 200 {text: ''} is the shape of a silent
      // chunk, so a dead transcription provider looked exactly like a student
      // who wasn't talking. Groq is primary here and stayed healthy through the
      // 2026 OpenAI outage, which is the only reason transcription survived it -
      // the swallow was always there, it just never got exercised.
      const rateLimited = response.status === 429
      return new Response(
        JSON.stringify({ text: '', error: rateLimited ? 'ai_rate_limited' : 'ai_unavailable' }),
        { status: rateLimited ? 429 : 503, headers: { ...CORS, 'Content-Type': 'application/json' } }
      )
    }

    let data = await response.json()
    let confidence = meanConfidence(data)
    let calls = 1

    // Whisper guesses the language afresh for every few seconds of audio, and on
    // a distant voice it guesses wrong: 9 of 41 back-of-room English chunks came
    // back as invented Welsh. When the guess disagrees with the lecture, ask
    // again in the lecture's language and keep whichever it was surer of (word
    // errors on that audio: 44.9% to 18.5%, 2026-12-15).
    // Not simply forced on every chunk, because in a language class that turns
    // real speech into the wrong language. For the same reason a chunk heard as
    // English is always believed: retrying those rewrote real English as French.
    const heard = languageCode(data.language)
    if (lectureLang && heard && heard !== 'en' && heard !== lectureLang && String(data.text ?? '').trim()) {
      try {
        const retry = await callWhisper(provider, lectureLang)
        if (retry.ok) {
          calls = 2
          const second = await retry.json()
          const secondConfidence = meanConfidence(second)
          const better = secondConfidence !== null && (confidence === null || secondConfidence > confidence)
          if (better && !isHallucination(String(second.text ?? '').trim())) {
            data = second
            confidence = secondConfidence
          }
        } else {
          await retry.body?.cancel()
        }
      } catch (e) {
        // The first answer still stands.
        console.warn('transcribe: language retry failed:', e)
      }
    }
    const text: string = data.text ?? ''
    const language = languageCode(data.language)

    // The confidence gate degrades silently by design: a null means "unknown"
    // and the renderer treats unknown as confident, so term detection is never
    // switched off by a provider quirk. The cost of that safety is that a
    // provider which stops returning segments would disable the feature with
    // no symptom at all - exactly the failure mode this whole audit has been
    // about. So say it once per occurrence rather than never.
    if (confidence === null) {
      console.warn(`transcribe: no usable avg_logprob (provider=${provider}); term detection will not be confidence-gated for this chunk`)
    }

    const collapseRepeats = (s: string): string => {
      const parts = s.split(/(?<=[.!?])\s+/)
      const out: string[] = []
      let last = ''; let run = 0
      for (const p of parts) {
        const key = p.trim().toLowerCase()
        if (key === last) { run++; if (run >= 2) continue } else { run = 0; last = key }
        out.push(p)
      }
      return out.join(' ')
    }
    let cleanText = collapseRepeats(text.trim())
    if (isHallucination(cleanText)) cleanText = ''

    // Fire-and-forget usage logging: never block the response on this.
    // Billed seconds, not a guess: verbose_json carries the audio duration.
    // Groq whisper-large-v3-turbo is $0.04/hour with a 10-second MINIMUM per
    // request, so a 5s chunk bills as 10s; OpenAI whisper-1 is $0.006/minute
    // per second. The old flat "5s at $0.0002/min" logged roughly 1/6 of the
    // real Groq cost. Re-check console.groq.com/pricing if these change.
    const audioSeconds = Number(data.duration) > 0 ? Number(data.duration) : 5
    const cost = calls * (provider === 'groq'
      ? Math.max(10, audioSeconds) * (0.04 / 3600)
      : audioSeconds * (0.006 / 60))
    supabase.from('usage_events').insert({
      user_id: user.id,
      event_type: 'transcribe',
      provider,
      tokens_used: null,
      cost_usd: cost,
      session_id: sessionId,
    }).then(({ error }) => { if (error) console.error('usage_events insert error:', error.message) })

    // Persist the chunk so the dashboard can stream it live via Supabase Realtime
    if (cleanText && sessionId && chunkIndex !== null && Number.isFinite(chunkIndex)) {
      // transcript_chunks has no user_id column (id, session_id, chunk_index,
      // text, created_at only) - ownership is via session_id -> sessions.user_id.
      // Sending user_id here was a schema mismatch that made every insert fail
      // outright (PostgREST: column "user_id" does not exist), independent of
      // and on top of migration 029's missing INSERT policy.
      const { error: insertErr } = await supabase.from('transcript_chunks').insert({
        session_id: sessionId,
        text: cleanText,
        chunk_index: chunkIndex,
      })
      if (insertErr) console.error('transcript_chunks insert error:', insertErr.message)
    }

    return new Response(JSON.stringify({ text: cleanText, confidence, language }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('transcribe error:', e)
    return new Response(JSON.stringify({ text: '', error: 'ai_error' }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }
})
