// Story 8.17 owner: the native deletion screen. It explains, emails a code to the account's own
// address, and one button proves the code and deletes. The final screen belongs to nobody: it
// stays after the session it ended is gone.
// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Linking, Pressable, ScrollView, TextInput } from 'react-native'
import { router, Stack } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  accountDeletionStatusUrl,
  fillAccountDeletionText,
  formatDeletionDate,
  getAccountDeletionStrings,
  STORE_NAMES,
  STORE_SUBSCRIPTION_URLS,
  type AccountDeletionStrings,
} from '@couture/utils'
import {
  fetchAccountDeletionNotice,
  submitAccountDeletion,
  type AccountDeletionOutcome,
} from '@couture/api-client'
import type {
  AccountDeletionReceiptResponse,
  AccountDeletionSubscription,
} from '@couture/api-client/contracts/http'
import { createSchemeStyles, Text, View } from '@/components/themed'
import { useAccessibilityAnnouncer } from '@/src/hooks/use-accessibility-announcer'
import { createMobileApiClient } from '@/src/lib/api-client'
import { useMemberSessionState } from '@/src/lib/member-session'
import {
  mobileApplicationUserId,
  resolveMobileAccessToken,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'
import {
  finishNativeDeletion,
  forgetNativeDeletion,
  recoverNativeDeletion,
  rememberNativeDeletion,
} from '@/src/lib/pending-deletion'
import {
  sendNativeDeletionCode,
  verifyNativeDeletionCode,
  type NativeDeletionProof,
} from '@/src/lib/native-session'
import { NativeSignInError } from '@/src/lib/native-signin-error'
import { randomUuidV4 } from '@/src/lib/uuid'

const WEB_ORIGIN = 'https://couture-cast-web.vercel.app'

export function AccountDeletionScreen() {
  const { i18n } = useTranslation()
  const strings = getAccountDeletionStrings(i18n.language)
  const styles = useStyles()
  const [session, retrySession] = useMemberSessionState()
  const member = useSyncExternalStore(
    subscribeMobileApplicationUser,
    mobileApplicationUserId,
    mobileApplicationUserId
  )
  const [receipt, setReceipt] = useState<AccountDeletionReceiptResponse | null>(null)
  // The member whose deletion is being sent. The server ends the session before it answers, so
  // the screen follows this member until the answer arrives.
  const [sending, setSending] = useState<string | null>(null)
  const owner = sending ?? member
  // A deletion sent before the app was closed: its answer decides what this screen shows.
  const [recovering, setRecovering] = useState(true)
  useEffect(() => {
    let active = true
    void recoverNativeDeletion()
      .then((recovered) => {
        if (!active || !recovered) return undefined
        setReceipt(recovered.receipt)
        return finishNativeDeletion(recovered.pending)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setRecovering(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <ScrollView
      testID="account-deletion-screen"
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      {receipt ? (
        <>
          <Stack.Screen
            options={{
              title: strings.doneTitle,
              headerBackVisible: false,
              gestureEnabled: false,
            }}
          />
          <Receipt receipt={receipt} strings={strings} language={i18n.language} />
        </>
      ) : recovering ? (
        <Facts strings={strings} />
      ) : owner ? (
        <DeletionFlow
          key={owner}
          owner={owner}
          strings={strings}
          onSending={(active) => setSending(active ? owner : null)}
          onAccepted={setReceipt}
        />
      ) : session === 'signed-out' ? (
        <>
          <Text style={styles.body}>{strings.signInNeeded}</Text>
          <Action
            testID="account-deletion-sign-in"
            kind="primary"
            label={strings.signIn}
            onPress={() => router.push('/signin')}
          />
        </>
      ) : session === 'unavailable' ? (
        <LoadFailed strings={strings} onRetry={retrySession} />
      ) : (
        <Facts strings={strings} />
      )}
    </ScrollView>
  )
}

function Facts({ strings }: { strings: AccountDeletionStrings }) {
  const styles = useStyles()
  return (
    <>
      <Text testID="account-deletion-timing" style={styles.body}>
        {`${strings.timing} ${strings.exception}`}
      </Text>
      <FactList title={strings.deletedTitle} items={strings.deleted} />
      <FactList title={strings.keptTitle} items={strings.kept} />
    </>
  )
}

function FactList({ title, items }: { title: string; items: readonly string[] }) {
  const styles = useStyles()
  return (
    <View style={styles.list}>
      <Text accessibilityRole="header" style={styles.heading}>
        {title}
      </Text>
      {items.map((item) => (
        <View key={item} style={styles.item}>
          <Text accessible={false} aria-hidden style={styles.detail}>
            •
          </Text>
          <Text style={[styles.detail, styles.itemText]}>{item}</Text>
        </View>
      ))}
    </View>
  )
}

function Action({
  kind,
  label,
  testID,
  disabled = false,
  busy = false,
  onPress,
}: {
  kind: 'primary' | 'danger' | 'secondary' | 'link'
  label: string
  testID: string
  disabled?: boolean
  busy?: boolean
  onPress: () => void
}) {
  const styles = useStyles()
  return (
    <Pressable
      testID={testID}
      accessibilityRole={kind === 'link' ? 'link' : 'button'}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, styles[kind], disabled && styles.disabled]}
    >
      <Text style={[styles.actionLabel, styles[`${kind}Label`]]}>{label}</Text>
    </Pressable>
  )
}

/** An error the screen shows and the screen reader says. */
function DeletionAlert({ children }: { children: string }) {
  const styles = useStyles()
  const { announce } = useAccessibilityAnnouncer()
  useEffect(() => announce('error', children), [announce, children])
  return (
    <Text
      testID="account-deletion-error"
      accessibilityRole="alert"
      style={[styles.body, styles.alert]}
    >
      {children}
    </Text>
  )
}

function LoadFailed({
  strings,
  onRetry,
}: {
  strings: AccountDeletionStrings
  onRetry: () => void
}) {
  return (
    <>
      <DeletionAlert>{strings.loadFailed}</DeletionAlert>
      <Action
        testID="account-deletion-retry"
        kind="secondary"
        label={strings.retry}
        onPress={onRetry}
      />
    </>
  )
}

function DeletionFlow({
  owner,
  strings,
  onSending,
  onAccepted,
}: {
  owner: string
  strings: AccountDeletionStrings
  onSending: (active: boolean) => void
  onAccepted: (receipt: AccountDeletionReceiptResponse) => void
}) {
  const [subscription, setSubscription] = useState<
    AccountDeletionSubscription | 'failed' | null
  >(null)
  const [email, setEmail] = useState<string | null>(null)
  const requestRef = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setSubscription(null)
    let next: AccountDeletionSubscription | 'failed'
    try {
      const accessToken = await resolveMobileAccessToken()
      if (!accessToken) throw new Error('Session is unavailable.')
      next = await fetchAccountDeletionNotice(
        createMobileApiClient({ accessToken }),
        controller.signal
      )
    } catch {
      next = 'failed'
    }
    if (!controller.signal.aborted) setSubscription(next)
  }, [])

  useEffect(() => {
    void load()
    return () => requestRef.current?.abort()
  }, [load])

  if (subscription === 'failed')
    return <LoadFailed strings={strings} onRetry={() => void load()} />
  if (subscription === null) return <Facts strings={strings} />
  return email === null ? (
    <Overview strings={strings} subscription={subscription} onCodeSent={setEmail} />
  ) : (
    <CodeStep
      owner={owner}
      strings={strings}
      email={email}
      onSending={onSending}
      onAccepted={onAccepted}
    />
  )
}

function Overview({
  strings,
  subscription,
  onCodeSent,
}: {
  strings: AccountDeletionStrings
  subscription: AccountDeletionSubscription
  onCodeSent: (email: string) => void
}) {
  const styles = useStyles()
  const [understood, setUnderstood] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const store = subscription.kind === 'store' ? subscription.store : null
  const sending = state === 'sending'

  async function send() {
    setState('sending')
    try {
      onCodeSent(await sendNativeDeletionCode())
    } catch {
      setState('failed')
    }
  }

  return (
    <>
      <Facts strings={strings} />
      {store ? (
        <View testID="account-deletion-store-plan" style={styles.card}>
          <Text style={styles.body}>
            {fillAccountDeletionText(strings.storePlan, { store: STORE_NAMES[store] })}
          </Text>
          <Action
            testID="account-deletion-open-store"
            kind="link"
            label={fillAccountDeletionText(strings.openStore, {
              store: STORE_NAMES[store],
            })}
            onPress={() =>
              void Linking.openURL(STORE_SUBSCRIPTION_URLS[store]).catch(() => undefined)
            }
          />
          <Pressable
            testID="account-deletion-understand"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: understood }}
            aria-checked={understood}
            onPress={() => setUnderstood((current) => !current)}
            style={styles.check}
          >
            <View style={[styles.box, understood && styles.boxOn]}>
              <Text accessible={false} aria-hidden style={styles.mark}>
                {understood ? '✓' : ''}
              </Text>
            </View>
            <Text style={[styles.body, styles.itemText]}>{strings.understand}</Text>
          </Pressable>
        </View>
      ) : null}
      {subscription.kind === 'web' ? (
        <Text testID="account-deletion-web-plan" style={styles.body}>
          {strings.webPlan}
        </Text>
      ) : null}
      {state === 'failed' ? <DeletionAlert>{strings.sendFailed}</DeletionAlert> : null}
      <Action
        testID="account-deletion-cancel"
        kind="secondary"
        label={strings.cancel}
        onPress={leave}
      />
      <Action
        testID="account-deletion-continue"
        kind="primary"
        label={sending ? strings.sendingCode : strings.continue}
        disabled={sending || (store !== null && !understood)}
        busy={sending}
        onPress={() => void send()}
      />
    </>
  )
}

