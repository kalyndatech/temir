import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

import '../ortak/metinler.dart';
import '../yakit/tuketim_modeli.dart';
import '../yakit/yukseklik_servisi.dart';
import 'geo.dart';

/// Valhalla uç noktası. `--dart-define=ROTA_API=https://...` yoksa herkese açık geliştirme sunucusu
/// (yalnız geliştirme; canlıda kendi Valhalla sunucumuz).
const kRotaApi = String.fromEnvironment('ROTA_API', defaultValue: 'https://valhalla1.openstreetmap.de');

/// Valhalla dil kodları.
const _valhallaDil = {'tr': 'tr-TR', 'en': 'en-US', 'de': 'de-DE', 'ru': 'ru-RU', 'nl': 'nl-NL'};

class RotaHatasi implements Exception {
  final String mesaj;
  RotaHatasi(this.mesaj);
  @override
  String toString() => mesaj;
}

/// Rota seçenekleri (sesli komutla değişir: "otoyoldan kaçın", "ücretli yoldan kaçın").
class RotaSecenekleri {
  final bool otoyolKacin, ucretliKacin, feribotKacin;
  const RotaSecenekleri({this.otoyolKacin = false, this.ucretliKacin = false, this.feribotKacin = false});
  RotaSecenekleri copyWith({bool? otoyolKacin, bool? ucretliKacin, bool? feribotKacin}) =>
      RotaSecenekleri(otoyolKacin: otoyolKacin ?? this.otoyolKacin, ucretliKacin: ucretliKacin ?? this.ucretliKacin, feribotKacin: feribotKacin ?? this.feribotKacin);
}

/// Şerit bilgisi (Valhalla `lanes`): yon bit maskesi, gecerli = bu manevra için kullanılabilir, aktif = önerilen.
class Serit {
  final int yonler;
  final bool gecerli, aktif;
  const Serit({required this.yonler, this.gecerli = false, this.aktif = false});
  Map<String, dynamic> toJson() => {'yon': yonler, 'gecerli': gecerli, 'aktif': aktif};
}

class Manevra {
  final int tur;                       // Valhalla type
  final String metin;                  // instruction
  final String sesliOn;                // verbal_pre_transition_instruction
  final String sesliSonra;             // verbal_post_transition_instruction
  final String sesliUyari;             // verbal_transition_alert_instruction
  final double uzunlukKm;
  final int sureSn;
  final int basIdx, sonIdx;            // shape indeksleri
  final List<String> sokaklar;
  final List<Serit> seritler;
  final int? donelCikis;               // roundabout_exit_count
  final bool coklu;                    // verbal_multi_cue: hemen ardından ikinci manevra
  /// Dönüş açısı (derece, sağ +, sol −); şekilden hesaplanır.
  final double aciDeg;
  /// Şerit sayısı ve gidilecek şerit indeksleri (soldan 0). Valhalla lanes yoksa yönden türetilir.
  final int seritSayisi;
  final List<int> gidilecekSerit;
  const Manevra({required this.tur, required this.metin, this.sesliOn = '', this.sesliSonra = '', this.sesliUyari = '', required this.uzunlukKm,
      required this.sureSn, required this.basIdx, required this.sonIdx, this.sokaklar = const [], this.seritler = const [], this.donelCikis,
      this.coklu = false, this.aciDeg = 0, this.seritSayisi = 2, this.gidilecekSerit = const [0, 1]});

  Manevra copyWith({double? aciDeg, int? seritSayisi, List<int>? gidilecekSerit}) => Manevra(
      tur: tur, metin: metin, sesliOn: sesliOn, sesliSonra: sesliSonra, sesliUyari: sesliUyari, uzunlukKm: uzunlukKm, sureSn: sureSn, basIdx: basIdx, sonIdx: sonIdx,
      sokaklar: sokaklar, seritler: seritler, donelCikis: donelCikis, coklu: coklu, aciDeg: aciDeg ?? this.aciDeg, seritSayisi: seritSayisi ?? this.seritSayisi,
      gidilecekSerit: gidilecekSerit ?? this.gidilecekSerit);

  /// Yön: 'sol' | 'sag' | 'duz' (şerit türetme ve sesli şerit ipucu için).
  String get yon { final t = turAdi; if (t.contains('sol')) return 'sol'; if (t.contains('sag')) return 'sag'; return 'duz'; }

