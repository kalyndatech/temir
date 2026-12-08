// Hazır insan sesi kliplerinin cümle listesi (7 Ara 2026). Uygulamanın kurduğu cümlelerin aynısı üretilir:
//   KLIP_CIKTI=../araclar/ses_cumleler.json flutter test test/ses_klip_listesi_test.dart
//   ../araclar/ses_klip_uret.py   (edge-tts, Microsoft nöral sesleri; tr: Emel — DA42 kütüphanesindeki ses)
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/ortak/metinler.dart';
import 'package:kalynda_drive/ses/ses_klip.dart';
import 'package:kalynda_drive/ses/sesli_yonlendirme.dart';

/// [dil] için klibi üretilecek tüm cümleler (ekranda/kuyrukta görünen hâliyle).
List<String> klipCumleleri(String dil) {
  final ses = SesliYonlendirme.instance;
  final s = metin(dil);
  final out = <String>{};
  for (final a in sadeManevraAnahtarlari) {
    final y = s[a]!;
    for (final m in const [1000, 500, 200]) { out.add(ses.mesafeli(dil, m, y)); }
    if (!a.startsWith('ses_m_varis')) out.add(ses.simdi(dil, y));
  }
  for (final a in const ['ses_varis', 'ses_rota_yeniden', 'ses_rotaya_don', 'ses_nav_basladi', 'ses_nav_bitti', 'ses_gps_yok', 'ses_hiz_asimi', 'ses_isik',
      'ses_okul', 'ses_yaya', 'ses_dur', 'ses_mola', 'ses_yakit_az', 'ses_sinir_bitti', 'ses_serit_sag', 'ses_serit_sol']) { out.add(s[a]!); }
  out.add(s['ses_kamera']!.replaceAll('{sinir}', ''));
  for (var n = 20; n <= 140; n += 10) {
    for (final a in const ['ses_sinir_yeni', 'ses_sinir_dustu', 'ses_sinir_yukseldi']) { out.add(s[a]!.replaceAll('{n}', '$n')); }
    out.add(s['ses_kamera']!.replaceAll('{sinir}', ', ${s['ses_sinir']} $n'));
  }
  return out.toList();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('sade cümleler: sokak adı yok, her dilde tam', () {
    for (final dil in SesKlip.diller) {
      final l = klipCumleleri(dil);
      expect(l.length, greaterThan(100));
      for (final c in l) { expect(c.contains('{'), isFalse, reason: '$dil: $c'); }
    }
    expect(SesliYonlendirme.instance.mesafeli('tr', 200, SesliYonlendirme.instance.sadeManevra('tr', 10)!), '200 metre sonra sağa dönün.');
    expect(SesliYonlendirme.instance.simdi('tr', SesliYonlendirme.instance.sadeManevra('tr', 26, cikis: 2)!), 'Şimdi döner kavşakta ikinci çıkıştan çıkın.');
    expect(SesliYonlendirme.instance.sadeManevra('tr', 8), isNull);   // ad değişimi söylenmez
  });
  test('liste dosyası', () {
    final yol = Platform.environment['KLIP_CIKTI'];
    if (yol == null) return;
    final j = {
      for (final dil in SesKlip.diller)
        dil: [for (final c in klipCumleleri(dil)) {'anahtar': klipAnahtari(c), 'metin': c, 'okunus': seslendirmeMetni(dil, c)}],
    };
    File(yol).writeAsStringSync(const JsonEncoder.withIndent(' ').convert(j));
  });
}
