import 'dart:math' as math;

import 'package:latlong2/latlong.dart';

import '../yakit/yukseklik_servisi.dart';
import 'geo.dart';
import 'rota_servisi.dart';

/// Rota eğim profili (Serkan 30 Kas 2026): yükseklik her ~40 m'de örneklenir (Open-Meteo elevation, ücretsiz; DEM
/// gürültüsü 5 örneklik hareketli ortalamayla yumuşatılır), eğim % = Δyükseklik / yatay mesafe × 100.
/// Dik bölümler (|eğim| ≥ 8 %, ≥ 100 m) rota panelinde ve navigasyonda "500 m sonra %10 iniş" uyarısı olur.
class EgimBolumu {
  final double basM, sonM, egim;   // + yokuş, − iniş
  const EgimBolumu(this.basM, this.sonM, this.egim);
  double get uzunlukM => sonM - basM;
}

class EgimProfili {
  final List<double> yolM;      // örnek konumları (kümülatif m)
  final List<double> yukseklik; // yumuşatılmış m
  final List<EgimBolumu> dikler;
  const EgimProfili(this.yolM, this.yukseklik, this.dikler);

  /// Verilen rota konumundaki anlık eğim (%). Profil boşsa 0.
  double egimAt(double m) {
    if (yolM.length < 2) return 0;
    var i = _indeks(m);
    final a = math.max(0, i - 1), b = math.min(yolM.length - 1, i + 1);
    final dx = yolM[b] - yolM[a];
    if (dx < 5) return 0;
    return (yukseklik[b] - yukseklik[a]) / dx * 100;
  }

  /// Önümüzdeki ilk dik bölüm (başlangıcı [m]'den sonra, [bakisM] içinde); yoksa null.
  EgimBolumu? sonrakiDik(double m, {double bakisM = 1500}) {
    for (final d in dikler) {
      if (d.sonM < m) continue;
      if (d.basM - m > bakisM) return null;
      return d;
    }
    return null;
  }

  /// Toplam tırmanış / iniş (m) — rota paneli özeti.
  (double, double) tirmanisInis() {
    double up = 0, down = 0;
    for (var i = 1; i < yukseklik.length; i++) { final d = yukseklik[i] - yukseklik[i - 1]; if (d > 0) { up += d; } else { down -= d; } }
    return (up, down);
  }

  int _indeks(double m) {
    var lo = 0, hi = yolM.length - 1;
    while (lo < hi) { final mid = (lo + hi) >> 1; if (yolM[mid] < m) { lo = mid + 1; } else { hi = mid; } }
    return lo;
  }
}

class EgimServisi {
  EgimServisi._();
  static final instance = EgimServisi._();
  final _onbellek = <int, EgimProfili>{};

  Future<EgimProfili> profil(Rota r, {double adimM = 40, double dikEsik = 8, double dikEnAzM = 100}) async {
    final anahtar = Object.hash(r.sekil.length, r.mesafeKm, r.sekil.first.latitude, r.sekil.last.longitude);
    final c = _onbellek[anahtar];
    if (c != null) return c;
    final toplam = r.kumulatifM.last;
    final n = math.max(2, math.min(600, (toplam / adimM).ceil() + 1));
    final adim = toplam / (n - 1);
    final noktalar = <LatLng>[];
    final yol = <double>[];
    for (var i = 0; i < n; i++) {
      final m = i * adim;
      noktalar.add(Geo.yoldaNokta(r.sekil, r.kumulatifM, m));
      yol.add(m);
    }
    List<double> y;
    try { y = await YukseklikServisi.instance.yukseklikler(noktalar); } catch (_) { y = List<double>.filled(n, 0); }
    // 5 örneklik hareketli ortalama: DEM gürültüsü yolu dalgalandırmasın
    final yum = List<double>.generate(n, (i) {
      final a = math.max(0, i - 2), b = math.min(n - 1, i + 2);
      double t = 0; for (var k = a; k <= b; k++) { t += y[k]; }
      return t / (b - a + 1);
    });
    // dik bölümler: ardışık örneklerde aynı yönlü |eğim| ≥ eşik
    final dikler = <EgimBolumu>[];
    int? bas; double topDh = 0;
    for (var i = 1; i < n; i++) {
      final e = (yum[i] - yum[i - 1]) / adim * 100;
      final dik = e.abs() >= dikEsik && (bas == null || (e.sign == topDh.sign || topDh == 0));
      if (dik) { bas ??= i - 1; topDh += yum[i] - yum[i - 1]; }
      if ((!dik || i == n - 1) && bas != null) {
        final son = dik ? i : i - 1;
        final uz = (son - bas) * adim;
        if (uz >= dikEnAzM) dikler.add(EgimBolumu(bas * adim, son * adim, topDh / uz * 100));
        bas = null; topDh = 0;
      }
    }
    final p = EgimProfili(yol, yum, dikler);
    if (_onbellek.length > 20) _onbellek.remove(_onbellek.keys.first);
    _onbellek[anahtar] = p;
    return p;
  }
}
