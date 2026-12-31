import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable } from 'react-native'
import { useTranslation } from 'react-i18next'
import type {
  GuardianInvitationAcceptInput,
  GuardianInvitationAcceptResponse,
} from '@couture/api-client/contracts/http'
import { KeyboardScroll } from '@/components/keyboard-scroll'
import { createSchemeStyles, Text, View } from '@/components/themed'
import { acceptGuardianInvitationFromMobile } from '@/src/lib/guardian'
import { useAccessibilityAnnouncer } from '@/src/hooks/use-accessibility-announcer'
import { EmailCodeForm } from '@/src/features/signup/email-code-form'

type VerifiedSession = { accessToken: string; email: string | null }

const session = () => import('../../lib/native-session.js')
const readSessionIdentity = async () => (await session()).readNativeFederatedIdentity()
const signOutSession = async () => (await session()).signOutNativeSession()

type GuardianAcceptScreenProps = {
  token?: string | null
  acceptInvitation?: (
    input: GuardianInvitationAcceptInput,
    accessToken: string
  ) => Promise<GuardianInvitationAcceptResponse>
  readSession?: () => Promise<VerifiedSession | null>
  signOut?: () => Promise<void>
}

/**
 * Story 8.1 AC7: the guardian proves the invited address with an email code (or an existing
 * session for it) before Accept; the API grants consent only to that verified identity.
 */
export function GuardianAcceptScreen({
  token,
  acceptInvitation = acceptGuardianInvitationFromMobile,
  readSession = readSessionIdentity,
  signOut = signOutSession,
}: GuardianAcceptScreenProps) {
  const { t } = useTranslation()
  const styles = useStyles()
  const { announce } = useAccessibilityAnnouncer()
  const [verified, setVerified] = useState<VerifiedSession | null | undefined>(undefined)
  // A link without its token cannot be accepted, whoever signs in.
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    token ? null : t('guardian.accept.tokenMissing')
  )
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // The first reader stays: a new function each render must not re-read the session after the
  // guardian chose to sign in with a different address.
  const reader = useRef(readSession)
  const refreshSession = useCallback(async () => {
    setVerified(await reader.current().catch(() => null))
  }, [])

  useEffect(() => {
    void refreshSession()
  }, [refreshSession])

  useEffect(() => {
    if (errorMessage) {
      announce('error', errorMessage)
    } else if (successMessage) {
      announce('feedback', successMessage)
    }
  }, [announce, errorMessage, successMessage])

  async function handleAccept() {
    if (!token || !verified) return

    setErrorMessage(null)
    setSuccessMessage(null)
    setIsSubmitting(true)

    try {
      const response = await acceptInvitation({ token }, verified.accessToken)
      setSuccessMessage(
        t('guardian.accept.success', {
          teenEmail: response.teenEmail,
          guardianEmail: response.guardianEmail,
        })
      )
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('guardian.accept.failed')
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  async function switchAddress() {
    setErrorMessage(null)
    await signOut().catch(() => undefined)
    setVerified(null)
  }

  return (
    <KeyboardScroll style={styles.page} contentContainerStyle={styles.container}>
      <Text style={styles.eyebrow}>{t('guardian.accept.title')}</Text>
      <Text style={styles.title} accessibilityRole="header">
        {t('guardian.accept.heading')}
      </Text>
      <Text style={styles.description}>{t('guardian.accept.intro')}</Text>

      {errorMessage ? (
        <Text
          testID="guardian-accept-error"
          style={styles.errorMessage}
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
        >
          {errorMessage}
        </Text>
      ) : null}

      {successMessage ? (
        <Text
          testID="guardian-accept-success"
          style={styles.successMessage}
          accessibilityLiveRegion="polite"
        >
          {successMessage}
        </Text>
      ) : null}

      {verified === null && token ? (
        <View testID="guardian-accept-verify" style={styles.verify}>
          <Text style={styles.description}>{t('guardian.accept.verifyIntro')}</Text>
          <EmailCodeForm
            door="signin"
            fromPreview={false}
            acceptsNewAddress
            onSignedIn={refreshSession}
            onFinishStep={() => {
              void refreshSession()
            }}
          />
        </View>
      ) : null}

      {verified && token && !successMessage ? (
        <>
          <Text testID="guardian-accept-signed-in" style={styles.description}>
            {t('guardian.accept.signedInAs', { email: verified.email ?? '' })}
          </Text>
          <Pressable
            testID="guardian-accept-submit"
            accessibilityRole="button"
            accessibilityLabel={
              isSubmitting
                ? t('guardian.accept.acceptingLabel')
                : t('guardian.accept.accept')
            }
            style={[styles.button, isSubmitting ? styles.buttonDisabled : null]}
            onPress={() => {
              void handleAccept()
            }}
            disabled={isSubmitting}
          >
            <Text style={styles.buttonText}>
              {isSubmitting
                ? t('guardian.accept.accepting')
                : t('guardian.accept.accept')}
            </Text>
          </Pressable>
          <Pressable
            testID="guardian-accept-switch-address"
            accessibilityRole="button"
            style={styles.link}
            disabled={isSubmitting}
            onPress={() => {
              void switchAddress()
            }}
          >
            <Text style={styles.linkText}>
              {t('guardian.accept.useDifferentAddress')}
            </Text>
          </Pressable>
        </>
      ) : null}
    </KeyboardScroll>
  )
}

// Story CC-7.9 D2, D3: colors follow the OS scheme; Accept is the screen's main action.
const useStyles = createSchemeStyles((colors) => ({
  page: { backgroundColor: colors.page },
  container: {
    paddingHorizontal: 24,
    paddingVertical: 32,
    gap: 12,
  },
  eyebrow: {
    fontSize: 12,
    letterSpacing: 3,
    textTransform: 'uppercase',
    color: colors.inkMuted,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 32,
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
    color: colors.inkMuted,
  },
  errorMessage: {
    fontSize: 14,
    color: colors.dangerInk,
  },
  successMessage: {
    fontSize: 14,
    color: colors.successInk,
  },
  button: {
    minHeight: 44,
    marginTop: 8,
    borderRadius: 9999,
    backgroundColor: colors.primary,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  verify: { gap: 12 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { textDecorationLine: 'underline', color: colors.ink },
  buttonText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
}))
