// Demist Pro, bought through Apple (lib/purchases.ts). Calm and plain: what
// Pro adds, two prices from the App Store, restore, and the subscription terms
// Apple requires (Guideline 3.1.2) with links to the privacy policy and terms.
// 2026-12-02 redesign: what Pro adds as an inset grouped list, the two plans
// as a choice, and ONE primary button carrying the chosen price, instead of
// two competing price buttons.
import { useEffect, useState } from 'react'
import { Alert, Linking, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { useAccount } from '../lib/account'
import { capture } from '../lib/analytics'
import { usePrefs } from '../lib/prefs'
import { freeHistoryDaysFor } from '../lib/shared/entitlementRules'
import { buy, loadPackages, purchasesAvailable, restore, startPurchases, type ProPackages } from '../lib/purchases'
import { Button, Card, ListGroup, ListRow, Mark, Screen, T, Title, haptic, ModalBar } from '../components/ui'
import { BookIcon, CheckIcon, ClockIcon } from '../components/icons'
import type { PurchasesPackage } from 'react-native-purchases'

type Which = 'yearly' | 'monthly'

function PlanRow({ selected, title, price, badge, onPress }: {
  selected: boolean; title: string; price: string; badge?: string | null; onPress: () => void
}) {
  const { c } = usePrefs()
  return (
    <Pressable onPress={() => { if (!selected) haptic.tap(); onPress() }}
      accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${title}, ${price}${badge ? `, ${badge}` : ''}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: pressed ? c.fill : 'transparent' })}>
      <View style={{
        width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
        borderWidth: selected ? 0 : 1.5, borderColor: c.borderStrong, backgroundColor: selected ? c.accentSolid : 'transparent',
      }}>
        {selected ? <CheckIcon color="#FFFFFF" size={15} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <T weight={600}>{title}</T>
          {badge ? (
            <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: c.calmSoft }}>
              <T size={12} weight={600} tone="calm">{badge}</T>
            </View>
          ) : null}
        </View>
      </View>
      <T weight={600} tone={selected ? 'fg' : 'muted'}>{price}</T>
    </Pressable>
  )
}

