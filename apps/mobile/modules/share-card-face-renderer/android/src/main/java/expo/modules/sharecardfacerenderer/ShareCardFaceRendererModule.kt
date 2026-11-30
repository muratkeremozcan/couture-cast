package expo.modules.sharecardfacerenderer

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PointF
import android.media.FaceDetector
import android.os.Debug
import android.os.SystemClock
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import kotlin.math.ceil
import kotlin.math.floor

class ShareCardFaceRendererModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ShareCardFaceRenderer")
    AsyncFunction("render") { original: String, rectangles: List<Int>, rgb: Int ->
      renderFaceCovers(original, rectangles, rgb)
    }
    if (BuildConfig.DEBUG) {
      AsyncFunction("renderWithMetrics") { original: String, rectangles: List<Int>, rgb: Int ->
        check(appContext.reactContext?.packageName == "com.couturecast.story68")
        measureEncoder(original, rectangles, rgb)
      }
      AsyncFunction("probeFaceDetector") { original: String ->
        check(appContext.reactContext?.packageName == "com.couturecast.story68")
        probeFaceDetector(original)
      }
    }
  }
}

private const val WIDTH = 1080
private const val HEIGHT = 1350
private const val MAX_BYTES = 3 * 1024 * 1024
private const val PHOTO_LEFT = 72
private const val PHOTO_TOP = 240
private const val PHOTO_WIDTH = 936
private const val PHOTO_HEIGHT = 900

private fun loadCard(original: String): Bitmap {
  require(original.length <= 4 * ((MAX_BYTES + 2) / 3))
  val source = Base64.decode(original, Base64.NO_WRAP)
  require(source.size <= MAX_BYTES)
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(source, 0, source.size, bounds)
  require(bounds.outMimeType == "image/png" && bounds.outWidth == WIDTH && bounds.outHeight == HEIGHT)
  return requireNotNull(BitmapFactory.decodeByteArray(source, 0, source.size,
    BitmapFactory.Options().apply {
      inMutable = true
      inScaled = false
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
  ))
}

private fun renderFaceCovers(
  original: String, rectangles: List<Int>, rgb: Int, sample: (() -> Unit)? = null
): String {
  require(rectangles.size in 4..128 && rectangles.size % 4 == 0 && rgb in 0..0xFFFFFF)
  val bitmap = loadCard(original)
  try {
    sample?.invoke()
    bitmap.setHasAlpha(false)
    val canvas = Canvas(bitmap)
    val paint = Paint().apply { color = rgb or 0xFF000000.toInt() }
    for (index in rectangles.indices step 4) {
      val x = rectangles[index]
      val y = rectangles[index + 1]
      val width = rectangles[index + 2]
      val height = rectangles[index + 3]
      val right = PHOTO_LEFT + PHOTO_WIDTH
      val bottom = PHOTO_TOP + PHOTO_HEIGHT
      require(x in PHOTO_LEFT until right && y in PHOTO_TOP until bottom &&
        width in 1..(right - x) && height in 1..(bottom - y))
      canvas.drawRect(x.toFloat(), y.toFloat(), (x + width).toFloat(), (y + height).toFloat(), paint)
    }
    sample?.invoke()
    val encoded = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, encoded))
    check(encoded.size() <= MAX_BYTES + 16 * 1024)
    val result = Base64.encodeToString(encoded.toByteArray(), Base64.NO_WRAP)
    sample?.invoke()
    return result
  } finally {
    bitmap.recycle()
  }
}

private fun measureEncoder(original: String, rectangles: List<Int>, rgb: Int): Map<String, Any> {
  val started = SystemClock.elapsedRealtime()
  val before = Debug.getPss()
  var peak = before
  val png = renderFaceCovers(original, rectangles, rgb) { peak = maxOf(peak, Debug.getPss()) }
  return mapOf(
    "pngBase64" to png,
    "metrics" to mapOf("elapsedMs" to (SystemClock.elapsedRealtime() - started),
      "beforeKiB" to before, "peakKiB" to peak),
  )
}

@Suppress("DEPRECATION")
private fun probeFaceDetector(original: String): Map<String, Any> {
  val started = SystemClock.elapsedRealtime()
  val bitmap = loadCard(original)
  val crop = try {
    Bitmap.createBitmap(bitmap, PHOTO_LEFT, PHOTO_TOP, PHOTO_WIDTH, PHOTO_HEIGHT)
  } finally {
    bitmap.recycle()
  }
  val detectorImage = try {
    requireNotNull(crop.copy(Bitmap.Config.RGB_565, false))
  } finally {
    crop.recycle()
  }
  try {
    val faces = arrayOfNulls<FaceDetector.Face>(8)
    val count = FaceDetector(PHOTO_WIDTH, PHOTO_HEIGHT, faces.size).findFaces(detectorImage, faces)
    val boxes = faces.take(count).mapNotNull { face ->
      if (face == null || face.confidence() < FaceDetector.Face.CONFIDENCE_THRESHOLD)
        return@mapNotNull null
      val center = PointF()
      face.getMidPoint(center)
      val eyeGap = face.eyesDistance()
      if (!eyeGap.isFinite() || eyeGap <= 0 || !center.x.isFinite() || !center.y.isFinite())
        return@mapNotNull null
      val left = floor(center.x - 1.5f * eyeGap).toInt().coerceIn(0, PHOTO_WIDTH)
      val right = ceil(center.x + 1.5f * eyeGap).toInt().coerceIn(0, PHOTO_WIDTH)
      val top = floor(center.y - 1.4f * eyeGap).toInt().coerceIn(0, PHOTO_HEIGHT)
      val bottom = ceil(center.y + 2.3f * eyeGap).toInt().coerceIn(0, PHOTO_HEIGHT)
      if (left >= right || top >= bottom) return@mapNotNull null
      mapOf("x" to left + PHOTO_LEFT, "y" to top + PHOTO_TOP, "width" to right - left, "height" to bottom - top)
    }
    return mapOf("elapsedMs" to (SystemClock.elapsedRealtime() - started), "boxes" to boxes)
  } catch (_: LinkageError) {
    throw IllegalStateException("platform_detector_unavailable")
  } finally {
    detectorImage.recycle()
  }
}
