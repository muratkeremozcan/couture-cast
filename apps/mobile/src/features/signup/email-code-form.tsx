// Story 8.1: the email code form shared by sign-in and signup. The code proves the address
// before anything is stored; a verified address with no account goes to the finish step,
// which asks the birthdate, exactly as a Google identity does.
import { useState } from 'react'
import { Pressable, TextInput } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SignInDoor } from '@couture/utils'
import { Text, createSchemeStyles } from '@/components/themed'
import {
  rememberEmailFinishStep,
  requestNativeOtp,
  verifyNativeOtp,
} from '@/src/lib/native-session'
import { traceShareCardOpener } from '@/src/lib/share-card-presentation-trace'
import {
  NativeSignInError,
  type NativeSignInFailure,
} from '@/src/lib/native-signin-error'

type Ending = Extract<NativeSignInFailure, 'awaiting_guardian' | 'needs_birthdate'>

const FAILURE_KEYS: Record<Exclude<NativeSignInFailure, Ending>, string> = {
  denied: 'community.notifications.signinDenied',
  code_invalid: 'community.notifications.signinCodeInvalid',
  unavailable: 'community.notifications.signinUnavailable',
}

const isFinishStep = (reason: NativeSignInFailure): reason is Ending =>
  reason === 'awaiting_guardian' || reason === 'needs_birthdate'

export function EmailCodeForm({
  door,
  fromPreview,
  onSignedIn,
  onFinishStep,
  acceptsNewAddress = false,
}: {
  /** The screen that started; testIDs carry it, and the finish step returns to it. */
  door: SignInDoor
  fromPreview: boolean
  onSignedIn: () => Promise<void>
  /** A teen waiting on a guardian, or an address with no account yet. */
  onFinishStep: () => void
  /**
   * Story 8.1 AC7: a screen that only needs the address proved (guardian acceptance) takes a
   * verified address with no account as proved too.
   */
  acceptsNewAddress?: boolean
}) {
  const styles = useStyles()
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // The share-card opener trace records the sign-in screen only.
  const trace = door === 'signin' ? traceShareCardOpener : () => undefined

  const submit = async () => {
    setBusy(true)
    try {
      if (sent) {
        trace('signin-verify-press', code.length)
        await verifyNativeOtp(email, code, fromPreview)
        trace('signin-verify-ok')
        await onSignedIn()
      } else {
        trace('signin-request-press', email.length)
        await requestNativeOtp(email)
        trace('signin-request-ok')
        setSent(true)
        setMessage('community.notifications.codeSent')
      }
    } catch (error) {
      // Anything unclassified is treated as temporary, so the person retries.
      const reason = error instanceof NativeSignInError ? error.reason : 'unavailable'
      if (acceptsNewAddress && reason === 'needs_birthdate') {
        await onSignedIn()
        return
      }
      if (isFinishStep(reason)) {
        if (reason === 'needs_birthdate')
          await rememberEmailFinishStep(fromPreview ? 'preview' : null, door)
        onFinishStep()
        return
      }
      trace(sent ? `signin-verify-${reason}` : `signin-request-${reason}`)
      setMessage(FAILURE_KEYS[reason])
    } finally {
      setBusy(false)
    }
  }
  const canSubmit = !busy && Boolean(email) && (!sent || Boolean(code))

  return (
    <>
      <Text style={styles.label}>{t('community.notifications.email')}</Text>
      <TextInput
        testID={`${door}-email-input`}
        accessibilityLabel={t('community.notifications.email')}
        placeholderTextColor={styles.placeholder.color}
        autoComplete="email"
        keyboardType="email-address"
        autoCapitalize="none"
        value={email}
        onFocus={() => trace('signin-email-focus')}
        onChangeText={setEmail}
        editable={!sent && !busy}
        style={styles.input}
      />
      {sent && (
        <>
          <Text style={styles.label}>{t('community.notifications.code')}</Text>
          <TextInput
            accessibilityLabel={t('community.notifications.code')}
            placeholderTextColor={styles.placeholder.color}
            autoComplete="one-time-code"
            keyboardType="number-pad"
            testID={`${door}-code-input`}
            value={code}
            onFocus={() => trace('signin-code-focus')}
            onChangeText={(next) => {
              trace('signin-code-change', next.length)
              setCode(next)
            }}
            style={styles.input}
          />
        </>
      )}
      <Pressable
        testID={`${door}-submit`}
        accessibilityRole="button"
        disabled={!canSubmit}
        onPress={() => {
          void submit()
        }}
        style={[styles.button, canSubmit ? null : styles.buttonDisabled]}
      >
        <Text style={styles.buttonText}>
          {t(
            sent ? 'community.notifications.verify' : 'community.notifications.sendCode'
          )}
        </Text>
      </Pressable>
      <Text
        testID={`${door}-status`}
        accessibilityLiveRegion="polite"
        style={styles.body}
      >
        {message ? t(message) : ''}
      </Text>
    </>
  )
}

/** The sign-in screen's field and button tokens (`constants/colors.ts`). */
const useStyles = createSchemeStyles((colors) => ({
  body: { fontSize: 16, lineHeight: 24, color: colors.ink },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  placeholder: { color: colors.inkMuted },
  input: {
    minHeight: 48,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 12,
    fontSize: 16,
    color: colors.ink,
  },
  button: {
    minHeight: 48,
    padding: 12,
    backgroundColor: colors.primary,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
}))
