// Görsel duman testi: canlı hava şeridi + ayrıntı sayfası (yol özeti, olaylar). `flutter test --update-goldens test/hava_gorsel_test.dart`
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:latlong2/latlong.dart';
import 'package:kalynda_drive/hava/hava_canli.dart';
import 'package:kalynda_drive/hava/hava_cizelgesi.dart';
import 'package:kalynda_drive/hava/hava_servisi.dart';
import 'package:kalynda_drive/modeller/yolculuk.dart';
import 'package:kalynda_drive/tema/tema.dart';

HavaNoktasi n(double km, int dk, double t, {double yagis = 0, double kar = 0, int kod = 3, double gorus = 10000, double ol = 10, double yerde = 0, double ruzgar = 12, double hamle = 20, double? yol}) =>
    HavaNoktasi(konum: LatLng(39.9 + km / 500, 41.3 + km / 110), zaman: DateTime(2026, 12, 6, 22, 0).add(Duration(minutes: dk)), mesafeKm: km, sicaklikC: t, yagisMm: yagis, karCm: kar,
        ruzgarKmh: ruzgar, ruzgarYonDeg: 310, gorusM: gorus, havaKodu: kod, yolSicaklikC: yol ?? t - 1, bulut: 90, bulutAlcak: 60, yagisOlasilik: ol, karKalinlikCm: yerde, hamleKmh: hamle);

void main() {
  testWidgets('canlı şerit ve ayrıntı', (t) async {
    final f = File('/System/Library/Fonts/Supplemental/Arial.ttf');
    if (f.existsSync()) { final l = FontLoader('Arial')..addFont(Future.value(ByteData.view(f.readAsBytesSync().buffer))); await l.load(); }
    await initializeDateFormatting('tr');
    HavaServisi.instance; canliHavaMetinleri();
    final l = [n(0, 0, 3, yagis: 1.2, kod: 61, ol: 70), n(30, 25, 2, yagis: 5.5, kod: 82, ol: 90, ruzgar: 45, hamle: 72), n(60, 50, 0, kar: 0.4, kod: 73, ol: 65, yerde: 3), n(90, 80, -3, kod: 3, yerde: 6), n(120, 110, -6, kod: 45, gorus: 400, yerde: 12), n(150, 140, -7, kod: 3, yerde: 14)];
    await t.binding.setSurfaceSize(const Size(402, 1100));
    await t.pumpWidget(MaterialApp(debugShowCheckedModeBanner: false, theme: gunduzTema().copyWith(textTheme: gunduzTema().textTheme.apply(fontFamily: 'Arial')), home: Scaffold(body: SingleChildScrollView(padding: const EdgeInsets.all(12), child: DefaultTextStyle.merge(style: const TextStyle(fontFamily: 'Arial'), child: Column(children: [
      CanliHavaSeridi(dil: 'tr', canli: l.first, radar: const {'enYakinKm': 18.0, 'yonDeg': 315.0, 'egilim': 'yaklasiyor'}, noktalar: l, gidilenKm: 4),
      CanliHavaSeridi(dil: 'en', canli: l[3], radar: const {'enYakinKm': 0.0}, noktalar: l, gidilenKm: 92),
      const SizedBox(height: 10),
      HavaCizelgesi(noktalar: l, dil: 'tr', ayrintili: true, onGit: (_) {}),
    ]))))));
    await t.pump();
    await expectLater(find.byType(Scaffold), matchesGoldenFile('goldens/hava_gorsel.png'));
  });
}