  String get sokak => sokaklar.isEmpty ? '' : sokaklar.first;
  bool get varis => tur >= 4 && tur <= 6;

  /// Köprü/simge için normalleştirilmiş tür.
  String get turAdi => switch (tur) {
        1 || 2 || 3 => 'baslangic',
        4 || 5 || 6 => 'varis',
        7 || 8 || 22 => 'duz',
        9 || 23 => 'hafif_sag',
        10 => 'sag',
        11 => 'keskin_sag',
        12 => 'u_donus_sag',
        13 => 'u_donus_sol',
        14 => 'keskin_sol',
        15 => 'sol',
        16 || 24 => 'hafif_sol',
        17 => 'rampa_duz',
        18 || 20 => 'rampa_sag',
        19 || 21 => 'rampa_sol',
        25 || 37 || 38 => 'birles',
        26 => 'donel_giris',
        27 => 'donel_cikis',
        28 || 29 => 'feribot',
        _ => 'duz',
      };

  Map<String, dynamic> toKopru(int idx) => {
        'idx': basIdx, 'sira': idx, 'tur': turAdi, 'valhallaTur': tur, 'metin': metin, 'sokak': sokak, 'aci': aciDeg.round(),
        'serit': seritler.isNotEmpty ? seritler.map((s) => s.toJson()).toList() : [for (var i = 0; i < seritSayisi; i++) {'yon': 0, 'gecerli': gidilecekSerit.contains(i), 'aktif': gidilecekSerit.contains(i)}],
        'serit_sayisi': seritSayisi, 'gidilecek_serit': gidilecekSerit,
      };
}

/// Manevra olmayan ama yön değişimi >25° olan yol kıvrımı (yolu kaçırmamak için 100 m kala uyarı).
class Kivrim {
  final int idx;          // shape indeksi
  final double yolM;      // rota başından
  final double aciDeg;    // sağ +, sol −
  final bool kavsak;      // 60 m içinde "düz devam" manevrası var
  const Kivrim({required this.idx, required this.yolM, required this.aciDeg, this.kavsak = false});
}

class Rota {
  final List<LatLng> sekil;
  final List<double> kumulatifM;       // sekil ile aynı uzunluk
  final List<Manevra> manevralar;
  final List<Kivrim> kivrimlar;
  final double mesafeKm;
  final int sureSn;
  final RotaSecenekleri secenekler;
  final bool alternatif;
  final String? ozetAd;                // Valhalla summary'de yoksa en uzun sokak
  const Rota({required this.sekil, required this.kumulatifM, required this.manevralar, required this.mesafeKm, required this.sureSn,
      required this.secenekler, this.alternatif = false, this.ozetAd, this.kivrimlar = const []});

  LatLng get hedef => sekil.last;
  DateTime varis([DateTime? simdi]) => (simdi ?? DateTime.now()).add(Duration(seconds: sureSn));

  /// Manevra başına tüketim segmenti; [yukseklikler] manevra başlangıç noktaları + hedef için (manevralar.length+1 adet) ya da null.
  List<RotaSegmenti> segmentler([List<double>? yukseklikler]) {
    final out = <RotaSegmenti>[];
    for (var i = 0; i < manevralar.length; i++) {
      final m = manevralar[i];
      if (m.uzunlukKm <= 0) continue;
      final hiz = m.sureSn > 0 ? m.uzunlukKm / m.sureSn * 3600 : 50.0;
      final dh = yukseklikler != null && i + 1 < yukseklikler.length ? yukseklikler[i + 1] - yukseklikler[i] : 0.0;
      final a = sekil[m.basIdx.clamp(0, sekil.length - 1)], b = sekil[m.sonIdx.clamp(0, sekil.length - 1)];
      out.add(RotaSegmenti(mesafeKm: m.uzunlukKm, hizKmh: hiz.clamp(5, 140), yukseklikFarkiM: dh, yonDeg: Geo.kerteriz(a, b)));
    }
    return out;
  }

  /// Her manevranın başlangıç noktası + hedef (yükseklik sorgusu için).
  List<LatLng> manevraNoktalari() => [for (final m in manevralar) sekil[m.basIdx.clamp(0, sekil.length - 1)], sekil.last];

