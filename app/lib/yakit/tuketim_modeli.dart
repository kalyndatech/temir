import 'dart:math' as math;

import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';

/// Rota parçası: tüketim modeline girdi. Manevra başına bir segment yeter.
class RotaSegmenti {
  final double mesafeKm;
  final double hizKmh;           // ortalama hız yaklaşığı (Valhalla length/time)
  final double yukseklikFarkiM;  // bitiş − başlangıç (m); bilinmiyorsa 0
  final double yonDeg;           // seyir yönü (karşı rüzgâr bileşeni için)
  const RotaSegmenti({required this.mesafeKm, required this.hizKmh, this.yukseklikFarkiM = 0, this.yonDeg = 0});
}

/// Model çıktısı. Birim: aracın birimi (L ya da kWh).
class TuketimSonucu {
  final double toplamBirim;          // rota boyunca L / kWh
  final double birim100;             // L/100km ya da kWh/100km
  final double maliyet;              // ₺
  final double birimFiyat;           // kullanılan ₺/birim
  final double menzilKm;             // şu anki yakıtla menzil (bu rotanın tüketimiyle)
  final double hedefteKalanBirim;    // varışta depoda/bataryada kalan (negatif = yetmez)
  final double hedefteKalanYuzde;    // varışta kalan %
  final double kalibrasyon;          // tuketimEtkin / standart koşul modeli
  final double mesafeKm;
  const TuketimSonucu({required this.toplamBirim, required this.birim100, required this.maliyet, required this.birimFiyat, required this.menzilKm,
      required this.hedefteKalanBirim, required this.hedefteKalanYuzde, required this.kalibrasyon, required this.mesafeKm});

  /// yeterli | sinirda | yetmez — yakıt göstergesi rengi için (yeşil / sarı zemin / kırmızı)
  String get durum => hedefteKalanYuzde < 0 ? 'yetmez' : hedefteKalanYuzde < 12 ? 'sinirda' : 'yeterli';
}

/// Fizik tabanlı tüketim tahmini (yuvarlanma + hava direnci + yükseklik + yardımcı yükler), aracın
/// bilinen ortalamasına (tuketimEtkin) kalibre edilir: sonuç = model / model(standart koşul) × tuketimEtkin.
/// Standart koşul: düz yol, 70 km/h, 20 °C, 1 kişi, rüzgârsız, kuru.
class TuketimModeli {
  static const double g = 9.81;
  static const double havaYogunlugu = 1.2;    // kg/m³
  static const double crr = 0.010;             // yuvarlanma direnci katsayısı
  static const double standartHizKmh = 70;
  static const double klimaWattPerDerece = 40; // |T−20| · 40 W
  static const double rolantiLitreSaat = 0.6;  // fosil rölanti

  /// CO₂ emisyon katsayısı kg / birim (TR şebekesi elektrik 0,44 kg/kWh).
  static double co2KgPerBirim(YakitTuru t) => switch (t) {
        YakitTuru.benzin => 2.31,
        YakitTuru.dizel => 2.68,
        YakitTuru.lpg => 1.51,
        YakitTuru.elektrik => 0.44,
        YakitTuru.hibrit => 2.31,
      };

  static double motorVerimi(YakitTuru t) => switch (t) {
        YakitTuru.dizel => 0.33,
        YakitTuru.elektrik => 0.88,
        YakitTuru.hibrit => 0.36,
        _ => 0.28,
      };

  static double kutleKg(Arac a, YolculukKosullari k) => a.bosAgirlikKg + 75.0 * k.kisi + k.yukKg;

