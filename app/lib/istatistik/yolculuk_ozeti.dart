import 'dart:math' as math;

import 'package:latlong2/latlong.dart';

/// Bir navigasyonun iz noktalarından çıkarılan istatistik (Serkan 30 Kas 2026: "her navigasyonun tüm istatistikleri").
/// İz satırı alanları: zaman (ms), lat, lng, hiz (km/h), irtifa (GPS m), yukseklik (arazi modeli m), sicaklik (°C),
/// ivme (m/s²), asim (1 = hız sınırı aşıldı), yakit_kalan, tuketim_anlik.
class YolculukOzeti {
  final double mesafeKm;
  final int sureSn, hareketSn;
  final int durmaSayisi, durmaSn;
  final double ortHizKmh, hareketOrtHizKmh, azamiHizKmh;
  final double? azamiIrtifaM, minIrtifaM, baslangicIrtifaM, bitisIrtifaM;
  final double tirmanisM, inisM, azamiEgimYuzde;
  final double? sicaklikMin, sicaklikMax, sicaklikBas, sicaklikSon;
  final int sertHizlanma, sertFren, hizAsimSn;
  final double yakitBas, yakitSon, tuketim;
  final List<int> durmaIdx;   // durmaların iz indeksleri (harita işareti; kaydedilmez)

  const YolculukOzeti({
    this.mesafeKm = 0, this.sureSn = 0, this.hareketSn = 0, this.durmaSayisi = 0, this.durmaSn = 0,
    this.ortHizKmh = 0, this.hareketOrtHizKmh = 0, this.azamiHizKmh = 0,
    this.azamiIrtifaM, this.minIrtifaM, this.baslangicIrtifaM, this.bitisIrtifaM,
    this.tirmanisM = 0, this.inisM = 0, this.azamiEgimYuzde = 0,
    this.sicaklikMin, this.sicaklikMax, this.sicaklikBas, this.sicaklikSon,
    this.sertHizlanma = 0, this.sertFren = 0, this.hizAsimSn = 0,
    this.yakitBas = 0, this.yakitSon = 0, this.tuketim = 0, this.durmaIdx = const [],
  });

  static const _durmaHiz = 3.0, _harekethiz = 8.0, _durmaAsgariSn = 5;
  static const _sertHizlanma = 2.8, _sertFren = -3.5;   // m/s²

  static double _d(Map<String, dynamic> r, String k) => (r[k] as num?)?.toDouble() ?? double.nan;

  /// Arazi yüksekliği (varsa) yoksa GPS irtifası (0 = bilinmiyor).
  static double _yuk(Map<String, dynamic> r) {
    final y = (r['yukseklik'] as num?)?.toDouble();
    if (y != null) return y;
    final g = (r['irtifa'] as num?)?.toDouble();
    return g == null || g == 0 ? double.nan : g;
  }

