import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/modeller/arac.dart';
import 'package:kalynda_drive/modeller/yolculuk.dart';
import 'package:kalynda_drive/yakit/tuketim_modeli.dart';

void main() {
  const passat = Arac(ad: 'Passat', yakit: YakitTuru.dizel, depoKapasite: 66, tuketim100: 5.8, bosAgirlikKg: 1500, yakitSeviye: 30);
  test('düz 70 km/h: aracın tüketimi', () {
    final r = TuketimModeli.hesapla(arac: passat, kosul: const YolculukKosullari(), segmentler: const [RotaSegmenti(mesafeKm: 100, hizKmh: 70)], birimFiyat: 50);
    expect(r.birim100, closeTo(5.8, 0.3));
  });
  test('Muğla şehir içi 4,8 km, ~165 m tırmanış: makul (≤ 15 L/100)', () {
    final segs = const [RotaSegmenti(mesafeKm: 0.64, hizKmh: 20), RotaSegmenti(mesafeKm: 0.48, hizKmh: 18, yukseklikFarkiM: 72), RotaSegmenti(mesafeKm: 0.8, hizKmh: 20),
      RotaSegmenti(mesafeKm: 0.52, hizKmh: 18, yukseklikFarkiM: 57), RotaSegmenti(mesafeKm: 0.5, hizKmh: 20), RotaSegmenti(mesafeKm: 0.12, hizKmh: 18, yukseklikFarkiM: 13),
      RotaSegmenti(mesafeKm: 0.3, hizKmh: 20), RotaSegmenti(mesafeKm: 0.2, hizKmh: 18, yukseklikFarkiM: 22), RotaSegmenti(mesafeKm: 1.24, hizKmh: 20)];
    final r = TuketimModeli.hesapla(arac: passat, kosul: const YolculukKosullari(sicaklikC: 9), segmentler: segs, birimFiyat: 50);
    // ignore: avoid_print
    print('şehir+tırmanış: ${r.birim100.toStringAsFixed(1)} L/100, ${r.toplamBirim.toStringAsFixed(2)} L');
    expect(r.birim100, lessThan(15));
    expect(r.birim100, greaterThan(6));
  });
  test('gidiş-dönüş aynı tepeden: iniş tüketimi azaltır', () {
    const cik = [RotaSegmenti(mesafeKm: 5, hizKmh: 60, yukseklikFarkiM: 300)];
    const in_ = [RotaSegmenti(mesafeKm: 5, hizKmh: 60, yukseklikFarkiM: -300)];
    final a = TuketimModeli.hesapla(arac: passat, kosul: const YolculukKosullari(), segmentler: cik, birimFiyat: 50);
    final b = TuketimModeli.hesapla(arac: passat, kosul: const YolculukKosullari(), segmentler: in_, birimFiyat: 50);
    expect(b.toplamBirim, lessThan(a.toplamBirim / 3));
  });
}