export default function ProScreen() {
  const { session, entitlement, showStorePro } = useAccount()
  const { c } = usePrefs()
  const [packages, setPackages] = useState<ProPackages | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [which, setWhich] = useState<Which>('yearly')
  const available = purchasesAvailable()
  const paid = entitlement.plan === 'pro' && entitlement.source === 'paid'
  // Free keeps 3 days of lectures for accounts from 2 December, 7 before.
  const freeDays = freeHistoryDaysFor(session?.user.created_at ?? null)

  useEffect(() => {
    capture('pro_screen_viewed', { plan: entitlement.plan, source: entitlement.source })
    const uid = session?.user.id
    if (!available || !uid || paid) return
    startPurchases(uid)
      .then(loadPackages)
      .then(setPackages)
      .catch(() => setLoadError(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, available, paid])

  // Only the plans the App Store returned can be chosen.
  const chosen: Which | null = packages?.[which] ? which : packages?.yearly ? 'yearly' : packages?.monthly ? 'monthly' : null

  const purchase = async (pkg: PurchasesPackage, w: Which) => {
    setBusy(w)
    capture('pro_purchase_started', { which: w })
    const r = await buy(pkg)
    setBusy(null)
    if (r.ok) {
      capture('pro_purchase_completed', { which: w })
      haptic.success()
      if (r.until) showStorePro(r.until)
      Alert.alert('Thank you', 'Pro is on your account.', [{ text: 'OK', onPress: () => router.back() }])
    } else if (!r.cancelled) {
      capture('pro_purchase_failed', { which: w })
      Alert.alert('Purchase not completed', r.message)
    }
  }

  const onRestore = async () => {
    const uid = session?.user.id
    if (!uid) return
    setBusy('restore')
    try {
      await startPurchases(uid)
      const until = await restore()
      capture('pro_restore', { found: !!until })
      if (until) { showStorePro(until); Alert.alert('Restored', 'Pro is on your account.') }
      else Alert.alert('Nothing to restore', 'There is no Demist Pro subscription on this Apple ID.')
    } catch {
      Alert.alert('Could not restore', 'Check your connection and try again.')
    }
    setBusy(null)
  }

  const until = entitlement.periodEnd ? new Date(entitlement.periodEnd).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null

  // A saving is shown only when it is worked out from the two real App Store
  // prices, in the student's own currency, never a number written here.
  const y = packages?.yearly?.product.price
  const m = packages?.monthly?.product.price
  const saving = y && m ? Math.round((1 - y / (m * 12)) * 100) : 0
  const pkg = chosen ? packages![chosen]! : null
  const ctaLabel = pkg ? `Subscribe for ${pkg.product.priceString} a ${chosen === 'yearly' ? 'year' : 'month'}` : 'Subscribe'

  const iconColor = c.accent
  return (
    <Screen edges={['top', 'bottom']}>
      <ModalBar label="Close" />
      <Title>Demist Pro</Title>

      <View style={{ alignItems: 'flex-start', marginTop: -6, marginBottom: 18, gap: 12 }}>
        <Mark size={30} />
        <T size={19} weight={600} style={{ letterSpacing: -0.2 }}>Notes for every lecture, and every lecture kept.</T>
      </View>

      <ListGroup footer="Everything live stays free: explanations, your glossary and flashcards.">
        <ListRow icon={<BookIcon color={iconColor} size={18} />} title="Full notes for every lecture" sub="The free plan writes notes for 3 lectures a month." />
        <ListRow icon={<ClockIcon color={iconColor} size={18} />} title="Every lecture kept, with no time limit" sub={`The free plan keeps the last ${freeDays} days.`} />
        <ListRow icon={<CheckIcon color={iconColor} size={18} />} title="Works everywhere you sign in" sub="This app, the website and the Windows app." />
      </ListGroup>

      {paid ? (
        <View style={{ marginTop: 28 }}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.calmSoft }}>
              <CheckIcon color={c.calm} size={18} />
            </View>
            <T weight={600} style={{ flex: 1 }}>You have Pro{until ? ` until ${until}` : ''}.</T>
          </Card>
          <ListGroup style={{ marginTop: 12 }}>
            <ListRow title="Manage subscription" onPress={() => Linking.openURL('https://apps.apple.com/account/subscriptions')} />
          </ListGroup>
        </View>
      ) : !available ? (
        <Card style={{ marginTop: 28 }}><T tone="muted">Pro is not available in this version of the app yet.</T></Card>
      ) : (
        <View style={{ marginTop: 28 }}>
          {entitlement.plan === 'pro' && until ? (
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 14, borderRadius: 14, backgroundColor: c.calmSoft, marginBottom: 16 }}>
              <T size={15} tone="fg" style={{ flex: 1 }}>You have Pro free until {until}. Subscribe to keep it after that.</T>
            </View>
          ) : null}

          <T size={13} weight={600} tone="muted" style={{ marginBottom: 8, marginLeft: 4 }}>Choose a plan</T>
          {loadError ? (
            <Card><T tone="muted">Prices could not load. Check your connection and open this screen again.</T></Card>
          ) : !packages ? (
            <Card><T tone="muted">Loading prices...</T></Card>
          ) : (
            <View accessibilityRole="radiogroup">
              <ListGroup>
                {packages.yearly ? (
                  <PlanRow selected={chosen === 'yearly'} title="Yearly" price={`${packages.yearly.product.priceString} a year`}
                    badge={saving >= 5 ? `Save ${saving}%` : null} onPress={() => setWhich('yearly')} />
                ) : null}
                {packages.monthly ? (
                  <PlanRow selected={chosen === 'monthly'} title="Monthly" price={`${packages.monthly.product.priceString} a month`}
                    onPress={() => setWhich('monthly')} />
                ) : null}
              </ListGroup>
            </View>
          )}

          <Button label={ctaLabel} loading={!!chosen && busy === chosen} disabled={!pkg || !!busy}
            onPress={() => { if (pkg && chosen) void purchase(pkg, chosen) }} style={{ marginTop: 16 }} />
          <Button kind="quiet" label="Restore purchases" loading={busy === 'restore'} disabled={!!busy} onPress={onRestore} style={{ marginTop: 4 }} />
          <T size={12} tone="muted" style={{ marginTop: 8, marginHorizontal: 4 }}>
            Payment is charged to your Apple ID when you confirm. The subscription renews automatically at the same price unless you cancel it at least 24 hours before the end of the current period. You can manage or cancel it at any time in your Apple ID settings.
          </T>
        </View>
      )}

      <T size={13} tone="muted" center style={{ marginTop: 28 }}>Made by Graceful Minds, a charity for neurodivergent young people.</T>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, justifyContent: 'center' }}>
        <Pressable accessibilityRole="link" accessibilityLabel="Terms of Use" onPress={() => Linking.openURL('https://demist.app/terms')}
          style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, opacity: pressed ? 0.6 : 1 })}>
          <T size={13} tone="muted" style={{ textDecorationLine: 'underline' }}>Terms of Use</T>
        </Pressable>
        <Pressable accessibilityRole="link" accessibilityLabel="Privacy Policy" onPress={() => Linking.openURL('https://demist.app/privacy')}
          style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, opacity: pressed ? 0.6 : 1 })}>
          <T size={13} tone="muted" style={{ textDecorationLine: 'underline' }}>Privacy Policy</T>
        </Pressable>
      </View>
    </Screen>
  )
}
