import 'dart:convert';
import 'dart:math' as math;

import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

import '../hesap/hesap_servisi.dart' show kHesapApi;
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../rota/geo.dart';
import '../rota/rota_servisi.dart';

/// Open-Meteo (ücretsiz, anahtarsız) saatlik tahmin. Çoklu konum tek istekte (latitude=a,b,c).
/// Rota boyunca her ~15 km (en az 5 nokta) için o noktaya TAHMİNİ VARIŞ saatindeki değer.
class HavaServisi {
  HavaServisi._() { _metinleriKaydet(); }
  static final instance = HavaServisi._();
  final _http = http.Client();
  static const double aralikKm = 15;
  static const _degiskenler = 'temperature_2m,precipitation,precipitation_probability,snowfall,snow_depth,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,soil_temperature_0cm,cloud_cover,cloud_cover_low';

  /// Rota havası: başlangıç, her 15 km ve hedef; [kalkis] varsayılan şimdi.
  Future<List<HavaNoktasi>> rotaHavasi(Rota rota, {DateTime? kalkis}) async {
    final simdi = kalkis ?? DateTime.now();
    final toplamM = rota.kumulatifM.last;
    final adet = math.max(5, (toplamM / 1000 / aralikKm).ceil() + 1).clamp(5, 40);
    final noktalar = <(LatLng, double, DateTime)>[];
    for (var i = 0; i < adet; i++) {
      final yolM = toplamM * i / (adet - 1);
      final p = Geo.yoldaNokta(rota.sekil, rota.kumulatifM, yolM);
      final varis = simdi.add(Duration(seconds: (rota.sureSn * (toplamM == 0 ? 0 : yolM / toplamM)).round()));
      noktalar.add((p, yolM / 1000, varis));
    }
    final ham = await _getir(noktalar.map((n) => n.$1).toList());
    final out = <HavaNoktasi>[];
    for (var i = 0; i < noktalar.length && i < ham.length; i++) {
      final h = _saatlik(ham[i], noktalar[i].$3, noktalar[i].$1, noktalar[i].$2);
      if (h != null) out.add(h);
    }
    return out;
  }

  /// Tek nokta (şu anki konum / hedef) için verilen zamanın havası.
  Future<HavaNoktasi?> noktaHavasi(LatLng p, {DateTime? zaman}) async {
    final ham = await _getir([p]);
    if (ham.isEmpty) return null;
    return _saatlik(ham.first, zaman ?? DateTime.now(), p, 0);
  }

  /// Hava verisi bizim Worker vekilimizden gelir (/api/hava: 0,1° ızgara, 20 dk önbellek, en çok 10 nokta) — Open-Meteo'ya
  /// istek sayısı kullanıcı sayısından bağımsız (Serkan 30 Kas 2026 "sınırsız"). Vekil yoksa (yerel geliştirme) doğrudan Open-Meteo.
  final Map<String, (DateTime, List<Map<String, dynamic>>)> _onbellek = {};
  Future<List<Map<String, dynamic>>> _getir(List<LatLng> noktalar) async {
    final anahtar = noktalar.map((p) => '${p.latitude.toStringAsFixed(2)},${p.longitude.toStringAsFixed(2)}').join(';');
    final o = _onbellek[anahtar];
    if (o != null && DateTime.now().difference(o.$1).inMinutes < 10) return o.$2;
    final sonuc = await _getirAg(noktalar);
    if (_onbellek.length > 12) _onbellek.remove(_onbellek.keys.first);
    _onbellek[anahtar] = (DateTime.now(), sonuc);
    return sonuc;
  }

