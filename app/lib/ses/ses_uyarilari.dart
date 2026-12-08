import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Sesli uyarı türleri ve aç/kapa tercihleri (Serkan 6 Ara 2026: "sesli uyarıları derinleştir, açıp kapatabilelim").
/// Yön tarifleri (dönüş, varış, rotaya dönüş) bu listede yok: onlar genel ses düğmesine bağlıdır.
class SesUyarilari {
  SesUyarilari._();
  static const turler = ['isik', 'kamera', 'hizSiniri', 'hizAsimi', 'okul', 'yaya', 'dur', 'egim', 'hava', 'yakit', 'mola'];
  // 7 Ara (Serkan: sade olsun, car cur konuşmasın): her ışık/yaya geçidi, eğim ve hava anonsu varsayılan kapalı; isteyen açar.
  // Yeni anahtar: eski kayıtlı seçim bir kez sıfırlanır.
  static const _varsayilanKapali = {'yaya', 'isik', 'egim', 'hava'};
  static const _anahtar = 'ses_uyari_kapali_v2';
  static final ValueNotifier<Set<String>> kapali = ValueNotifier<Set<String>>(_varsayilanKapali);

  static bool acik(String tur) => !kapali.value.contains(tur);

  static Future<void> yukle() async {
    try {
      final l = (await SharedPreferences.getInstance()).getStringList(_anahtar);
      if (l != null) kapali.value = l.toSet();
    } catch (_) {}
  }

  static Future<void> ayarla(String tur, bool ac) async {
    final y = {...kapali.value};
    ac ? y.remove(tur) : y.add(tur);
    kapali.value = y;
    try { await (await SharedPreferences.getInstance()).setStringList(_anahtar, y.toList()); } catch (_) {}
  }

  static String ad(String dil, String tur) => (_ad[dil] ?? _ad['en']!)[tur] ?? tur;
  static String baslik(String dil) => ad(dil, '_baslik');
  static String altBaslik(String dil) => ad(dil, '_alt');

  static const _ad = <String, Map<String, String>>{
    'tr': {'_baslik': 'Sesli uyarılar', '_alt': 'Hangi uyarıların sesli okunacağını seç', 'isik': 'Trafik ışığı', 'kamera': 'Hız kamerası', 'hizSiniri': 'Hız sınırı değişimi', 'hizAsimi': 'Hız aşımı', 'okul': 'Okul bölgesi', 'yaya': 'Yaya geçidi', 'dur': 'Dur levhası', 'egim': 'Dik yokuş ve iniş', 'hava': 'Hava ve yol durumu', 'yakit': 'Yakıt yetmeyecek', 'mola': 'Mola hatırlatması (2 saatte bir)'},
    'en': {'_baslik': 'Voice alerts', '_alt': 'Choose which alerts are spoken', 'isik': 'Traffic light', 'kamera': 'Speed camera', 'hizSiniri': 'Speed limit change', 'hizAsimi': 'Speeding', 'okul': 'School zone', 'yaya': 'Pedestrian crossing', 'dur': 'Stop sign', 'egim': 'Steep climb and descent', 'hava': 'Weather and road conditions', 'yakit': 'Not enough fuel', 'mola': 'Break reminder (every 2 hours)'},
    'de': {'_baslik': 'Sprachhinweise', '_alt': 'Wähle, welche Hinweise angesagt werden', 'isik': 'Ampel', 'kamera': 'Blitzer', 'hizSiniri': 'Änderung des Tempolimits', 'hizAsimi': 'Tempoüberschreitung', 'okul': 'Schulzone', 'yaya': 'Fußgängerüberweg', 'dur': 'Stoppschild', 'egim': 'Starke Steigung und Gefälle', 'hava': 'Wetter und Straßenzustand', 'yakit': 'Kraftstoff reicht nicht', 'mola': 'Pausenerinnerung (alle 2 Stunden)'},
    'ru': {'_baslik': 'Голосовые предупреждения', '_alt': 'Выберите, какие предупреждения озвучивать', 'isik': 'Светофор', 'kamera': 'Камера скорости', 'hizSiniri': 'Смена ограничения скорости', 'hizAsimi': 'Превышение скорости', 'okul': 'Школьная зона', 'yaya': 'Пешеходный переход', 'dur': 'Знак «Стоп»', 'egim': 'Крутой подъём и спуск', 'hava': 'Погода и состояние дороги', 'yakit': 'Топлива не хватит', 'mola': 'Напоминание об отдыхе (каждые 2 часа)'},
    'nl': {'_baslik': 'Gesproken waarschuwingen', '_alt': 'Kies welke waarschuwingen worden uitgesproken', 'isik': 'Verkeerslicht', 'kamera': 'Flitser', 'hizSiniri': 'Wijziging snelheidslimiet', 'hizAsimi': 'Te hard rijden', 'okul': 'Schoolzone', 'yaya': 'Zebrapad', 'dur': 'Stopbord', 'egim': 'Steile helling en afdaling', 'hava': 'Weer en wegdek', 'yakit': 'Onvoldoende brandstof', 'mola': 'Pauzeherinnering (elke 2 uur)'},
  };
}
