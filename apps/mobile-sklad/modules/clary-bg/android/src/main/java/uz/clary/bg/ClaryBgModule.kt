package uz.clary.bg

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.net.Uri
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

/**
 * Mahsulot surati OQ FONDA: telefonning o'zida (ML Kit Subject Segmentation)
 * asosiy predmet ajratiladi, qolgani oppoq bo'ladi; predmet markazga olinib
 * kvadrat kadrga joylanadi (katalog surati ko'rinishi). Internet shart emas.
 *
 * Natija: { uri, width, height, coverage } yoki null — ajratish ishonchsiz
 * bo'lsa (predmet topilmadi / butun kadr) — ilova asl suratni ishlatadi.
 * Xatolar: E_MODEL_DOWNLOADING (model Google Play'dan yuklanmoqda),
 * E_GMS (Google Play xizmatlari yo'q), E_BG (boshqa).
 */
class ClaryBgModule : Module() {
  private val worker = Executors.newSingleThreadExecutor()

  override fun definition() = ModuleDefinition {
    Name("ClaryBg")

    AsyncFunction("whiteBackground") { uri: String, maxSide: Int, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) {
        promise.reject("E_BG", "Ilova konteksti yo'q", null)
        return@AsyncFunction
      }
      val segmenter = SubjectSegmentation.getClient(
        SubjectSegmenterOptions.Builder().enableForegroundConfidenceMask().build()
      )
      val installer = ModuleInstall.getClient(ctx)
      installer.areModulesAvailable(segmenter)
        .addOnSuccessListener(worker) { resp ->
          if (!resp.areModulesAvailable()) {
            installer.installModules(ModuleInstallRequest.newBuilder().addApi(segmenter).build())
            promise.reject("E_MODEL_DOWNLOADING", "Fon ajratish modeli yuklanmoqda", null)
            return@addOnSuccessListener
          }
          run(ctx.cacheDir, segmenter, uri, maxSide, promise)
        }
        .addOnFailureListener(worker) { e ->
          promise.reject("E_GMS", e.message ?: "Google Play xizmatlari mavjud emas", e)
        }
    }
  }

  private fun run(
    cacheDir: File,
    segmenter: com.google.mlkit.vision.segmentation.subject.SubjectSegmenter,
    uri: String,
    maxSide: Int,
    promise: Promise,
  ) {
    try {
      val path = Uri.parse(uri).path ?: uri
      val src = BitmapFactory.decodeFile(path)
      if (src == null) {
        promise.reject("E_BG", "Surat o'qilmadi", null)
        return
      }
      segmenter.process(InputImage.fromBitmap(src, 0))
        .addOnSuccessListener(worker) { result ->
          try {
            val mask = result.foregroundConfidenceMask
            if (mask == null) {
              promise.resolve(null)
              return@addOnSuccessListener
            }
            promise.resolve(compose(cacheDir, src, mask, max(256, maxSide)))
          } catch (e: Throwable) {
            promise.reject("E_BG", e.message ?: "Fonni ajratib bo'lmadi", e)
          }
        }
        .addOnFailureListener(worker) { e ->
          val code = if ((e.message ?: "").contains("download", ignoreCase = true)) "E_MODEL_DOWNLOADING" else "E_BG"
          promise.reject(code, e.message ?: "Fonni ajratib bo'lmadi", e)
        }
    } catch (e: Throwable) {
      promise.reject("E_BG", e.message ?: "Fonni ajratib bo'lmadi", e)
    }
  }

  /** Niqob bo'yicha oq fonga aralashtirish + predmetni markazlab kvadratga joylash. */
  private fun compose(cacheDir: File, src: Bitmap, mask: java.nio.FloatBuffer, maxSide: Int): Map<String, Any>? {
    val w = src.width
    val h = src.height
    val n = w * h
    val px = IntArray(n)
    src.getPixels(px, 0, w, 0, 0, w, h)
    val conf = FloatArray(n)
    mask.rewind()
    mask.get(conf, 0, min(n, mask.remaining()))
    var minX = w
    var minY = h
    var maxX = -1
    var maxY = -1
    var fg = 0
    for (i in 0 until n) {
      val m = conf[i]
      // Yumshoq chegara: 0.25…0.75 oralig'ida silliq o'tish (qirralar "arra"siz).
      val a = when {
        m <= 0.25f -> 0f
        m >= 0.75f -> 1f
        else -> {
          val t = (m - 0.25f) / 0.5f
          t * t * (3f - 2f * t)
        }
      }
      if (a > 0.5f) {
        val x = i % w
        val y = i / w
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        fg++
      }
      val c = px[i]
      val ia = 1f - a
      val r = ((c shr 16) and 0xff) * a + 255f * ia
      val g = ((c shr 8) and 0xff) * a + 255f * ia
      val b = (c and 0xff) * a + 255f * ia
      px[i] = (0xff shl 24) or (r.toInt() shl 16) or (g.toInt() shl 8) or b.toInt()
    }
    val coverage = fg.toFloat() / n
    // Predmet topilmadi yoki butun kadr "predmet" — ajratish ishonchsiz: asl surat qoladi.
    if (maxX < 0 || coverage < 0.01f || coverage > 0.97f) return null

    val blended = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
    val bw = maxX - minX + 1
    val bh = maxY - minY + 1
    val margin = (max(bw, bh) * 0.08f).toInt()
    val side = max(bw, bh) + 2 * margin
    val outSide = min(side, maxSide)
    val scale = outSide.toFloat() / side
    val out = Bitmap.createBitmap(outSide, outSide, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    canvas.drawColor(Color.WHITE)
    val left = (side - bw) / 2f * scale
    val top = (side - bh) / 2f * scale
    canvas.drawBitmap(
      blended,
      Rect(minX, minY, maxX + 1, maxY + 1),
      RectF(left, top, left + bw * scale, top + bh * scale),
      Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG),
    )
    blended.recycle()
    val file = File(cacheDir, "clary-bg-${System.currentTimeMillis()}.jpg")
    FileOutputStream(file).use { out.compress(Bitmap.CompressFormat.JPEG, 92, it) }
    out.recycle()
    return mapOf(
      "uri" to Uri.fromFile(file).toString(),
      "width" to outSide,
      "height" to outSide,
      "coverage" to coverage.toDouble(),
    )
  }
}
