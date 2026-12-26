import { useState } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { ListGroup, ListRow, ProfileButton, Screen, Segmented, Title } from '../../components/ui'
import Flashcards from '../../components/study/Flashcards'
import Glossary from '../../components/study/Glossary'

// Flashcards and the Glossary, one tab (2026-12-01 redesign: 6 tabs down to
// 4). Both are about the words from lectures; the switch keeps them one tap
// apart without each needing a place in the tab bar.
// Revise (2026-12-26) leads to what is made from whole lectures and modules.
type Part = 'cards' | 'words' | 'revise'

export default function Study() {
  const params = useLocalSearchParams<{ part?: string }>()
  const [part, setPart] = useState<Part>(params.part === 'words' || params.part === 'revise' ? params.part : 'cards')
  const header = (
    <View>
      <Title right={<ProfileButton />}>Study</Title>
      <Segmented<Part>
        value={part}
        onChange={setPart}
        options={[{ value: 'cards', label: 'Flashcards' }, { value: 'words', label: 'Glossary' }, { value: 'revise', label: 'Revise' }]}
        style={{ marginTop: -6, marginBottom: 16 }}
      />
    </View>
  )
  if (part === 'revise') return (
    <Screen inTabs>
      {header}
      <ListGroup>
        <ListRow title="Worth another look" sub="Words, questions and moments that were hard" onPress={() => router.push('/again')} />
        <ListRow title="Exam sheets" sub="One module on a few pages, from your notes" onPress={() => router.push('/exam')} />
      </ListGroup>
    </Screen>
  )
  return part === 'cards' ? <Flashcards header={header} /> : <Glossary header={header} />
}