/** Back to Account, or to Profile when a link opened this screen with nothing below it. */
function leave() {
  if (router.canGoBack()) router.back()
  else router.replace('/settings')
}

type CodeFailure = 'codeInvalid' | 'codeExpired' | 'sendFailed' | 'deleteFailed'

function CodeStep({
  owner,
  strings,
  email,
  onSending,
  onAccepted,
}: {
  owner: string
  strings: AccountDeletionStrings
  email: string
  onSending: (active: boolean) => void
  onAccepted: (receipt: AccountDeletionReceiptResponse) => void
}) {
  const styles = useStyles()
  const { announce } = useAccessibilityAnnouncer()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'sending' | 'deleting' | null>(null)
  const [failure, setFailure] = useState<CodeFailure | null>(null)
  // One reference for every try, so a repeat after a lost answer finds the first request.
  const reference = useRef<string | null>(null)
  // A code opens one session. A repeat after a failed request reuses it.
  const proof = useRef<{ code: string; session: NativeDeletionProof } | null>(null)
  const sentText = fillAccountDeletionText(strings.codeSent, { email })
  useEffect(() => announce('feedback', sentText), [announce, sentText])

  async function sendAnother() {
    setBusy('sending')
    setFailure(null)
    try {
      await sendNativeDeletionCode()
      proof.current = null
      setCode('')
      announce('feedback', sentText)
    } catch {
      setFailure('sendFailed')
    } finally {
      setBusy(null)
    }
  }

  /** Null once the request is accepted, or why the account is still there. */
  async function deleteAccount(entered: string): Promise<CodeFailure | null> {
    if (proof.current?.code !== entered) {
      try {
        const session = await verifyNativeDeletionCode(email, entered)
        proof.current = { code: entered, session }
      } catch (error) {
        return error instanceof NativeSignInError && error.reason === 'code_invalid'
          ? 'codeInvalid'
          : 'deleteFailed'
      }
    }
    const { accessToken, principal } = proof.current.session
    const api = createMobileApiClient({ accessToken })
    // Written down before the request leaves: closing the app could lose the answer to it.
    // Without that record a lost answer would lose the status link too, so nothing is sent.
    const send = async (sent: string) => {
      const pending = { reference: sent, owner, principal, sentAt: Date.now() }
      const outcome: AccountDeletionOutcome = (await rememberNativeDeletion(pending))
        ? await submitAccountDeletion(api, sent)
        : { kind: 'unavailable' }
      return { pending, outcome }
    }
    reference.current ??= randomUuidV4()
    let { pending, outcome } = await send(reference.current)
    if (outcome.kind === 'reference_taken') {
      await forgetNativeDeletion(reference.current)
      reference.current = randomUuidV4()
      ;({ pending, outcome } = await send(reference.current))
    }
    if (outcome.kind === 'accepted') {
      onAccepted(outcome.receipt)
      await finishNativeDeletion(pending)
      return null
    }
    if (outcome.kind === 'code_required') {
      await forgetNativeDeletion(reference.current)
      proof.current = null
      return 'codeExpired'
    }
    return 'deleteFailed'
  }

  async function submit() {
    setBusy('deleting')
    announce('feedback', strings.deleting)
    setFailure(null)
    onSending(true)
    const failed = await deleteAccount(code.replace(/\s/g, ''))
    if (failed === null) return
    setFailure(failed)
    setBusy(null)
    // After a request with no answer the session may already be gone, and the try that settles it
    // starts from this screen.
    if (failed !== 'deleteFailed') onSending(false)
  }

  return (
    <>
      <Text testID="account-deletion-code-sent" style={styles.body}>
        {sentText}
      </Text>
      <View style={styles.field}>
        <Text style={styles.label}>{strings.code}</Text>
        <TextInput
          testID="account-deletion-code"
          accessibilityLabel={strings.code}
          autoComplete="one-time-code"
          keyboardType="number-pad"
          autoFocus
          editable={busy === null}
          value={code}
          onChangeText={setCode}
          style={styles.input}
        />
      </View>
      {failure ? <DeletionAlert>{strings[failure]}</DeletionAlert> : null}
      <Action
        testID="account-deletion-send-another"
        kind="secondary"
        label={busy === 'sending' ? strings.sendingCode : strings.sendAnother}
        disabled={busy !== null}
        busy={busy === 'sending'}
        onPress={() => void sendAnother()}
      />
      <Action
        testID="account-deletion-cancel"
        kind="secondary"
        label={strings.cancel}
        disabled={busy === 'deleting'}
        onPress={leave}
      />
      <Action
        testID="account-deletion-confirm"
        kind="danger"
        label={busy === 'deleting' ? strings.deleting : strings.confirm}
        disabled={busy !== null || !code.trim()}
        busy={busy === 'deleting'}
        onPress={() => void submit()}
      />
    </>
  )
}

