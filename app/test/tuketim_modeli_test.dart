import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/modeller/arac.dart';
import 'package:kalynda_drive/modeller/yolculuk.dart';
import 'package:kalynda_drive/yakit/tuketim_modeli.dart';
import 'package:latlong2/latlong.dart';

void main() {
  const benzin = Arac(ad: 'Test Benzin', yakit: YakitTuru.benzin, tuketim100: 7.0, depoKapasite: 50, yakitSeviye: 30, bosAgirlikKg: 1400);
  const elektrik = Arac(ad: 'Test EV', yakit: YakitTuru.elektrik, tuketim100: 17.0, bataryaKwh: 60, bataryaYuzde: 80, bosAgirlikKg: 1900, regenOrani: 0.15);
  const duz100 = [RotaSegmenti(mesafeKm: 100, hizKmh: TuketimModeli.standartHizKmh)];

  group('TuketimModeli.hesapla', () {
    test('100 km düz yol, 20 °C, 1 kişi → tuketimEtkin\'e eşit', () {
      final s = TuketimModeli.hesapla(arac: benzin, kosul: const YolculukKosullari(), segmentler: duz100, birimFiyat: 50);
      expect(s.toplamBirim, closeTo(7.0, 0.05));
      expect(s.birim100, closeTo(7.0, 0.05));
      expect(s.maliyet, closeTo(350, 3));
      expect(s.mesafeKm, 100);
      expect(s.hedefteKalanBirim, closeTo(23, 0.1));
      expect(s.durum, 'yeterli');
    });

    test('kar + soğuk + 4 kişi + karşı rüzgâr → daha yüksek', () {
      final std = TuketimModeli.hesapla(arac: benzin, kosul: const YolculukKosullari(), segmentler: duz100, birimFiyat: 50);
      final zor = TuketimModeli.hesapla(
        arac: benzin,
        kosul: const YolculukKosullari(kisi: 4, yukKg: 60, sicaklikC: -2, ruzgarKmh: 30, ruzgarYonDeg: 0, karCm: 1.0),
        segmentler: const [RotaSegmenti(mesafeKm: 100, hizKmh: TuketimModeli.standartHizKmh, yonDeg: 0)],
        birimFiyat: 50,
      );
      expect(zor.toplamBirim, greaterThan(std.toplamBirim * 1.15));
      expect(zor.birim100, greaterThan(7.0));
    });

    test('yokuş yukarı daha çok, elektrikte iniş geri kazanır', () {
      final duz = TuketimModeli.hesapla(arac: elektrik, kosul: const YolculukKosullari(), segmentler: duz100, birimFiyat: 10);
      final yukari = TuketimModeli.hesapla(arac: elektrik, kosul: const YolculukKosullari(),
          segmentler: const [RotaSegmenti(mesafeKm: 100, hizKmh: 70, yukseklikFarkiM: 800)], birimFiyat: 10);
      final asagi = TuketimModeli.hesapla(arac: elektrik, kosul: const YolculukKosullari(),
          segmentler: const [RotaSegmenti(mesafeKm: 100, hizKmh: 70, yukseklikFarkiM: -800)], birimFiyat: 10);
      expect(yukari.toplamBirim, greaterThan(duz.toplamBirim));
      expect(asagi.toplamBirim, lessThan(duz.toplamBirim));
    });

    test('elektrikte −5 °C → yaklaşık +%20–35', () {
      final ilik = TuketimModeli.hesapla(arac: elektrik, kosul: const YolculukKosullari(), segmentler: duz100, birimFiyat: 10);
      final soguk = TuketimModeli.hesapla(arac: elektrik, kosul: const YolculukKosullari(sicaklikC: -5), segmentler: duz100, birimFiyat: 10);
      expect(ilik.toplamBirim, closeTo(17.0, 0.05));
      final oran = soguk.toplamBirim / ilik.toplamBirim;
      expect(oran, greaterThan(1.15));
      expect(oran, lessThan(1.40));
    });

    test('hava noktaları koşulu geçersiz kılar', () {
      final hava = [
        HavaNoktasi(konum: const LatLng(36.7, 28.9), zaman: DateTime(2026), mesafeKm: 50, sicaklikC: -3, yagisMm: 1, karCm: 1.5,
            ruzgarKmh: 0, ruzgarYonDeg: 0, gorusM: 5000, havaKodu: 73, yolSicaklikC: -2),
      ];
      final s = TuketimModeli.hesapla(arac: benzin, kosul: const YolculukKosullari(), segmentler: duz100, hava: hava, birimFiyat: 50);
      expect(s.toplamBirim, greaterThan(7.0 * 1.10));
    });

    test('yakıt yetmezse durum "yetmez"', () {
      const az = Arac(ad: 'Az', yakit: YakitTuru.dizel, tuketim100: 6, depoKapasite: 50, yakitSeviye: 3);
      final s = TuketimModeli.hesapla(arac: az, kosul: const YolculukKosullari(), segmentler: duz100, birimFiyat: 50);
      expect(s.hedefteKalanBirim, lessThan(0));
      expect(s.durum, 'yetmez');
    });
  });

  group('TuketimModeli.anlik', () {
    test('sabit 90 km/h düz yolda makul L/100km', () {
      final a = TuketimModeli.anlik(arac: benzin, hizKmh: 90);
      expect(a.birim100, greaterThan(3));
      expect(a.birim100, lessThan(12));
    });
    test('duran araçta rölanti', () {
      final a = TuketimModeli.anlik(arac: benzin, hizKmh: 0);
      expect(a.birim100, 0);
      expect(a.birimSaat, closeTo(TuketimModeli.rolantiLitreSaat, 0.3));
    });
    test('hızlanma ve yokuş tüketimi artırır', () {
      final sabit = TuketimModeli.anlik(arac: benzin, hizKmh: 60);
      final hizlanan = TuketimModeli.anlik(arac: benzin, hizKmh: 60, ivmeMs2: 1.5);
      final yokus = TuketimModeli.anlik(arac: benzin, hizKmh: 60, egim: 0.06);
      expect(hizlanan.birim100, greaterThan(sabit.birim100));
      expect(yokus.birim100, greaterThan(sabit.birim100));
    });
    test('elektrikte inişte negatif (geri kazanım)', () {
      final a = TuketimModeli.anlik(arac: elektrik, hizKmh: 60, egim: -0.08);
      expect(a.birimSaat, lessThan(0));
    });
  });

  test('menzil = kalan / tüketim × 100', () {
    expect(TuketimModeli.menzilKm(benzin, 7.0), closeTo(428.6, 0.5));
    expect(TuketimModeli.menzilKm(elektrik, 17.0), closeTo(282.4, 0.5));
  });

  test('CO₂ katsayıları', () {
    expect(TuketimModeli.co2KgPerBirim(YakitTuru.benzin), 2.31);
    expect(TuketimModeli.co2KgPerBirim(YakitTuru.dizel), 2.68);
    expect(TuketimModeli.co2KgPerBirim(YakitTuru.lpg), 1.51);
    expect(TuketimModeli.co2KgPerBirim(YakitTuru.elektrik), 0.44);
  });
}
