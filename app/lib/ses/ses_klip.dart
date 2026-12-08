import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:just_audio/just_audio.dart';

import 'noral_ses.dart';

/// Hazır insan sesi klipleri (7 Ara 2026, Serkan: "DA42'deki gerçek insan sesi yol tarifinde de olsun").
/// DA42 kütüphanesindeki gibi Microsoft nöral sesleriyle (tr: Emel) önceden üretilmiş MP3'ler uygulamaya gömülüdür:
/// `assets/ses/klip/<dil>/dizin.json` → {klipAnahtari(metin): dosya}. Sade yönlendirme cümlelerinin tamamı (manevra × mesafe,
/// rota, varış, uyarılar, hız sınırları) klipten çalar; klibi olmayan cümle sistem sesine düşer.
/// Klipler: araclar/ses_klip_uret.py (cümle listesi test/ses_klip_listesi_test.dart'tan).
class SesKlip {
  SesKlip._();
  static final instance = SesKlip._();
  static const diller = ['tr', 'en', 'de', 'ru', 'nl'];

  final Map<String, Map<String, String>> _dizin = {};
  final Map<String, Future<void>> _yukleniyor = {};
  AudioPlayer? _calar;
  int _no = 0;

  Future<void> yukle(String dil) => _yukleniyor[dil] ??= () async {
        try {
          final j = jsonDecode(await rootBundle.loadString('assets/ses/klip/$dil/dizin.json')) as Map<String, dynamic>;
          _dizin[dil] = j.map((k, v) => MapEntry(k, '$v'));
        } catch (_) {
          _dizin[dil] = const {};
        }
      }();

  bool var_(String dil, String metin) => _dizin[dil]?.containsKey(klipAnahtari(metin)) ?? false;

  /// Klibi varsa çalar ve bitince true döner; yoksa (ya da çalınamazsa) false → çağıran sistem sesine geçer.
  Future<bool> cal(String dil, String metin) async {
    await yukle(dil);
    final dosya = _dizin[dil]?[klipAnahtari(metin)];
    if (dosya == null) return false;
    final no = ++_no;
    try {
      final c = _calar ??= AudioPlayer(handleInterruptions: false, handleAudioSessionActivation: false);
      await NoralSes.instance.oturumAc();   // müzik kısılır (iOS duckOthers / Android geçici odak)
      await c.setAsset('assets/ses/klip/$dil/$dosya');
      if (no != _no) return true;
      await c.play().timeout(const Duration(seconds: 20), onTimeout: () {});
      if (no == _no) await c.pause();
      return true;
    } catch (e) {
      debugPrint('SesKlip: çalınamadı: $e');
      return false;
    }
  }

  Future<void> sustur() async {
    _no++;
    try { await _calar?.stop(); } catch (_) {}
  }
}

/// Klip anahtarı: küçük harf, tek boşluk, sondaki noktalama yok ("Şimdi sağa dönün." → "şimdi sağa dönün").
String klipAnahtari(String metin) =>
    metin.trim().replaceAll(RegExp(r'\s+'), ' ').replaceAll(RegExp(r'[.!?…]+$'), '').replaceAll('İ', 'i').replaceAll('I', 'ı').toLowerCase();
