import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

/// Yükseklik: AWS Terrain Tiles (Terrarium PNG, ücretsiz, kotasız) — haritanın arazi için zaten çektiği karolar.
/// Piksel → metre: (R·256 + G + B/256) − 32768. z12 karo (~38 m/px, 36° enlemde), çift doğrusal örnekleme.
/// Serkan 30 Kas 2026 "sınırsız hepsi": Open-Meteo yükseklik API'si (günlük istek sınırı) kaldırıldı.
class YukseklikServisi {
  YukseklikServisi._();
  static final instance = YukseklikServisi._();
  static const _z = 12;
  static const _url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
  final _http = http.Client();
  final _karolar = <String, Future<_Karo?>>{};   // ekleme sıralı (LinkedHashMap) → LRU 64
  final _onbellek = <String, double>{};

  Future<List<double>> yukseklikler(List<LatLng> noktalar) async {
    final sonuc = List<double>.filled(noktalar.length, 0);
    // karo bazında grupla (tek karo tek istek)
    final gruplar = <String, List<int>>{};
    for (var i = 0; i < noktalar.length; i++) {
      final k = _anahtar(noktalar[i]);
      final v = _onbellek[k];
      if (v != null) { sonuc[i] = v; continue; }
      final (x, y) = _karoXY(noktalar[i]);
      gruplar.putIfAbsent('$x/$y', () => []).add(i);
    }
    await Future.wait(gruplar.entries.map((e) async {
      final p = e.key.split('/');
      final karo = await _karo(int.parse(p[0]), int.parse(p[1]));
      for (final i in e.value) {
        final v = karo?.ornekle(noktalar[i]) ?? 0;
        sonuc[i] = v;
        _onbellek[_anahtar(noktalar[i])] = v;
      }
    }));
    if (_onbellek.length > 20000) _onbellek.clear();
    return sonuc;
  }

  Future<double> yukseklik(LatLng p) async => (await yukseklikler([p])).first;

  Future<_Karo?> _karo(int x, int y) {
    final k = '$x/$y';
    final var0 = _karolar.remove(k);
    if (var0 != null) { _karolar[k] = var0; return var0; }
    final f = _indir(x, y);
    _karolar[k] = f;
    if (_karolar.length > 64) _karolar.remove(_karolar.keys.first);
    return f;
  }

  Future<_Karo?> _indir(int x, int y) async {
    try {
      final r = await _http.get(Uri.parse('$_url/$_z/$x/$y.png')).timeout(const Duration(seconds: 15));
      if (r.statusCode != 200) return null;
      final codec = await ui.instantiateImageCodec(r.bodyBytes);
      final frame = await codec.getNextFrame();
      final img = frame.image;
      final bd = await img.toByteData(format: ui.ImageByteFormat.rawRgba);
      final w = img.width, h = img.height;
      img.dispose();
      if (bd == null) return null;
      return _Karo(x, y, w, h, bd.buffer.asUint8List());
    } catch (_) {
      return null;
    }
  }

  static (int, int) _karoXY(LatLng p) {
    final n = 1 << _z;
    final x = ((p.longitude + 180) / 360 * n).floor().clamp(0, n - 1);
    final latR = p.latitude * math.pi / 180;
    final y = ((1 - math.log(math.tan(latR) + 1 / math.cos(latR)) / math.pi) / 2 * n).floor().clamp(0, n - 1);
    return (x, y);
  }

  String _anahtar(LatLng p) => '${p.latitude.toStringAsFixed(4)},${p.longitude.toStringAsFixed(4)}';
}

class _Karo {
  final int x, y, w, h;
  final Uint8List rgba;
  const _Karo(this.x, this.y, this.w, this.h, this.rgba);

  double _px(int i, int j) {
    final o = (j.clamp(0, h - 1) * w + i.clamp(0, w - 1)) * 4;
    return rgba[o] * 256.0 + rgba[o + 1] + rgba[o + 2] / 256.0 - 32768.0;
  }

  /// Çift doğrusal örnekleme (karo içi kesirli piksel konumu).
  double ornekle(LatLng p) {
    final n = 1 << YukseklikServisi._z;
    final fx = (p.longitude + 180) / 360 * n - x;
    final latR = p.latitude * math.pi / 180;
    final fy = (1 - math.log(math.tan(latR) + 1 / math.cos(latR)) / math.pi) / 2 * n - y;
    final px = (fx * w - 0.5).clamp(0.0, w - 1.0), py = (fy * h - 0.5).clamp(0.0, h - 1.0);
    final i = px.floor(), j = py.floor(), tx = px - i, ty = py - j;
    final a = _px(i, j), b = _px(i + 1, j), c = _px(i, j + 1), d = _px(i + 1, j + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
}