  Map<String, dynamic> toKopru() => {
        'koordinatlar': sekil.map((p) => [p.latitude, p.longitude]).toList(),
        'manevralar': [for (var i = 0; i < manevralar.length; i++) manevralar[i].toKopru(i)],
        'varis_ms': varis().millisecondsSinceEpoch,
      };
}

/// Hız sınırı katmanı (`/trace_attributes` edge.speed_limit). Kenar = sekil[bas..son] parça aralığı, km/h (0 = bilinmiyor).
class HizSinirlari {
  final List<LatLng> sekil;
  final List<({int bas, int son, int kmh})> kenarlar;
  const HizSinirlari(this.sekil, this.kenarlar);

  /// Konuma en yakın kenarın sınırı (80 m içinde); yoksa null.
  int? sinir(LatLng p) {
    var enUzak = 80.0;
    int? sonuc;
    for (final k in kenarlar) {
      if (k.kmh <= 0) continue;
      for (var i = k.bas; i < k.son && i + 1 < sekil.length; i++) {
        final (n, _) = Geo.parcayaEnYakin(p, sekil[i], sekil[i + 1]);
        final d = Geo.mesafeM(p, n);
        if (d < enUzak) { enUzak = d; sonuc = k.kmh; }
      }
    }
    return sonuc;
  }
}

/// Valhalla istemcisi: rota (alternatifli), hız sınırları, yükseklikli segmentler.
class RotaServisi {
  RotaServisi._() { _metinleriKaydet(); }
  static final instance = RotaServisi._();
  final _http = http.Client();

  Map<String, dynamic> _konum(LatLng p, {double? yon}) => {'lat': p.latitude, 'lon': p.longitude, if (yon != null) 'heading': yon.round(), if (yon != null) 'heading_tolerance': 60};

  /// Rota hesabı; ilk eleman ana rota, kalanlar alternatif (en çok 2).
  Future<List<Rota>> hesapla(LatLng bas, LatLng hedef, {required String dil, RotaSecenekleri secenekler = const RotaSecenekleri(), double? yonDeg, int alternatif = 2}) async {
    final govde = {
      'locations': [_konum(bas, yon: yonDeg), _konum(hedef)],
      'costing': 'auto',
      'costing_options': {
        'auto': {
          'use_highways': secenekler.otoyolKacin ? 0 : 1.0,
          'use_tolls': secenekler.ucretliKacin ? 0 : 1.0,
          'use_ferry': secenekler.feribotKacin ? 0 : 0.5,
          // akıllı rota (Serkan 7 Ara: "ana yol tamam ama kısa yolu da önceliğe al"): Valhalla maliyeti %80 süre + %20 mesafe →
          // ana yol yine öne çıkar, ama belirgin kısa bağlantı varsa kısa yol seçilir (0 = yalnız süre, 1 = yalnız mesafe)
          'use_distance': 0.2,
        }
      },
      'directions_options': {'language': _valhallaDil[dil] ?? 'en-US', 'units': 'kilometers'},
      'alternates': alternatif,
      'shape_format': 'polyline6',
      'id': 'kd',
    };
    final json = await _gonder('/route', govde, dil);
    final rotalar = <Rota>[];
    final ana = _rotaCoz(json['trip'] as Map<String, dynamic>?, secenekler, false);
    if (ana == null) throw RotaHatasi(metin(dil)['rota_bulunamadi']!);
    rotalar.add(ana);
    for (final a in (json['alternates'] as List? ?? const [])) {
      final r = _rotaCoz((a as Map<String, dynamic>)['trip'] as Map<String, dynamic>?, secenekler, true);
      if (r != null) rotalar.add(r);
    }
    return rotalar;
  }

