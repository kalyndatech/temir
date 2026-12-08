import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

class YerSonucu {
  final String ad, altBilgi;
  final LatLng konum;
  final String? tur;   // amenity:fuel, amenity:charging_station …
  const YerSonucu({required this.ad, this.altBilgi = '', required this.konum, this.tur});
}

/// Hedef arama: Photon (komoot, ücretsiz) → hata olursa Nominatim. En yakın benzinlik/şarj: Overpass → Photon.
class YerArama {
  YerArama._();
  static final instance = YerArama._();
  final _http = http.Client();
  static const _ua = {'User-Agent': 'KalyndaDrive/0.1 (mobile app)'};

  Future<List<YerSonucu>> ara(String q, {LatLng? yakin, String dil = 'en', int sinir = 6}) async {
    if (q.trim().length < 2) return const [];
    try {
      return await _photon(q, yakin: yakin, dil: dil, sinir: sinir);
    } catch (_) {
      try { return await _nominatim(q, dil: dil, sinir: sinir); } catch (_) { return const []; }
    }
  }

  /// En yakın akaryakıt / şarj istasyonları (5 km, sonra 15 km).
  Future<List<YerSonucu>> enYakin(LatLng k, {required bool sarj, String dil = 'en'}) async {
    final etiket = sarj ? 'charging_station' : 'fuel';
    for (final yaricap in [5000, 15000]) {
      try {
        final l = await _overpass(k, etiket, yaricap);
        if (l.isNotEmpty) return l;
      } catch (_) {}
    }
    try { return await _photon(sarj ? 'charging station' : 'fuel', yakin: k, dil: dil, sinir: 5, osmTag: 'amenity:$etiket'); } catch (_) { return const []; }
  }

  Future<List<YerSonucu>> _photon(String q, {LatLng? yakin, required String dil, required int sinir, String? osmTag}) async {
    // Photon dilleri: en, de, fr, it (diğerleri 400 verir)
    final lang = (dil == 'de') ? 'de' : 'en';
    final uri = Uri.https('photon.komoot.io', '/api/', {
      'q': q, 'lang': lang, 'limit': '$sinir',
      if (yakin != null) 'lat': yakin.latitude.toStringAsFixed(5),
      if (yakin != null) 'lon': yakin.longitude.toStringAsFixed(5),
      'osm_tag': ?osmTag,
    });
    final r = await _http.get(uri, headers: _ua).timeout(const Duration(seconds: 10));
    if (r.statusCode != 200) throw Exception('photon ${r.statusCode}');
    final j = jsonDecode(utf8.decode(r.bodyBytes)) as Map<String, dynamic>;
    final out = <YerSonucu>[];
    for (final f in (j['features'] as List? ?? const [])) {
      final p = (f as Map<String, dynamic>)['properties'] as Map<String, dynamic>;
      final c = (f['geometry'] as Map<String, dynamic>)['coordinates'] as List;
      final ad = (p['name'] as String?) ?? (p['street'] as String?) ?? (p['city'] as String?) ?? q;
      final alt = [p['street'], p['housenumber'], p['district'], p['city'], p['state'], p['country']].whereType<String>().where((x) => x != ad).join(', ');
      out.add(YerSonucu(ad: ad, altBilgi: alt, konum: LatLng((c[1] as num).toDouble(), (c[0] as num).toDouble()), tur: p['osm_key'] != null ? '${p['osm_key']}:${p['osm_value']}' : null));
    }
    return out;
  }

  Future<List<YerSonucu>> _nominatim(String q, {required String dil, required int sinir}) async {
    final uri = Uri.https('nominatim.openstreetmap.org', '/search', {'q': q, 'format': 'jsonv2', 'limit': '$sinir', 'accept-language': dil});
    final r = await _http.get(uri, headers: _ua).timeout(const Duration(seconds: 10));
    if (r.statusCode != 200) throw Exception('nominatim ${r.statusCode}');
    final l = jsonDecode(utf8.decode(r.bodyBytes)) as List;
    return [
      for (final e in l.cast<Map<String, dynamic>>())
        YerSonucu(
          ad: ((e['name'] as String?)?.isNotEmpty ?? false) ? e['name'] as String : ((e['display_name'] as String).split(',').first),
          altBilgi: (e['display_name'] as String),
          konum: LatLng(double.parse(e['lat'] as String), double.parse(e['lon'] as String)),
          tur: e['category'] != null ? '${e['category']}:${e['type']}' : null,
        ),
    ];
  }

  Future<List<YerSonucu>> _overpass(LatLng k, String etiket, int yaricap) async {
    final q = '[out:json][timeout:12];nwr(around:$yaricap,${k.latitude},${k.longitude})[amenity=$etiket];out center 12;';
    final r = await _http.post(Uri.parse('https://overpass-api.de/api/interpreter'), headers: _ua, body: {'data': q}).timeout(const Duration(seconds: 15));
    if (r.statusCode != 200) throw Exception('overpass ${r.statusCode}');
    final j = jsonDecode(utf8.decode(r.bodyBytes)) as Map<String, dynamic>;
    final out = <YerSonucu>[];
    for (final e in (j['elements'] as List? ?? const []).cast<Map<String, dynamic>>()) {
      final lat = (e['lat'] ?? (e['center'] as Map?)?['lat']) as num?;
      final lon = (e['lon'] ?? (e['center'] as Map?)?['lon']) as num?;
      if (lat == null || lon == null) continue;
      final t = (e['tags'] as Map?)?.cast<String, dynamic>() ?? const {};
      final ad = (t['name'] as String?) ?? (t['brand'] as String?) ?? (t['operator'] as String?) ?? (etiket == 'fuel' ? 'Fuel' : 'Charging');
      out.add(YerSonucu(ad: ad, altBilgi: (t['addr:street'] as String?) ?? '', konum: LatLng(lat.toDouble(), lon.toDouble()), tur: 'amenity:$etiket'));
    }
    out.sort((a, b) => const Distance().as(LengthUnit.Meter, k, a.konum).compareTo(const Distance().as(LengthUnit.Meter, k, b.konum)));
    return out;
  }
}
