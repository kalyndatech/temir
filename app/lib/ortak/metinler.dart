import 'dart:collection';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

/// Uygulama dili. Kullanıcıya görünen HER metin tüm dillerde güncellenir (ekip kuralı).
const kDiller = {'tr': 'Türkçe', 'en': 'English', 'de': 'Deutsch', 'ru': 'Русский', 'nl': 'Nederlands'};
final uygulamaDili = ValueNotifier<String>(_cihazDili());
String _cihazDili() { final c = ui.PlatformDispatcher.instance.locale.languageCode; return kDiller.containsKey(c) ? c : 'en'; }

/// `m(context)['anahtar']` — eksik anahtar İngilizceye, o da yoksa anahtara düşer.
Map<String, String> m(BuildContext _) => metin(uygulamaDili.value);
Map<String, String> metin(String dil) => _Sozluk(dil);

class _Sozluk extends MapBase<String, String> {
  final String dil;
  _Sozluk(this.dil);
  @override String? operator [](Object? k) => _s[dil]?[k] ?? _s['en']?[k] ?? '$k';
  @override void operator []=(String k, String v) {}
  @override void clear() {}
  @override Iterable<String> get keys => _s['en']!.keys;
  @override String? remove(Object? k) => null;
}

/// Her modül kendi anahtarlarını `metinEkle` ile kaydeder (dosya başına bir kez, main'den önce import yeter).
void metinEkle(Map<String, Map<String, String>> ek) { ek.forEach((d, mm) => (_s[d] ??= {}).addAll(mm)); }

final Map<String, Map<String, String>> _s = {
  'tr': {'sekme_gecmis': 'Geçmiş', 'sekme_harita': 'Harita', 'sekme_arac': 'Araçlar', 'sekme_istatistik': 'İstatistik', 'sekme_hesap': 'Hesap', 'iptal': 'İptal', 'kaydet': 'Kaydet', 'sil': 'Sil', 'tamam': 'Tamam', 'hata': 'Hata', 'yukleniyor': 'Yükleniyor…'},
  'en': {'sekme_gecmis': 'History', 'sekme_harita': 'Map', 'sekme_arac': 'Vehicles', 'sekme_istatistik': 'Statistics', 'sekme_hesap': 'Account', 'iptal': 'Cancel', 'kaydet': 'Save', 'sil': 'Delete', 'tamam': 'OK', 'hata': 'Error', 'yukleniyor': 'Loading…'},
  'de': {'sekme_gecmis': 'Verlauf', 'sekme_harita': 'Karte', 'sekme_arac': 'Fahrzeuge', 'sekme_istatistik': 'Statistik', 'sekme_hesap': 'Konto', 'iptal': 'Abbrechen', 'kaydet': 'Speichern', 'sil': 'Löschen', 'tamam': 'OK', 'hata': 'Fehler', 'yukleniyor': 'Wird geladen…'},
  'ru': {'sekme_gecmis': 'История', 'sekme_harita': 'Карта', 'sekme_arac': 'Автомобили', 'sekme_istatistik': 'Статистика', 'sekme_hesap': 'Аккаунт', 'iptal': 'Отмена', 'kaydet': 'Сохранить', 'sil': 'Удалить', 'tamam': 'ОК', 'hata': 'Ошибка', 'yukleniyor': 'Загрузка…'},
  'nl': {'sekme_gecmis': 'Geschiedenis', 'sekme_harita': 'Kaart', 'sekme_arac': 'Voertuigen', 'sekme_istatistik': 'Statistieken', 'sekme_hesap': 'Account', 'iptal': 'Annuleren', 'kaydet': 'Opslaan', 'sil': 'Verwijderen', 'tamam': 'OK', 'hata': 'Fout', 'yukleniyor': 'Laden…'},
};
