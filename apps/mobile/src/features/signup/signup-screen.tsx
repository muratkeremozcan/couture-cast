import { useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import { useTranslation } from 'react-i18next'
import { getFederatedSignInStrings, getGuestPreviewStrings } from '@couture/utils'
import { KeyboardScroll } from '@/components/keyboard-scroll'
import { Text, View, createSchemeStyles } from '@/components/themed'
import { useAccessibilityAnnouncer } from '@/src/hooks/use-accessibility-announcer'
import { EmailCodeForm } from './email-code-form'
import { SignupGoogleEntry } from './google-sign-in-button'

/** How a signup ended: a member signed in, or a verified identity the finish step takes. */
export type SignupOutcome = 'member' | 'no_account' | 'awaiting_guardian'

type SignupScreenProps = {
  /** Story 6.16 D8: the visitor came from the guest preview (`?from=preview`). */
  fromPreview?: boolean
  /** Story 6.16 D8: the route performs navigation, so this screen stays router-free. */
  onPreviewNavigate?: (href: '/preview') => void
  /**
   * Story 6.17 D2, Story 8.1: Google or a verified email code signed someone in, or left a
   * verified identity that needs the finish step.
   */
  onSignedIn?: (outcome: SignupOutcome) => void
  /** Story 6.17 D5: a round trip that ended back on this door, named by the cold callback. */
  googleOutcome?: 'cancelled' | 'unavailable' | 'refused' | null
}

/**
 * Story 8.1: signup proves the address first. Google or an email code gives a verified
 * identity; the finish step then asks the birthdate, runs the server's age gate and shows the
 * guardian step, so nothing is stored for an address nobody has proved.
 */
export function SignupScreen({
  fromPreview = false,
  onPreviewNavigate = () => undefined,
  onSignedIn = () => undefined,
  googleOutcome = null,
}: SignupScreenProps) {
  const styles = useStyles()
  const { announce } = useAccessibilityAnnouncer()
  const { i18n } = useTranslation()
  const { conversionDetail: previewStrings } = getGuestPreviewStrings(i18n.language)
  const strings = getFederatedSignInStrings(i18n.language)
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    googleOutcome ? getFederatedSignInStrings(i18n.language)[googleOutcome] : null
  )

  useEffect(() => {
    if (errorMessage) announce('error', errorMessage)
  }, [announce, errorMessage])

  return (
    <KeyboardScroll
      testID="signup-screen"
      style={styles.page}
      contentContainerStyle={styles.container}
    >
      <Text style={styles.eyebrow}>{strings.signupEyebrow}</Text>
      <Text style={styles.title} accessibilityRole="header">
        {strings.signupHeading}
      </Text>
      <Text style={styles.description}>{strings.signupIntro}</Text>

      <View style={styles.form}>
        <SignupGoogleEntry
          fromPreview={fromPreview}
          onSignedIn={onSignedIn}
          onFailure={setErrorMessage}
        />
        {errorMessage ? (
          <Text
            testID="signup-error-message"
            style={styles.errorMessage}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            {errorMessage}
          </Text>
        ) : null}
        <EmailCodeForm
          door="signup"
          fromPreview={fromPreview}
          onSignedIn={() => {
            onSignedIn('member')
            return Promise.resolve()
          }}
          onFinishStep={() => onSignedIn('no_account')}
        />
        {fromPreview ? (
          <Pressable
            testID="signup-back-to-preview"
            accessibilityRole="link"
            style={styles.previewLink}
            onPress={() => onPreviewNavigate('/preview')}
          >
            <Text style={styles.previewLinkText}>{previewStrings.backToPreview}</Text>
          </Pressable>
        ) : null}
      </View>
    </KeyboardScroll>
  )
}

/**
 * Layout plus the OS light/dark chrome tokens (`constants/colors.ts`). The earlier fixed
 * colors were drawn for a dark page and left white field text and pale messages on the
 * light one.
 */
const useStyles = createSchemeStyles((colors) => ({
  previewLink: { minHeight: 44, justifyContent: 'center' },
  previewLinkText: { textDecorationLine: 'underline', color: colors.ink },
  page: { flex: 1, backgroundColor: colors.page },
  container: { paddingHorizontal: 24, paddingVertical: 32, gap: 12 },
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
    color: colors.ink,
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
    color: colors.inkMuted,
  },
  form: {
    marginTop: 12,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    padding: 20,
  },
  errorMessage: {
    fontSize: 14,
    color: colors.dangerInk,
  },
}))
