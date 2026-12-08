import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';

import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../rota/rota_servisi.dart';
import '../tema/tema.dart';
import 'hava_cizelgesi.dart';
import 'hava_servisi.dart';

/// Canlı hava / yol durumu / radar / kalkış planlayıcı (Serkan 6 Ara 2026: "harita üzerinde 2D ve 3D hep canlı olarak
/// meteorolojik ve yol durumunu anlık göster; sonraki önemli olay; yağış nerede, yaklaşıyor mu; akşam yola çıkacağız planla").

/// RainViewer radar kareleri (ücretsiz, atıf gerekir): son 1 saat, 10 dk aralıklı. 2D haritada karo katmanı olarak oynatılır.
class RadarServisi {
  RadarServisi._();
  static final instance = RadarServisi._();
  List<({String yol, DateTime zaman})> kareler = const [];
  DateTime _son = DateTime.fromMillisecondsSinceEpoch(0);

  Future<void> yenile() async {
    if (kareler.isNotEmpty && DateTime.now().difference(_son).inMinutes < 5) return;
    try {
      final r = await http.get(Uri.parse('https://api.rainviewer.com/public/weather-maps.json')).timeout(const Duration(seconds: 12));
      if (r.statusCode != 200) return;
      final j = jsonDecode(r.body) as Map<String, dynamic>;
      final host = j['host'] as String;
      final past = ((j['radar'] as Map<String, dynamic>)['past'] as List).cast<Map<String, dynamic>>();
      final son = past.length > 6 ? past.sublist(past.length - 6) : past;
      kareler = [for (final f in son) (yol: '$host${f['path']}', zaman: DateTime.fromMillisecondsSinceEpoch((f['time'] as num).toInt() * 1000))];
      _son = DateTime.now();
    } catch (_) {/* ağ yok: eski kareler kalır */}
  }

  static String karoUrl(String yol) => '$yol/256/{z}/{x}/{y}/2/1_1.png';
}

/// Rota havasının risk puanı (nokta başına ortalama): 0 temiz … yüksek = buz/kar/sis/fırtına ağırlıklı.
double havaRiski(List<HavaNoktasi> l) {
  if (l.isEmpty) return 0;
  var p = 0.0;
  for (final n in l) {
    p += switch (n.yolDurumu) { 'buzlanma' => 6, 'kar' => 4, 'sis' => 3, 'islak' => 1, _ => 0 };
    if (n.yagisMm >= 4) p += 2;
    if (n.havaKodu >= 95) p += 3;
    if (n.ruzgarKmh >= 60 || n.hamleKmh >= 80) p += 2;
  }
  return p / l.length;
}

/// 0 düşük · 1 orta · 2 yüksek
int riskDuzeyi(double puan) => puan < 0.3 ? 0 : puan < 1.5 ? 1 : 2;
Color riskRengi(int d) => d == 0 ? kYesil : d == 1 ? kSari : kKirmizi;

String _yon(double derece, Map<String, String> s) => s['hava_cl_yonler']!.split(',')[(((derece % 360) + 22.5) ~/ 45) % 8];

/// Sıradaki önemli olay: araçtan ilerideki, yol durumu şu ankinden farklı ve kuru olmayan ilk nokta.
HavaNoktasi? sonrakiOlay(List<HavaNoktasi> l, double gidilenKm) {
  if (l.length < 2) return null;
  HavaNoktasi simdiki = l.first;
  for (final n in l) { if (n.mesafeKm <= gidilenKm + 0.5) simdiki = n; }
  for (final n in l) {
    if (n.mesafeKm <= gidilenKm + 1) continue;
    final agir = n.yagisMm >= 4 || n.havaKodu >= 95 || n.ruzgarKmh >= 60;
    if ((n.yolDurumu != 'kuru' && n.yolDurumu != simdiki.yolDurumu) || (agir && simdiki.yagisMm < 4)) return n;
  }
  return null;
}

