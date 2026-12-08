import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/istatistik/yolculuk_ozeti.dart';

void main() {
  // 2 sn aralıklı sentetik iz: 0–60 sn 50 km/h, 60–80 sn durma, 80–140 sn 50 km/h, sonra sert fren
  List<Map<String, dynamic>> iz() {
    final l = <Map<String, dynamic>>[];
    var lat = 37.0;
    for (var t = 0; t <= 140; t += 2) {
      final dur = t > 60 && t <= 80;
      final hiz = dur ? 0.0 : 50.0;
      lat += hiz / 3.6 * 2 / 111320;
      l.add({'zaman': 1000000 + t * 1000, 'lat': lat, 'lng': 28.0, 'hiz': hiz, 'yukseklik': 100.0 + t * 0.5, 'sicaklik': 15.0 + t / 70, 'yakit_kalan': 40 - t / 140, 'asim': t > 120 ? 1 : 0});
    }
    l.add({'zaman': 1000000 + 142 * 1000, 'lat': lat, 'lng': 28.0, 'hiz': 15.0, 'yukseklik': 171.0, 'sicaklik': 17.0, 'yakit_kalan': 38.99, 'ivme': -4.8});
    return l;
  }

  test('durma, mesafe, irtifa, sıcaklık, yakıt, sert fren', () {
    final o = YolculukOzeti.hesapla(iz(), yakitBaslangic: 40);
    expect(o.durmaSayisi, 1);
    expect(o.durmaSn, inInclusiveRange(18, 24));
    expect(o.mesafeKm, closeTo(1.67, 0.1));        // 120 sn × 50 km/h
    expect(o.azamiIrtifaM, greaterThan(160));
    expect(o.minIrtifaM, lessThan(105));
    expect(o.tirmanisM, greaterThan(60));
    expect(o.sicaklikMin, closeTo(15, 0.01));
    expect(o.sicaklikMax, closeTo(17, 0.01));
    expect(o.tuketim, closeTo(1.01, 0.01));
    expect(o.sertFren, greaterThanOrEqualTo(1));
    expect(o.hizAsimSn, inInclusiveRange(18, 24));
    final geri = YolculukOzeti.fromMap(o.toMap());
    expect(geri.durmaSayisi, o.durmaSayisi);
    expect(geri.azamiIrtifaM, o.azamiIrtifaM);
  });
}
