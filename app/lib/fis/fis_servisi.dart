import 'dart:math' as math;

import 'package:sqflite/sqflite.dart';

import '../arac/arac_deposu.dart';
import '../kayit/veritabani.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';

/// Fiş kaydı + aracın yakıt seviyesi ve öğrenilen tüketimi.
class FisKayitSonucu {
  final int fisId;
  final Arac arac;
  /// Bu fişle hesaplanan gerçek tüketim (L/100km ya da kWh/100km); hesaplanamadıysa null.
  final double? yeniTuketim;
  const FisKayitSonucu(this.fisId, this.arac, this.yeniTuketim);
}

class FisServisi {
  FisServisi._();
  static final instance = FisServisi._();

  /// Fiş elektrik (şarj) fişi mi? Hibritte yakıt adından ayrılır.
  static bool elektrikFisi(Fis f, Arac a) {
    if (a.yakit == YakitTuru.elektrik) return true;
    if (a.yakit != YakitTuru.hibrit) return false;
    final y = f.yakitAdi.toLowerCase();
    return y.contains('şarj') || y.contains('sarj') || y.contains('kwh');
  }

  Future<List<Fis>> aracinFisleri(int aracId, {int limit = 200}) async {
    final d = await Veritabani.instance.db;
    final r = await d.query('fis', where: 'arac_id=?', whereArgs: [aracId], orderBy: 'tarih DESC', limit: limit);
    return r.map(Fis.fromMap).toList();
  }

  /// 1) `fis` tablosuna yazar 2) aracın yakıt/batarya seviyesini ve km sayacını günceller
  /// 3) tam depo ise önceki tam depodan bu yana km'den gerçek tüketimi hesaplar, 0.7 eski + 0.3 yeni ile öğrenir.
  Future<FisKayitSonucu> kaydet(Fis fis, Arac arac) async {
    final d = await Veritabani.instance.db;
    final map = fis.toMap()..remove('id');
    final id = await d.insert('fis', map);
    final elektrik = elektrikFisi(fis, arac);

    var yeni = arac;
    // ── Seviye
    if (elektrik) {
      final yuzde = fis.tamDepo || arac.bataryaKwh <= 0 ? 100.0 : (arac.bataryaYuzde + fis.miktar / arac.bataryaKwh * 100).clamp(0.0, 100.0);
      yeni = yeni.copyWith(bataryaYuzde: yuzde);
    } else {
      final seviye = fis.tamDepo ? arac.depoKapasite : (arac.yakitSeviye + fis.miktar).clamp(0.0, arac.depoKapasite);
      yeni = yeni.copyWith(yakitSeviye: seviye);
    }
    // ── Km sayacı geri gitmez
    if (fis.kmSayac > arac.kmSayac) yeni = yeni.copyWith(kmSayac: fis.kmSayac);

    // ── Gerçek tüketim (yalnız tam depo + km girilmişse)
    double? yeniTuketim;
    if (fis.tamDepo && fis.kmSayac > 0) {
      yeniTuketim = await _gercekTuketim(d, arac, fis, id, elektrik);
      if (yeniTuketim != null) {
        final eski = arac.tuketim100;
        final ogrenilen = eski > 0 ? 0.7 * eski + 0.3 * yeniTuketim : yeniTuketim;
        yeni = yeni.copyWith(tuketim100: double.parse(ogrenilen.toStringAsFixed(2)));
      }
    }
    await AracDeposu.instance.kaydet(yeni);
    return FisKayitSonucu(id, yeni, yeniTuketim);
  }

  /// Önceki tam depo fişinden (km>0) bu fişe kadar alınan toplam miktar / km farkı × 100.
  /// Km farkı 50–3000 ve sonuç makul aralıkta (fosil 1–40 L, elektrik 5–60 kWh) değilse null.
  Future<double?> _gercekTuketim(Database d, Arac arac, Fis fis, int buId, bool elektrik) async {
    final onceki = await d.query('fis',
        where: 'arac_id=? AND tam_depo=1 AND km_sayac>0 AND tarih<? AND id!=?',
        whereArgs: [arac.id, fis.tarih.millisecondsSinceEpoch, buId], orderBy: 'tarih DESC', limit: 1);
    if (onceki.isEmpty) return null;
    final oncekiKm = (onceki.first['km_sayac'] as int?) ?? 0;
    final oncekiTarih = onceki.first['tarih'] as int;
    final km = fis.kmSayac - oncekiKm;
    if (km < 50 || km > 3000) return null;
    // Aradaki tüm fişler (önceki hariç, bu dâhil) — kısmi dolumlar da sayılır
    final aradaki = await d.query('fis', where: 'arac_id=? AND tarih>? AND tarih<=?',
        whereArgs: [arac.id, oncekiTarih, fis.tarih.millisecondsSinceEpoch]);
    var toplam = 0.0;
    for (final s in aradaki) {
      final f = Fis.fromMap(s);
      if (elektrikFisi(f, arac) == elektrik) toplam += f.miktar;
    }
    if (toplam <= 0) return null;
    final sonuc = toplam / km * 100;
    final alt = elektrik ? 5.0 : 1.0, ust = elektrik ? 60.0 : 40.0;
    if (sonuc < alt || sonuc > ust) return null;
    return double.parse(math.max(sonuc, 0).toStringAsFixed(2));
  }
}