  Future<List<Map<String, dynamic>>> _getirAg(List<LatLng> noktalar) async {
    final secilen = noktalar.length <= 10 ? noktalar : [for (var i = 0; i < 10; i++) noktalar[(i * (noktalar.length - 1) / 9).round()]];
    try {
      final q = noktalar.map((p) => '${p.latitude.toStringAsFixed(3)},${p.longitude.toStringAsFixed(3)}').join(';');
      final r = await _http.get(Uri.parse('$kHesapApi/api/hava?noktalar=$q')).timeout(const Duration(seconds: 20));
      if (r.statusCode == 200) {
        final j = jsonDecode(r.body) as Map<String, dynamic>;
        final izgara = (j['izgara'] as List);
        final eslesme = (j['eslesme'] as List).cast<int>();
        return [for (final i in eslesme) (izgara[i] as Map<String, dynamic>?) ?? const <String, dynamic>{}];
      }
    } catch (_) {}
    final lat = secilen.map((p) => p.latitude.toStringAsFixed(3)).join(',');
    final lon = secilen.map((p) => p.longitude.toStringAsFixed(3)).join(',');
    final uri = Uri.parse('https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&hourly=$_degiskenler&forecast_days=2&timezone=UTC');
    final r = await _http.get(uri).timeout(const Duration(seconds: 20));
    if (r.statusCode != 200) throw Exception('open-meteo ${r.statusCode}');
    final j = jsonDecode(r.body);
    final liste = j is List ? j.cast<Map<String, dynamic>>() : [j as Map<String, dynamic>];
    if (secilen.length == noktalar.length) return liste;
    // 10'a indirgenmişse her noktaya en yakın seçilen noktanın verisi
    return [for (final p in noktalar) liste[_enYakin(secilen, p)]];
  }

  int _enYakin(List<LatLng> l, LatLng p) { var e = 0; var d = double.infinity; for (var i = 0; i < l.length; i++) { final x = (l[i].latitude - p.latitude) * (l[i].latitude - p.latitude) + (l[i].longitude - p.longitude) * (l[i].longitude - p.longitude); if (x < d) { d = x; e = i; } } return e; }

  HavaNoktasi? _saatlik(Map<String, dynamic> j, DateTime zaman, LatLng konum, double mesafeKm) {
    final h = j['hourly'] as Map<String, dynamic>?;
    if (h == null) return null;
    final zamanlar = (h['time'] as List).cast<String>();
    final utc = zaman.toUtc();
    final hedef = DateTime.utc(utc.year, utc.month, utc.day, utc.hour + (utc.minute >= 30 ? 1 : 0));
    var idx = zamanlar.indexWhere((t) => DateTime.parse('${t}Z') == hedef);
    if (idx < 0) idx = hedef.isBefore(DateTime.parse('${zamanlar.first}Z')) ? 0 : zamanlar.length - 1;
    double d(String k, [double v = 0]) { final l = h[k] as List?; final x = l == null || idx >= l.length ? null : l[idx]; return (x as num?)?.toDouble() ?? v; }
    final sicaklik = d('temperature_2m', 15);
    return HavaNoktasi(
      konum: konum, zaman: zaman, mesafeKm: mesafeKm,
      sicaklikC: sicaklik, yagisMm: d('precipitation'), karCm: d('snowfall'), ruzgarKmh: d('wind_speed_10m'), ruzgarYonDeg: d('wind_direction_10m'),
      gorusM: d('visibility', 10000), havaKodu: d('weather_code').round(), yolSicaklikC: d('soil_temperature_0cm', sicaklik),
      bulut: d('cloud_cover'), bulutAlcak: d('cloud_cover_low'),
      yagisOlasilik: d('precipitation_probability', -1), karKalinlikCm: d('snow_depth') * 100, hamleKmh: d('wind_gusts_10m'),
    );
  }

  // ── özet / uyarı ────────────────────────────────────────────────────────────

  /// Yol durumu uyarı anahtarları (tekilleştirilmiş, önem sırasıyla): hava_uyari_buzlanma, hava_uyari_kar, hava_uyari_sis, hava_uyari_saganak.
  List<String> uyarilar(List<HavaNoktasi> l) {
    final s = <String>{};
    for (final h in l) {
      if (h.yolDurumu == 'buzlanma') s.add('hava_uyari_buzlanma');
      if (h.yolDurumu == 'kar') s.add('hava_uyari_kar');
      if (h.yolDurumu == 'sis' || (h.havaKodu >= 45 && h.havaKodu <= 48)) s.add('hava_uyari_sis');
      if (h.yagisMm >= 4 || (h.havaKodu >= 95) || h.havaKodu == 65 || h.havaKodu == 82) s.add('hava_uyari_saganak');
      if (h.ruzgarKmh >= 60) s.add('hava_uyari_ruzgar');
    }
    const sira = ['hava_uyari_buzlanma', 'hava_uyari_kar', 'hava_uyari_sis', 'hava_uyari_saganak', 'hava_uyari_ruzgar'];
    return sira.where(s.contains).toList();
  }