  /// Rota tüketimi.
  /// [hava] verilirse segment konumuna (mesafeKm) en yakın hava noktası kullanılır; yoksa [kosul] sabit değerleri.
  /// [birimFiyat] ₺/L ya da ₺/kWh (FiyatServisi'nden).
  static TuketimSonucu hesapla({required Arac arac, required YolculukKosullari kosul, required List<RotaSegmenti> segmentler,
      List<HavaNoktasi> hava = const [], required double birimFiyat}) {
    final mesafe = segmentler.fold<double>(0, (t, s) => t + s.mesafeKm);
    // 1 Ara 2026 (Muğla 4,8 km rota 23,9 L/100 gösteriyordu, araç 5,8): kalibrasyon yalnız düz yol kayıplarına uygulanır;
    // tırmanış potansiyel enerjisi yük altındaki motor verimiyle ayrı sayılır (eskiden ×kalibrasyon ile iki katına çıkıyordu).
    final model = _enerji(arac, kosul, segmentler, hava);
    final std = _enerji(arac, YolculukKosullari(kisi: 1, klima: kosul.klima), const [RotaSegmenti(mesafeKm: 100, hizKmh: standartHizKmh)], const []).duz;
    final kalibrasyon = std > 0 ? arac.tuketimEtkin / std : 1.0;
    final toplam = model.duz * kalibrasyon + model.tirmanis;
    final birim100 = mesafe > 0 ? toplam / mesafe * 100 : arac.tuketimEtkin;
    final kalan = arac.kalanEnerjiBirim - toplam;
    final kap = arac.kapasiteBirim;
    return TuketimSonucu(
      toplamBirim: toplam, birim100: birim100, maliyet: toplam * birimFiyat, birimFiyat: birimFiyat,
      menzilKm: menzilKm(arac, birim100), hedefteKalanBirim: kalan, hedefteKalanYuzde: kap > 0 ? kalan / kap * 100 : 0,
      kalibrasyon: kalibrasyon, mesafeKm: mesafe,
    );
  }

  /// Menzil: kalan enerji / tüketim × 100.
  static double menzilKm(Arac arac, double tuketim100) {
    final t = tuketim100 > 0.1 ? tuketim100 : arac.tuketimEtkin;
    return arac.kalanEnerjiBirim / t * 100;
  }

  /// Anlık tüketim (GPS'ten): hız, ivme, eğim (yükselme oranı, 0.05 = %5).
  /// Dönüş: (birim100: L ya da kWh/100km, birimSaat: L/h ya da kW). Duran araçta birim100 = 0, birimSaat rölanti.
  static ({double birim100, double birimSaat}) anlik({required Arac arac, required double hizKmh, double ivmeMs2 = 0, double egim = 0,
      double sicaklikC = 20, int kisi = 1, double yukKg = 0, bool klima = true}) {
    final m = arac.bosAgirlikKg + 75.0 * kisi + yukKg;
    final v = math.max(0.0, hizKmh) / 3.6;
    final yuvarlanma = crr * m * g;
    final havaDir = 0.5 * havaYogunlugu * arac.cekimKatsayisi * v * v;
    final ivme = m * ivmeMs2;
    final egimK = m * g * egim.clamp(-0.3, 0.3);
    final tekerlekW = (yuvarlanma + havaDir + ivme + egimK) * v;
    final yardimciW = klima ? (sicaklikC - 20).abs() * klimaWattPerDerece : 0.0;
    final eta = motorVerimi(arac.yakit);
    double girdiW;
    if (arac.yakit == YakitTuru.elektrik) {
      girdiW = tekerlekW >= 0 ? tekerlekW / eta : tekerlekW * arac.regenOrani;
      girdiW += yardimciW / 0.95 + 250; // 12 V sistemler, ekran, pompa
      if (sicaklikC < 5) girdiW += 1500 * ((5 - sicaklikC) / 20).clamp(0.25, 1.0); // ısıtıcı
      final kw = girdiW / 1000;
      return (birim100: hizKmh > 3 ? kw / hizKmh * 100 : 0, birimSaat: kw);
    }
    girdiW = (math.max(0.0, tekerlekW) + yardimciW) / eta;
    final rolantiW = rolantiLitreSaat * arac.yakit.kwhPerBirim * 1000;
    girdiW = math.max(girdiW, rolantiW);
    final litreSaat = girdiW / 1000 / arac.yakit.kwhPerBirim;
    return (birim100: hizKmh > 3 ? litreSaat / hizKmh * 100 : 0, birimSaat: litreSaat);
  }

  /// Yolculuk sonunda düşülecek yakıt: gerçek iz üzerinden (anlık tüketim toplamı) ya da yoksa birim100 × km.
  static double yolculukTuketimi(Arac arac, double mesafeKm, double birim100) => mesafeKm * birim100 / 100;

  // ── iç hesap ────────────────────────────────────────────────────────────────

