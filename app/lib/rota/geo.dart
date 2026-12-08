import 'dart:math' as math;

import 'package:latlong2/latlong.dart';

/// Küçük coğrafi yardımcılar: mesafe, kerteriz, polyline6 çözme, çizgiye eşleme (snap).
class Geo {
  static const double _r = 6371000;
  static double _rad(double d) => d * math.pi / 180;

  /// Haversine metre.
  static double mesafeM(LatLng a, LatLng b) {
    final dLat = _rad(b.latitude - a.latitude), dLng = _rad(b.longitude - a.longitude);
    final h = math.sin(dLat / 2) * math.sin(dLat / 2) + math.cos(_rad(a.latitude)) * math.cos(_rad(b.latitude)) * math.sin(dLng / 2) * math.sin(dLng / 2);
    return 2 * _r * math.asin(math.sqrt(h.clamp(0, 1)));
  }

  /// Kerteriz 0..360 (kuzeyden saat yönünde).
  static double kerteriz(LatLng a, LatLng b) {
    final la1 = _rad(a.latitude), la2 = _rad(b.latitude), dLng = _rad(b.longitude - a.longitude);
    final y = math.sin(dLng) * math.cos(la2);
    final x = math.cos(la1) * math.sin(la2) - math.sin(la1) * math.cos(la2) * math.cos(dLng);
    return (math.atan2(y, x) * 180 / math.pi + 360) % 360;
  }

  /// İki açı farkı (−180..180).
  static double aciFarki(double a, double b) { var d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; }

  /// Google polyline (Valhalla polyline6: 1e6) çözümü.
  static List<LatLng> polylineCoz(String s, {int hassasiyet = 6}) {
    final bolen = math.pow(10, hassasiyet).toDouble();
    final out = <LatLng>[];
    var i = 0, lat = 0, lng = 0;
    while (i < s.length) {
      int b, shift = 0, sonuc = 0;
      do { b = s.codeUnitAt(i++) - 63; sonuc |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += (sonuc & 1) != 0 ? ~(sonuc >> 1) : sonuc >> 1;
      shift = 0; sonuc = 0;
      do { b = s.codeUnitAt(i++) - 63; sonuc |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lng += (sonuc & 1) != 0 ? ~(sonuc >> 1) : sonuc >> 1;
      out.add(LatLng(lat / bolen, lng / bolen));
    }
    return out;
  }

  /// Çizgi boyunca kümülatif mesafeler (m); [0] = 0.
  static List<double> kumulatif(List<LatLng> p) {
    final k = List<double>.filled(p.length, 0);
    for (var i = 1; i < p.length; i++) {
      k[i] = k[i - 1] + mesafeM(p[i - 1], p[i]);
    }
    return k;
  }

  /// Noktanın [a]-[b] parçasına en yakın noktası ve parça üstündeki oran t (0..1). Yerel düzlem yaklaşığı.
  static (LatLng, double) parcayaEnYakin(LatLng p, LatLng a, LatLng b) {
    final kLat = 111320.0, kLng = 111320.0 * math.cos(_rad(a.latitude));
    final ax = 0.0, ay = 0.0;
    final bx = (b.longitude - a.longitude) * kLng, by = (b.latitude - a.latitude) * kLat;
    final px = (p.longitude - a.longitude) * kLng, py = (p.latitude - a.latitude) * kLat;
    final uzun2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
    var t = uzun2 == 0 ? 0.0 : ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / uzun2;
    t = t.clamp(0.0, 1.0);
    return (LatLng(a.latitude + (b.latitude - a.latitude) * t, a.longitude + (b.longitude - a.longitude) * t), t);
  }

  /// Çizgide en yakın yer: parça indeksi, eşlenen nokta, uzaklık (m), çizgi başından mesafe (m).
  /// [basla]/[bitir] ile arama penceresi daraltılır (navigasyonda geriye gidilmez).
  /// [yonDeg] verilirse (araç hareketli) gidiş yönüyle > 70° ters düşen parçaya 60 m ceza eklenir: bölünmüş yolda / U dönüşünde
  /// araç karşı kola eşlenip manevra atlamasın (7 Ara).
  static ({int idx, LatLng nokta, double uzaklikM, double yolM}) cizgiyeEsle(LatLng p, List<LatLng> cizgi, List<double> kum, {int basla = 0, int? bitir, double? yonDeg}) {
    var enIdx = basla.clamp(0, math.max(0, cizgi.length - 2)).toInt();
    var enUzak = double.infinity;
    var enNokta = cizgi.isEmpty ? p : cizgi[enIdx];
    var enYol = 0.0, enPuan = double.infinity;
    final son = math.min(bitir ?? cizgi.length - 1, cizgi.length - 1);
    for (var i = basla; i < son; i++) {
      final (n, t) = parcayaEnYakin(p, cizgi[i], cizgi[i + 1]);
      final d = mesafeM(p, n);
      var puan = d;
      if (yonDeg != null && cizgi[i] != cizgi[i + 1] && aciFarki(kerteriz(cizgi[i], cizgi[i + 1]), yonDeg).abs() > 70) puan += 60;
      if (puan < enPuan) {
        enPuan = puan; enUzak = d; enIdx = i; enNokta = n;
        enYol = kum[i] + (kum[i + 1] - kum[i]) * t;
      }
    }
    return (idx: enIdx, nokta: enNokta, uzaklikM: enUzak, yolM: enYol);
  }

  /// Çizgi başından [yolM] metredeki nokta (ara değer).
  static LatLng yoldaNokta(List<LatLng> cizgi, List<double> kum, double yolM) {
    if (cizgi.isEmpty) return const LatLng(0, 0);
    if (yolM <= 0) return cizgi.first;
    if (yolM >= kum.last) return cizgi.last;
    var lo = 0, hi = kum.length - 1;
    while (hi - lo > 1) { final mid = (lo + hi) ~/ 2; if (kum[mid] <= yolM) { lo = mid; } else { hi = mid; } }
    final t = (kum[hi] - kum[lo]) == 0 ? 0.0 : (yolM - kum[lo]) / (kum[hi] - kum[lo]);
    return LatLng(cizgi[lo].latitude + (cizgi[hi].latitude - cizgi[lo].latitude) * t, cizgi[lo].longitude + (cizgi[hi].longitude - cizgi[lo].longitude) * t);
  }

  /// Çizgiyi en çok [adet] noktaya seyreltir (uç noktalar korunur).
  static List<LatLng> seyrelt(List<LatLng> p, int adet) {
    if (p.length <= adet) return p;
    final adim = (p.length - 1) / (adet - 1);
    return [for (var i = 0; i < adet; i++) p[(i * adim).round().clamp(0, p.length - 1)]];
  }
}
