import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../ortak/metinler.dart';

/// Tanınan komut türleri.
enum KomutTuru { git, digerRota, otoyolKacin, ucretliKacin, enYakinBenzinlik, enYakinSarj, eveGit, dur, geceModu, gunduzModu, hava, yakit, anlasilmadi }

class Komut {
  final KomutTuru tur;
  final String? hedef;    // "X'e git" → X (Photon'a gider)
  final String hamMetin;
  const Komut(this.tur, this.hamMetin, {this.hedef});
  @override
  String toString() => '$tur${hedef == null ? '' : '($hedef)'}';
}

/// Sesli komut (speech_to_text): basit anahtar kelime eşleme, 5 dil. Yanıt metinleri `kom_*` anahtarlarında.
class SesliKomut {
  SesliKomut._() { _metinleriKaydet(); }
  static final instance = SesliKomut._();

  static const _sttDil = {'tr': 'tr_TR', 'en': 'en_US', 'de': 'de_DE', 'ru': 'ru_RU', 'nl': 'nl_NL'};
  final SpeechToText _stt = SpeechToText();
  bool _hazir = false;
  final ValueNotifier<bool> dinliyor = ValueNotifier<bool>(false);
  /// Son tanınan ham metin (ekranda göstermek için).
  final ValueNotifier<String> sonMetin = ValueNotifier<String>('');

  Future<bool> hazirla() async {
    if (_hazir) return true;
    try {
      _hazir = await _stt.initialize(
        onStatus: (s) { if (s == 'done' || s == 'notListening') dinliyor.value = false; },
        onError: (_) => dinliyor.value = false,
      );
    } catch (_) {
      _hazir = false;
    }
    return _hazir;
  }

  /// Tek komut dinler (en çok 6 sn), sonucu ayrıştırıp [onKomut]'a verir.
  Future<bool> dinle({required String dil, required void Function(Komut) onKomut}) async {
    if (!await hazirla()) return false;
    if (dinliyor.value) { await durdur(); return false; }
    dinliyor.value = true;
    sonMetin.value = '';
    var verildi = false;
    try {
      await _stt.listen(
        listenOptions: SpeechListenOptions(localeId: _sttDil[dil] ?? 'en_US', listenFor: const Duration(seconds: 6), pauseFor: const Duration(seconds: 2),
            partialResults: true, cancelOnError: true, listenMode: ListenMode.confirmation),
        onResult: (SpeechRecognitionResult r) {
          sonMetin.value = r.recognizedWords;
          if (r.finalResult && !verildi) {
            verildi = true;
            dinliyor.value = false;
            onKomut(ayristir(r.recognizedWords, dil));
          }
        },
      );
    } catch (_) {
      dinliyor.value = false;
      return false;
    }
    return true;
  }

  Future<void> durdur() async {
    try { await _stt.stop(); } catch (_) {}
    dinliyor.value = false;
  }

  // ── ayrıştırma (saf, test edilebilir) ───────────────────────────────────────

