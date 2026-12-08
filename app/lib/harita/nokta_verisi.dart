import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/services.dart' show rootBundle;

/// Uygulamaya gömülü OSM nokta verisi (Türkiye, 30 Kas 2026): trafik ışığı, yaya geçidi, dur levhası, hız kamerası.
/// Kaynak: OpenStreetMap (ODbL), tek seferlik çıkarım (sunucu/osm-noktalar/gom.mjs) — canlı sorgu, kota ve sunucu yok.
/// z12 karo → [[lat, lng, tür]]; motor KD.noktaVeri ile 3×3 karo alır.
class NoktaVerisi {
  NoktaVerisi._();
  static final instance = NoktaVerisi._();
  static const _turler = ['isik', 'yaya', 'dur', 'kamera'];
  // Gerçek dünya nesneleri (2 Ara 2026, sunucu/osm-noktalar/nesne-gom.mjs): assets/veri/tr-nesne.json.gz
  static const _nesneTurleri = ['lamba', 'direk', 'pilon', 'agac', 'durak', 'yolver', 'levha', 'minare', 'cami', 'camiKubbe', 'akaryakit', 'tesis'];
  static const _hatTurleri = ['hat', 'hatKucuk', 'ustgecit', 'yon'];
  Map<String, dynamic>? _k, _nesne;
  Future<void>? _yukleme;
  final _gonderilen = <String>{};

  Future<void> _yukle() => _yukleme ??= () async {
        try {
          final b = await rootBundle.load('assets/veri/tr-nokta.json.gz');
          final metin = utf8.decode(gzip.decode(b.buffer.asUint8List(b.offsetInBytes, b.lengthInBytes)));
          _k = (jsonDecode(metin) as Map<String, dynamic>)['k'] as Map<String, dynamic>;
        } catch (_) {
          _k = const {};
        }
        try {
          final b = await rootBundle.load('assets/veri/tr-nesne.json.gz');
          final metin = utf8.decode(gzip.decode(b.buffer.asUint8List(b.offsetInBytes, b.lengthInBytes)));
          _nesne = (jsonDecode(metin) as Map<String, dynamic>)['k'] as Map<String, dynamic>;
        } catch (_) {
          _nesne = const {};
        }
      }();

  void sifirla() => _gonderilen.clear();

  /// Bir z12 karosunun noktaları: [[lat, lng, 'isik'|'yaya'|'dur'|'kamera'], …] (navigasyon uyarıları için).
  Future<List<List<dynamic>>> karo(String a) async {
    await _yukle();
    final l = (_k?[a] as List?) ?? const [];
    return [for (final e in l) [(e as List)[0], e[1], _turler[(e[2] as num).toInt().clamp(0, 3)]]];
  }

  /// Konum çevresindeki 3×3 z12 karodan henüz gönderilmemiş olanların motor yükleri.
  Future<List<Map<String, dynamic>>> yeniKarolar(double lat, double lng) async {
    await _yukle();
    const n = 1 << 12;
    final cx = ((lng + 180) / 360 * n).floor();
    final r = lat * math.pi / 180;
    final cy = ((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n).floor();
    final out = <Map<String, dynamic>>[];
    for (var dx = -1; dx <= 1; dx++) {
      for (var dy = -1; dy <= 1; dy++) {
        final a = '${cx + dx}/${cy + dy}';
        if (!_gonderilen.add(a)) continue;
        final l = (_k?[a] as List?) ?? const [];
        final ns = _nesne?[a] as Map<String, dynamic>?;
        final nn = (ns?['n'] as List?) ?? const [], nh = (ns?['h'] as List?) ?? const [];
        if (l.isEmpty && nn.isEmpty && nh.isEmpty) continue;
        out.add({
          'x': cx + dx, 'y': cy + dy, 'lat': lat, 'lng': lng,
          'n': [
            for (final e in l) [(e as List)[0], e[1], _turler[(e[2] as num).toInt().clamp(0, 3)]],
            for (final e in nn) [(e as List)[0], e[1], _nesneTurleri[(e[2] as num).toInt().clamp(0, _nesneTurleri.length - 1)], if (e.length > 3) e[3]],
          ],
          'h': [for (final e in nh) [_hatTurleri[((e as List)[0] as num).toInt().clamp(0, _hatTurleri.length - 1)], e[1], if (e.length > 2) e[2], if (e.length > 3) e[3]]],
        });
      }
    }
    // uzaklaşılan karolar yeniden gönderilebilsin (motor 3 karodan uzağı boşaltır)
    _gonderilen.removeWhere((a) { final p = a.split('/'); return (int.parse(p[0]) - cx).abs() > 3 || (int.parse(p[1]) - cy).abs() > 3; });
    return out;
  }
}