String olayAdi(HavaNoktasi n, Map<String, String> s) {
  if (n.havaKodu >= 95) return s['hava_firtina']!;
  if (n.yolDurumu == 'buzlanma') return s['hava_uyari_buzlanma']!;
  if (n.yolDurumu == 'kar') return s['hava_uyari_kar']!;
  if (n.yolDurumu == 'sis') return s['hava_uyari_sis']!;
  if (n.yagisMm >= 4) return s['hava_uyari_saganak']!;
  if (n.ruzgarKmh >= 60) return s['hava_uyari_ruzgar']!;
  return s[HavaServisi.kodAnahtari(n.havaKodu)] ?? s['hava_cz_islak']!;
}

/// Radar durumu cümlesi ("Yağış 18 km KB · yaklaşıyor"); radar verisi yoksa null.
String? radarCumlesi(Map<String, dynamic>? r, Map<String, String> s, {bool sesli = false}) {
  final km = (r?['enYakinKm'] as num?)?.toDouble();
  if (km == null) return null;
  if (km <= 2.5) return s['hava_cl_ustunde'];
  final egilim = switch (r?['egilim']) { 'yaklasiyor' => s['hava_cl_yaklasiyor'], 'uzaklasiyor' => s['hava_cl_uzaklasiyor'], _ => null };
  final yon = (r?['yonDeg'] as num?)?.toDouble();
  return '${s['hava_cl_yagis']} ${km.round()} km${yon == null || sesli ? '' : ' ${_yon(yon, s)}'}${egilim == null ? '' : sesli ? ', $egilim' : ' · $egilim'}';
}

/// Sesli hava özeti: "Hava -4 derece, kar. Yol: Kar. 188 km sonra: Buzlanma riski. Yağış 18 km kuzeybatıda, yaklaşıyor."
String? havaOzetCumlesi(HavaNoktasi? c, Map<String, dynamic>? radar, List<HavaNoktasi> noktalar, double gidilenKm, Map<String, String> s) {
  final p = <String>[];
  if (c != null) {
    p.add('${s['hava_cl_hava']}: ${c.sicaklikC.round()}°C, ${s[HavaServisi.kodAnahtari(c.havaKodu)]}');
    p.add('${s['hava_cl_yol']}: ${s['hava_cz_${c.yolDurumu}']}');
    if (c.ruzgarKmh >= 25) p.add('${s['hava_cl_ruzgar']} ${c.ruzgarKmh.round()} km/h');
  }
  final so = sonrakiOlay(noktalar, gidilenKm);
  if (so != null) p.add('${(so.mesafeKm - gidilenKm).round()} km ${s['hava_cl_sonra']}: ${olayAdi(so, s)}');
  final rc = radarCumlesi(radar, s, sesli: true);
  if (rc != null) p.add(rc);
  return p.isEmpty ? null : '${p.join('. ')}.';
}

/// Harita üstünde hep görünen canlı hava şeridi: şu anki hava + yol durumu; altında radar / sıradaki olay.
class CanliHavaSeridi extends StatelessWidget {
  const CanliHavaSeridi({super.key, required this.dil, this.canli, this.radar, this.noktalar = const [], this.gidilenKm = 0, this.onTap});
  final String dil;
  final HavaNoktasi? canli;
  final Map<String, dynamic>? radar;
  final List<HavaNoktasi> noktalar;
  final double gidilenKm;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final s = metin(dil);
    final koyu = Theme.of(context).brightness == Brightness.dark;
    final yazi = koyu ? Colors.white : kLacivert;
    final c = canli;
    final sonraki = sonrakiOlay(noktalar, gidilenKm);
    final rc = radarCumlesi(radar, s);
    if (c == null && sonraki == null && rc == null) return const SizedBox.shrink();
    String? ust;
    if (c != null) {
      final d = c.yolDurumu;
      ust = '${c.sicaklikC.round()}° ${s[HavaServisi.kodAnahtari(c.havaKodu)]}'
          '${d == 'kuru' ? '' : ' · ${s['hava_cl_yol']}: ${s['hava_cz_$d']}'}'
          '${c.ruzgarKmh >= 25 ? ' · ${c.ruzgarKmh.round()} km/h' : ''}';
    }
    final alt = <String>[
      if (sonraki != null) '${(sonraki.mesafeKm - gidilenKm).round()} km ${s['hava_cl_sonra']}: ${olayAdi(sonraki, s)} (${DateFormat.Hm(dil).format(sonraki.zaman)})',
      if (rc != null) rc,
    ];
    final renk = HavaCizelgesi.durumRengi(sonraki?.yolDurumu ?? c?.yolDurumu ?? 'kuru');
    return Card(margin: const EdgeInsets.only(top: 4), child: InkWell(borderRadius: BorderRadius.circular(12), onTap: onTap, child: Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
      child: Row(children: [
        Container(width: 6, height: 18.0 + 16 * (alt.length + (ust == null ? 0 : 1) - 1).clamp(0, 2), decoration: BoxDecoration(color: renk, borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 8),
        Expanded(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (ust != null) Text(ust, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: yazi)),
          for (final a in alt) Text(a, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12.5, color: yazi)),
        ])),
        Text('›', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: kGriYazi)),
      ]),
    )));
  }
}