  factory YolculukOzeti.hesapla(List<Map<String, dynamic>> iz, {double? yakitBaslangic}) {
    if (iz.length < 2) return const YolculukOzeti();
    const mesafe = Distance();
    double km = 0, azami = 0;
    int hareket = 0, durma = 0, durmaToplam = 0, asimSn = 0, hizlanma = 0, fren = 0;
    final durmaIdx = <int>[];
    bool yolaCikti = false, durdu = false;
    int durmaBas = 0, durmaBasIdx = 0, sonOlayMs = -100000;
    final t0 = iz.first['zaman'] as int, tSon = iz.last['zaman'] as int;
    for (var i = 1; i < iz.length; i++) {
      final a = iz[i - 1], b = iz[i];
      final ta = a['zaman'] as int, tb = b['zaman'] as int;
      final dt = (tb - ta) / 1000;
      if (dt <= 0) continue;
      final hb = _d(b, 'hiz').isNaN ? 0.0 : _d(b, 'hiz');
      final ha = _d(a, 'hiz').isNaN ? 0.0 : _d(a, 'hiz');
      azami = math.max(azami, hb);
      // mesafe: GPS sıçramalarını ele (hızın 1,6 katı + 30 m'den uzun adım sayılmaz)
      if (a['lat'] != null && b['lat'] != null) {
        final m = mesafe.as(LengthUnit.Meter, LatLng(_d(a, 'lat'), _d(a, 'lng')), LatLng(_d(b, 'lat'), _d(b, 'lng')));
        if (m <= math.max(ha, hb) / 3.6 * dt * 1.6 + 30) km += m / 1000;
      }
      if (hb >= _durmaHiz) hareket += dt.round();
      if ((b['asim'] as num?) == 1) asimSn += dt.round();
      // durma: yola çıktıktan sonra ≥5 sn 3 km/h altı, ardından yeniden hareket
      if (hb >= _harekethiz) {
        if (durdu && (ta - durmaBas) / 1000 >= _durmaAsgariSn) { durma++; durmaToplam += ((tb - durmaBas) / 1000).round(); durmaIdx.add(durmaBasIdx); }
        durdu = false; yolaCikti = true;
      } else if (hb < _durmaHiz && yolaCikti && !durdu) { durdu = true; durmaBas = tb; durmaBasIdx = i; }
      // sert hızlanma / fren (kayıtlı ivme ya da hız farkından), olaylar arası en az 5 sn
      final iv = _d(b, 'ivme').isNaN ? (hb - ha) / 3.6 / dt : _d(b, 'ivme');
      if (tb - sonOlayMs >= 5000) {
        if (iv >= _sertHizlanma) { hizlanma++; sonOlayMs = tb; } else if (iv <= _sertFren) { fren++; sonOlayMs = tb; }
      }
    }
    // yükseklik: 5 noktalık kayan ortalama, 3 m eşikli tırmanış/iniş, 100 m pencerede azami eğim
    final ham = [for (final r in iz) _yuk(r)];
    final yum = <double>[];
    for (var i = 0; i < ham.length; i++) {
      var t = 0.0, n = 0;
      for (var j = math.max(0, i - 2); j <= math.min(ham.length - 1, i + 2); j++) { if (!ham[j].isNaN) { t += ham[j]; n++; } }
      yum.add(n == 0 ? double.nan : t / n);
    }
    final gecerli = yum.where((v) => !v.isNaN).toList();
    double tirmanis = 0, inis = 0, azamiEgim = 0;
    double? dayanak;
    for (final v in yum) {
      if (v.isNaN) continue;
      dayanak ??= v;
      if (v - dayanak >= 3) { tirmanis += v - dayanak; dayanak = v; } else if (dayanak - v >= 3) { inis += dayanak - v; dayanak = v; }
    }
    // eğim: kümülatif mesafe üzerinde 100 m pencere
    final kum = <double>[0];
    for (var i = 1; i < iz.length; i++) {
      final a = iz[i - 1], b = iz[i];
      kum.add(kum.last + (a['lat'] == null || b['lat'] == null ? 0 : mesafe.as(LengthUnit.Meter, LatLng(_d(a, 'lat'), _d(a, 'lng')), LatLng(_d(b, 'lat'), _d(b, 'lng')))));
    }
    var j = 0;
    for (var i = 0; i < iz.length; i++) {
      while (j < iz.length && kum[j] - kum[i] < 100) { j++; }
      if (j >= iz.length) break;
      if (!yum[i].isNaN && !yum[j].isNaN) azamiEgim = math.max(azamiEgim, ((yum[j] - yum[i]) / (kum[j] - kum[i]) * 100).abs());
    }
    final sic = [for (final r in iz) if (r['sicaklik'] != null) (r['sicaklik'] as num).toDouble()];
    final yakitlar = [for (final r in iz) if (r['yakit_kalan'] != null) (r['yakit_kalan'] as num).toDouble()];
    final yBas = yakitBaslangic ?? (yakitlar.isEmpty ? 0.0 : yakitlar.first);
    final ySon = yakitlar.isEmpty ? yBas : yakitlar.last;
    final sure = ((tSon - t0) / 1000).round();
    return YolculukOzeti(
      mesafeKm: km, sureSn: sure, hareketSn: hareket, durmaSayisi: durma, durmaSn: durmaToplam,
      ortHizKmh: sure > 0 ? km / (sure / 3600) : 0, hareketOrtHizKmh: hareket > 0 ? km / (hareket / 3600) : 0, azamiHizKmh: azami,
      azamiIrtifaM: gecerli.isEmpty ? null : gecerli.reduce(math.max), minIrtifaM: gecerli.isEmpty ? null : gecerli.reduce(math.min),
      baslangicIrtifaM: gecerli.isEmpty ? null : gecerli.first, bitisIrtifaM: gecerli.isEmpty ? null : gecerli.last,
      tirmanisM: tirmanis, inisM: inis, azamiEgimYuzde: math.min(azamiEgim, 40),
      sicaklikMin: sic.isEmpty ? null : sic.reduce(math.min), sicaklikMax: sic.isEmpty ? null : sic.reduce(math.max),
      sicaklikBas: sic.isEmpty ? null : sic.first, sicaklikSon: sic.isEmpty ? null : sic.last,
      sertHizlanma: hizlanma, sertFren: fren, hizAsimSn: asimSn,
      yakitBas: yBas, yakitSon: ySon, tuketim: math.max(0, yBas - ySon), durmaIdx: durmaIdx,
    );
  }

