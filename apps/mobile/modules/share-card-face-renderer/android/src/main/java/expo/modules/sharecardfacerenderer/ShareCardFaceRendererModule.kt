package expo.modules.sharecardfacerenderer

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

class ShareCardFaceRendererModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ShareCardFaceRenderer")
    AsyncFunction("render") { original: String, rectangles: List<Int>, rgb: Int ->
      renderFaceCovers(original, rectangles, rgb)
    }
  }
}

private const val WIDTH = 1080
private const val HEIGHT = 1350
private const val MAX_BYTES = 3 * 1024 * 1024

private fun renderFaceCovers(original: String, rectangles: List<Int>, rgb: Int): String {
  require(original.length <= 4 * ((MAX_BYTES + 2) / 3))
  require(rectangles.size in 4..128 && rectangles.size % 4 == 0 && rgb in 0..0xFFFFFF)
  val source = Base64.decode(original, Base64.NO_WRAP)
  require(source.size <= MAX_BYTES)
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(source, 0, source.size, bounds)
  require(bounds.outMimeType == "image/png" && bounds.outWidth == WIDTH && bounds.outHeight == HEIGHT)
  val bitmap = requireNotNull(BitmapFactory.decodeByteArray(source, 0, source.size,
    BitmapFactory.Options().apply {
      inMutable = true
      inScaled = false
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
  ))
  try {
    bitmap.setHasAlpha(false)
    val canvas = Canvas(bitmap)
    val paint = Paint().apply { color = rgb or 0xFF000000.toInt() }
    for (index in rectangles.indices step 4) {
      val x = rectangles[index]
      val y = rectangles[index + 1]
      val width = rectangles[index + 2]
      val height = rectangles[index + 3]
      require(x in 72 until 1008 && y in 240 until 1140 && width in 1..(1008 - x) && height in 1..(1140 - y))
      canvas.drawRect(x.toFloat(), y.toFloat(), (x + width).toFloat(), (y + height).toFloat(), paint)
    }
    val encoded = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, encoded))
    check(encoded.size() <= MAX_BYTES + 16 * 1024)
    return Base64.encodeToString(encoded.toByteArray(), Base64.NO_WRAP)
  } finally {
    bitmap.recycle()
  }
}