function Receipt({
  receipt,
  strings,
  language,
}: {
  receipt: AccountDeletionReceiptResponse
  strings: AccountDeletionStrings
  language: string
}): ReactNode {
  const styles = useStyles()
  const { announce } = useAccessibilityAnnouncer()
  const statusUrl = accountDeletionStatusUrl(WEB_ORIGIN, receipt.reference)
  const finish = fillAccountDeletionText(strings.doneBody, {
    date: formatDeletionDate(receipt.completeBy, language),
  })
  const body = `${finish} ${strings.exception}`
  useEffect(
    () => announce('feedback', `${strings.doneTitle}. ${body}`),
    [announce, body, strings.doneTitle]
  )
  return (
    <>
      <Text testID="account-deletion-receipt" style={styles.body}>
        {body}
      </Text>
      <Text style={styles.body}>{strings.statusHint}</Text>
      <Text testID="account-deletion-status-link" selectable style={styles.detail}>
        {statusUrl}
      </Text>
      <Action
        testID="account-deletion-open-status"
        kind="link"
        label={strings.openStatus}
        onPress={() => void Linking.openURL(statusUrl).catch(() => undefined)}
      />
      <Action
        testID="account-deletion-done"
        kind="primary"
        label={strings.done}
        onPress={() => router.dismissTo('/')}
      />
    </>
  )
}

