import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';

/// Yerel veritabanı: araçlar, yolculuklar, fişler, iz noktaları, ayarlar.
/// Göç yalnız ekleme (sürüm artışıyla ALTER/CREATE).
class Veritabani {
  Veritabani._();
  static final instance = Veritabani._();
  Database? _db;

  Future<Database> get db async {
    if (_db != null) return _db!;
    final dir = await getApplicationDocumentsDirectory();
    _db = await openDatabase(p.join(dir.path, 'kalynda_drive.db'), version: 3, onCreate: _olustur, onUpgrade: _yukselt);
    return _db!;
  }

  Future<void> _olustur(Database d, int v) async {
    await d.execute('''CREATE TABLE arac(
      id INTEGER PRIMARY KEY AUTOINCREMENT, ad TEXT NOT NULL, marka TEXT, model TEXT, yil INTEGER, yakit TEXT NOT NULL,
      depo_kapasite REAL, batarya_kwh REAL, tuketim100 REAL, bos_agirlik_kg REAL, cekim_katsayisi REAL, regen_orani REAL,
      yakit_seviye REAL, batarya_yuzde REAL, km_sayac INTEGER, varsayilan INTEGER DEFAULT 0, plaka TEXT,
      olusturma INTEGER DEFAULT (strftime('%s','now')*1000))''');
    await d.execute('''CREATE TABLE yolculuk(
      id INTEGER PRIMARY KEY AUTOINCREMENT, arac_id INTEGER NOT NULL, baslangic INTEGER NOT NULL, bitis INTEGER,
      baslangic_ad TEXT, hedef_ad TEXT, b_lat REAL, b_lng REAL, h_lat REAL, h_lng REAL, mesafe_km REAL, sure_sn INTEGER,
      ort_hiz REAL, azami_hiz REAL, tahmini_tuketim REAL, gercek_tuketim REAL, tahmini_maliyet REAL,
      yakit_baslangic REAL, yakit_bitis REAL, hava_ozeti TEXT, iz_dosyasi TEXT, bulutta INTEGER DEFAULT 0)''');
    await d.execute('CREATE INDEX yolculuk_arac ON yolculuk(arac_id, baslangic)');
    await d.execute('''CREATE TABLE fis(
      id INTEGER PRIMARY KEY AUTOINCREMENT, arac_id INTEGER NOT NULL, tarih INTEGER NOT NULL, miktar REAL, birim_fiyat REAL,
      toplam REAL, istasyon TEXT, yakit_adi TEXT, km_sayac INTEGER, tam_depo INTEGER DEFAULT 1, foto_yolu TEXT, ham_metin TEXT,
      lat REAL, lng REAL)''');
    await d.execute('CREATE INDEX fis_arac ON fis(arac_id, tarih)');
    await d.execute('''CREATE TABLE iz(
      yolculuk_id INTEGER NOT NULL, zaman INTEGER NOT NULL, lat REAL, lng REAL, hiz REAL, yon REAL, irtifa REAL,
      tuketim_anlik REAL, yakit_kalan REAL)''');
    await d.execute('CREATE INDEX iz_yolculuk ON iz(yolculuk_id, zaman)');
    await d.execute('CREATE TABLE ayar(anahtar TEXT PRIMARY KEY, deger TEXT)');
    await d.execute('''CREATE TABLE dashcam(
      id INTEGER PRIMARY KEY AUTOINCREMENT, yolculuk_id INTEGER, baslangic INTEGER NOT NULL, sure_sn INTEGER, dosya TEXT NOT NULL,
      boyut_bayt INTEGER, kilitli INTEGER DEFAULT 0, lat REAL, lng REAL)''');
    await _yukselt(d, 1, v);
  }

  Future<void> _yukselt(Database d, int eski, int yeni) async {
    if (eski < 2) {
      // 30 Kas 2026: her navigasyonun ayrıntılı istatistiği + geri oynatma (Serkan)
      for (final k in ['sicaklik REAL', 'yukseklik REAL', 'egim REAL', 'ivme REAL', 'asim INTEGER']) { await d.execute('ALTER TABLE iz ADD COLUMN $k'); }
      for (final k in ['ozet TEXT', 'simulasyon INTEGER DEFAULT 0', 'arac_ad TEXT']) { await d.execute('ALTER TABLE yolculuk ADD COLUMN $k'); }
    }
    if (eski < 3) {
      // 30 Kas 2026: GPS'ten gelen tüm alanlar + Open-Meteo'dan gelen tüm meteoroloji kayıtları (Serkan)
      for (final k in ['dogruluk REAL', 'irtifa_dogruluk REAL', 'hiz_ham REAL', 'hiz_dogruluk REAL', 'yon_dogruluk REAL', 'gps_zaman INTEGER', 'kaynak TEXT']) { await d.execute('ALTER TABLE iz ADD COLUMN $k'); }
      await d.execute('''CREATE TABLE hava_kayit(
        id INTEGER PRIMARY KEY AUTOINCREMENT, yolculuk_id INTEGER NOT NULL, zaman INTEGER NOT NULL, tur TEXT NOT NULL,
        lat REAL, lng REAL, mesafe_km REAL, gecerli_zaman INTEGER, sicaklik REAL, yagis REAL, kar REAL, ruzgar REAL, ruzgar_yon REAL,
        gorus REAL, hava_kodu INTEGER, yol_sicaklik REAL, bulut REAL, bulut_alcak REAL)''');
      await d.execute('CREATE INDEX hava_kayit_yolculuk ON hava_kayit(yolculuk_id, zaman)');
    }
  }

  Future<String?> ayarOku(String k) async {
    final r = await (await db).query('ayar', where: 'anahtar=?', whereArgs: [k]);
    return r.isEmpty ? null : r.first['deger'] as String?;
  }

  Future<void> ayarYaz(String k, String v) async =>
      (await db).insert('ayar', {'anahtar': k, 'deger': v}, conflictAlgorithm: ConflictAlgorithm.replace);
}
