import 'package:sqflite/sqflite.dart';

import 'package:latlong2/latlong.dart';

import '../istatistik/yolculuk_ozeti.dart';
import '../modeller/yolculuk.dart';
import '../yakit/yukseklik_servisi.dart';
import 'veritabani.dart';

/// Yolculuk deposu: `yolculuk` + `iz` tabloları.
/// İz noktası alanları: zaman (ms), lat, lng, hiz (km/h), yon (derece), irtifa (m), tuketim_anlik (L ya da kWh/100km), yakit_kalan (L/kWh).
class YolculukDeposu {
  YolculukDeposu._();
  static final instance = YolculukDeposu._();

  Future<Database> get _db => Veritabani.instance.db;

  Future<List<Yolculuk>> hepsi({int? aracId}) async {
    final r = await (await _db).query('yolculuk',
        where: aracId == null ? null : 'arac_id=?', whereArgs: aracId == null ? null : [aracId], orderBy: 'baslangic DESC');
    return r.map(Yolculuk.fromMap).toList();
  }

  /// Verilen aralıktaki (ms) bitmiş yolculuklar.
  Future<List<Yolculuk>> aralik(DateTime bas, DateTime son, {int? aracId}) async {
    final w = StringBuffer('baslangic>=? AND baslangic<=?');
    final args = <Object>[bas.millisecondsSinceEpoch, son.millisecondsSinceEpoch];
    if (aracId != null) { w.write(' AND arac_id=?'); args.add(aracId); }
    final r = await (await _db).query('yolculuk', where: w.toString(), whereArgs: args, orderBy: 'baslangic DESC');
    return r.map(Yolculuk.fromMap).toList();
  }

  Future<Yolculuk?> bul(int id) async {
    final r = await (await _db).query('yolculuk', where: 'id=?', whereArgs: [id], limit: 1);
    return r.isEmpty ? null : Yolculuk.fromMap(r.first);
  }

  /// Ekler ya da günceller (id varsa).
  Future<Yolculuk> kaydet(Yolculuk y) async {
    final d = await _db;
    final m = y.toMap()..remove('id');
    if (y.id == null) {
      final id = await d.insert('yolculuk', m);
      return Yolculuk.fromMap({...y.toMap(), 'id': id});
    }
    await d.update('yolculuk', m, where: 'id=?', whereArgs: [y.id]);
    return y;
  }

  Future<void> sil(int id) async {
    final d = await _db;
    await d.delete('iz', where: 'yolculuk_id=?', whereArgs: [id]);
    await d.delete('hava_kayit', where: 'yolculuk_id=?', whereArgs: [id]);
    await d.delete('yolculuk', where: 'id=?', whereArgs: [id]);
  }

  /// Tek iz noktası ekler. `nokta` anahtarları: zaman, lat, lng, hiz, yon, irtifa, tuketim_anlik, yakit_kalan (eksikler null).
  Future<void> izEkle(int yolculukId, Map<String, dynamic> nokta) async {
    await (await _db).insert('iz', {
      'yolculuk_id': yolculukId,
      'zaman': nokta['zaman'] ?? DateTime.now().millisecondsSinceEpoch,
      'lat': nokta['lat'], 'lng': nokta['lng'], 'hiz': nokta['hiz'], 'yon': nokta['yon'], 'irtifa': nokta['irtifa'],
      'tuketim_anlik': nokta['tuketim_anlik'], 'yakit_kalan': nokta['yakit_kalan'],
      'sicaklik': nokta['sicaklik'], 'egim': nokta['egim'], 'ivme': nokta['ivme'], 'asim': nokta['asim'],
      'dogruluk': nokta['dogruluk'], 'irtifa_dogruluk': nokta['irtifa_dogruluk'], 'hiz_ham': nokta['hiz_ham'], 'hiz_dogruluk': nokta['hiz_dogruluk'],
      'yon_dogruluk': nokta['yon_dogruluk'], 'gps_zaman': nokta['gps_zaman'], 'kaynak': nokta['kaynak'],
    });
  }

