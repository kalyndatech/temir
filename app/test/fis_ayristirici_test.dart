import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/fis/fis_ayristirici.dart';

void main() {
  group('fisAyristir', () {
    test('Opet benzin fişi — üçlü tutarlı, KDV satırı toplam sanılmaz', () {
      const ham = '''
OPET
ABC PETROL ÜRÜNLERİ LTD. ŞTİ.
ATATÜRK CAD. NO:12 DALAMAN/MUĞLA
TARİH: 12.11.2026   SAAT: 14:32
FİŞ NO: 0045
KURŞUNSUZ 95
32,45 LT  X  46,90 TL/LT
TUTAR          *1.521,91
TOPKDV           *253,65
TOPLAM         *1.521,91
NAKİT          *1.521,91
''';
      final r = fisAyristir(ham);
      expect(r.istasyon, 'OPET');
      expect(r.yakitAdi, 'Kurşunsuz 95');
      expect(r.elektrik, isFalse);
      expect(r.miktar, closeTo(32.45, 0.001));
      expect(r.birimFiyat, closeTo(46.90, 0.001));
      expect(r.toplam, closeTo(1521.91, 0.001));
      expect(r.tarih, DateTime(2026, 11, 12, 14, 32));
      expect(r.guven, greaterThanOrEqualTo(0.9));
    });

    test('Shell motorin — BİRİM FİYAT satırı, GENEL TOPLAM, slash tarih', () {
      const ham = '''
SHELL & TURCAS PETROL A.Ş.
MUĞLA ŞUBESİ
15/11/2026 09:05
MOTORİN
MİKTAR     41,200 L
BİRİM FİYAT  44,55
KDV %20     305,90
GENEL TOPLAM  1.835,46
KREDİ KARTI   1.835,46
''';
      final r = fisAyristir(ham);
      expect(r.istasyon, startsWith('SHELL'));
      expect(r.yakitAdi, 'Motorin');
      expect(r.miktar, closeTo(41.2, 0.001));
      expect(r.birimFiyat, closeTo(44.55, 0.001));
      expect(r.toplam, closeTo(1835.46, 0.001));
      expect(r.tarih, DateTime(2026, 11, 15, 9, 5));
      expect(r.guven, greaterThanOrEqualTo(0.9));
    });

    test('ZES DC şarj — kWh fişi', () {
      const ham = '''
ZES Dijital Ticaret A.Ş.
DC Şarj
Tarih: 20.11.2026 Saat 18:40
Enerji: 35,8 kWh
Birim Fiyat: 9,90 TL/kWh
Toplam Tutar: 354,42 TL
''';
      final r = fisAyristir(ham);
      expect(r.istasyon, startsWith('ZES'));
      expect(r.elektrik, isTrue);
      expect(r.yakitAdi, 'DC şarj');
      expect(r.miktar, closeTo(35.8, 0.001));
      expect(r.birimFiyat, closeTo(9.90, 0.001));
      expect(r.toplam, closeTo(354.42, 0.001));
      expect(r.guven, greaterThanOrEqualTo(0.9));
    });

    test('Eksik toplam ikisinden türetilir', () {
      const ham = '''
BP
LPG
18,30 LT
25,40 TL/LT
01.10.2026 08:00
''';
      final r = fisAyristir(ham);
      expect(r.yakitAdi, 'LPG');
      expect(r.toplam, closeTo(18.30 * 25.40, 0.01));
      expect(r.guven, closeTo(0.6, 0.001));
    });

    test('sayiCoz Türk biçimleri', () {
      expect(sayiCoz('1.234,56'), 1234.56);
      expect(sayiCoz('45,90'), 45.9);
      expect(sayiCoz('45.90'), 45.9);
      expect(sayiCoz('1.250'), 1250);
      expect(sayiCoz('*2.450,00'), 2450);
    });
  });
}