  /// Yeniden rotada akıllı seçim (7 Ara): Valhalla'nın ana + alternatif rotaları puanlanır, en düşük puanlı seçilir.
  /// Puan = süre (sn) + 25 sn/km (kısa yol önceliği) + aracın girdiği yolu sürdürmeyen başlangıç cezası:
  /// ilk 300 m'de U dönüşü +180 sn; ilk 80 m'nin yönü gidiş yönüne > 100° ters +120 sn. Böylece sürücü "yanlış" saptığı
  /// yolu sürdürebiliyorsa geri döndürülmez; ana yolu kısaltan bağlantı varsa o seçilir.
  static Rota enIyiYenidenRota(List<Rota> l, {double? yonDeg}) {
    if (l.length == 1) return l.first;
    double puan(Rota r) {
      var p = r.sureSn + r.mesafeKm * 25;
      for (final m in r.manevralar) {
        if (r.kumulatifM[m.basIdx.clamp(0, r.sekil.length - 1)] > 300) break;
        if (m.tur == 12 || m.tur == 13) { p += 180; break; }
      }
      if (yonDeg != null) {
        var j = 1;
        while (j < r.sekil.length - 1 && r.kumulatifM[j] < 80) { j++; }
        if (Geo.aciFarki(Geo.kerteriz(r.sekil.first, r.sekil[j]), yonDeg).abs() > 100) p += 120;
      }
      return p;
    }
    return l.reduce((a, b) => puan(b) < puan(a) ? b : a);
  }

  Rota? _rotaCoz(Map<String, dynamic>? trip, RotaSecenekleri sec, bool alternatif) {
    if (trip == null) return null;
    final legs = trip['legs'] as List? ?? const [];
    if (legs.isEmpty) return null;
    final sekil = <LatLng>[];
    final manevralar = <Manevra>[];
    for (final l in legs) {
      final leg = l as Map<String, dynamic>;
      final ofset = sekil.isEmpty ? 0 : sekil.length - 1;
      final parca = Geo.polylineCoz(leg['shape'] as String? ?? '');
      sekil.addAll(sekil.isEmpty ? parca : parca.skip(1));
      for (final mm in (leg['maneuvers'] as List? ?? const [])) {
        final m = mm as Map<String, dynamic>;
        manevralar.add(Manevra(
          tur: (m['type'] as num?)?.toInt() ?? 0,
          metin: (m['instruction'] as String?) ?? '',
          sesliOn: (m['verbal_pre_transition_instruction'] as String?) ?? '',
          sesliSonra: (m['verbal_post_transition_instruction'] as String?) ?? '',
          sesliUyari: (m['verbal_transition_alert_instruction'] as String?) ?? '',
          uzunlukKm: (m['length'] as num?)?.toDouble() ?? 0,
          sureSn: (m['time'] as num?)?.round() ?? 0,
          basIdx: ((m['begin_shape_index'] as num?)?.toInt() ?? 0) + ofset,
          sonIdx: ((m['end_shape_index'] as num?)?.toInt() ?? 0) + ofset,
          sokaklar: ((m['street_names'] as List?) ?? const []).cast<String>(),
          donelCikis: (m['roundabout_exit_count'] as num?)?.toInt(),
          coklu: m['verbal_multi_cue'] == true,
          seritler: [
            for (final s in (m['lanes'] as List? ?? const []))
              Serit(yonler: ((s as Map)['directions'] as num?)?.toInt() ?? 0, gecerli: (s['valid'] as num?) == 1 || s['valid'] == true, aktif: (s['active'] as num?) == 1 || s['active'] == true),
          ],
        ));
      }
    }
    if (sekil.length < 2) return null;
    final kum = Geo.kumulatif(sekil);
    for (var i = 0; i < manevralar.length; i++) {
      final m = manevralar[i];
      final aci = _donusAcisi(sekil, kum, m.basIdx);
      int sayi; List<int> gidilecek;
      if (m.seritler.isNotEmpty) {
        sayi = m.seritler.length;
        gidilecek = [for (var k = 0; k < sayi; k++) if (m.seritler[k].aktif) k];
        if (gidilecek.isEmpty) gidilecek = [for (var k = 0; k < sayi; k++) if (m.seritler[k].gecerli) k];
        if (gidilecek.isEmpty) gidilecek = [for (var k = 0; k < sayi; k++) k];
      } else {
        sayi = 2;
        gidilecek = switch (m.yon) { 'sag' => [1], 'sol' => [0], _ => [0, 1] };
      }
      manevralar[i] = m.copyWith(aciDeg: aci, seritSayisi: sayi, gidilecekSerit: gidilecek);
    }
    final kivrimlar = _kivrimlar(sekil, kum, manevralar);
    final ozet = trip['summary'] as Map<String, dynamic>? ?? const {};
    String? ad;
    var enUzun = 0.0;
    for (final m in manevralar) {
      if (m.sokaklar.isNotEmpty && m.uzunlukKm > enUzun) { enUzun = m.uzunlukKm; ad = m.sokaklar.first; }
    }
    return Rota(
      sekil: sekil, kumulatifM: kum, manevralar: manevralar, kivrimlar: kivrimlar,
      mesafeKm: (ozet['length'] as num?)?.toDouble() ?? manevralar.fold(0.0, (t, m) => t + m.uzunlukKm),
      sureSn: (ozet['time'] as num?)?.round() ?? manevralar.fold(0, (t, m) => t + m.sureSn),
      secenekler: sec, alternatif: alternatif, ozetAd: ad,
    );
  }

