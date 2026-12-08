package com.kalynda.kalynda_drive

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Fiş OCR köprüsü: ML Kit metin tanıma, paketli model, cihaz üstü (kalynda_drive/ocr → tani{yol})
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "kalynda_drive/ocr").setMethodCallHandler { call, result ->
            if (call.method != "tani") { result.notImplemented(); return@setMethodCallHandler }
            val yol = call.argument<String>("yol")
            if (yol == null || !File(yol).exists()) { result.error("ocr", "goruntu_okunamadi", null); return@setMethodCallHandler }
            try {
                val img = InputImage.fromFilePath(this, Uri.fromFile(File(yol)))
                TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).process(img)
                    .addOnSuccessListener { metin ->
                        // Blokları üstten alta sırala, satırları düz liste yap
                        val satirlar = metin.textBlocks.sortedBy { it.boundingBox?.top ?: 0 }
                            .flatMap { b -> b.lines.sortedBy { it.boundingBox?.top ?: 0 }.map { it.text } }
                        result.success(satirlar)
                    }
                    .addOnFailureListener { e -> result.error("ocr", e.message, null) }
            } catch (e: Exception) {
                result.error("ocr", e.message, null)
            }
        }
    }
}