const useStyles = createSchemeStyles((colors) => ({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  body: { fontSize: 16, lineHeight: 24, color: colors.ink },
  heading: { fontSize: 18, fontWeight: '600', color: colors.ink },
  list: { gap: 4 },
  item: { flexDirection: 'row', gap: 8 },
  itemText: { flex: 1 },
  detail: { fontSize: 16, lineHeight: 24, color: colors.inkMuted },
  card: {
    gap: 8,
    padding: 16,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: colors.line,
  },
  check: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: 4,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: colors.inverse, backgroundColor: colors.inverse },
  mark: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: colors.onInverse },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  input: {
    minHeight: 48,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: colors.lineStrong,
    fontSize: 16,
    color: colors.ink,
  },
  alert: {
    padding: 12,
    borderWidth: 1,
    borderRadius: 8,
    borderColor: colors.dangerLine,
    backgroundColor: colors.dangerSurface,
    color: colors.dangerInk,
  },
  action: {
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  disabled: { opacity: 0.5 },
  primary: { backgroundColor: colors.primary },
  primaryLabel: { color: colors.onPrimary },
  danger: { backgroundColor: colors.danger },
  dangerLabel: { color: colors.onDanger },
  secondary: { borderWidth: 1, borderColor: colors.lineStrong },
  secondaryLabel: { color: colors.ink },
  link: { alignItems: 'flex-start', paddingHorizontal: 0 },
  linkLabel: { color: colors.ink, textAlign: 'left', textDecorationLine: 'underline' },
}))