  /// Birim (L ya da kWh) olarak toplam enerji — kalibrasyonsuz.
  /// Enerji (birim: L ya da kWh) iki kalemde: düz yol kayıpları (kalibre edilir) + tırmanış (kalibre edilmez).
  static ({double duz, double tirmanis}) _enerji(Arac arac, YolculukKosullari k, List<RotaSegmenti> segs, List<HavaNoktasi> hava) {
    final m = kutleKg(arac, k);
    final eta = motorVerimi(arac.yakit);
    final elektrik = arac.yakit == YakitTuru.elektrik;
    // yokuşta motor yüksek yükte çalışır → verim kısmi yükten iyi (fosil ~%34, elektrik aynı)
    final etaYuk = elektrik ? eta : math.max(eta, 0.34);
    var kumulatifKm = 0.0;
    var toplamJ = 0.0, tirmanisJ = 0.0;
    for (final s in segs) {
      final vKmh = math.max(5.0, s.hizKmh);
      final v = vKmh / 3.6;
      final yol = s.mesafeKm * 1000;
      final sure = yol / v;
      // hava: segment ortasına en yakın nokta
      final h = _enYakinHava(hava, kumulatifKm + s.mesafeKm / 2);
      final sicaklik = h?.sicaklikC ?? k.sicaklikC;
      final ruzgar = (h?.ruzgarKmh ?? k.ruzgarKmh) / 3.6;
      final ruzgarYon = h?.ruzgarYonDeg ?? k.ruzgarYonDeg;
      final yagis = h?.yagisMm ?? k.yagisMm;
      final kar = h?.karCm ?? k.karCm;
      // karşı rüzgâr bileşeni (rüzgâr geldiği yön; araç yönüyle aynıysa tam karşıdan)
      final karsi = ruzgar * math.cos((ruzgarYon - s.yonDeg) * math.pi / 180);
      final vRel = math.max(0.0, v + karsi);

      var cekisJ = crr * m * g * yol + 0.5 * havaYogunlugu * arac.cekimKatsayisi * vRel * vRel * yol;
      final dh = s.yukseklikFarkiM;
      final potJ = m * g * dh.abs();
      // şehir içi dur-kalk payı (düşük ortalama hız)
      if (vKmh < 45) cekisJ *= 1 + 0.3 * (45 - vKmh) / 45;
      // yol durumu
      if (kar > 0.1) {
        cekisJ *= 1.12;
      } else if (yagis > 0.1) {
        cekisJ *= 1.04;
      }
      // elektrikte soğukta batarya/ısıtma kaybı +%15..30 (5 °C → −15 °C)
      if (elektrik && sicaklik < 5) cekisJ *= 1 + 0.15 + 0.15 * ((5 - sicaklik) / 20).clamp(0.0, 1.0);
      if (dh < 0) {
        // iniş: elektrikte geri kazanım; fosilde motor freni/yakıt kesme — iniş enerjisi düz yol kaybını karşılar (en çok %80)
        cekisJ -= elektrik ? arac.regenOrani * potJ : math.min(potJ, cekisJ * 0.8);
      }
      cekisJ = math.max(0.0, cekisJ);
      // yardımcı (klima/ısıtma fanı)
      final yardimciJ = k.klima ? (sicaklik - 20).abs() * klimaWattPerDerece * sure : 0.0;
      final girdiJ = elektrik ? cekisJ / eta + yardimciJ / 0.95 : (cekisJ + yardimciJ) / eta;
      toplamJ += girdiJ;
      if (dh > 0) tirmanisJ += potJ / etaYuk;
      kumulatifKm += s.mesafeKm;
    }
    double birim(double j) { final kwh = j / 3.6e6; return elektrik ? kwh : kwh / arac.yakit.kwhPerBirim; }
    return (duz: birim(toplamJ), tirmanis: birim(tirmanisJ));
  }

  static HavaNoktasi? _enYakinHava(List<HavaNoktasi> hava, double km) {
    if (hava.isEmpty) return null;
    HavaNoktasi? en;
    var fark = double.infinity;
    for (final h in hava) {
      final f = (h.mesafeKm - km).abs();
      if (f < fark) { fark = f; en = h; }
    }
    return en;
  }
}
