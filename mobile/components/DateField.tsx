// A day ("2027-01-04") or a time ("10:00") on the phone's own compact picker.
import { View } from 'react-native'
import DateTimePicker from '@react-native-community/datetimepicker'
import { usePrefs } from '../lib/prefs'
import { localDate } from '../lib/shared/deadlines'
import { T } from './ui'
import { Link } from './bits'

const p2 = (n: number) => String(n).padStart(2, '0')
const toDate = (mode: 'date' | 'time', v: string): Date => {
  const n = v.split(mode === 'date' ? '-' : ':').map(Number)
  const d = new Date()
  if (n.some(x => !Number.isFinite(x))) return d
  return mode === 'date' ? new Date(n[0], n[1] - 1, n[2], 12) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), n[0], n[1])
}

export function DateField({ label, value, onChange, mode = 'date', min, optional }: {
  label: string; value: string; onChange: (v: string) => void; mode?: 'date' | 'time'; min?: string
  /** May be left empty: the picker itself cannot show "no day". */
  optional?: boolean
}) {
  const { c } = usePrefs()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 }}>
      <T weight={500}>{label}</T>
      {optional && !value ? <Link label="Add a day" onPress={() => onChange(min ?? localDate(new Date()))} /> : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <DateTimePicker value={toDate(mode, value)} mode={mode} display="compact" locale="en-GB" accentColor={c.accentSolid} themeVariant={c.dark ? 'dark' : 'light'}
            minimumDate={min ? toDate('date', min) : undefined} accessibilityLabel={label}
            onValueChange={(_e, d) => { if (d) onChange(mode === 'date' ? localDate(d) : `${p2(d.getHours())}:${p2(d.getMinutes())}`) }} />
          {optional ? <Link label="Clear" onPress={() => onChange('')} /> : null}
        </View>
      )}
    </View>
  )
}