  /// Open-Meteo kaydı: [tur] 'rota' (yola çıkarken güzergâh tahmini, varış zamanına göre) ya da 'anlik' (yolda, konumda).
  Future<void> havaEkle(int yolculukId, String tur, HavaNoktasi h, {DateTime? zaman}) async {
    await (await _db).insert('hava_kayit', {'yolculuk_id': yolculukId, 'zaman': (zaman ?? DateTime.now()).millisecondsSinceEpoch, 'tur': tur, ...h.kayit()});
  }

  Future<List<Map<String, dynamic>>> hava(int yolculukId) async =>
      (await _db).query('hava_kayit', where: 'yolculuk_id=?', whereArgs: [yolculukId], orderBy: 'tur DESC, zaman ASC, mesafe_km ASC');

  /// Yolculuk bitince: iz noktalarına arazi yüksekliği (Terrarium; GPS irtifası gürültülü) yazılır, özet hesaplanıp kaydedilir.
  Future<Yolculuk?> ozetCikar(int id) async {
    final y = await bul(id);
    if (y == null) return null;
    var noktalar = [for (final r in await iz(id)) Map<String, dynamic>.from(r)];
    if (noktalar.length >= 2 && noktalar.any((r) => r['yukseklik'] == null && r['lat'] != null)) {
      try {
        final konumlar = [for (final r in noktalar) LatLng((r['lat'] as num?)?.toDouble() ?? 0, (r['lng'] as num?)?.toDouble() ?? 0)];
        final dem = await YukseklikServisi.instance.yukseklikler(konumlar).timeout(const Duration(seconds: 40));
        final d = await _db;
        final b = d.batch();
        for (var i = 0; i < noktalar.length; i++) {
          if (noktalar[i]['lat'] == null || dem[i] == 0) continue;
          noktalar[i]['yukseklik'] = dem[i];
          b.update('iz', {'yukseklik': dem[i]}, where: 'yolculuk_id=? AND zaman=?', whereArgs: [id, noktalar[i]['zaman']]);
        }
        await b.commit(noResult: true);
      } catch (_) {/* çevrimdışı: GPS irtifasıyla devam */}
    }
    final o = YolculukOzeti.hesapla(noktalar, yakitBaslangic: y.yakitBaslangic > 0 ? y.yakitBaslangic : null);
    return kaydet(y.kopya(ozet: o.toMap()));
  }

  /// Uygulama yolculuk sürerken kapanırsa (bitis boş): son iz noktasıyla kapatılır; iz yoksa kayıt silinir.
  Future<void> yarimKalanlariKapat() async {
    final d = await _db;
    for (final r in await d.query('yolculuk', where: 'bitis IS NULL')) {
      final y = Yolculuk.fromMap(r);
      final noktalar = await iz(y.id!);
      if (noktalar.length < 2) { await sil(y.id!); continue; }
      final o = YolculukOzeti.hesapla(noktalar, yakitBaslangic: y.yakitBaslangic > 0 ? y.yakitBaslangic : null);
      await kaydet(y.kopya(
        bitis: DateTime.fromMillisecondsSinceEpoch(noktalar.last['zaman'] as int), mesafeKm: o.mesafeKm, sureSn: o.sureSn,
        ortHizKmh: o.hareketOrtHizKmh, azamiHizKmh: o.azamiHizKmh, gercekTuketim: o.tuketim, yakitBitis: o.yakitSon,
      ));
      await ozetCikar(y.id!);
    }
  }

  Future<List<Map<String, dynamic>>> iz(int yolculukId) async =>
      (await _db).query('iz', where: 'yolculuk_id=?', whereArgs: [yolculukId], orderBy: 'zaman ASC');

  /// Bir aralıktaki tüm iz noktaları (ısı tablosu, hız dağılımı için) — yalnız zaman/hiz/tuketim.
  Future<List<Map<String, dynamic>>> izAralik(DateTime bas, DateTime son, {int? aracId}) async {
    final d = await _db;
    final args = <Object>[bas.millisecondsSinceEpoch, son.millisecondsSinceEpoch];
    var sql = 'SELECT i.zaman, i.hiz, i.tuketim_anlik FROM iz i JOIN yolculuk y ON y.id=i.yolculuk_id WHERE i.zaman>=? AND i.zaman<=?';
    if (aracId != null) { sql += ' AND y.arac_id=?'; args.add(aracId); }
    return d.rawQuery(sql, args);
  }
}