/// Bulunulan yerin ayrıntılı hava raporu (rota yokken şeride dokununca).
void canliRaporAc(BuildContext context, HavaNoktasi c, Map<String, dynamic>? radar, String dil) {
  final s = metin(dil);
  final koyu = Theme.of(context).brightness == Brightness.dark;
  final yazi = koyu ? Colors.white : kLacivert;
  final d = c.yolDurumu;
  final rc = radarCumlesi(radar, s);
  Widget satir(String ad, String deger) => Padding(padding: const EdgeInsets.symmetric(vertical: 5), child: Row(children: [
        Expanded(child: Text(ad, style: TextStyle(color: kGriYazi, fontSize: 14))),
        Text(deger, style: TextStyle(color: yazi, fontSize: 15, fontWeight: FontWeight.w800)),
      ]));
  showModalBottomSheet<void>(context: context, showDragHandle: true, builder: (_) => SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(18, 0, 18, 16),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s['hava_cl_rapor']!, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: yazi)),
        const SizedBox(height: 6),
        satir(s['hava_cl_durum']!, '${c.sicaklikC.round()}°C · ${s[HavaServisi.kodAnahtari(c.havaKodu)]}'),
        satir(s['hava_cl_yol_durumu']!, s['hava_cz_$d']!),
        satir(s['hava_cl_yol_sicaklik']!, '${c.yolSicaklikC.round()}°C'),
        if (c.karCm > 0.05) satir(s['hava_cz_kar']!, '${c.karCm.toStringAsFixed(1)} cm/h') else satir(s['hava_cl_yagis']!, '${c.yagisMm.toStringAsFixed(1)} mm/h'),
        if (c.yagisOlasilik >= 0) satir(s['hava_cz_olasilik']!, '%${c.yagisOlasilik.round()}'),
        if (c.karKalinlikCm >= 1) satir('${s['hava_cz_kar']} ${s['hava_cz_yerde']}', '${c.karKalinlikCm.round()} cm'),
        satir(s['hava_cl_ruzgar']!, '${c.ruzgarKmh.round()} km/h ${_yon(c.ruzgarYonDeg, s)}${c.hamleKmh > c.ruzgarKmh + 10 ? ' · ${s['hava_cz_hamle']} ${c.hamleKmh.round()}' : ''}'),
        satir(s['hava_cz_gorus']!, c.gorusM >= 10000 ? '10+ km' : c.gorusM >= 1000 ? '${(c.gorusM / 1000).toStringAsFixed(1)} km' : '${c.gorusM.round()} m'),
        satir(s['hava_cl_bulut']!, '%${c.bulut.round()}'),
        if (rc != null) satir('Radar', rc),
      ]))));
}