  /// WMO koduna metin anahtarı.
  static String kodAnahtari(int k) {
    if (k == 0) return 'hava_acik';
    if (k <= 2) return 'hava_az_bulutlu';
    if (k == 3) return 'hava_bulutlu';
    if (k <= 48) return 'hava_sis';
    if (k <= 57) return 'hava_ciseleme';
    if (k <= 67) return k >= 66 ? 'hava_dondurucu_yagmur' : 'hava_yagmur';
    if (k <= 77) return 'hava_kar';
    if (k <= 82) return 'hava_saganak';
    if (k <= 86) return 'hava_kar_saganak';
    return 'hava_firtina';
  }

  /// "Yağmur, 12°C, rüzgâr 25 km/h" biçiminde kısa özet.
  String ozet(HavaNoktasi h, String dil) {
    final s = metin(dil);
    final b = StringBuffer('${s[kodAnahtari(h.havaKodu)]}, ${h.sicaklikC.round()}°C');
    if (h.ruzgarKmh >= 20) b.write(', ${s['hava_ruzgar']} ${h.ruzgarKmh.round()} km/h');
    return b.toString();
  }

  /// Hava noktalarından ortalama yolculuk koşulu (tüketim modeline).
  static YolculukKosullari kosullar(List<HavaNoktasi> l, {int kisi = 1, double yukKg = 0, bool klima = true}) {
    if (l.isEmpty) return YolculukKosullari(kisi: kisi, yukKg: yukKg, klima: klima);
    double ort(double Function(HavaNoktasi) f) => l.fold<double>(0, (t, h) => t + f(h)) / l.length;
    return YolculukKosullari(kisi: kisi, yukKg: yukKg, klima: klima, sicaklikC: ort((h) => h.sicaklikC), ruzgarKmh: ort((h) => h.ruzgarKmh),
        ruzgarYonDeg: l.first.ruzgarYonDeg, yagisMm: ort((h) => h.yagisMm), karCm: ort((h) => h.karCm));
  }