  static const Map<String, Map<KomutTuru, List<String>>> _anahtarlar = {
    'tr': {
      KomutTuru.dur: ['navigasyonu durdur', 'navigasyonu bitir', 'navigasyonu kapat', 'rotayı iptal', 'dur'],
      KomutTuru.digerRota: ['diğer rota', 'rota değiştir', 'rotayı değiştir', 'alternatif rota', 'başka rota'],
      KomutTuru.otoyolKacin: ['otoyoldan kaçın', 'otoyol kullanma', 'otoyolsuz', 'otobandan kaçın'],
      KomutTuru.ucretliKacin: ['ücretli yoldan kaçın', 'ücretli yol kullanma', 'ücretsiz yol', 'paralı yoldan kaçın'],
      KomutTuru.enYakinSarj: ['şarj istasyonu', 'şarj noktası', 'en yakın şarj'],
      KomutTuru.enYakinBenzinlik: ['benzinlik', 'benzin istasyonu', 'akaryakıt', 'petrol istasyonu', 'yakıt istasyonu'],
      KomutTuru.eveGit: ['eve git', 'eve dön', 'beni eve götür'],
      KomutTuru.geceModu: ['gece modu', 'karanlık mod', 'gece kipi'],
      KomutTuru.gunduzModu: ['gündüz modu', 'açık mod', 'gündüz kipi'],
      KomutTuru.hava: ['hava durumu', 'hava nasıl', 'yağmur var mı', 'kar var mı'],
      KomutTuru.yakit: ['ne kadar yakıt', 'yakıt kaldı', 'menzil', 'ne kadar şarj', 'şarj kaldı', 'yakıt durumu'],
      KomutTuru.git: ["'e git", "'a git", "'ye git", "'ya git", ' git', ' gidelim', ' götür', ' rota çiz', ' rota oluştur'],
    },
    'en': {
      KomutTuru.dur: ['stop navigation', 'end navigation', 'cancel navigation', 'cancel route', 'stop'],
      KomutTuru.digerRota: ['other route', 'alternative route', 'change route', 'another route', 'different route'],
      KomutTuru.otoyolKacin: ['avoid highways', 'avoid highway', 'avoid motorways', 'no highways', 'avoid freeways'],
      KomutTuru.ucretliKacin: ['avoid tolls', 'avoid toll roads', 'no tolls', 'toll free'],
      KomutTuru.enYakinSarj: ['charging station', 'charger', 'nearest charging'],
      KomutTuru.enYakinBenzinlik: ['gas station', 'petrol station', 'fuel station', 'nearest fuel', 'nearest gas'],
      KomutTuru.eveGit: ['go home', 'take me home', 'navigate home', 'drive home'],
      KomutTuru.geceModu: ['night mode', 'dark mode'],
      KomutTuru.gunduzModu: ['day mode', 'light mode'],
      KomutTuru.hava: ['weather', 'is it raining', 'is it snowing', 'forecast'],
      KomutTuru.yakit: ['how much fuel', 'fuel left', 'range', 'how much charge', 'battery left', 'fuel level'],
      KomutTuru.git: ['navigate to ', 'go to ', 'take me to ', 'drive to ', 'route to ', 'directions to '],
    },
    'de': {
      KomutTuru.dur: ['navigation beenden', 'navigation stoppen', 'navigation abbrechen', 'route abbrechen', 'stopp'],
      KomutTuru.digerRota: ['andere route', 'alternative route', 'route ändern', 'alternativroute'],
      KomutTuru.otoyolKacin: ['autobahn vermeiden', 'autobahnen vermeiden', 'keine autobahn', 'ohne autobahn'],
      KomutTuru.ucretliKacin: ['mautstraßen vermeiden', 'maut vermeiden', 'keine maut', 'ohne maut'],
      KomutTuru.enYakinSarj: ['ladestation', 'ladesäule', 'nächste ladestation'],
      KomutTuru.enYakinBenzinlik: ['tankstelle', 'nächste tankstelle', 'tanken'],
      KomutTuru.eveGit: ['nach hause', 'fahr mich nach hause', 'heim'],
      KomutTuru.geceModu: ['nachtmodus', 'dunkelmodus', 'dunkler modus'],
      KomutTuru.gunduzModu: ['tagmodus', 'heller modus', 'tagesmodus'],
      KomutTuru.hava: ['wetter', 'regnet es', 'schneit es', 'wie ist das wetter'],
      KomutTuru.yakit: ['wie viel kraftstoff', 'wie viel sprit', 'reichweite', 'wie viel akku', 'tankstand', 'ladestand'],
      KomutTuru.git: ['navigiere nach ', 'navigiere zu ', 'fahre nach ', 'fahre zu ', 'bring mich nach ', 'bring mich zu ', 'route nach ', 'route zu '],
    },
    'ru': {
      KomutTuru.dur: ['остановить навигацию', 'закончить навигацию', 'отменить навигацию', 'отменить маршрут', 'стоп'],
      KomutTuru.digerRota: ['другой маршрут', 'альтернативный маршрут', 'изменить маршрут', 'сменить маршрут'],
      KomutTuru.otoyolKacin: ['избегать автомагистралей', 'без автомагистралей', 'избегать шоссе', 'без шоссе'],
      KomutTuru.ucretliKacin: ['избегать платных дорог', 'без платных дорог', 'бесплатные дороги'],
      KomutTuru.enYakinSarj: ['зарядная станция', 'зарядка', 'ближайшая зарядка'],
      KomutTuru.enYakinBenzinlik: ['заправка', 'азс', 'ближайшая заправка', 'бензоколонка'],
      KomutTuru.eveGit: ['домой', 'поехали домой', 'отвези меня домой'],
      KomutTuru.geceModu: ['ночной режим', 'тёмный режим', 'темный режим'],
      KomutTuru.gunduzModu: ['дневной режим', 'светлый режим'],
      KomutTuru.hava: ['погода', 'идёт дождь', 'идет дождь', 'идёт снег', 'какая погода'],
      KomutTuru.yakit: ['сколько топлива', 'сколько бензина', 'запас хода', 'сколько заряда', 'уровень топлива'],
      KomutTuru.git: ['поехали в ', 'поехали на ', 'едем в ', 'маршрут до ', 'маршрут в ', 'отвези меня в ', 'отвези в ', 'навигация до ', 'в ', 'до '],
    },
    'nl': {
      KomutTuru.dur: ['navigatie stoppen', 'stop navigatie', 'navigatie beëindigen', 'route annuleren', 'stop'],
      KomutTuru.digerRota: ['andere route', 'alternatieve route', 'route wijzigen', 'route veranderen'],
      KomutTuru.otoyolKacin: ['snelwegen vermijden', 'snelweg vermijden', 'geen snelwegen', 'zonder snelweg'],
      KomutTuru.ucretliKacin: ['tolwegen vermijden', 'tol vermijden', 'geen tol', 'zonder tol'],
      KomutTuru.enYakinSarj: ['laadstation', 'laadpaal', 'dichtstbijzijnde laadpaal'],
      KomutTuru.enYakinBenzinlik: ['tankstation', 'benzinestation', 'dichtstbijzijnde tankstation', 'tanken'],
      KomutTuru.eveGit: ['naar huis', 'breng me naar huis', 'rij naar huis'],
      KomutTuru.geceModu: ['nachtmodus', 'donkere modus'],
      KomutTuru.gunduzModu: ['dagmodus', 'lichte modus'],
      KomutTuru.hava: ['weer', 'regent het', 'sneeuwt het', 'hoe is het weer'],
      KomutTuru.yakit: ['hoeveel brandstof', 'hoeveel benzine', 'bereik', 'actieradius', 'hoeveel lading', 'brandstofniveau'],
      KomutTuru.git: ['navigeer naar ', 'ga naar ', 'rij naar ', 'breng me naar ', 'route naar '],
    },
  };

