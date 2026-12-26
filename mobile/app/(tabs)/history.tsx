import { useCallback, useState } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { supabase } from '../../lib/supabase'
import { useAccount } from '../../lib/account'
import { usePrefs } from '../../lib/prefs'
import { SearchLectures } from '../../components/SearchLectures'
import { Link } from '../../components/bits'
import { Card, Empty, Loading, ProfileButton, T, Title } from '../../components/ui'
import { ChevronIcon } from '../../components/icons'
import { lectureTitle, minutes } from '../../lib/format'

interface SessionRow {
  id: string
  name: string | null
  subject: string | null
  started_at: string
  ended_at: string | null
  synopsis: string | null
  terms: number
}

// Today / Yesterday / This week / Earlier, so a term of lectures reads as
// time, not one long list (2026-12-01 redesign).
function bucket(iso: string, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((day(now) - day(new Date(iso))) / 86_400_000)
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? 'This week' : 'Earlier'
}
type Item = { kind: 'head'; label: string } | { kind: 'lecture'; s: SessionRow }

export default function History() {
  const { session, limits } = useAccount()
  const { c } = usePrefs()
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [searching, setSearching] = useState(false)

  const load = useCallback(async () => {
    const uid = session?.user.id
    if (!uid) return
    let q = supabase.from('sessions').select('id, name, subject, started_at, ended_at, synopsis')
      .eq('user_id', uid).order('started_at', { ascending: false }).limit(200)
    if (limits.historyDays != null) q = q.gte('started_at', new Date(Date.now() - limits.historyDays * 86400000).toISOString())
    const { data } = await q
    const sessions = (data ?? []) as Omit<SessionRow, 'terms'>[]
    const counts: Record<string, number> = {}
    if (sessions.length) {
      const { data: t } = await supabase.from('terms').select('session_id').in('session_id', sessions.map(s => s.id))
      for (const r of t ?? []) counts[r.session_id] = (counts[r.session_id] ?? 0) + 1
    }
    setRows(sessions.map(s => ({ ...s, terms: counts[s.id] ?? 0 })))
  }, [session?.user.id, limits.historyDays])

  useFocusEffect(useCallback(() => { void load() }, [load]))

  if (!rows) return <Loading />

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        data={searching ? [] : rows.reduce<Item[]>((out, s) => {
          const label = bucket(s.started_at)
          const last = [...out].reverse().find(i => i.kind === 'head') as { label: string } | undefined
          if (last?.label !== label) out.push({ kind: 'head', label })
          out.push({ kind: 'lecture', s })
          return out
        }, [])}
        keyExtractor={i => (i.kind === 'head' ? `h-${i.label}` : i.s.id)}
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false) }} />}
        ListHeaderComponent={
          <View style={{ marginBottom: 2 }}>
            {/* Plain statement, no upgrade prompt: the iOS app does not sell
                anything (App Store 3.1.3(b)). Older lectures are not deleted. */}
            <Title right={<ProfileButton />} sub={limits.historyDays != null ? `Showing the last ${limits.historyDays} days.` : undefined}>Lectures</Title>
            {/* Also when recent ones are none: older lectures can still match. */}
            <SearchLectures version={rows.map(r => `${r.id}${r.name ?? ''}`).join('|')} onActive={setSearching} />
            {searching ? null : <Link label="Add captions from a recorded lecture" onPress={() => router.push('/captions')} />}
          </View>
        }
        ListEmptyComponent={searching ? null : <Empty title="No lectures yet" body="Your recordings will be listed here, with their words and summaries." action={{ label: 'Record a lecture', onPress: () => router.navigate('/') }} />}
        renderItem={({ item }) => {
          if (item.kind === 'head') return <View accessibilityRole="header" style={{ marginTop: 14, marginLeft: 4 }}><T size={13} weight={600} tone="muted">{item.label}</T></View>
          const s = item.s
          const mins = minutes(s)
          // With the time, so three lectures of the same module on one day can
          // be told apart.
          const date = new Date(s.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
          return (
            <Card onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.id } })} accessibilityLabel={`${lectureTitle(s)}, ${date}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <T size={17} weight={700} numberOfLines={1}>{lectureTitle(s)}</T>
                  <T size={13} tone="muted" style={{ marginTop: 2 }}>
                    {[date, mins ? `${mins} min` : null, s.terms ? `${s.terms} new ${s.terms === 1 ? 'word' : 'words'}` : null].filter(Boolean).join(' · ')}
                  </T>
                  {s.synopsis ? <T size={14} tone="muted" numberOfLines={2} style={{ marginTop: 6 }}>{s.synopsis}</T> : null}
                </View>
                <ChevronIcon color={c.fgFaint} />
              </View>
            </Card>
          )
        }}
      />
    </SafeAreaView>
  )
}
