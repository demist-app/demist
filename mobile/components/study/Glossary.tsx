import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Alert, FlatList, Modal, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Circle, Line } from 'react-native-svg'
import { supabase } from '../../lib/supabase'
import { useAccount } from '../../lib/account'
import { usePrefs } from '../../lib/prefs'
import { reportWriteFailure } from '../../lib/analytics'
import { radius } from '../../lib/theme'
import { Button, Chip, Empty, Loading, ReadAloud, T, Input, haptic } from '../ui'
import { CheckIcon, ChevronIcon, CloseIcon } from '../icons'

interface Term {
  id: string
  term: string
  definition: string
  subject: string | null
  known: boolean
  created_at: string
}

type Filter = 'all' | 'learning' | 'known'
type Item =
  | { kind: 'head'; label: string }
  | { kind: 'term'; t: Term; first: boolean; last: boolean }

// The same buckets as the Lectures tab, so words read as "from this week's
// lectures" rather than one long list (2026-12-02 redesign).
function bucket(iso: string, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((day(now) - day(new Date(iso))) / 86_400_000)
  return diff <= 0 ? 'Added today' : diff === 1 ? 'Added yesterday' : diff < 7 ? 'This week' : 'Earlier'
}

function SearchIcon({ color }: { color: string }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Circle cx={11} cy={11} r={7} />
      <Line x1={16.5} y1={16.5} x2={21} y2={21} />
    </Svg>
  )
}

