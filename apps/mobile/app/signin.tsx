import { useEffect, useState } from 'react'
import { Text, Pressable } from 'react-native'
import { useTranslation } from 'react-i18next'
import { router, useLocalSearchParams, type Href } from 'expo-router'
import {
  finishStepHref,
  getFederatedSignInStrings,
  getGuestPreviewStrings,
  parsePreviewFrom,
} from '@couture/utils'
import {
  GoogleSignInButton,
  SignInDivider,
} from '@/src/features/signup/google-sign-in-button'
import { KeyboardScroll } from '@/components/keyboard-scroll'
import { createSchemeStyles } from '@/components/themed'
import { continuesToPreviewReview } from '@/src/lib/post-signin-destination'
import { useAccessibilityAnnouncer } from '@/src/hooks/use-accessibility-announcer'
import { type NativeOAuthOutcome } from '@/src/lib/native-session'
import { EmailCodeForm } from '@/src/features/signup/email-code-form'
export default function SignInScreen() {
  const styles = useStyles()
  const { i18n } = useTranslation()
  const { from, google } = useLocalSearchParams<{ from?: string; google?: string }>()
  const fromPreview = parsePreviewFrom(from) !== null
  const googleStrings = getFederatedSignInStrings(i18n.language)
  // Story 6.17 D5: a cold-started callback that signed nobody in names its outcome; only the
  // three fixed names show anything.
  const [googleMessage, setGoogleMessage] = useState<string | null>(() =>
    google === 'cancelled' || google === 'unavailable' || google === 'refused'
      ? googleStrings[google]
      : null
  )
  const { announce } = useAccessibilityAnnouncer()
  useEffect(() => {
    if (googleMessage) announce('error', googleMessage)
  }, [announce, googleMessage])
  // A signed-in member returns to the screen that opened sign-in. Sign-in can also be the
  // stack's root (a cold OAuth callback replaced into it), where there is nothing to go
  // back to, so Home takes its place.
  const leaveSignedIn = async () => {
    if (await continuesToPreviewReview(fromPreview)) router.replace('/preview-continue')
    else if (router.canGoBack()) router.back()
    else router.replace('/')
  }
  // Story 6.17 D2, D6: Google follows the same destination rule as the email code.
  const onGoogleOutcome = async (outcome: NativeOAuthOutcome) => {
    setGoogleMessage(null)
    if (outcome.kind === 'member') {
      await leaveSignedIn()
      return
    }
    // A teen waiting on a guardian gets the guardian invitation on the finish step.
    if (outcome.kind === 'no_account' || outcome.kind === 'awaiting_guardian') {
      router.replace(
        finishStepHref(fromPreview ? 'preview' : null, 'signin', '/signup-finish') as Href
      )
      return
    }
    setGoogleMessage(googleStrings[outcome.kind])
  }
  return (
    <KeyboardScroll
      testID="signin-screen"
      style={styles.page}
      contentContainerStyle={styles.container}
    >
      <GoogleSignInButton
        from={fromPreview ? 'preview' : null}
        onOutcome={(outcome) => {
          void onGoogleOutcome(outcome)
        }}
      />
      {googleMessage ? (
        <Text
          testID="google-sign-in-status"
          accessibilityRole="alert"
          style={styles.body}
        >
          {googleMessage}
        </Text>
      ) : null}
      <SignInDivider />
      <EmailCodeForm
        door="signin"
        fromPreview={fromPreview}
        onSignedIn={leaveSignedIn}
        onFinishStep={() =>
          router.replace(
            finishStepHref(
              fromPreview ? 'preview' : null,
              'signin',
              '/signup-finish'
            ) as Href
          )
        }
      />
      {fromPreview ? (
        <Pressable
          testID="signin-back-to-preview"
          accessibilityRole="link"
          onPress={() => router.dismissTo('/preview')}
          style={styles.previewLink}
        >
          <Text style={styles.previewLinkText}>
            {getGuestPreviewStrings(i18n.language).conversionDetail.backToPreview}
          </Text>
        </Pressable>
      ) : null}
    </KeyboardScroll>
  )
}
/**
 * Layout plus the OS light/dark chrome tokens (`constants/colors.ts`), as signup draws them.
 * The plain React Native text here had no color, so the dark page showed black labels.
 */
const useStyles = createSchemeStyles((colors) => ({
  page: { backgroundColor: colors.page },
  container: { padding: 24, gap: 16 },
  body: { fontSize: 16, lineHeight: 24, color: colors.ink },
  previewLink: { minHeight: 44, justifyContent: 'center' },
  previewLinkText: { textDecorationLine: 'underline', color: colors.ink },
}))
