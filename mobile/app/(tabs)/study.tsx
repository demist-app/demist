import { useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { ProfileButton, Segmented, Title } from '../../components/ui'
import Flashcards from '../../components/study/Flashcards'
import Glossary from '../../components/study/Glossary'

// Flashcards and the Glossary, one tab (2026-12-01 redesign: 6 tabs down to
// 4). Both are about the words from lectures; the switch keeps them one tap
// apart without each needing a place in the tab bar.
type Part = 'cards' | 'words'

export default function Study() {
  const params = useLocalSearchParams<{ part?: string }>()
  const [part, setPart] = useState<Part>(params.part === 'words' ? 'words' : 'cards')
  const header = (
    <View>
      <Title right={<ProfileButton />}>Study</Title>
      <Segmented<Part>
        value={part}
        onChange={setPart}
        options={[{ value: 'cards', label: 'Flashcards' }, { value: 'words', label: 'Glossary' }]}
        style={{ marginTop: -6, marginBottom: 16 }}
      />
    </View>
  )
  return part === 'cards' ? <Flashcards header={header} /> : <Glossary header={header} />
}