  /// Noktadan ~20 m öncesi ve ~20 m sonrası kerterizleri arasındaki fark (sağ +, sol −).
  static double _donusAcisi(List<LatLng> sekil, List<double> kum, int idx) {
    if (idx <= 0 || idx >= sekil.length - 1) return 0;
    final once = Geo.yoldaNokta(sekil, kum, kum[idx] - 20);
    final sonra = Geo.yoldaNokta(sekil, kum, kum[idx] + 20);
    if (Geo.mesafeM(once, sekil[idx]) < 2 || Geo.mesafeM(sonra, sekil[idx]) < 2) return 0;
    return Geo.aciFarki(Geo.kerteriz(once, sekil[idx]), Geo.kerteriz(sekil[idx], sonra));
  }

  /// Manevra olmayan kıvrımlar: ardışık parçalar arasında >25° yön değişimi (10 m'den kısa parçalar birleştirilir),
  /// manevra noktasına 40 m'den yakınsa atlanır; "düz devam" manevrasına 60 m içindeyse kavşak işaretlenir.
  static List<Kivrim> _kivrimlar(List<LatLng> sekil, List<double> kum, List<Manevra> manevralar) {
    final out = <Kivrim>[];
    final manevraYol = [for (final m in manevralar) kum[m.basIdx.clamp(0, kum.length - 1)]];
    final duzYol = [for (final m in manevralar) if (m.turAdi == 'duz' && m.tur != 1) kum[m.basIdx.clamp(0, kum.length - 1)]];
    var i = 1;
    while (i < sekil.length - 1) {
      // 10 m'lik pencere: önce / sonra kerterizi
      var o = i; while (o > 0 && kum[i] - kum[o] < 10) { o--; }
      var n = i; while (n < sekil.length - 1 && kum[n] - kum[i] < 10) { n++; }
      final aci = Geo.aciFarki(Geo.kerteriz(sekil[o], sekil[i]), Geo.kerteriz(sekil[i], sekil[n]));
      if (aci.abs() >= 25) {
        final yol = kum[i];
        final manevraYakin = manevraYol.any((y) => (y - yol).abs() < 40);
        if (!manevraYakin && (out.isEmpty || yol - out.last.yolM > 60)) {
          out.add(Kivrim(idx: i, yolM: yol, aciDeg: aci, kavsak: duzYol.any((y) => (y - yol).abs() < 60)));
        }
        i = n; // aynı kıvrımı tekrar saymamak için pencereyi atla
        continue;
      }
      i++;
    }
    return out;
  }