/// Kalkış saati planlayıcı: önümüzdeki 24 saat için farklı kalkış saatlerinde yol üzerindeki hava olaylarını karşılaştırır,
/// en az riskli saati işaretler. Dönen kayıt: seçilen kalkış (null = şimdi); sayfa kapatılırsa null döner.
Future<({DateTime? kalkis})?> kalkisPlanla(BuildContext context, Rota r, String dil, DateTime? secili) {
  final s = metin(dil);
  final simdi = DateTime.now();
  final sure = Duration(seconds: r.sureSn);
  final saatler = <DateTime?>[null];
  for (final h in const [1, 2, 3, 4, 6, 8, 12, 18, 24]) {
    final t = DateTime(simdi.year, simdi.month, simdi.day, simdi.hour).add(Duration(hours: h + (simdi.minute >= 30 ? 1 : 0)));
    if (t.add(sure).difference(simdi).inHours < 46) saatler.add(t);
  }
  final gelecek = Future.wait([for (final t in saatler) HavaServisi.instance.rotaHavasi(r, kalkis: t).catchError((_) => <HavaNoktasi>[])]);
  return showModalBottomSheet<({DateTime? kalkis})>(context: context, showDragHandle: true, isScrollControlled: true, builder: (c) {
    final koyu = Theme.of(c).brightness == Brightness.dark;
    final yazi = koyu ? Colors.white : kLacivert;
    return SafeArea(child: ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.8), child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s['hava_cl_planla']!, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: yazi)),
        Text(s['hava_cl_planla_alt']!, style: TextStyle(fontSize: 12.5, color: kGriYazi)),
        const SizedBox(height: 6),
        Flexible(child: FutureBuilder<List<List<HavaNoktasi>>>(future: gelecek, builder: (c, snap) {
          if (!snap.hasData) return const Padding(padding: EdgeInsets.all(28), child: Center(child: CircularProgressIndicator()));
          final veri = snap.data!;
          final puan = [for (final l in veri) l.isEmpty ? double.infinity : havaRiski(l)];
          var enIyi = 0;
          for (var i = 1; i < puan.length; i++) { if (puan[i] < puan[enIyi] - 0.05) enIyi = i; }
          final gun = DateFormat('EEE HH:mm', dil), saat = DateFormat.Hm(dil);
          return ListView.separated(shrinkWrap: true, itemCount: saatler.length, separatorBuilder: (_, _) => const Divider(height: 1), itemBuilder: (c, i) {
            final t = saatler[i], l = veri[i];
            final duzey = l.isEmpty ? 1 : riskDuzeyi(puan[i]);
            final uyari = HavaServisi.instance.uyarilar(l).map((u) => s[u]!).toList();
            final secildi = (t == null && secili == null) || (t != null && secili != null && t.isAtSameMomentAs(secili));
            return InkWell(onTap: () => Navigator.pop(c, (kalkis: t)), child: Padding(padding: const EdgeInsets.symmetric(vertical: 9), child: Row(children: [
              Container(width: 8, height: 40, decoration: BoxDecoration(color: l.isEmpty ? kGriYazi : riskRengi(duzey), borderRadius: BorderRadius.circular(4))),
              const SizedBox(width: 10),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Text(t == null ? s['hava_cl_simdi']! : gun.format(t), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5, color: yazi)),
                  Text('  →  ${saat.format((t ?? simdi).add(sure))}', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5, color: kGriYazi)),
                  if (i == enIyi && l.isNotEmpty) Container(margin: const EdgeInsets.only(left: 8), padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                      decoration: BoxDecoration(color: kYesil, borderRadius: BorderRadius.circular(8)), child: Text(s['hava_cl_en_uygun']!, style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800))),
                ]),
                Text(l.isEmpty ? s['hava_cl_veri_yok']! : uyari.isEmpty ? s['hava_cl_temiz']! : uyari.join(' · '), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: yazi)),
                if (l.isNotEmpty) Text('${l.map((n) => n.sicaklikC).reduce((a, b) => a < b ? a : b).round()}° … ${l.map((n) => n.sicaklikC).reduce((a, b) => a > b ? a : b).round()}°'
                    ' · ${s['hava_cl_risk']}: ${s['hava_cl_risk_$duzey']}', style: TextStyle(fontSize: 12, color: kGriYazi)),
              ])),
              if (secildi) Icon(Icons.check_circle, color: kVurgu),
            ])));
          });
        })),
      ]),
    )));
  });
}