  Map<String, dynamic> toMap() => {
        'mesafe_km': mesafeKm, 'sure_sn': sureSn, 'hareket_sn': hareketSn, 'durma_sayisi': durmaSayisi, 'durma_sn': durmaSn,
        'ort_hiz': ortHizKmh, 'hareket_ort_hiz': hareketOrtHizKmh, 'azami_hiz': azamiHizKmh,
        'azami_irtifa': azamiIrtifaM, 'min_irtifa': minIrtifaM, 'bas_irtifa': baslangicIrtifaM, 'son_irtifa': bitisIrtifaM,
        'tirmanis': tirmanisM, 'inis': inisM, 'azami_egim': azamiEgimYuzde,
        'sicaklik_min': sicaklikMin, 'sicaklik_max': sicaklikMax, 'sicaklik_bas': sicaklikBas, 'sicaklik_son': sicaklikSon,
        'sert_hizlanma': sertHizlanma, 'sert_fren': sertFren, 'hiz_asim_sn': hizAsimSn,
        'yakit_bas': yakitBas, 'yakit_son': yakitSon, 'tuketim': tuketim,
      };

  factory YolculukOzeti.fromMap(Map<String, dynamic> m) {
    double d(String k) => (m[k] as num?)?.toDouble() ?? 0;
    double? n(String k) => (m[k] as num?)?.toDouble();
    int i(String k) => (m[k] as num?)?.round() ?? 0;
    return YolculukOzeti(
      mesafeKm: d('mesafe_km'), sureSn: i('sure_sn'), hareketSn: i('hareket_sn'), durmaSayisi: i('durma_sayisi'), durmaSn: i('durma_sn'),
      ortHizKmh: d('ort_hiz'), hareketOrtHizKmh: d('hareket_ort_hiz'), azamiHizKmh: d('azami_hiz'),
      azamiIrtifaM: n('azami_irtifa'), minIrtifaM: n('min_irtifa'), baslangicIrtifaM: n('bas_irtifa'), bitisIrtifaM: n('son_irtifa'),
      tirmanisM: d('tirmanis'), inisM: d('inis'), azamiEgimYuzde: d('azami_egim'),
      sicaklikMin: n('sicaklik_min'), sicaklikMax: n('sicaklik_max'), sicaklikBas: n('sicaklik_bas'), sicaklikSon: n('sicaklik_son'),
      sertHizlanma: i('sert_hizlanma'), sertFren: i('sert_fren'), hizAsimSn: i('hiz_asim_sn'),
      yakitBas: d('yakit_bas'), yakitSon: d('yakit_son'), tuketim: d('tuketim'),
    );
  }
}
