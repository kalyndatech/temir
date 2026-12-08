import 'dart:async';

import 'package:flutter/foundation.dart';

import '../kayit/veritabani.dart';
import 'hesap_servisi.dart';

/// Yolculuk eşitleme: giriş varsa `yolculuk` tablosundaki bulutta=0 kayıtlar POST /api/yolculuk (toplu, en çok 50)
/// ile gönderilir; başarıda bulutta=1. Yalnız bitmiş yolculuklar (bitis dolu) gider.
/// Diğer modüller yolculuk kapandığında `SenkronServisi.instance.gonder()` çağırabilir; kapı girişte ve
/// uygulama öne gelince de çağırır.
class SenkronServisi {
  SenkronServisi._();
  static final instance = SenkronServisi._();

  bool _mesgul = false;
  /// Son durum: bekleyen kayıt sayısı (Hesabım ekranı gösterir).
  final bekleyen = ValueNotifier<int>(0);
  DateTime? sonBasari;

  Future<int> bekleyenSayisi() async {
    final d = await Veritabani.instance.db;
    final r = await d.rawQuery('SELECT COUNT(*) n FROM yolculuk WHERE bulutta=0 AND bitis IS NOT NULL');
    final n = (r.first['n'] as int?) ?? 0;
    bekleyen.value = n;
    return n;
  }

  /// true: gönderilecek bir şey kalmadı. Hata durumunda sessizce false (bir sonraki denemeye).
  Future<bool> gonder() async {
    final h = HesapServisi.instance;
    if (!h.girisli || _mesgul) return false;
    _mesgul = true;
    try {
      final d = await Veritabani.instance.db;
      while (true) {
        final satirlar = await d.query('yolculuk', where: 'bulutta=0 AND bitis IS NOT NULL', orderBy: 'baslangic ASC', limit: 50);
        if (satirlar.isEmpty) break;
        final govde = satirlar.map((s) => {
              'yerel_id': s['id'],
              'arac_id': s['arac_id'],
              'baslangic': s['baslangic'], 'bitis': s['bitis'],
              'baslangic_ad': s['baslangic_ad'], 'hedef_ad': s['hedef_ad'],
              'b_lat': s['b_lat'], 'b_lng': s['b_lng'], 'h_lat': s['h_lat'], 'h_lng': s['h_lng'],
              'mesafe_km': s['mesafe_km'], 'sure_sn': s['sure_sn'], 'ort_hiz': s['ort_hiz'], 'azami_hiz': s['azami_hiz'],
              'tahmini_tuketim': s['tahmini_tuketim'], 'gercek_tuketim': s['gercek_tuketim'], 'tahmini_maliyet': s['tahmini_maliyet'],
              'yakit_baslangic': s['yakit_baslangic'], 'yakit_bitis': s['yakit_bitis'], 'hava_ozeti': s['hava_ozeti'],
            }).toList();
        final j = await h.istek('POST', '/api/yolculuk', govde: {'cihaz_id': h.cihazId, 'yolculuklar': govde}, zaman: const Duration(seconds: 60)) as Map<String, dynamic>;
        final kabul = ((j['kabul'] as List?) ?? const []).map((e) => (e as num).toInt()).toList();
        if (kabul.isEmpty) break;
        final yerTutucu = List.filled(kabul.length, '?').join(',');
        await d.rawUpdate('UPDATE yolculuk SET bulutta=1 WHERE id IN ($yerTutucu)', kabul);
        if (kabul.length < satirlar.length) break; // bazıları reddedildi; döngüye girmeyelim
      }
      sonBasari = DateTime.now();
      await bekleyenSayisi();
      return bekleyen.value == 0;
    } catch (e) {
      debugPrint('senkron: $e');
      await bekleyenSayisi().catchError((_) => 0);
      return false;
    } finally {
      _mesgul = false;
    }
  }
}