bool _kayitli = false;
void canliHavaMetinleri() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'hava_cl_yonler': 'K,KD,D,GD,G,GB,B,KB', 'hava_cl_ustunde': 'Radar: bulunduğun yerde yağış var', 'hava_cl_yagis': 'Yağış', 'hava_cl_yaklasiyor': 'yaklaşıyor', 'hava_cl_uzaklasiyor': 'uzaklaşıyor', 'hava_cl_sonra': 'sonra',
      'hava_cl_yol': 'Yol', 'hava_cl_rapor': 'Hava raporu', 'hava_cl_durum': 'Durum', 'hava_cl_yol_durumu': 'Yol durumu', 'hava_cl_yol_sicaklik': 'Yol yüzeyi sıcaklığı', 'hava_cl_ruzgar': 'Rüzgâr', 'hava_cl_bulut': 'Bulutluluk',
      'hava_cl_planla': 'Kalkış saatini planla', 'hava_cl_planla_alt': 'Her kalkış saati için yol üzerindeki hava ve yol durumu tahmini', 'hava_cl_simdi': 'Şimdi', 'hava_cl_en_uygun': 'En uygun', 'hava_cl_temiz': 'Yol açık, hava olayı beklenmiyor',
      'hava_cl_hava': 'Hava', 'hava_cl_acik': 'açık', 'hava_cl_kapali': 'kapalı', 'hava_cl_veri_yok': 'Tahmin alınamadı', 'hava_cl_risk': 'Risk', 'hava_cl_risk_0': 'düşük', 'hava_cl_risk_1': 'orta', 'hava_cl_risk_2': 'yüksek', 'hava_cl_kalkis': 'Kalkış', 'hava_cl_radar': 'Yağış radarı', 'hava_cl_radar_alt': 'Haritada canlı yağış, 3D\'de uzaktaki yağış sütunları',
      'hava_cl_pil': 'Pil tasarrufu', 'hava_cl_pil_alt': 'Sürüşte daha düşük kare hızı; dururken zaten kısılır', 'hava_cl_haritada': 'Haritada göster', 'hava_cl_ozet': 'Yol özeti', 'hava_cl_sicaklik': 'Sıcaklık', 'hava_cl_en_yagis': 'En şiddetli yağış', 'hava_cl_en_ruzgar': 'En kuvvetli rüzgâr', 'hava_cl_en_gorus': 'En düşük görüş', 'hava_cl_en_kar': 'Yerde en çok kar'},
    'en': {'hava_cl_yonler': 'N,NE,E,SE,S,SW,W,NW', 'hava_cl_ustunde': 'Radar: precipitation at your location', 'hava_cl_yagis': 'Precipitation', 'hava_cl_yaklasiyor': 'approaching', 'hava_cl_uzaklasiyor': 'moving away', 'hava_cl_sonra': 'ahead',
      'hava_cl_yol': 'Road', 'hava_cl_rapor': 'Weather report', 'hava_cl_durum': 'Conditions', 'hava_cl_yol_durumu': 'Road condition', 'hava_cl_yol_sicaklik': 'Road surface temperature', 'hava_cl_ruzgar': 'Wind', 'hava_cl_bulut': 'Cloud cover',
      'hava_cl_planla': 'Plan departure time', 'hava_cl_planla_alt': 'Weather and road conditions on the route for each departure time', 'hava_cl_simdi': 'Now', 'hava_cl_en_uygun': 'Best', 'hava_cl_temiz': 'Clear road, no weather events expected',
      'hava_cl_hava': 'Weather', 'hava_cl_acik': 'on', 'hava_cl_kapali': 'off', 'hava_cl_veri_yok': 'Forecast unavailable', 'hava_cl_risk': 'Risk', 'hava_cl_risk_0': 'low', 'hava_cl_risk_1': 'medium', 'hava_cl_risk_2': 'high', 'hava_cl_kalkis': 'Departure', 'hava_cl_radar': 'Rain radar', 'hava_cl_radar_alt': 'Live precipitation on the map, distant rain shafts in 3D',
      'hava_cl_pil': 'Battery saver', 'hava_cl_pil_alt': 'Lower frame rate while driving; already reduced when stopped', 'hava_cl_haritada': 'Show on map', 'hava_cl_ozet': 'Route summary', 'hava_cl_sicaklik': 'Temperature', 'hava_cl_en_yagis': 'Heaviest precipitation', 'hava_cl_en_ruzgar': 'Strongest wind', 'hava_cl_en_gorus': 'Lowest visibility', 'hava_cl_en_kar': 'Deepest snow on ground'},
    'de': {'hava_cl_yonler': 'N,NO,O,SO,S,SW,W,NW', 'hava_cl_ustunde': 'Radar: Niederschlag an Ihrem Standort', 'hava_cl_yagis': 'Niederschlag', 'hava_cl_yaklasiyor': 'nähert sich', 'hava_cl_uzaklasiyor': 'zieht ab', 'hava_cl_sonra': 'voraus',
      'hava_cl_yol': 'Straße', 'hava_cl_rapor': 'Wetterbericht', 'hava_cl_durum': 'Lage', 'hava_cl_yol_durumu': 'Straßenzustand', 'hava_cl_yol_sicaklik': 'Fahrbahntemperatur', 'hava_cl_ruzgar': 'Wind', 'hava_cl_bulut': 'Bewölkung',
      'hava_cl_planla': 'Abfahrtszeit planen', 'hava_cl_planla_alt': 'Wetter und Straßenzustand auf der Route je Abfahrtszeit', 'hava_cl_simdi': 'Jetzt', 'hava_cl_en_uygun': 'Am besten', 'hava_cl_temiz': 'Freie Fahrt, keine Wetterereignisse erwartet',
      'hava_cl_hava': 'Wetter', 'hava_cl_acik': 'an', 'hava_cl_kapali': 'aus', 'hava_cl_veri_yok': 'Keine Vorhersage', 'hava_cl_risk': 'Risiko', 'hava_cl_risk_0': 'gering', 'hava_cl_risk_1': 'mittel', 'hava_cl_risk_2': 'hoch', 'hava_cl_kalkis': 'Abfahrt', 'hava_cl_radar': 'Regenradar', 'hava_cl_radar_alt': 'Live-Niederschlag auf der Karte, ferne Regensäulen in 3D',
      'hava_cl_pil': 'Akku sparen', 'hava_cl_pil_alt': 'Niedrigere Bildrate während der Fahrt; im Stand ohnehin reduziert', 'hava_cl_haritada': 'Auf der Karte zeigen', 'hava_cl_ozet': 'Routenübersicht', 'hava_cl_sicaklik': 'Temperatur', 'hava_cl_en_yagis': 'Stärkster Niederschlag', 'hava_cl_en_ruzgar': 'Stärkster Wind', 'hava_cl_en_gorus': 'Geringste Sicht', 'hava_cl_en_kar': 'Höchste Schneedecke'},
    'ru': {'hava_cl_yonler': 'С,СВ,В,ЮВ,Ю,ЮЗ,З,СЗ', 'hava_cl_ustunde': 'Радар: осадки в вашем районе', 'hava_cl_yagis': 'Осадки', 'hava_cl_yaklasiyor': 'приближаются', 'hava_cl_uzaklasiyor': 'удаляются', 'hava_cl_sonra': 'впереди',
      'hava_cl_yol': 'Дорога', 'hava_cl_rapor': 'Сводка погоды', 'hava_cl_durum': 'Сейчас', 'hava_cl_yol_durumu': 'Состояние дороги', 'hava_cl_yol_sicaklik': 'Температура покрытия', 'hava_cl_ruzgar': 'Ветер', 'hava_cl_bulut': 'Облачность',
      'hava_cl_planla': 'Выбрать время выезда', 'hava_cl_planla_alt': 'Погода и состояние дороги на маршруте для каждого времени выезда', 'hava_cl_simdi': 'Сейчас', 'hava_cl_en_uygun': 'Лучшее', 'hava_cl_temiz': 'Дорога чистая, погодных явлений не ожидается',
      'hava_cl_hava': 'Погода', 'hava_cl_acik': 'вкл.', 'hava_cl_kapali': 'выкл.', 'hava_cl_veri_yok': 'Прогноз недоступен', 'hava_cl_risk': 'Риск', 'hava_cl_risk_0': 'низкий', 'hava_cl_risk_1': 'средний', 'hava_cl_risk_2': 'высокий', 'hava_cl_kalkis': 'Выезд', 'hava_cl_radar': 'Радар осадков', 'hava_cl_radar_alt': 'Осадки на карте в реальном времени, дальние столбы дождя в 3D',
      'hava_cl_pil': 'Экономия батареи', 'hava_cl_pil_alt': 'Меньшая частота кадров в движении; на стоянке снижается автоматически', 'hava_cl_haritada': 'Показать на карте', 'hava_cl_ozet': 'Сводка по маршруту', 'hava_cl_sicaklik': 'Температура', 'hava_cl_en_yagis': 'Самые сильные осадки', 'hava_cl_en_ruzgar': 'Самый сильный ветер', 'hava_cl_en_gorus': 'Минимальная видимость', 'hava_cl_en_kar': 'Максимум снега на земле'},
    'nl': {'hava_cl_yonler': 'N,NO,O,ZO,Z,ZW,W,NW', 'hava_cl_ustunde': 'Radar: neerslag op uw locatie', 'hava_cl_yagis': 'Neerslag', 'hava_cl_yaklasiyor': 'nadert', 'hava_cl_uzaklasiyor': 'trekt weg', 'hava_cl_sonra': 'verderop',
      'hava_cl_yol': 'Weg', 'hava_cl_rapor': 'Weerbericht', 'hava_cl_durum': 'Nu', 'hava_cl_yol_durumu': 'Wegdek', 'hava_cl_yol_sicaklik': 'Wegdektemperatuur', 'hava_cl_ruzgar': 'Wind', 'hava_cl_bulut': 'Bewolking',
      'hava_cl_planla': 'Vertrektijd plannen', 'hava_cl_planla_alt': 'Weer en wegdek op de route per vertrektijd', 'hava_cl_simdi': 'Nu', 'hava_cl_en_uygun': 'Beste', 'hava_cl_temiz': 'Vrije weg, geen weersverschijnselen verwacht',
      'hava_cl_hava': 'Weer', 'hava_cl_acik': 'aan', 'hava_cl_kapali': 'uit', 'hava_cl_veri_yok': 'Geen verwachting', 'hava_cl_risk': 'Risico', 'hava_cl_risk_0': 'laag', 'hava_cl_risk_1': 'gemiddeld', 'hava_cl_risk_2': 'hoog', 'hava_cl_kalkis': 'Vertrek', 'hava_cl_radar': 'Neerslagradar', 'hava_cl_radar_alt': 'Live neerslag op de kaart, verre regenzuilen in 3D',
      'hava_cl_pil': 'Batterij sparen', 'hava_cl_pil_alt': 'Lagere beeldsnelheid tijdens het rijden; stilstaand al verlaagd', 'hava_cl_haritada': 'Toon op kaart', 'hava_cl_ozet': 'Route-overzicht', 'hava_cl_sicaklik': 'Temperatuur', 'hava_cl_en_yagis': 'Zwaarste neerslag', 'hava_cl_en_ruzgar': 'Sterkste wind', 'hava_cl_en_gorus': 'Laagste zicht', 'hava_cl_en_kar': 'Meeste sneeuw op de grond'},
  });
}
