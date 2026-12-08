import 'package:flutter/services.dart';

/// Cihaz üstü OCR köprüsü (ücretsiz, çevrimdışı):
/// iOS → Apple Vision (VNRecognizeTextRequest; simülatörde de çalışır),
/// Android → ML Kit metin tanıma (Gradle: com.google.mlkit:text-recognition, paketli model).
/// Satırlar üstten alta sıralı döner; fiş ayrıştırıcı satır düzenine güvenir.
class OcrKoprusu {
  static const _kanal = MethodChannel('kalynda_drive/ocr');

  /// Fotoğraf dosyasındaki metni satır satır döndürür (boşsa []).
  static Future<List<String>> tani(String dosyaYolu) async {
    final r = await _kanal.invokeMethod<List<Object?>>('tani', {'yol': dosyaYolu});
    return (r ?? const []).whereType<String>().toList();
  }
}
