import 'package:flutter/foundation.dart';
import 'package:sqflite/sqflite.dart';

import '../kayit/veritabani.dart';
import '../modeller/arac.dart';

/// Araç deposu: `arac` tablosu + aktif (varsayılan) araç bildirimi.
/// Diğer modüller (`fis`, `dashcam`, harita) aktif aracı `AracDeposu.instance.aktif` ile dinler.
class AracDeposu {
  AracDeposu._();
  static final instance = AracDeposu._();

  /// Aktif araç; uygulama açılışında [yukle] ile dolar, kaydet/sil/aktifYap ile güncellenir.
  final ValueNotifier<Arac?> aktif = ValueNotifier<Arac?>(null);

  Future<Database> get _db => Veritabani.instance.db;

  /// Açılışta bir kez: varsayılan aracı belleğe alır.
  Future<void> yukle() async {
    aktif.value = await varsayilan();
  }

  Future<List<Arac>> hepsi() async {
    final r = await (await _db).query('arac', orderBy: 'varsayilan DESC, olusturma ASC');
    return r.map(Arac.fromMap).toList();
  }

  Future<Arac?> bul(int id) async {
    final r = await (await _db).query('arac', where: 'id=?', whereArgs: [id], limit: 1);
    return r.isEmpty ? null : Arac.fromMap(r.first);
  }

  /// Varsayılan (aktif) araç; işaretli yoksa ilk kayıt; hiç araç yoksa null.
  Future<Arac?> varsayilan() async {
    final d = await _db;
    var r = await d.query('arac', where: 'varsayilan=1', limit: 1);
    if (r.isEmpty) r = await d.query('arac', orderBy: 'olusturma ASC', limit: 1);
    return r.isEmpty ? null : Arac.fromMap(r.first);
  }

  /// Ekler ya da günceller (id varsa). İlk araç kendiliğinden varsayılan olur.
  Future<Arac> kaydet(Arac a) async {
    final d = await _db;
    final sayi = Sqflite.firstIntValue(await d.rawQuery('SELECT COUNT(*) FROM arac')) ?? 0;
    var kayit = a;
    if (sayi == 0 || (a.id == null && !(await _varsayilanVar()))) kayit = a.copyWith(varsayilan: true);
    final m = kayit.toMap()..remove('id');
    int id;
    if (kayit.id == null) {
      id = await d.insert('arac', m);
    } else {
      id = kayit.id!;
      await d.update('arac', m, where: 'id=?', whereArgs: [id]);
    }
    if (kayit.varsayilan) await d.update('arac', {'varsayilan': 0}, where: 'id<>?', whereArgs: [id]);
    final sonuc = kayit.copyWith(id: id);
    if (sonuc.varsayilan || aktif.value?.id == id) aktif.value = sonuc;
    return sonuc;
  }

  Future<bool> _varsayilanVar() async =>
      (Sqflite.firstIntValue(await (await _db).rawQuery('SELECT COUNT(*) FROM arac WHERE varsayilan=1')) ?? 0) > 0;

  /// Aktif araç seçimi.
  Future<void> aktifYap(int id) async {
    final d = await _db;
    await d.update('arac', {'varsayilan': 0});
    await d.update('arac', {'varsayilan': 1}, where: 'id=?', whereArgs: [id]);
    aktif.value = await bul(id);
  }

  /// Yakıt/şarj seviyesini ve km sayacını günceller (navigasyon bitişi, kaydırıcı, fiş).
  Future<Arac?> durumGuncelle(int id, {double? yakitSeviye, double? bataryaYuzde, int? kmSayac, double? tuketim100}) async {
    final a = await bul(id);
    if (a == null) return null;
    final y = a.copyWith(yakitSeviye: yakitSeviye, bataryaYuzde: bataryaYuzde, kmSayac: kmSayac, tuketim100: tuketim100);
    return kaydet(y);
  }

  Future<void> sil(int id) async {
    final d = await _db;
    await d.delete('arac', where: 'id=?', whereArgs: [id]);
    // Yolculuk/fiş/iz kayıtları istatistik için kalır (arac_id yetim); aktif araç düşerse yenisi seçilir.
    if (aktif.value?.id == id) {
      final kalan = await hepsi();
      if (kalan.isNotEmpty) {
        await aktifYap(kalan.first.id!);
      } else {
        aktif.value = null;
      }
    }
  }

  /// YALNIZ debug/simülatör denemesi (KAPI_ATLA): araç yoksa örnek bir araç ekler, aktif yapar.
  Future<void> ornekEkle() async {
    if ((await hepsi()).isNotEmpty) return;
    final a = await kaydet(const Arac(ad: 'Beyaz Passat', marka: 'Volkswagen', model: 'Passat', yil: 2021, yakit: YakitTuru.dizel,
        depoKapasite: 66, tuketim100: 5.8, bosAgirlikKg: 1500, yakitSeviye: 31, kmSayac: 84200, varsayilan: true, plaka: '48 KD 2026'));
    await aktifYap(a.id!);
  }
}