  /// Hız sınırları (`/trace_attributes`, map_snap). Sunucu desteklemiyorsa null.
  Future<HizSinirlari?> hizSinirlari(Rota r, String dil) async {
    try {
      final sekil = Geo.seyrelt(r.sekil, 1500);
      final govde = {
        'shape': sekil.map((p) => {'lat': p.latitude, 'lon': p.longitude}).toList(),
        'costing': 'auto',
        'shape_match': 'map_snap',
        'shape_format': 'polyline6',
        'filters': {'attributes': ['edge.speed_limit', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape'], 'action': 'include'},
      };
      final json = await _gonder('/trace_attributes', govde, dil);
      final eslenen = Geo.polylineCoz((json['shape'] as String?) ?? '');
      if (eslenen.length < 2) return null;
      final kenarlar = <({int bas, int son, int kmh})>[];
      for (final e in (json['edges'] as List? ?? const [])) {
        final k = e as Map<String, dynamic>;
        final sl = k['speed_limit'];
        final kmh = sl is num ? sl.toInt() : (sl == 'unlimited' ? 130 : 0);
        kenarlar.add((bas: (k['begin_shape_index'] as num?)?.toInt() ?? 0, son: (k['end_shape_index'] as num?)?.toInt() ?? 0, kmh: kmh));
      }
      return HizSinirlari(eslenen, kenarlar);
    } catch (_) {
      return null;
    }
  }

  /// Tüketim segmentleri (Open-Meteo yükseklik ile); yükseklik alınamazsa düz varsayılır.
  Future<List<RotaSegmenti>> segmentler(Rota r) async {
    List<double>? y;
    try {
      y = await YukseklikServisi.instance.yukseklikler(r.manevraNoktalari());
    } catch (_) {}
    return r.segmentler(y);
  }

  Future<Map<String, dynamic>> _gonder(String yol, Map<String, dynamic> govde, String dil) async {
    final s = metin(dil);
    http.Response r;
    try {
      r = await _http.post(Uri.parse('$kRotaApi$yol'), headers: {'Content-Type': 'application/json', 'User-Agent': 'KalyndaDrive/0.1'}, body: jsonEncode(govde)).timeout(const Duration(seconds: 25));
    } catch (_) {
      throw RotaHatasi(s['rota_ag_hatasi']!);
    }
    Map<String, dynamic> json;
    try { json = jsonDecode(utf8.decode(r.bodyBytes)) as Map<String, dynamic>; } catch (_) { throw RotaHatasi(s['rota_sunucu_hatasi']!); }
    if (r.statusCode != 200) {
      final kod = (json['error_code'] as num?)?.toInt();
      throw RotaHatasi(switch (kod) { 171 || 170 || 442 || 443 => s['rota_yol_bulunamadi']!, 154 || 150 => s['rota_cok_uzun']!, _ => '${s['rota_sunucu_hatasi']} (${json['error'] ?? r.statusCode})' });
    }
    return json;
  }
}

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'rota_bulunamadi': 'Rota bulunamadı.', 'rota_ag_hatasi': 'Rota sunucusuna ulaşılamadı. Bağlantınızı kontrol edin.', 'rota_sunucu_hatasi': 'Rota sunucusu hata verdi.', 'rota_yol_bulunamadi': 'Bu noktalar arasında araç yolu bulunamadı.', 'rota_cok_uzun': 'Rota çok uzun; daha yakın bir hedef seçin.'},
    'en': {'rota_bulunamadi': 'No route found.', 'rota_ag_hatasi': 'Could not reach the routing server. Check your connection.', 'rota_sunucu_hatasi': 'The routing server returned an error.', 'rota_yol_bulunamadi': 'No drivable road found between these points.', 'rota_cok_uzun': 'Route is too long; choose a closer destination.'},
    'de': {'rota_bulunamadi': 'Keine Route gefunden.', 'rota_ag_hatasi': 'Routing-Server nicht erreichbar. Prüfen Sie Ihre Verbindung.', 'rota_sunucu_hatasi': 'Der Routing-Server hat einen Fehler gemeldet.', 'rota_yol_bulunamadi': 'Zwischen diesen Punkten wurde keine befahrbare Straße gefunden.', 'rota_cok_uzun': 'Route zu lang; wählen Sie ein näheres Ziel.'},
    'ru': {'rota_bulunamadi': 'Маршрут не найден.', 'rota_ag_hatasi': 'Сервер маршрутов недоступен. Проверьте подключение.', 'rota_sunucu_hatasi': 'Сервер маршрутов вернул ошибку.', 'rota_yol_bulunamadi': 'Между этими точками нет проезжей дороги.', 'rota_cok_uzun': 'Маршрут слишком длинный; выберите более близкую цель.'},
    'nl': {'rota_bulunamadi': 'Geen route gevonden.', 'rota_ag_hatasi': 'Routeserver niet bereikbaar. Controleer uw verbinding.', 'rota_sunucu_hatasi': 'De routeserver gaf een fout.', 'rota_yol_bulunamadi': 'Geen berijdbare weg gevonden tussen deze punten.', 'rota_cok_uzun': 'Route te lang; kies een dichterbij gelegen bestemming.'},
  });
}