// Shown inside the Study tab, which passes its title and switch as `header`.
export default function Glossary({ header }: { header?: ReactNode }) {
  const { session } = useAccount()
  const { c, font, size } = usePrefs()
  const [terms, setTerms] = useState<Term[] | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    const uid = session?.user.id
    if (!uid) return
    const { data } = await supabase.from('terms')
      .select('id, term, definition, subject, known, created_at')
      .eq('user_id', uid).order('created_at', { ascending: false }).limit(2000)
    setTerms((data as Term[]) ?? [])
  }, [session?.user.id])

  useFocusEffect(useCallback(() => { void load() }, [load]))

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (terms ?? []).filter(t =>
      (filter === 'all' || (filter === 'known') === !!t.known) &&
      (!q || t.term.toLowerCase().includes(q) || t.definition.toLowerCase().includes(q) || (t.subject ?? '').toLowerCase().includes(q)))
  }, [terms, query, filter])

  // Grouped by when the word came up, each group drawn as one inset list.
  const items = useMemo(() => {
    const out: Item[] = []
    let label = ''
    shown.forEach((t, i) => {
      const b = bucket(t.created_at)
      const first = b !== label
      if (first) { out.push({ kind: 'head', label: b }); label = b }
      const next = shown[i + 1]
      out.push({ kind: 'term', t, first, last: !next || bucket(next.created_at) !== b })
    })
    return out
  }, [shown])

  // The subject under each word only helps when there is more than one;
  // otherwise it is the same line repeated on every row.
  const manySubjects = useMemo(() => new Set((terms ?? []).map(t => (t.subject ?? '').trim().toLowerCase())).size > 1, [terms])

  const open = terms?.find(t => t.id === openId) ?? null

  const toggleKnown = async (t: Term) => {
    haptic.tap()
    setTerms(prev => prev?.map(x => x.id === t.id ? { ...x, known: !t.known } : x) ?? null)
    const { error } = await supabase.from('terms').update({ known: !t.known }).eq('id', t.id)
    if (reportWriteFailure('terms.known', error)) setTerms(prev => prev?.map(x => x.id === t.id ? { ...x, known: t.known } : x) ?? null)
  }

  const remove = (t: Term) => {
    Alert.alert(`Remove "${t.term}"?`, 'It will be taken out of your glossary and flashcards.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('terms').delete().eq('id', t.id)
        if (!reportWriteFailure('terms.delete', error)) {
          setOpenId(null)
          setTerms(prev => prev?.filter(x => x.id !== t.id) ?? null)
        }
      } },
    ])
  }

  if (!terms) return <Loading />

  const learning = terms.filter(t => !t.known).length

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={items}
        keyExtractor={i => (i.kind === 'head' ? `h-${i.label}` : i.t.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false) }} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <View>
            {header ?? <T size={34} weight={700} style={{ paddingTop: 12, paddingBottom: 16 }}>Glossary</T>}
            {terms.length > 0 ? (
              <View style={{ gap: 12 }}>
                <View style={{
                  flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, borderRadius: radius.md,
                  backgroundColor: c.dark ? c.surface2 : 'rgba(30,20,51,0.06)',
                }}>
                  <SearchIcon color={c.fgFaint as string} />
                  <Input
                    value={query} onChangeText={setQuery} placeholder={`Search ${terms.length} ${terms.length === 1 ? 'word' : 'words'}`}
                    clearButtonMode="while-editing" returnKeyType="search" autoCorrect={false} accessibilityLabel="Search your glossary"
                    style={{ flex: 1, minHeight: 44, paddingRight: 12, paddingVertical: 10, color: c.fg, fontFamily: font(400), fontSize: size(16) }}
                  />
                </View>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }} accessibilityRole="radiogroup" accessibilityLabel="Show">
                  <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
                  <Chip label={`Still learning (${learning})`} selected={filter === 'learning'} onPress={() => setFilter('learning')} />
                  <Chip label={`Known (${terms.length - learning})`} selected={filter === 'known'} onPress={() => setFilter('known')} />
                </View>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={terms.length
          ? <Empty title="Nothing matches" body={query ? `No words match "${query.trim()}".` : 'No words in this list yet.'} />
          : <Empty title="No words yet" body="Record a lecture and new words will collect here, with plain explanations."
              action={{ label: 'Record a lecture', onPress: () => router.navigate('/') }} />}
        renderItem={({ item }) => {
          if (item.kind === 'head') {
            return (
              <View accessibilityRole="header" style={{ marginTop: 22, marginBottom: 8, marginLeft: 4 }}>
                <T size={13} weight={600} tone="muted">{item.label}</T>
              </View>
            )
          }
          const { t, first, last } = item
          return (
            <View style={{
              backgroundColor: c.surface, overflow: 'hidden',
              borderTopLeftRadius: first ? radius.lg : 0, borderTopRightRadius: first ? radius.lg : 0,
              borderBottomLeftRadius: last ? radius.lg : 0, borderBottomRightRadius: last ? radius.lg : 0,
              borderColor: c.border, borderLeftWidth: c.dark ? 1 : 0, borderRightWidth: c.dark ? 1 : 0,
              borderTopWidth: c.dark && first ? 1 : 0, borderBottomWidth: c.dark && last ? 1 : 0,
            }}>
              {!first ? <View style={{ height: 1, backgroundColor: c.border, marginLeft: 16 }} /> : null}
              <Pressable
                onPress={() => { haptic.tap(); setOpenId(t.id) }}
                accessibilityRole="button"
                accessibilityLabel={`${t.term}${t.known ? ', known' : ''}. ${t.definition}`}
                accessibilityHint="Opens the explanation"
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12, paddingLeft: 16, paddingRight: 12, backgroundColor: pressed ? c.bgSubtle : 'transparent' })}
              >
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <T size={17} weight={600} tone={t.known ? 'muted' : 'fg'} style={{ flexShrink: 1 }} numberOfLines={1}>{t.term}</T>
                    {t.known ? <CheckIcon color={c.calm} size={16} /> : null}
                  </View>
                  {manySubjects && t.subject ? <T size={12} weight={500} tone="faint" numberOfLines={1}>{t.subject}</T> : null}
                  <T size={14} tone="muted" style={{ marginTop: 2 }} numberOfLines={2}>{t.definition}</T>
                </View>
                <ChevronIcon color={c.fgFaint} size={16} />
              </Pressable>
            </View>
          )
        }}
      />

      {/* One word in full, as on the lecture screen. The actions live here
          rather than on the row, so the list stays calm and nothing is
          removed by a stray tap. */}
      <Modal visible={!!open} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setOpenId(null)}>
        {open ? (
          <View style={{ flex: 1, backgroundColor: c.bg, padding: 24, paddingBottom: 40, gap: 12 }}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
              <View style={{ flex: 1 }} accessibilityRole="header">
                <T size={28} weight={700} tone="accent">{open.term}</T>
                {open.subject ? <T size={13} weight={500} tone="muted" style={{ marginTop: 2 }}>{open.subject}</T> : null}
              </View>
              <Pressable onPress={() => setOpenId(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"
                style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface2, opacity: pressed ? 0.7 : 1 })}>
                <CloseIcon color={c.fgMuted} />
              </Pressable>
            </View>
            <T size={19} selectable>{open.definition}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 }}>
              <ReadAloud text={`${open.term}. ${open.definition}`} />
              <T size={13} tone="faint" style={{ flex: 1 }}>Explained automatically, so it can be wrong. Check anything important.</T>
            </View>
            </ScrollView>
            <Button kind={open.known ? 'secondary' : 'primary'} label={open.known ? 'Mark as still learning' : 'I know this'}
              accessibilityHint={open.known ? 'Brings it back into your flashcards' : 'Takes it out of your flashcards'}
              onPress={() => toggleKnown(open)} />
            <Button kind="quiet" label="Remove from glossary" textTone="danger" onPress={() => remove(open)} />
          </View>
        ) : null}
      </Modal>
    </SafeAreaView>
  )
}
