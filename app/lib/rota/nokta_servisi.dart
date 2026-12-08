import 'dart:math' as math;

import 'package:latlong2/latlong.dart';

import '../harita/nokta_verisi.dart';
import 'geo.dart';
import 'rota_servisi.dart';

/// Rota üzerindeki uyarı noktaları: uygulamaya gömülü OSM verisinden (NoktaVerisi; trafik ışığı, yaya geçidi, dur, hız kamerası).
class RotaNoktasi {
  final LatLng konum;
  final String tur;      // isik | yaya | durak | dur | tren | kamera | okul
  final String ek;       // kamera: hız sınırı; durak/okul: ad
  final double yolM;     // rota üzerindeki konumu (kümülatif m)
  const RotaNoktasi(this.konum, this.tur, this.ek, this.yolM);
}

class NoktaServisi {
  NoktaServisi._();
  static final instance = NoktaServisi._();
  static const _z = 12;
  final _onbellek = <String, List<List<dynamic>>?>{};   // karo → n listesi (null = yok/404)

  /// Rota koridorundaki (±[koridorM]) uyarı noktaları, rota sırasıyla.
  Future<List<RotaNoktasi>> rotaUzerindekiler(Rota r, {double koridorM = 35, Set<String> turler = const {'kamera', 'okul', 'yaya', 'isik', 'tren', 'dur'}}) async {
    final karolar = <String>{};
    for (var i = 0; i < r.sekil.length; i += 3) { final (x, y) = _xy(r.sekil[i]); karolar.add('$x/$y'); }
    if (karolar.length > 40) return const [];   // çok uzun rota: yalnız ilk 40 karo (≈ 600 km) — gerisi yeniden rotalamada
    final out = <RotaNoktasi>[];
    for (final k in karolar) {
      final n = await _karo(k);
      if (n == null) continue;
      for (final e in n) {
        if (e.length < 3) continue;
        final tur = e[2] as String;
        if (!turler.contains(tur)) continue;
        final p = LatLng((e[0] as num).toDouble(), (e[1] as num).toDouble());
        final es = Geo.cizgiyeEsle(p, r.sekil, r.kumulatifM);
        if (es.uzaklikM <= koridorM) out.add(RotaNoktasi(p, tur, e.length > 3 ? '${e[3]}' : '', es.yolM));
      }
    }
    out.sort((a, b) => a.yolM.compareTo(b.yolM));
    return out;
  }

  /// Uygulamaya gömülü OSM verisi (NoktaVerisi) — ağ isteği yok.
  Future<List<List<dynamic>>?> _karo(String k) async {
    if (_onbellek.containsKey(k)) return _onbellek[k];
    final n = await NoktaVerisi.instance.karo(k);
    if (_onbellek.length > 200) _onbellek.clear();
    _onbellek[k] = n;
    return n;
  }

  (int, int) _xy(LatLng p) {
    final n = 1 << _z;
    final x = ((p.longitude + 180) / 360 * n).floor().clamp(0, n - 1);
    final lr = p.latitude * math.pi / 180;
    final y = ((1 - math.log(math.tan(lr) + 1 / math.cos(lr)) / math.pi) / 2 * n).floor().clamp(0, n - 1);
    return (x, y);
  }
}
