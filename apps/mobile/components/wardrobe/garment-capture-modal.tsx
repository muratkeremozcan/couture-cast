// Story 4.4 Task 6 step 1 owner: extract the garment-capture flow that used to live
// inline in apps/mobile/app/(tabs)/wardrobe.tsx into a reusable component, mirroring
// Web's existing separation between garment-capture-modal.tsx and wardrobe/page.tsx.
// This lets the new wardrobe-onboarding screen reuse the exact same capture/crop/upload
// state machine instead of duplicating it (project-context.md: avoid duplicate utility
// implementations across apps).
import { useCallback, useEffect, useRef, useState, type ElementRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  closetImportStrings,
  flatLayStrings,
  getGuestPreviewStrings,
} from '@couture/utils'
import {
  createFlatLayClient,
  FlatLayCapture,
  type FlatLayCaptureState,
} from '@couture/api-client'
import { File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import {
  AccessibilityInfo,
  Alert,
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text as NativeText,
  View,
} from 'react-native'
// The themed Text follows the OS scheme, so copy without its own color stays legible on the
// dark sheet; a plain react-native Text paints black there.
import { Text, createSchemeStyles, useSchemeColors } from '@/components/themed'
import {
  UploadSessionChangedError,
  type GarmentItemContract,
  type UploadAttemptSession,
} from '@couture/api-client/contracts/http'

import {
  GarmentUploadError,
  uploadGarmentImageFromMobile,
} from '@/src/lib/garment-upload'
import {
  prepareGarmentCaptureImage,
  releaseGarmentCaptureFile,
  releaseImagePickerCopy,
  type GarmentCaptureSource,
  type GarmentCropRatio,
  type PreparedGarmentImage,
} from '@/src/lib/garment-capture-image'
import {
  currentUploadSession,
  isUploadSessionCurrent,
  resolveUploadBearer,
  useUploadSessionChange,
} from '@/src/lib/upload-attempts'
import {
  EdgeToEdgeModal,
  LayerSwipeHandle,
  useModalInsets,
} from '@/components/edge-to-edge-modal'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { useModalAnimation } from '@/src/hooks/use-modal-animation'
import { MobileGarmentPhotoBatch } from './garment-photo-batch'
import { MobileFlatLayPicker, MobileFlatLayReview } from './flat-lay-capture'
import {
  MobileClosetImportEntry,
  MobileClosetImportReview,
  useClosetImport,
} from './closet-import'
import { resolveMobileApiBaseUrl } from '@/src/lib/api-client'
import { resolveMobileAccessToken } from '@/src/lib/mobile-auth'

const flatLayClient = createFlatLayClient(
  resolveMobileApiBaseUrl,
  async (session) =>
    (await resolveUploadBearer(session, resolveMobileAccessToken)) ?? null
)

type CaptureStep = 'source' | 'crop' | 'uploading' | 'complete'

/** A picked photo, bound to the session captured before its camera or picker opened. */
type PickedImage = GarmentCaptureSource & { session: UploadAttemptSession }

type CropResult = {
  source: PickedImage
  aspectRatio: GarmentCropRatio
  useBgCleanup: boolean
  image: PreparedGarmentImage | null
}

function usePreparedCrop(
  visible: boolean,
  source: PickedImage | null,
  aspectRatio: GarmentCropRatio,
  useBgCleanup: boolean
) {
  const [result, setResult] = useState<CropResult | null>(null)

  useEffect(() => {
    if (!visible || !source) return
    const controller = new AbortController()
    let currentImage: PreparedGarmentImage | null = null
    const publish = (image: PreparedGarmentImage | null) => {
      if (controller.signal.aborted || !isUploadSessionCurrent(source.session)) {
        if (image) releaseGarmentCaptureFile(image.file)
        return
      }
      currentImage = image
      setResult({ source, aspectRatio, useBgCleanup, image })
    }
    void prepareGarmentCaptureImage(
      source,
      aspectRatio,
      useBgCleanup,
      controller.signal
    ).then(publish, () => publish(null))
    return () => {
      controller.abort()
      if (currentImage) releaseGarmentCaptureFile(currentImage.file)
      setResult(null)
    }
  }, [visible, source, aspectRatio, useBgCleanup])

  if (
    !visible ||
    !result ||
    result.source !== source ||
    result.aspectRatio !== aspectRatio ||
    result.useBgCleanup !== useBgCleanup
  ) {
    return null
  }
  return result
}

export interface MobileGarmentCaptureModalProps {
  confirmDiscard?: boolean
  visible: boolean
  onClose: () => void
  /**
   * Fires once bytes are committed server-side. The caller owns what happens next
   * (opening the tagging modal, polling a still-processing garment, refreshing a
   * list) because that varies by caller: the wardrobe hub and the onboarding
   * checklist react to a committed garment differently.
   */
  onGarmentCommitted?: (garment: GarmentItemContract, accessToken: string) => void
  onBatchGarmentCommitted?: (garment: GarmentItemContract, accessToken: string) => void
  /** Focus returns here on close, matching the tagging/capsule modal convention. */
  invokingNodeHandle?: number | null
}

// eslint-disable-next-line complexity
export function MobileGarmentCaptureModal({
  visible,
  onClose,
  onGarmentCommitted,
  onBatchGarmentCommitted,
  invokingNodeHandle,
  confirmDiscard = false,
}: MobileGarmentCaptureModalProps) {
  const modalAnimation = useModalAnimation('slide')
  const { t, i18n } = useTranslation()
  const strings = getGuestPreviewStrings(i18n.language).firstUse
  const flatLayCopy = flatLayStrings(i18n.language)
  const flatLayCallbacks = useRef({ onClose, onBatchGarmentCommitted })
  flatLayCallbacks.current = { onClose, onBatchGarmentCommitted }
  const [flatLayState, setFlatLayState] = useState<FlatLayCaptureState>()
  const [flatLay] = useState(
    () =>
      new FlatLayCapture(
        {
          ...flatLayClient,
          isCurrent: isUploadSessionCurrent,
          onCommitted: (garment, token) =>
            flatLayCallbacks.current.onBatchGarmentCommitted?.(garment, token),
          onComplete: () => flatLayCallbacks.current.onClose(),
        },
        setFlatLayState
      )
  )
  useEffect(() => () => flatLay.reset(false), [flatLay])
  useEffect(() => {
    if (!visible) flatLay.reset()
  }, [visible, flatLay])
  const flatLayMode = flatLayState?.phase !== undefined && flatLayState.phase !== 'source'
  const flatLayError = flatLayState?.error
  const closetImport = useClosetImport(visible, {
    onCommitted: onBatchGarmentCommitted,
    onComplete: onClose,
  })
  const { capture: importCapture, state: importState } = closetImport
  const importCopy = closetImportStrings(i18n.language)
  const importMode = importState.phase !== 'closed'
  const reviewError = importState.error ?? flatLayError
  const reviewErrorText =
    reviewError === 'signedOut'
      ? t('wardrobe.error.sign_in_required')
      : reviewError === 'consentRequired'
        ? t('wardrobe.error.consent_required')
        : importState.error
          ? importCopy[
              importState.error as Exclude<
                typeof importState.error,
                'signedOut' | 'consentRequired'
              >
            ]
          : flatLayError &&
            flatLayCopy[
              flatLayError as Exclude<
                typeof flatLayError,
                'signedOut' | 'consentRequired'
              >
            ]
  const sourceEpoch = useRef(0)
  const colors = useSchemeColors()
  const themed = useThemedStyles()
  const insets = useModalInsets()
  const [step, setStep] = useState<CaptureStep>('source')
  const [selectedImage, setSelectedImage] = useState<PickedImage | null>(null)
  const [aspectRatio, setAspectRatio] = useState<GarmentCropRatio>('1:1')
  const [useBgCleanup, setUseBgCleanup] = useState(true)
  const preparedCrop = usePreparedCrop(visible, selectedImage, aspectRatio, useBgCleanup)
  const [uploadStatus, setUploadStatus] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const changeAspectRatio = (next: GarmentCropRatio) => {
    if (next === aspectRatio) return
    setAspectRatio(next)
    setErrorMessage(null)
  }

  const changeCleanup = (enabled: boolean) => {
    setUseBgCleanup(enabled)
    setErrorMessage(null)
  }

  const uploadAbortRef = useRef<AbortController | null>(null)
  const resetBatchRef = useRef<(() => void) | null>(null)
  const titleRef = useRef<ElementRef<typeof NativeText> | null>(null)
  const invokingNodeHandleRef = useRef(invokingNodeHandle)
  invokingNodeHandleRef.current = invokingNodeHandle

  useEffect(() => () => uploadAbortRef.current?.abort(), [])

  useEffect(() => {
    if (!visible) return
    const focusTimer =
      Platform.OS === 'web'
        ? null
        : setTimeout(() => {
            const node = safeFindNodeHandle(titleRef.current)
            if (node) AccessibilityInfo.setAccessibilityFocus(node)
          }, 150)
    // Story CC-7.11 D13: EdgeToEdgeModal hands focus back to the invoker (returnFocusRef).
    return () => {
      if (focusTimer !== null) clearTimeout(focusTimer)
    }
  }, [visible])

  const resetCapture = useCallback(() => {
    sourceEpoch.current++
    flatLay.reset()
    importCapture.reset()
    resetBatchRef.current?.()
    uploadAbortRef.current?.abort()
    uploadAbortRef.current = null
    setStep('source')
    setSelectedImage(null)
    setUseBgCleanup(true)
    setUploadStatus('')
    setErrorMessage(null)
  }, [flatLay, importCapture])
  // Round 5 account epoch: the picked photo and its upload belong to the account signed in when
  // the camera or picker opened; any account change drops them.
  useUploadSessionChange(resetCapture)

  const handleClose = () => {
    // Story CC-7.11 D13 (busy guard): while a photo uploads, X, back and swipe keep the sheet
    // open; Cancel is the one way to stop an upload.
    if (step === 'uploading') return
    const close = () => {
      resetCapture()
      onClose()
    }
    if (confirmDiscard && step === 'crop') {
      Alert.alert(strings.discardPhoto, undefined, [
        { text: strings.keepEditing, style: 'cancel' },
        { text: strings.discard, style: 'destructive', onPress: close },
      ])
    } else {
      close()
    }
  }

  const selectAsset = (
    asset: ImagePicker.ImagePickerAsset,
    session: UploadAttemptSession
  ) => {
    // The account changed while the camera or picker was open: the photo belongs to the
    // previous account and is dropped.
    if (!isUploadSessionCurrent(session)) return
    if (asset.width < 256 || asset.height < 256) {
      setErrorMessage(t('wardrobe.error.invalid_image'))
      return
    }
    if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) {
      setErrorMessage(t('wardrobe.error.image_too_large'))
      return
    }
    setSelectedImage({
      uri: asset.uri,
      width: asset.width,
      height: asset.height,
      session,
    })
    setErrorMessage(null)
    setStep('crop')
  }

  const openCamera = async () => {
    flatLay.reset()
    importCapture.reset()
    const epoch = ++sourceEpoch.current
    const session = currentUploadSession()
    const permission = await ImagePicker.requestCameraPermissionsAsync()
    if (epoch !== sourceEpoch.current || !isUploadSessionCurrent(session)) return
    if (!permission.granted) {
      setErrorMessage(
        permission.canAskAgain
          ? t('wardrobe.permission.camera_denied')
          : t('wardrobe.permission.camera_blocked')
      )
      return
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
    })
    if (!result.canceled && result.assets[0]) {
      if (epoch !== sourceEpoch.current || !isUploadSessionCurrent(session)) {
        releaseImagePickerCopy(result.assets[0].uri)
        return
      }
      selectAsset(result.assets[0], session)
    }
  }

  const openLibrary = async () => {
    flatLay.reset()
    importCapture.reset()
    const epoch = ++sourceEpoch.current
    const session = currentUploadSession()
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (epoch !== sourceEpoch.current || !isUploadSessionCurrent(session)) return
    if (!permission.granted) {
      setErrorMessage(t('wardrobe.permission.library_denied'))
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    })
    if (!result.canceled && result.assets[0]) {
      if (epoch !== sourceEpoch.current || !isUploadSessionCurrent(session)) {
        releaseImagePickerCopy(result.assets[0].uri)
        return
      }
      selectAsset(result.assets[0], session)
    }
  }

  const selectFixture = async () => {
    flatLay.reset()
    importCapture.reset()
    // Required lazily (not at module scope) so importing this component in a Vite/
    // vitest environment, which has no Metro `require` for static assets, doesn't
    // throw; only pressing the __DEV__-only fixture button below ever runs it.
    const fixtureImage = require('../../assets/images/icon.png') as number
    const source = Image.resolveAssetSource(fixtureImage)
    const session = currentUploadSession()
    try {
      if (!source || source.width === undefined || source.height === undefined)
        throw new Error('Bundled garment fixture geometry is unavailable')
      const fixtureFile = await File.downloadFileAsync(
        source.uri,
        new File(Paths.cache, 'garment-capture-fixture.png'),
        { idempotent: true }
      )
      if (!isUploadSessionCurrent(session)) return
      setSelectedImage({
        uri: fixtureFile.uri,
        width: source.width,
        height: source.height,
        session,
      })
      setErrorMessage(null)
      setStep('crop')
    } catch {
      setErrorMessage(t('wardrobe.error.invalid_image'))
    }
  }

  const uploadSelectedImage = async () => {
    if (!preparedCrop?.image || uploadAbortRef.current) return
    const { image: prepared, source } = preparedCrop
    const controller = new AbortController()
    uploadAbortRef.current = controller
    setStep('uploading')
    setErrorMessage(null)

    try {
      const { garment, accessToken } = await uploadGarmentImageFromMobile({
        prepared,
        uploadSession: source.session,
        signal: controller.signal,
        onStateChange: (next) => {
          if (!controller.signal.aborted) setUploadStatus(t(`wardrobe.upload.${next}`))
        },
      })
      if (controller.signal.aborted) return
      onGarmentCommitted?.(garment, accessToken)
      setSelectedImage(null)
      setUploadStatus(t('wardrobe.upload.processing'))
      setStep('complete')
    } catch (error) {
      if (!controller.signal.aborted) {
        setErrorMessage(
          error instanceof UploadSessionChangedError
            ? t('wardrobe.error.upload_session_changed')
            : error instanceof GarmentUploadError
              ? t(`wardrobe.error.${error.kind}`)
              : error instanceof Error
                ? error.message
                : t('wardrobe.upload.failed')
        )
        setStep('crop')
      }
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null
      }
    }
  }

  const sourceActions = (
    <View style={styles.sourceActions}>
      <Pressable
        accessibilityRole="button"
        testID="garment-source-camera"
        style={[styles.sourceButton, themed.outline]}
        onPress={() => void openCamera()}
      >
        <Text style={styles.sourceButtonText}>{t('wardrobe.capture.camera')}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        testID="garment-source-library"
        style={[styles.sourceButton, themed.outline]}
        onPress={() => void openLibrary()}
      >
        <Text style={styles.sourceButtonText}>{t('wardrobe.capture.library')}</Text>
      </Pressable>
      {onBatchGarmentCommitted && (
        <>
          <MobileFlatLayPicker
            capture={flatLay}
            onOpen={() => {
              importCapture.reset()
              resetBatchRef.current?.()
              sourceEpoch.current++
              setErrorMessage(null)
            }}
          />
          <MobileClosetImportEntry
            {...closetImport}
            onOpen={() => {
              flatLay.reset()
              resetBatchRef.current?.()
              sourceEpoch.current++
              setErrorMessage(null)
            }}
          />
        </>
      )}
      {__DEV__ ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Use deterministic garment fixture"
          testID="garment-e2e-fixture-source"
          style={styles.fixtureButton}
          onPress={() => void selectFixture()}
        >
          <Text>Use deterministic garment fixture</Text>
        </Pressable>
      ) : null}
    </View>
  )

  return (
    <EdgeToEdgeModal
      transparent={false}
      animationType={modalAnimation}
      visible={visible}
      onRequestClose={handleClose}
      returnFocusRef={invokingNodeHandleRef}
    >
      <View
        style={[
          styles.modal,
          themed.modal,
          { paddingTop: Math.max(64, insets.top), paddingBottom: 20 + insets.bottom },
        ]}
        testID="garment-capture-modal"
        accessibilityViewIsModal={true}
        onAccessibilityEscape={handleClose}
      >
        {/* Story CC-7.11 D13: the header is the layer's swipe-down handle; the X stays. */}
        <LayerSwipeHandle style={styles.modalHeader}>
          {/* A native Text: the themed one forwards no ref, and focus lands on this title. */}
          <NativeText
            ref={titleRef}
            style={[styles.modalTitle, themed.text]}
            accessible={true}
            accessibilityRole="header"
          >
            {importMode
              ? importCopy.review
              : flatLayMode
                ? flatLayCopy.review
                : t('wardrobe.capture.title')}
          </NativeText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
            testID="garment-capture-close"
            onPress={handleClose}
            disabled={step === 'uploading'}
            aria-disabled={step === 'uploading'}
          >
            <Text style={[styles.closeButton, themed.text]}>✕</Text>
          </Pressable>
        </LayerSwipeHandle>

        {errorMessage ? (
          <View accessibilityRole="alert" style={[styles.errorBox, themed.errorBox]}>
            <Text style={themed.errorText}>{errorMessage}</Text>
            {errorMessage === t('wardrobe.permission.camera_blocked') ? (
              <Pressable onPress={() => void Linking.openSettings()}>
                <Text style={[styles.link, themed.link]}>
                  {t('wardrobe.permission.open_settings')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {reviewErrorText && (
          <View accessibilityRole="alert" style={[styles.errorBox, themed.errorBox]}>
            <Text style={themed.errorText}>{reviewErrorText}</Text>
          </View>
        )}

        {visible && importMode && (
          <MobileClosetImportReview
            state={importState}
            capture={importCapture}
            onClose={handleClose}
            title={titleRef}
          />
        )}

        {visible && !importMode && flatLayMode && flatLayState && (
          <MobileFlatLayReview
            state={flatLayState}
            capture={flatLay}
            onClose={handleClose}
            title={titleRef}
          />
        )}

        {visible &&
          !importMode &&
          !flatLayMode &&
          step === 'source' &&
          (onBatchGarmentCommitted ? (
            <MobileGarmentPhotoBatch
              resetRef={resetBatchRef}
              onClose={handleClose}
              onInitialPickerOpen={() => {
                sourceEpoch.current++
                setErrorMessage(null)
                flatLay.reset()
                importCapture.reset()
              }}
              onGarmentCommitted={onBatchGarmentCommitted}
            >
              {sourceActions}
            </MobileGarmentPhotoBatch>
          ) : (
            sourceActions
          ))}

        {step === 'crop' && selectedImage ? (
          <ScrollView contentContainerStyle={styles.cropContent}>
            <Text style={styles.sectionTitle}>{t('wardrobe.crop.title')}</Text>
            <View
              style={
                aspectRatio === '1:1' ? styles.squarePreview : styles.portraitPreview
              }
            >
              {preparedCrop?.image ? (
                <Image
                  source={{ uri: preparedCrop.image.file.uri }}
                  resizeMode="contain"
                  testID="garment-crop-preview"
                  style={StyleSheet.absoluteFill}
                />
              ) : preparedCrop ? (
                <Text accessibilityRole="alert">{t('wardrobe.error.invalid_image')}</Text>
              ) : (
                <ActivityIndicator accessibilityLabel={t('wardrobe.upload.preparing')} />
              )}
            </View>
            <View style={styles.row}>
              <Pressable
                testID="garment-aspect-square"
                style={[styles.optionButton, themed.option]}
                onPress={() => changeAspectRatio('1:1')}
              >
                <Text>{t('wardrobe.crop.aspect_square')}</Text>
              </Pressable>
              <Pressable
                testID="garment-aspect-portrait"
                style={[styles.optionButton, themed.option]}
                onPress={() => changeAspectRatio('4:3')}
              >
                <Text>{t('wardrobe.crop.aspect_four_three')}</Text>
              </Pressable>
            </View>
            <View style={styles.cleanupRow}>
              <Text>{t('wardrobe.cleanup.title')}</Text>
              <Switch
                accessibilityLabel={t('wardrobe.cleanup.title')}
                testID="garment-cleanup-switch"
                value={useBgCleanup}
                onValueChange={changeCleanup}
              />
            </View>
            {useBgCleanup &&
            preparedCrop?.image &&
            !preparedCrop.image.backgroundRemoved ? (
              <Text accessibilityLiveRegion="polite">
                {t('wardrobe.cleanup.unavailable')}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              testID="garment-confirm-image"
              disabled={!preparedCrop?.image}
              accessibilityState={{ disabled: !preparedCrop?.image }}
              style={[
                styles.primaryButton,
                themed.inverse,
                !preparedCrop?.image && styles.disabled,
              ]}
              onPress={() => void uploadSelectedImage()}
            >
              <Text style={[styles.primaryButtonText, themed.onInverse]}>
                {t('wardrobe.confirm.use_image')}
              </Text>
            </Pressable>
          </ScrollView>
        ) : null}

        {step === 'uploading' ? (
          <View style={styles.uploadState} testID="garment-upload-progress">
            <ActivityIndicator color={colors.ink} />
            <Text>{uploadStatus}</Text>
            <Pressable
              testID="garment-upload-cancel"
              onPress={() => {
                uploadAbortRef.current?.abort()
                setStep('crop')
              }}
            >
              <Text style={[styles.link, themed.link]}>
                {t('wardrobe.upload.cancel')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {step === 'complete' ? (
          <View style={styles.completeState} testID="garment-capture-complete">
            <Text style={[styles.completeIcon, themed.success]}>✓</Text>
            <Text style={styles.sectionTitle}>{t('wardrobe.upload.processing')}</Text>
            <Pressable
              testID="garment-capture-done"
              style={[styles.primaryButton, themed.inverse]}
              onPress={handleClose}
            >
              <Text style={[styles.primaryButtonText, themed.onInverse]}>
                {t('common.done', { defaultValue: 'Done' })}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </EdgeToEdgeModal>
  )
}

const styles = StyleSheet.create({
  modal: { flex: 1, paddingHorizontal: 20 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  modalTitle: { fontSize: 24, fontWeight: '700' },
  closeButton: { fontSize: 24, padding: 8 },
  errorBox: { borderRadius: 12, padding: 12, gap: 8 },
  link: { fontWeight: '700', paddingVertical: 8 },
  sourceActions: { gap: 16 },
  sourceButton: {
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 16,
  },
  sourceButtonText: { fontSize: 18, fontWeight: '700' },
  fixtureButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cropContent: { gap: 20, alignItems: 'stretch' },
  sectionTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  squarePreview: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 16,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  portraitPreview: {
    width: '100%',
    aspectRatio: 0.75,
    borderRadius: 16,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', gap: 12 },
  cleanupRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 44,
  },
  disabled: { opacity: 0.5 },
  optionButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  primaryButtonText: { fontWeight: '700' },
  uploadState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  completeState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  completeIcon: { fontSize: 30 },
})

/** The OS light/dark colors for the layout above. */
const useThemedStyles = createSchemeStyles((colors) => ({
  modal: { backgroundColor: colors.page },
  text: { color: colors.ink },
  errorBox: { backgroundColor: colors.dangerSurface },
  errorText: { color: colors.dangerInk },
  link: { color: colors.noticeInk },
  outline: { borderColor: colors.lineStrong },
  option: { backgroundColor: colors.card },
  success: { color: colors.successInk },
  inverse: { backgroundColor: colors.inverse },
  onInverse: { color: colors.onInverse },
}))