  /// KD.hava köprü yükü.
  static Map<String, dynamic> kopru(List<HavaNoktasi> l, HavaNoktasi? guncel) => {
        'noktalar': l.map((h) => {'lat': h.konum.latitude, 'lng': h.konum.longitude, 'kod': h.havaKodu, 'yagis': h.yagisMm, 'kar': h.karCm, 'sicaklik': h.sicaklikC, 'yol': h.yolDurumu, 'ruzgar_kmh': h.ruzgarKmh, 'ruzgar_yon': h.ruzgarYonDeg, 'gorus_m': h.gorusM, 'bulut': h.bulut, 'bulut_alcak': h.bulutAlcak}).toList(),
        if (guncel != null) 'guncel': {'kod': guncel.havaKodu, 'yagis': guncel.yagisMm, 'kar': guncel.karCm, 'sicaklik': guncel.sicaklikC, 'ruzgar_kmh': guncel.ruzgarKmh, 'ruzgar_yon': guncel.ruzgarYonDeg, 'gorus_m': guncel.gorusM, 'bulut': guncel.bulut, 'bulut_alcak': guncel.bulutAlcak},
      };
}

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'hava_cz_tum': 'Tüm rota boyunca hava (nokta nokta)', 'hava_cz_yagis': 'yağış', 'hava_cz_olasilik': 'Yağış olasılığı', 'hava_cz_hadise': 'Yol üzerindeki hava olayları', 'hava_cz_yok': 'Yol boyunca yağış, kar, sis ya da kuvvetli rüzgâr beklenmiyor.', 'hava_cz_yerde': 'yerde', 'hava_cz_hamle': 'hamle', 'hava_cz_gorus': 'görüş', 'hava_cz_ayrinti': 'Ayrıntı', 'hava_cz_varis': 'Varış', 'hava_cz_kuru': 'Kuru', 'hava_cz_islak': 'Islak', 'hava_cz_kar': 'Kar', 'hava_cz_buzlanma': 'Buz', 'hava_cz_sis': 'Sis', 'hava_acik': 'Açık', 'hava_az_bulutlu': 'Az bulutlu', 'hava_bulutlu': 'Bulutlu', 'hava_sis': 'Sis', 'hava_ciseleme': 'Çiseleme', 'hava_yagmur': 'Yağmur', 'hava_dondurucu_yagmur': 'Dondurucu yağmur', 'hava_kar': 'Kar', 'hava_saganak': 'Sağanak', 'hava_kar_saganak': 'Kar sağanağı', 'hava_firtina': 'Fırtına', 'hava_ruzgar': 'rüzgâr',
      'hava_uyari_buzlanma': 'Buzlanma riski', 'hava_uyari_kar': 'Yolda kar', 'hava_uyari_sis': 'Sis, düşük görüş', 'hava_uyari_saganak': 'Şiddetli yağış', 'hava_uyari_ruzgar': 'Kuvvetli rüzgâr', 'hava_hedefte': 'Varışta hava', 'hava_yolda': 'Yol boyunca'},
    'en': {'hava_cz_tum': 'Weather along the whole route (point by point)', 'hava_cz_yagis': 'precipitation', 'hava_cz_olasilik': 'Chance of precipitation', 'hava_cz_hadise': 'Weather events on the route', 'hava_cz_yok': 'No rain, snow, fog or strong wind expected along the route.', 'hava_cz_yerde': 'on the ground', 'hava_cz_hamle': 'gusts', 'hava_cz_gorus': 'visibility', 'hava_cz_ayrinti': 'Details', 'hava_cz_varis': 'Arrival', 'hava_cz_kuru': 'Dry', 'hava_cz_islak': 'Wet', 'hava_cz_kar': 'Snow', 'hava_cz_buzlanma': 'Ice', 'hava_cz_sis': 'Fog', 'hava_acik': 'Clear', 'hava_az_bulutlu': 'Partly cloudy', 'hava_bulutlu': 'Cloudy', 'hava_sis': 'Fog', 'hava_ciseleme': 'Drizzle', 'hava_yagmur': 'Rain', 'hava_dondurucu_yagmur': 'Freezing rain', 'hava_kar': 'Snow', 'hava_saganak': 'Showers', 'hava_kar_saganak': 'Snow showers', 'hava_firtina': 'Thunderstorm', 'hava_ruzgar': 'wind',
      'hava_uyari_buzlanma': 'Ice risk', 'hava_uyari_kar': 'Snow on the road', 'hava_uyari_sis': 'Fog, low visibility', 'hava_uyari_saganak': 'Heavy rain', 'hava_uyari_ruzgar': 'Strong wind', 'hava_hedefte': 'Weather at arrival', 'hava_yolda': 'Along the route'},
    'de': {'hava_cz_tum': 'Wetter auf der ganzen Route (Punkt für Punkt)', 'hava_cz_yagis': 'Niederschlag', 'hava_cz_olasilik': 'Niederschlagswahrscheinlichkeit', 'hava_cz_hadise': 'Wetterereignisse auf der Route', 'hava_cz_yok': 'Kein Regen, Schnee, Nebel oder starker Wind auf der Route erwartet.', 'hava_cz_yerde': 'am Boden', 'hava_cz_hamle': 'Böen', 'hava_cz_gorus': 'Sicht', 'hava_cz_ayrinti': 'Details', 'hava_cz_varis': 'Ankunft', 'hava_cz_kuru': 'Trocken', 'hava_cz_islak': 'Nass', 'hava_cz_kar': 'Schnee', 'hava_cz_buzlanma': 'Eis', 'hava_cz_sis': 'Nebel', 'hava_acik': 'Klar', 'hava_az_bulutlu': 'Leicht bewölkt', 'hava_bulutlu': 'Bewölkt', 'hava_sis': 'Nebel', 'hava_ciseleme': 'Nieselregen', 'hava_yagmur': 'Regen', 'hava_dondurucu_yagmur': 'Gefrierender Regen', 'hava_kar': 'Schnee', 'hava_saganak': 'Schauer', 'hava_kar_saganak': 'Schneeschauer', 'hava_firtina': 'Gewitter', 'hava_ruzgar': 'Wind',
      'hava_uyari_buzlanma': 'Glatteisgefahr', 'hava_uyari_kar': 'Schnee auf der Straße', 'hava_uyari_sis': 'Nebel, schlechte Sicht', 'hava_uyari_saganak': 'Starkregen', 'hava_uyari_ruzgar': 'Starker Wind', 'hava_hedefte': 'Wetter bei Ankunft', 'hava_yolda': 'Entlang der Route'},
    'ru': {'hava_cz_tum': 'Погода по всему маршруту (по точкам)', 'hava_cz_yagis': 'осадки', 'hava_cz_olasilik': 'Вероятность осадков', 'hava_cz_hadise': 'Погодные явления на маршруте', 'hava_cz_yok': 'Дождя, снега, тумана и сильного ветра на маршруте не ожидается.', 'hava_cz_yerde': 'на земле', 'hava_cz_hamle': 'порывы', 'hava_cz_gorus': 'видимость', 'hava_cz_ayrinti': 'Подробнее', 'hava_cz_varis': 'Прибытие', 'hava_cz_kuru': 'Сухо', 'hava_cz_islak': 'Мокро', 'hava_cz_kar': 'Снег', 'hava_cz_buzlanma': 'Лёд', 'hava_cz_sis': 'Туман', 'hava_acik': 'Ясно', 'hava_az_bulutlu': 'Малооблачно', 'hava_bulutlu': 'Облачно', 'hava_sis': 'Туман', 'hava_ciseleme': 'Морось', 'hava_yagmur': 'Дождь', 'hava_dondurucu_yagmur': 'Ледяной дождь', 'hava_kar': 'Снег', 'hava_saganak': 'Ливень', 'hava_kar_saganak': 'Снегопад', 'hava_firtina': 'Гроза', 'hava_ruzgar': 'ветер',
      'hava_uyari_buzlanma': 'Риск гололёда', 'hava_uyari_kar': 'Снег на дороге', 'hava_uyari_sis': 'Туман, плохая видимость', 'hava_uyari_saganak': 'Сильный дождь', 'hava_uyari_ruzgar': 'Сильный ветер', 'hava_hedefte': 'Погода по прибытии', 'hava_yolda': 'По маршруту'},
    'nl': {'hava_cz_tum': 'Weer langs de hele route (punt voor punt)', 'hava_cz_yagis': 'neerslag', 'hava_cz_olasilik': 'Neerslagkans', 'hava_cz_hadise': 'Weer onderweg', 'hava_cz_yok': 'Geen regen, sneeuw, mist of harde wind verwacht langs de route.', 'hava_cz_yerde': 'op de grond', 'hava_cz_hamle': 'vlagen', 'hava_cz_gorus': 'zicht', 'hava_cz_ayrinti': 'Details', 'hava_cz_varis': 'Aankomst', 'hava_cz_kuru': 'Droog', 'hava_cz_islak': 'Nat', 'hava_cz_kar': 'Sneeuw', 'hava_cz_buzlanma': 'IJs', 'hava_cz_sis': 'Mist', 'hava_acik': 'Helder', 'hava_az_bulutlu': 'Licht bewolkt', 'hava_bulutlu': 'Bewolkt', 'hava_sis': 'Mist', 'hava_ciseleme': 'Motregen', 'hava_yagmur': 'Regen', 'hava_dondurucu_yagmur': 'IJzel', 'hava_kar': 'Sneeuw', 'hava_saganak': 'Buien', 'hava_kar_saganak': 'Sneeuwbuien', 'hava_firtina': 'Onweer', 'hava_ruzgar': 'wind',
      'hava_uyari_buzlanma': 'Kans op ijzel', 'hava_uyari_kar': 'Sneeuw op de weg', 'hava_uyari_sis': 'Mist, slecht zicht', 'hava_uyari_saganak': 'Zware regen', 'hava_uyari_ruzgar': 'Harde wind', 'hava_hedefte': 'Weer bij aankomst', 'hava_yolda': 'Langs de route'},
  });
}