  /// Metni komuta çevirir. Önce özel komutlar (dur, rota, istasyon…), sonra "X'e git" kalıpları.
  static Komut ayristir(String ham, String dil) {
    final t = ' ${ham.toLowerCase().trim()} ';
    final tablo = _anahtarlar[dil] ?? _anahtarlar['en']!;
    const sira = [KomutTuru.dur, KomutTuru.digerRota, KomutTuru.otoyolKacin, KomutTuru.ucretliKacin, KomutTuru.enYakinSarj, KomutTuru.enYakinBenzinlik,
      KomutTuru.eveGit, KomutTuru.geceModu, KomutTuru.gunduzModu, KomutTuru.hava, KomutTuru.yakit];
    for (final tur in sira) {
      for (final k in tablo[tur] ?? const <String>[]) {
        if (t.contains(k)) return Komut(tur, ham);
      }
    }
    // "X'e git": Türkçede hedef komuttan ÖNCE, diğer dillerde SONRA gelir.
    for (final k in tablo[KomutTuru.git] ?? const <String>[]) {
      final i = t.indexOf(k);
      if (i < 0) continue;
      String hedef;
      if (dil == 'tr') {
        hedef = t.substring(0, i).trim();
        // "ankara'ya git" → "ankara" (kesme ile ayrılmış ek)
        hedef = hedef.replaceAll(RegExp(r"['’][a-zçğıöşü]+$"), '').trim();
      } else {
        hedef = t.substring(i + k.length).trim();
      }
      hedef = hedef.replaceAll(RegExp(r'[.!?]+$'), '').trim();
      if (hedef.isNotEmpty) return Komut(KomutTuru.git, ham, hedef: hedef);
    }
    return Komut(KomutTuru.anlasilmadi, ham);
  }
}

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'kom_dinliyor': 'Dinliyorum…', 'kom_anlasilmadi': 'Anlayamadım. Örnek: "Ankara\'ya git", "diğer rota", "en yakın benzinlik".', 'kom_mikrofon_yok': 'Mikrofon ya da konuşma tanıma kullanılamıyor.', 'kom_hedef_bulunamadi': '"{h}" bulunamadı.', 'kom_gidiliyor': '{h} için rota hesaplanıyor.', 'kom_ev_yok': 'Ev adresi kayıtlı değil. Araç sekmesinden ekleyin.', 'kom_nav_yok': 'Aktif navigasyon yok.', 'kom_rota_degisti': 'Alternatif rotaya geçildi.', 'kom_alternatif_yok': 'Alternatif rota yok.', 'kom_otoyol_kacin': 'Otoyollardan kaçınan rota hesaplanıyor.', 'kom_ucretli_kacin': 'Ücretli yollardan kaçınan rota hesaplanıyor.', 'kom_gece': 'Gece modu açıldı.', 'kom_gunduz': 'Gündüz modu açıldı.', 'kom_yakit': 'Kalan {m} {b}, yaklaşık {km} kilometre menzil.', 'kom_hava_yok': 'Hava bilgisi alınamadı.', 'kom_istasyon_araniyor': 'En yakın {t} aranıyor.', 'kom_benzinlik': 'benzinlik', 'kom_sarj': 'şarj istasyonu'},
    'en': {'kom_dinliyor': 'Listening…', 'kom_anlasilmadi': 'Sorry, I did not understand. Try: "navigate to Ankara", "other route", "nearest gas station".', 'kom_mikrofon_yok': 'Microphone or speech recognition is not available.', 'kom_hedef_bulunamadi': 'Could not find "{h}".', 'kom_gidiliyor': 'Calculating route to {h}.', 'kom_ev_yok': 'No home address saved. Add it in the Vehicles tab.', 'kom_nav_yok': 'No active navigation.', 'kom_rota_degisti': 'Switched to the alternative route.', 'kom_alternatif_yok': 'No alternative route.', 'kom_otoyol_kacin': 'Calculating a route avoiding highways.', 'kom_ucretli_kacin': 'Calculating a route avoiding tolls.', 'kom_gece': 'Night mode on.', 'kom_gunduz': 'Day mode on.', 'kom_yakit': '{m} {b} left, about {km} kilometers of range.', 'kom_hava_yok': 'Weather is unavailable.', 'kom_istasyon_araniyor': 'Searching for the nearest {t}.', 'kom_benzinlik': 'gas station', 'kom_sarj': 'charging station'},
    'de': {'kom_dinliyor': 'Ich höre…', 'kom_anlasilmadi': 'Das habe ich nicht verstanden. Beispiel: "navigiere nach Berlin", "andere Route", "nächste Tankstelle".', 'kom_mikrofon_yok': 'Mikrofon oder Spracherkennung nicht verfügbar.', 'kom_hedef_bulunamadi': '"{h}" wurde nicht gefunden.', 'kom_gidiliyor': 'Route nach {h} wird berechnet.', 'kom_ev_yok': 'Keine Heimadresse gespeichert. Im Tab Fahrzeuge hinzufügen.', 'kom_nav_yok': 'Keine aktive Navigation.', 'kom_rota_degisti': 'Zur Alternativroute gewechselt.', 'kom_alternatif_yok': 'Keine Alternativroute.', 'kom_otoyol_kacin': 'Route ohne Autobahnen wird berechnet.', 'kom_ucretli_kacin': 'Route ohne Mautstraßen wird berechnet.', 'kom_gece': 'Nachtmodus an.', 'kom_gunduz': 'Tagmodus an.', 'kom_yakit': 'Noch {m} {b}, etwa {km} Kilometer Reichweite.', 'kom_hava_yok': 'Wetter nicht verfügbar.', 'kom_istasyon_araniyor': 'Suche nächste {t}.', 'kom_benzinlik': 'Tankstelle', 'kom_sarj': 'Ladestation'},
    'ru': {'kom_dinliyor': 'Слушаю…', 'kom_anlasilmadi': 'Не понял. Например: "поехали в Анкару", "другой маршрут", "ближайшая заправка".', 'kom_mikrofon_yok': 'Микрофон или распознавание речи недоступны.', 'kom_hedef_bulunamadi': '"{h}" не найдено.', 'kom_gidiliyor': 'Строю маршрут до {h}.', 'kom_ev_yok': 'Домашний адрес не сохранён. Добавьте во вкладке Автомобили.', 'kom_nav_yok': 'Нет активной навигации.', 'kom_rota_degisti': 'Переключено на альтернативный маршрут.', 'kom_alternatif_yok': 'Альтернативного маршрута нет.', 'kom_otoyol_kacin': 'Строю маршрут без автомагистралей.', 'kom_ucretli_kacin': 'Строю маршрут без платных дорог.', 'kom_gece': 'Ночной режим включён.', 'kom_gunduz': 'Дневной режим включён.', 'kom_yakit': 'Осталось {m} {b}, около {km} километров запаса хода.', 'kom_hava_yok': 'Погода недоступна.', 'kom_istasyon_araniyor': 'Ищу ближайшую {t}.', 'kom_benzinlik': 'заправку', 'kom_sarj': 'зарядную станцию'},
    'nl': {'kom_dinliyor': 'Ik luister…', 'kom_anlasilmadi': 'Dat begreep ik niet. Probeer: "navigeer naar Amsterdam", "andere route", "dichtstbijzijnde tankstation".', 'kom_mikrofon_yok': 'Microfoon of spraakherkenning niet beschikbaar.', 'kom_hedef_bulunamadi': '"{h}" niet gevonden.', 'kom_gidiliyor': 'Route naar {h} wordt berekend.', 'kom_ev_yok': 'Geen thuisadres opgeslagen. Voeg het toe in het tabblad Voertuigen.', 'kom_nav_yok': 'Geen actieve navigatie.', 'kom_rota_degisti': 'Overgeschakeld naar de alternatieve route.', 'kom_alternatif_yok': 'Geen alternatieve route.', 'kom_otoyol_kacin': 'Route zonder snelwegen wordt berekend.', 'kom_ucretli_kacin': 'Route zonder tolwegen wordt berekend.', 'kom_gece': 'Nachtmodus aan.', 'kom_gunduz': 'Dagmodus aan.', 'kom_yakit': 'Nog {m} {b}, ongeveer {km} kilometer bereik.', 'kom_hava_yok': 'Weer niet beschikbaar.', 'kom_istasyon_araniyor': 'Zoek dichtstbijzijnde {t}.', 'kom_benzinlik': 'tankstation', 'kom_sarj': 'laadstation'},
  });
}
