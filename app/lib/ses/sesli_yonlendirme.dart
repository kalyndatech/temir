import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../ortak/metinler.dart';
import 'noral_ses.dart';
import 'ses_klip.dart';

/// Sesli yönlendirme: öncelikli kuyruk; ses motoru içeride seçilir — nöral ses ([NoralSes], çevrimdışı Piper modeli)
/// hazırsa o, değilse (model inmedi, hata, kapalı, sentez gecikti) sessizce sistem TTS (flutter_tts: cihazdaki en kaliteli çevrimdışı ses).
/// Öncelik: 0 bilgi (hava, onay) · 1 manevra (1 km / 500 / 200 m) · 2 kritik ("şimdi dönün", rotaya dönün).
/// Kritik ileti kuyruktaki daha düşük öncelikli cümleleri iptal eder ve konuşmayı keser.
/// Ekranda [sonMetin] özgün hâliyle görünür; motora [seslendirmeMetni] ile açılmış hâli (sayı, birim, kısaltma) gider.
class SesliYonlendirme {
  SesliYonlendirme._() { _metinleriKaydet(); NoralSes.instance.durum.addListener(_noralDurumDegisti); }
  static final instance = SesliYonlendirme._();

  /// Aynı hava anonsu bu süre içinde yinelenmez.
  static const havaTekrarSuresi = Duration(minutes: 10);

  final FlutterTts _tts = FlutterTts();
  final ValueNotifier<bool> acik = ValueNotifier<bool>(true);
  /// Doğal (nöral) ses tercihi; varsayılan açık, [noralSesAyarla] ile kalıcı. Kapalıyken yalnız sistem TTS konuşur.
  final ValueNotifier<bool> noralSes = ValueNotifier<bool>(false);   // 7 Ara (Serkan): Piper sesi doğal değil → varsayılan telefonun Google/Apple sesi (DA42 gibi)
  /// Ayarlar satırı için: tercih, model durumu ve indirme ilerlemesi değişince haber verir ([noralDurumMetni] ile kullanılır).
  late final Listenable noralDurum = Listenable.merge([noralSes, NoralSes.instance.durum, NoralSes.instance.ilerleme]);
  /// Şu an söylenen (ekranda göstermek için).
  final ValueNotifier<String> sonMetin = ValueNotifier<String>('');
  /// Seçilen cihaz sesi (name/locale/identifier); null = motorun o dil için varsayılanı.
  Map<String, String>? get secilenSes => _ses;
  final List<({String metin, int oncelik})> _kuyruk = [];
  final Map<String, DateTime> _sonHava = {};
  Map<String, String>? _ses;
  Future<void>? _hazirlik, _dilIsi;
  bool _konusuyor = false;
  int _konusulanOncelik = 0, _tur = 0;
  String _dil = '';

  static bool get _ios => !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;
  static bool get _android => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  Future<void> _hazirla() => _hazirlik ??= () async {
    try { await _tts.awaitSpeakCompletion(true); } catch (_) {}
    try { await _tts.setVolume(1.0); await _tts.setPitch(1.0); } catch (_) {}
    try { noralSes.value = (await SharedPreferences.getInstance()).getBool(_noralAnahtar) ?? false; } catch (_) {}
    // iOS: sessiz anahtarı anonsu kesmesin; müzik kısılsın, podcast/sesli kitap duraklasın, anons bitince geri gelsin
    if (_ios) {
      try {
        await _tts.setIosAudioCategory(IosTextToSpeechAudioCategory.playback,
            [IosTextToSpeechAudioCategoryOptions.duckOthers, IosTextToSpeechAudioCategoryOptions.interruptSpokenAudioAndMixWithOthers], IosTextToSpeechAudioMode.voicePrompt);
      } catch (_) {}
    }
  }();

  /// Dili ayarlar ve o dil için cihazdaki en kaliteli çevrimdışı sesi seçer (dil değişince yeniden).
  Future<void> dilAyarla(String dil) {
    if (_dil == dil && _dilIsi != null) return _dilIsi!;
    _dil = dil;
    final onceki = _dilIsi;
    return _dilIsi = () async {
      if (onceki != null) await onceki;
      unawaited(SesKlip.instance.yukle(dil));
      await _sesSec(dil);
      if (noralSes.value && _dil == dil) unawaited(NoralSes.instance.hazirla(dil));   // model yoksa arka planda iner; beklenmez
    }();
  }

  static const _noralAnahtar = 'ses_noral_v2';   // yeni anahtar: eski 'açık' tercihi sıfırlanır

  /// Doğal ses tercihini değiştirir ve saklar. Açılınca geçerli dilin modeli hazırlanır (gerekirse iner); kapanınca model bellekten bırakılır.
  Future<void> noralSesAyarla(bool v) async {
    noralSes.value = v;
    try { (await SharedPreferences.getInstance()).setBool(_noralAnahtar, v); } catch (_) {}
    if (v) { unawaited(NoralSes.instance.hazirla(_dil.isEmpty ? uygulamaDili.value : _dil)); } else { await NoralSes.instance.kapat(); }
  }

  /// Ayarlar satırının alt metni: "Doğal ses iniyor… %42", "Doğal ses hazır", "Telefonun sesi kullanılıyor"…
  String noralDurumMetni(String dil) {
    final s = metin(dil);
    if (!noralSes.value) return s['ses_noral_sistem']!;
    return switch (NoralSes.instance.durum.value) {
      NoralDurum.iniyor => s['ses_noral_iniyor']!.replaceAll('{p}', '${(NoralSes.instance.ilerleme.value * 100).round()}'),
      NoralDurum.aciliyor => s['ses_noral_aciliyor']!,
      NoralDurum.hazir => s['ses_noral_hazir']!,
      NoralDurum.hata => s['ses_noral_hata']!,
      NoralDurum.yok => s['ses_noral_sistem']!,
    };
  }

  /// Yaklaşan anons cümlelerini (ör. rotadaki sıradaki manevralar) boşta önceden sentezletir; anons anında gecikmesiz çalar.
  /// Nöral ses hazır değilse hiçbir şey yapmaz.
  void onHazirla(Iterable<String> metinler, {String? dil}) {
    final d = dil ?? (_dil.isEmpty ? uygulamaDili.value : _dil);
    if (noralSes.value) NoralSes.instance.onIsit(d, metinler.map((t) => seslendirmeMetni(d, t)));
  }

  // model hazır olunca sabit, sık geçen cümleler önbelleğe alınır
  void _noralDurumDegisti() {
    if (NoralSes.instance.durum.value != NoralDurum.hazir || _dil.isEmpty) return;
    final s = metin(_dil);
    onHazirla([for (final a in _sikCumleler) s[a] ?? ''], dil: _dil);
  }

  static const _sikCumleler = ['ses_rotaya_don', 'ses_rota_yeniden', 'ses_rota_hesaplandi', 'ses_rota_disi', 'ses_varis', 'ses_nav_basladi', 'ses_nav_bitti',
    'ses_serit_sag', 'ses_serit_sol', 'ses_serit_orta', 'ses_kivrim_sol', 'ses_kivrim_sag', 'ses_kavsak_duz', 'ses_hiz_asimi', 'ses_isik', 'ses_okul', 'ses_sinir_bitti', 'ses_gps_yok'];

  Future<void> _sesSec(String dil) async {
    await _hazirla();
    final kod = kTtsDil[dil] ?? 'en-US';
    _ses = null;
    try { await _tts.setLanguage(kod); } catch (_) {}
    try {
      final ham = await _tts.getVoices;
      final sesler = <Map<String, String>>[
        for (final v in (ham is List ? ham : const [])) if (v is Map) {for (final e in v.entries) '${e.key}': '${e.value}'},
      ];
      final sec = enIyiSes(sesler, dil, ios: !_android);
      if (sec != null) {
        final r = await _tts.setVoice({'name': sec['name'] ?? '', 'locale': sec['locale'] ?? kod, if ((sec['identifier'] ?? '').isNotEmpty) 'identifier': sec['identifier']!});
        if (r == 0 || r == false) { await _tts.setLanguage(kod); } else { _ses = sec; }
      }
    } catch (_) {
      try { await _tts.setLanguage(kod); } catch (_) {}   // ses seçilemedi: motorun varsayılan sesi
    }
    try { await _tts.setSpeechRate(konusmaHizi(dil, android: _android)); } catch (_) {}
  }

  /// Kuyruğa ekler. [oncelik] 0..2; [oncelikli] = 2 (geri uyumluluk).
  Future<void> soyle(String metin, {String? dil, int oncelik = 0, bool oncelikli = false}) async {
    if (!acik.value || metin.trim().isEmpty) return;
    if (oncelikli) oncelik = 2;
    await dilAyarla(dil ?? (_dil.isEmpty ? uygulamaDili.value : _dil));
    if (!acik.value) return;
    if (oncelik >= 2) {
      _kuyruk.removeWhere((k) => k.oncelik < 2);
      _kuyruk.insert(0, (metin: metin, oncelik: oncelik));
      if (_konusuyor && _konusulanOncelik < 2) { await _kes(); _konusuyor = false; }
    } else if (oncelik == 1) {
      _kuyruk.removeWhere((k) => k.oncelik == 0);        // bilgi cümleleri manevra geldiğinde düşer
      _kuyruk.add((metin: metin, oncelik: 1));
    } else {
      if (_kuyruk.length >= 3) _kuyruk.removeAt(0);
      _kuyruk.add((metin: metin, oncelik: 0));
    }
    unawaited(_akit());
  }

  /// Hava anonsu (bilgi önceliği 0): aynı metin [havaTekrarSuresi] (10 dk) içinde yinelenmez.
  Future<void> havaAnonsu(String metin, {String? dil}) async {
    final t = metin.trim();
    if (t.isEmpty || !acik.value) return;
    final simdi = DateTime.now();
    _sonHava.removeWhere((_, z) => simdi.difference(z) >= havaTekrarSuresi);
    if (_sonHava.containsKey(t)) return;
    _sonHava[t] = simdi;
    await soyle(t, dil: dil, oncelik: 0);
  }

  Future<void> _akit() async {
    if (_konusuyor) return;
    _konusuyor = true;
    final tur = ++_tur;
    while (_kuyruk.isNotEmpty && acik.value) {
      final k = _kuyruk.removeAt(0);
      _konusulanOncelik = k.oncelik;
      sonMetin.value = k.metin;
      // önce hazır insan sesi klibi (DA42 Emel sesi); yoksa nöral / sistem sesi
      if (await SesKlip.instance.cal(_dil, k.metin)) { if (tur != _tur) return; continue; }
      if (tur != _tur) return;
      // nöral ses okuyabildiğini okur; okuyamadığı kısım (model yok, gecikme, hata) sistem TTS'e kalır
      String? kalan = seslendirmeMetni(_dil, k.metin);
      if (noralSes.value) {
        try { kalan = await NoralSes.instance.soyle(kalan, _dil, acele: k.oncelik >= 1); } catch (_) {}
        if (tur != _tur) return;                 // kritik anons araya girdi: kuyruğu yeni döngü sürdürür
      }
      if (kalan != null && kalan.isNotEmpty && acik.value) {
        try { await _tts.speak(kalan, focus: true); } catch (_) {}   // focus: Android'de müzik anons süresince kısılır
        if (tur != _tur) return;
      }
    }
    _konusuyor = false;
    unawaited(NoralSes.instance.oturumBirak());   // kısılan müzik eski sesine döner
  }

  Future<void> _kes() async {
    try { await _tts.stop(); } catch (_) {}
    await SesKlip.instance.sustur();
    await NoralSes.instance.sustur();
  }

  /// Kuyruğu boşaltır, konuşmayı keser.
  Future<void> sustur() async {
    _kuyruk.clear();
    await _kes();
    _konusuyor = false;
    unawaited(NoralSes.instance.oturumBirak());
  }

  void ac(bool v) { acik.value = v; if (!v) sustur(); }

  // ── cümle kurucular ─────────────────────────────────────────────────────────

  /// "200 metre sonra sağa dönün." / "Bir kilometre sonra …"
  String mesafeli(String dil, int metre, String yonlendirme) {
    final s = metin(dil);
    final y = _noktali(cumleIci(dil, yonlendirme));
    if (metre == 1000) return s['ses_sonra_1km']!.replaceAll('{y}', y);
    if (metre >= 1000) return s['ses_sonra_km']!.replaceAll('{km}', _ondalik(dil, metre / 1000)).replaceAll('{y}', y);
    return s['ses_sonra_m']!.replaceAll('{m}', '$metre').replaceAll('{y}', y);
  }

  /// Sade manevra cümlesi (7 Ara, Serkan: "sade olsun, car cur konuşmasın"): sokak adı / yön levhası yok, yalnız ne yapılacağı.
  /// null = bu manevra söylenmez (düz devam, ad değişimi, birleşme, kavşak çıkışı).
  String? sadeManevra(String dil, int valhallaTur, {int? cikis}) {
    final a = sadeManevraAnahtari(valhallaTur, cikis: cikis);
    return a == null ? null : metin(dil)[a];
  }

  /// "Şimdi sağa dönün."
  String simdi(String dil, String yonlendirme) => metin(dil)['ses_simdi']!.replaceAll('{y}', _noktali(cumleIci(dil, yonlendirme)));

  /// "…, ardından hemen sola dönün."
  String sonraHemen(String dil, String ilk, String ikinci) =>
      metin(dil)['ses_sonra_hemen']!.replaceAll('{a}', _noktasiz(ilk)).replaceAll('{b}', _noktali(cumleIci(dil, ikinci)));

  /// İki cümleyi tek anonsta birleştirir ("… sağa dönün. Sağ şeridi kullanın.").
  String ekle(String cumle, String? ek) => ek == null || ek.trim().isEmpty ? _noktali(cumle) : '${_noktali(cumle)} ${_noktali(ek)}';

  /// Manevra sonrası onay: "3 kilometre boyunca düz devam edin."
  String donusTamam(String dil, double metre) => metin(dil)['ses_donus_tamam']!.replaceAll('{m}', mesafeMetni(dil, metre));

  /// Şerit ipucu: [gidilecek] soldan indeksler, [sayi] toplam şerit.
  String? seritIpucu(String dil, List<int> gidilecek, int sayi) {
    if (sayi <= 1 || gidilecek.isEmpty || gidilecek.length >= sayi) return null;
    final s = metin(dil);
    final enSag = gidilecek.every((i) => i >= sayi - gidilecek.length);
    final enSol = gidilecek.every((i) => i < gidilecek.length);
    if (gidilecek.length == 1) {
      if (enSag) return s['ses_serit_sag']; if (enSol) return s['ses_serit_sol']; return s['ses_serit_orta'];
    }
    if (enSag) return s['ses_serit_sag_n']!.replaceAll('{n}', '${gidilecek.length}');
    if (enSol) return s['ses_serit_sol_n']!.replaceAll('{n}', '${gidilecek.length}');
    return s['ses_serit_orta'];
  }

  /// "Yol sola kıvrılıyor." (+ "Kavşakta düz devam edin.")
  String kivrim(String dil, double aciDeg, bool kavsak) {
    final s = metin(dil);
    final b = StringBuffer(aciDeg < 0 ? s['ses_kivrim_sol']! : s['ses_kivrim_sag']!);
    if (kavsak) b.write(' ${s['ses_kavsak_duz']}');
    return b.toString();
  }

  /// "850 metre" / "3,2 kilometre" (çoğul ve hâl dile göre: "1 kilometer", "3 километра").
  String mesafeMetni(String dil, double metre) {
    if (metre >= 1000) {
      final km = metre / 1000;
      final yazi = km >= 10 ? '${km.round()}' : _ondalik(dil, km);
      return '$yazi ${_birimAdi(dil, true, yazi)}';
    }
    final m = math.max(50, (metre / 50).round() * 50);
    return '$m ${_birimAdi(dil, false, '$m')}';
  }

  static String _ondalik(String dil, double v) {
    final y = v.toStringAsFixed(1);
    final kisa = y.endsWith('.0') ? y.substring(0, y.length - 2) : y;
    return dil == 'en' ? kisa : kisa.replaceAll('.', ',');
  }

  static String _birimAdi(String dil, bool km, String sayi) {
    final s = metin(dil);
    if (dil == 'ru') return km ? _ruCogul(sayi, 'километр', 'километра', 'километров') : _ruCogul(sayi, 'метр', 'метра', 'метров');
    if (dil == 'en' && sayi == '1') return km ? 'kilometer' : 'meter';
    return s[km ? 'ses_km' : 'ses_metre']!;
  }

  static String _noktasiz(String c) => c.trim().replaceAll(RegExp(r'[.!…\s]+$'), '');
  static String _noktali(String c) { final t = c.trim(); return t.isEmpty || RegExp(r'[.!?…]$').hasMatch(t) ? t : '$t.'; }
}

// ══ saf yardımcılar (cihaz gerektirmez; test/ses_metni_test.dart) ══════════════════════════════════════════════

/// Valhalla manevra türü → sade cümle anahtarı (bkz. [SesliYonlendirme.sadeManevra]).
String? sadeManevraAnahtari(int tur, {int? cikis}) => switch (tur) {
      4 => 'ses_m_varis', 5 => 'ses_m_varis_sag', 6 => 'ses_m_varis_sol',
      9 => 'ses_m_hafif_sag', 10 => 'ses_m_sag', 11 => 'ses_m_keskin_sag', 12 || 13 => 'ses_m_u',
      14 => 'ses_m_keskin_sol', 15 => 'ses_m_sol', 16 => 'ses_m_hafif_sol',
      17 => 'ses_m_rampa_duz', 18 || 20 => 'ses_m_rampa_sag', 19 || 21 => 'ses_m_rampa_sol',
      22 => 'ses_m_catal_duz', 23 => 'ses_m_catal_sag', 24 => 'ses_m_catal_sol',
      26 => cikis != null && cikis >= 1 && cikis <= 6 ? 'ses_m_donel_$cikis' : 'ses_m_donel',
      28 => 'ses_m_feribot',
      _ => null,
    };

const sadeManevraAnahtarlari = ['ses_m_varis', 'ses_m_varis_sag', 'ses_m_varis_sol', 'ses_m_hafif_sag', 'ses_m_sag', 'ses_m_keskin_sag', 'ses_m_u',
  'ses_m_keskin_sol', 'ses_m_sol', 'ses_m_hafif_sol', 'ses_m_rampa_duz', 'ses_m_rampa_sag', 'ses_m_rampa_sol', 'ses_m_catal_duz', 'ses_m_catal_sag',
  'ses_m_catal_sol', 'ses_m_donel_1', 'ses_m_donel_2', 'ses_m_donel_3', 'ses_m_donel_4', 'ses_m_donel_5', 'ses_m_donel_6', 'ses_m_donel', 'ses_m_feribot'];

/// Uygulama dili → konuşma motoru yerel kodu.
const kTtsDil = {'tr': 'tr-TR', 'en': 'en-US', 'de': 'de-DE', 'ru': 'ru-RU', 'nl': 'nl-NL'};

/// flutter_tts hız ölçeği: 0.5 = motorun olağan hızı (eklenti Android'de değeri 2 ile çarpar, iOS'ta 0.5 zaten varsayılandır).
/// Türkçe sürüşte anlaşılır olsun diye bir tık yavaş; Android motoru aynı değerde daha tez konuştuğu için biraz daha düşük.
double konusmaHizi(String dil, {required bool android}) => switch (dil) {
  'tr' => android ? 0.46 : 0.48,
  'de' || 'ru' => android ? 0.48 : 0.49,
  _ => android ? 0.49 : 0.5,
};

const _iosSakaSesleri = {'albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'wobble', 'fred', 'good news', 'jester', 'junior', 'kathy', 'organ',
  'superstar', 'ralph', 'trinoids', 'whisper', 'zarvox'};

/// [sesler] (flutter_tts `getVoices` çıktısı) içinden [dil] için en kaliteli ÇEVRİMDIŞI sesi seçer; uygun ses yoksa null
/// (çağıran `setLanguage` ile motorun varsayılanına düşer).
/// iOS: premium > enhanced > default; Siri, Eloquence ve şaka sesleri alınmaz.
/// Android: ağ gerektiren ("-network") ve verisi inmemiş ("notInstalled") sesler alınmaz; kalite alanı en yüksek olan, eşitlikte "-local" adlı ses.
/// Eşit puanda bölge kodu tam tutan (tr-TR, en-US…) öne geçer; son eşitlikte ada göre ilk ses (seçim kararlı olsun diye).
Map<String, String>? enIyiSes(List<Map<String, String>> sesler, String dil, {required bool ios}) {
  final hedef = (kTtsDil[dil] ?? 'en-US').toLowerCase();
  final on = hedef.split('-').first;
  Map<String, String>? en;
  var enPuan = -1;
  for (final s in sesler) {
    final yerel = (s['locale'] ?? '').toLowerCase().replaceAll('_', '-');
    if (yerel != on && !yerel.startsWith('$on-')) continue;
    final ad = (s['name'] ?? '').toLowerCase();
    if (ad.isEmpty) continue;
    final kalite = (s['quality'] ?? '').toLowerCase();
    int puan;
    if (ios) {
      final kimlik = (s['identifier'] ?? '').toLowerCase();
      if (kimlik.contains('siri') || kimlik.contains('eloquence') || kimlik.contains('speech.synthesis') || kimlik.contains('personalvoice') || _iosSakaSesleri.contains(ad)) continue;
      puan = switch (kalite) { 'premium' => 3000, 'enhanced' => 2000, _ => 1000 };
    } else {
      if (s['network_required'] == '1' || ad.contains('network') || (s['features'] ?? '').toLowerCase().contains('notinstalled')) continue;
      puan = switch (kalite) { 'very high' => 5000, 'high' => 4000, 'normal' => 3000, 'low' => 2000, 'very low' => 1000, _ => 2500 };
      if (ad.endsWith('-local')) puan += 50;
      if (ad == '$hedef-language') puan += 10000;   // telefonun varsayılan sesi (Google TTS'in en doğal sesi; DA42'de kullanılan) her zaman önce
    }
    if (yerel == hedef) puan += 500;
    if (puan > enPuan || (puan == enPuan && ad.compareTo((en?['name'] ?? '').toLowerCase()) < 0)) { en = s; enPuan = puan; }
  }
  return en;
}

RegExp _r(String p, {bool duyarli = true}) => RegExp(p, unicode: true, caseSensitive: duyarli);
const _sb = r'(?<![\p{L}\d])';   // sözcük başı (Türkçe/Kiril harflerle de çalışır; \b yalnız ASCII)
const _ss = r'(?![\p{L}\d])';    // sözcük sonu

String _trKucuk(String c) => c == 'İ' ? 'i' : c == 'I' ? 'ı' : c.toLowerCase();
String _trBuyuk(String c) => c == 'i' ? 'İ' : c == 'ı' ? 'I' : c.toUpperCase();

/// Cümle ortasına gömülecek yönlendirmenin ilk harfini küçültür ("Sağa dönün" → "sağa dönün").
/// Yol kodu (D400), kısaltma (TEM), "U dönüşü" ve özel adla başlayan cümle ("Atatürk Caddesi yönünde…") olduğu gibi kalır.
/// Türkçede İ→i, I→ı (Dart'ın toLowerCase'i "İ"yi bozuk "i̇" yapar).
String cumleIci(String dil, String y) {
  final t = y.trim();
  if (t.isEmpty) return t;
  final soz = t.split(' ');
  final ilk = soz.first.replaceAll(_r(r'[^\p{L}\d]'), '');
  if (ilk.isEmpty || ilk.contains(_r(r'\d')) || (ilk == ilk.toUpperCase() && ilk != ilk.toLowerCase() && (ilk.length > 1 || ilk == 'U'))) return t;
  if (dil == 'tr') {
    // yalnız bilinen yönlendirme sözcükleri küçülür; bilinmeyen ilk sözcük özel ad sayılır ("Kumluca yönünde…")
    final ikinci = soz.length > 1 ? soz[1] : '';
    final kucuk = _trKucuk(ilk[0]) + ilk.substring(1);
    if (!_trBaslangic.contains(kucuk) || ilk != soz.first || ikinci.startsWith(_r(r'\p{Lu}'))) return t;
    return _trKucuk(t[0]) + t.substring(1);
  }
  return t[0].toLowerCase() + t.substring(1);
}

const _trBaslangic = {'sağa', 'sola', 'sağdaki', 'soldaki', 'sağdan', 'soldan', 'ortadan', 'sağ', 'sol', 'orta', 'hafif', 'keskin', 'düz', 'devam', 'döner', 'yol', 'yola',
  'hedefinize', 'hedefiniz', 'çıkıştan', 'bağlantı', 'feribota', 'feribottan', 'kuzey', 'güney', 'doğu', 'batı', 'kuzeydoğu', 'kuzeybatı', 'güneydoğu', 'güneybatı', 'ardından',
  'şimdi', 'rotaya', 'geri', 'ileride', 'trafik', 'hız', 'okul'};

/// Valhalla'nın sesli yönlendirme cümlesini doğal sürücü diline çevirir. Türkçe yerelleştirme makine çevirisi
/// kokuyor ("… işaretine doğru", "rampayı kullanın", "Çatalın sağda kalın", "Decam edin"); bilinen kalıplar yeniden yazılır.
/// Diğer dillerde Valhalla metni düzgün olduğundan yalnız boşluklar toparlanır.
String dogalManevra(String dil, String metin) {
  final t = metin.trim().replaceAll(RegExp(r'\s+'), ' ');
  if (t.isEmpty || dil != 'tr') return t;
  // cümlelere böl ("1234. Sokak" ve "Cd. yönüne" bölünmez)
  final cumleler = t.split(_r(r'(?<=[^\d\s][.!?])\s+(?=[\p{Lu}\d])'));
  final cikti = <String>[];
  for (var c in cumleler) {
    c = c.trim();
    if (c.isEmpty) continue;
    final ardindan = _r(r'^Sonra,?\s+').hasMatch(c) && cikti.isNotEmpty;
    if (ardindan) c = c.replaceFirst(_r(r'^Sonra,?\s+'), '');
    c = _trManevraCumlesi(c.replaceFirstMapped(_r(r'^(Sol|Sağ)'), (m) => _trKucuk(m[1]![0]) + m[1]!.substring(1)));
    if (ardindan) { c = 'Ardından ${cumleIci('tr', c)}'; } else { c = _trBuyuk(c[0]) + c.substring(1); }
    cikti.add(c);
  }
  return cikti.join(' ');
}

const _trSira = ['Birinci', 'İkinci', 'Üçüncü', 'Dördüncü', 'Beşinci', 'Altıncı', 'Yedinci', 'Sekizinci', 'Dokuzuncu', 'Onuncu'];

String _trManevraCumlesi(String c) {
  String d(String desen, String yeni) => c = c.replaceAllMapped(_r(desen), (m) => yeni.replaceAllMapped(RegExp(r'\$(\d)'), (g) => m[int.parse(g[1]!)] ?? ''));
  d(r'Decam edin', 'Devam edin');
  d(r'^Yola katıl\.', 'Yola katılın.');
  d(r'(\d)(kilometre|metre)', r'$1 $2');
  d(r'işaretine doğru for ', 'işaretine doğru ');
  d(r'(\d (?:kilometre|metre)) sonunda,? ', r'$1 sonra ');
  d(r'işaretine doğru', 'yönünde');
  d(r'işaretine giden', 'yönündeki');
  // dönüşler
  d(r'(sol|sağ)a doğru U dönüşü yapın', 'U dönüşü yapın');
  d(r'(sol|sağ)a (?:doğru )?keskin bir dönüş yapın', r'$1a keskin dönün');
  d(r'(sol|sağ)a yönelin', r'hafif $1a dönün');
  d(r'yönüne (?=(?:hafif )?(?:sol|sağ)a |U dönüşü)', 'yönünde ');
  // bağlantı yolu ("rampa")
  d(r'^(.+) rampasını kullanmak için (sol|sağ)a dönün', r'$2a dönüp $1 bağlantı yoluna girin');
  d(r'[Rr]ampayı kullanmak için (sol|sağ)a dönün', r'$1a dönüp bağlantı yoluna girin');
  d(r'^(.+) rampasını kullanmak için düz devam edin', r'Düz devam edip $1 bağlantı yoluna girin');
  d(r'[Rr]ampayı kullanmak için düz devam edin', 'düz devam edip bağlantı yoluna girin');
  d(r'rampasını kullanın', 'bağlantı yoluna girin');
  d(r'(sol|sağ)daki rampayı kullanın', r'$1daki bağlantı yoluna girin');
  d(r'[Rr]ampayı kullanın', 'bağlantı yoluna girin');
  // çıkışlar
  d(r' yönünde çıkın', ' yönüne çıkın');
  d(r'(sol|sağ)daki (?!.*çıkış)(.+) yönüne çıkın', r'$1dan $2 yönüne çıkın');
  // yol ayrımı
  d(r'Çatalın (sol|sağ|orta)da kalın', r'Yol ayrımında $1dan devam edin');
  d(r'(sol|sağ|orta)da kalın', r'$1dan devam edin');
  d(r'yönüne girmek için', 'yönüne gitmek için');
  // döner kavşak
  d(r'^Döner kavşağa girin(?: ve)? (?=\S)', 'Döner kavşakta ');
  d(r'^(.+) yönüne döner kavşaktan çıkın', r'Döner kavşaktan $1 yönüne çıkın');
  for (final s in _trSira) { c = c.replaceAll('$s çıkıştan', '${_trKucuk(s[0])}${s.substring(1)} çıkıştan'); }
  // başlangıç ve varış
  d(r'yönüne (?:ilerleyin|sürün)', 'yönünde ilerleyin');
  d(r'Hedefinize vardınız', 'Hedefinize ulaştınız');
  d(r'(sol|sağ)da kalacak', r'$1da olacak');
  return c;
}

// ── seslendirme ön işlemesi: sayı, birim, kısaltma ────────────────────────────

/// Konuşma motoruna gidecek metni okunuşa göre açar (saf işlev; ekranda gösterilen metin değişmez).
/// tr: "1.2 km" → "bir virgül iki kilometre", "D400" → "D dört yüz", "%48" → "yüzde kırk sekiz", "-4°" → "eksi dört derece", "Cd." → "Caddesi".
/// en: eşdeğeri ("St" → "Street", "1.2 km" → "one point two kilometers"). de/ru/nl: birim, derece, yüzde ve kısaltma açılımı; sayıyı motor okur.
String seslendirmeMetni(String dil, String metin) {
  var t = metin.replaceAll(' ', ' ').replaceAll('−', '-').replaceAll(RegExp('[–—]'), '-').replaceAll(RegExp(r'\s+'), ' ').trim();
  if (t.isEmpty) return t;
  t = switch (dil) { 'tr' => _trSes(t), 'en' => _enSes(t), 'de' => _deSes(t), 'ru' => _ruSes(t), 'nl' => _nlSes(t), _ => t };
  t = t.replaceAllMapped(_r(r'(\p{L})\s*\/\s*(?=\p{L})'), (m) => '${m[1]}, ').replaceAll(_r(r'\s+-\s+'), ', ');
  return t.replaceAll(RegExp(r'\s+'), ' ').replaceAllMapped(RegExp(r' ([,.;:!?])'), (m) => m[1]!).trim();
}

const _sayiDeseni = r'(-?\d+(?:[.,]\d+)?)';

/// Kısaltma açılımı: açılımdan sonra cümle bitiyorsa (metin sonu ya da büyük harfle yeni cümle) nokta korunur.
/// [unvan]: addan önce gelen kısaltma (Dr., Şht.) — ardından büyük harf gelir ama cümle bitmez, nokta atılır.
String _kisaltma(String t, String desen, String acik, {bool duyarli = true, bool noktaSart = false, bool unvan = false}) =>
    t.replaceAllMapped(_r('$_sb(?:$desen)(\\.${noktaSart ? '' : '?'})$_ss', duyarli: duyarli), (m) => '$acik${m[1] == '.' && !unvan && _cumleSonu(m) ? '.' : ''}');

bool _cumleSonu(Match m) => _r(r'^(\s+(?!No\s?[:.])\p{Lu}|\s*$)').hasMatch(m.input.substring(m.end));

/// Sayıları sözcüğe çevirir: aralık, eksi, ondalık, tam sayı (sırayla).
String _sayilariOku(String t, {required String Function(int) oku, required String virgul, required String eksi, required String ile, required String ondalikAyrac, required bool rakamRakam}) {
  t = t.replaceAllMapped(_r(r'(\d)\s?-\s?(?=\d)'), (m) => '${m[1]} $ile ');
  t = t.replaceAll(_r('$_sb-(?=\\d)'), '$eksi ');
  t = t.replaceAllMapped(_r('(?<![\\d.,])(\\d{1,9})[$ondalikAyrac](\\d{1,3})(?!\\d)'), (m) {
    final k = m[2]!;
    String kesir;
    if (rakamRakam) {
      kesir = k.split('').map((r) => oku(int.parse(r))).join(' ');
    } else {
      final sifir = RegExp(r'^0+').stringMatch(k)?.length ?? 0;
      kesir = [for (var i = 0; i < sifir; i++) oku(0), if (sifir < k.length) oku(int.parse(k.substring(sifir)))].join(' ');
    }
    return '${oku(int.parse(m[1]!))} $virgul $kesir';
  });
  return t.replaceAllMapped(_r(r'(\p{L})?(\d{1,12})(?=(\p{L})?)'), (m) => '${m[1] == null ? '' : '${m[1]} '}${oku(int.parse(m[2]!))}${m[3] == null ? '' : ' '}');
}

// Türkçe ----------------------------------------------------------------------

String _trSayi(int n) {
  if (n == 0) return 'sıfır';
  if (n < 0) return 'eksi ${_trSayi(-n)}';
  const birler = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
  const onlar = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  final p = <String>[];
  void uclu(int u, String ek) {
    if (u == 0) return;
    if (ek == 'bin' && u == 1) { p.add('bin'); return; }
    final y = u ~/ 100, o = (u ~/ 10) % 10, b = u % 10;
    if (y > 0) { if (y > 1) p.add(birler[y]); p.add('yüz'); }
    if (o > 0) p.add(onlar[o]);
    if (b > 0) p.add(birler[b]);
    if (ek.isNotEmpty) p.add(ek);
  }
  uclu(n ~/ 1000000000 % 1000, 'milyar'); uclu(n ~/ 1000000 % 1000, 'milyon'); uclu(n ~/ 1000 % 1000, 'bin'); uclu(n % 1000, '');
  return p.join(' ');
}

const _trSiraEki = {'sıfır': 'sıfırıncı', 'bir': 'birinci', 'iki': 'ikinci', 'üç': 'üçüncü', 'dört': 'dördüncü', 'beş': 'beşinci', 'altı': 'altıncı', 'yedi': 'yedinci',
  'sekiz': 'sekizinci', 'dokuz': 'dokuzuncu', 'on': 'onuncu', 'yirmi': 'yirminci', 'otuz': 'otuzuncu', 'kırk': 'kırkıncı', 'elli': 'ellinci', 'altmış': 'altmışıncı',
  'yetmiş': 'yetmişinci', 'seksen': 'sekseninci', 'doksan': 'doksanıncı', 'yüz': 'yüzüncü', 'bin': 'bininci', 'milyon': 'milyonuncu', 'milyar': 'milyarıncı'};

String _trSiraSayi(int n) { final p = _trSayi(n).split(' '); p[p.length - 1] = _trSiraEki[p.last] ?? p.last; return p.join(' '); }

const _trBirim = {'kWh': 'kilovatsaat', 'kW': 'kilovat', 'km': 'kilometre', 'cm': 'santimetre', 'mm': 'milimetre', 'kg': 'kilogram', 'dk': 'dakika', 'sn': 'saniye',
  'sa': 'saat', 'lt': 'litre', 'TL': 'lira', 'm': 'metre', 'L': 'litre', 'l': 'litre'};

String _trSes(String t) {
  // binlik ayraç: 1.250 → 1250
  t = t.replaceAllMapped(_r(r'(?<![\d.,])(\d{1,3}(?:\.\d{3})+)(?![\d])'), (m) => m[1]!.replaceAll('.', ''));
  // hız, sıcaklık, yüzde
  t = t.replaceAllMapped(_r('$_sayiDeseni\\s?km\\/(?:sa|s|h)$_ss'), (m) => 'saatte ${m[1]} kilometre');
  t = t.replaceAllMapped(_r('$_sayiDeseni\\s?m\\/sn?$_ss'), (m) => 'saniyede ${m[1]} metre');
  t = t.replaceAllMapped(_r('(\\d)\\s?°\\s?[CF]?$_ss'), (m) => '${m[1]} derece').replaceAll(_r('°\\s?C$_ss'), 'derece').replaceAll('°', ' derece ');
  t = t.replaceAllMapped(_r('%\\s?$_sayiDeseni'), (m) => 'yüzde ${m[1]}').replaceAllMapped(_r('$_sayiDeseni\\s?%'), (m) => 'yüzde ${m[1]}');
  // birimler (yalnız sayıdan sonra)
  t = t.replaceAllMapped(_r('(\\d)\\s?(${_trBirim.keys.join('|')})$_ss'), (m) => '${m[1]} ${_trBirim[m[2]]}');
  // adres ve unvan kısaltmaları
  t = _kisaltma(t, 'Cd|Cad', 'Caddesi', duyarli: false);
  t = _kisaltma(t, 'Sk|Sok', 'Sokak', duyarli: false);
  t = _kisaltma(t, 'Blv|Bulv', 'Bulvarı', duyarli: false);
  t = _kisaltma(t, 'Mah|Mh', 'Mahallesi', duyarli: false);
  t = _kisaltma(t, 'Apt', 'Apartmanı', duyarli: false);
  t = _kisaltma(t, 'Hst|Hast', 'Hastanesi', duyarli: false, noktaSart: true);
  t = _kisaltma(t, 'Üni|Ünv', 'Üniversitesi', duyarli: false, noktaSart: true);
  t = _kisaltma(t, 'Sit', 'Sitesi', noktaSart: true);
  t = _kisaltma(t, 'Blk', 'Blok', noktaSart: true);
  t = _kisaltma(t, 'Prof', 'Profesör', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Doç', 'Doçent', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Dr', 'Doktor', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Av', 'Avukat', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Öğr', 'Öğretmen', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Şht|Şh', 'Şehit', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Org', 'Orgeneral', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Gen', 'General', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Alb', 'Albay', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Yzb', 'Yüzbaşı', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'Mrş', 'Mareşal', noktaSart: true, unvan: true);
  t = _kisaltma(t, 'OSB', 'Organize Sanayi Bölgesi');
  t = t.replaceAll(_r('${_sb}No\\s?[:.]\\s?(?=\\d)'), 'numara ');
  // yol kodu: D400, D-400, E90, O-5 → "D dört yüz"
  t = t.replaceAllMapped(_r('$_sb([A-ZÇĞİÖŞÜ]{1,2})[-.]?(\\d{1,4})$_ss'), (m) => '${m[1]} ${_trSayi(int.parse(m[2]!))}');
  // saat: 14:30 → "on dört otuz"
  t = t.replaceAllMapped(_r(r'(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])'), (m) {
    final dk = int.parse(m[2]!);
    return '${_trSayi(int.parse(m[1]!))}${dk == 0 ? '' : ' ${dk < 10 ? 'sıfır ' : ''}${_trSayi(dk)}'}';
  });
  // sıra sayısı: "2. çıkış", "1234. Sokak"
  t = t.replaceAllMapped(_r(r'(?<![\d.,])(\d{1,6})\.(?=\s+(?:\p{Ll}|Sokak|Sokağı|Cadde|Bulvar|Çıkış|Kısım|Etap|Köprü))'), (m) => _trSiraSayi(int.parse(m[1]!)));
  t = _sayilariOku(t, oku: _trSayi, virgul: 'virgül', eksi: 'eksi', ile: 'ile', ondalikAyrac: '.,', rakamRakam: false);
  return t.replaceAll('&', ' ve ');
}

// İngilizce --------------------------------------------------------------------

String _enSayi(int n) {
  if (n == 0) return 'zero';
  if (n < 0) return 'minus ${_enSayi(-n)}';
  const k = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
    'seventeen', 'eighteen', 'nineteen'];
  const o = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  final p = <String>[];
  void uclu(int u, String ek) {
    if (u == 0) return;
    if (u >= 100) p.add('${k[u ~/ 100]} hundred');
    final r = u % 100;
    if (r > 0 && r < 20) { p.add(k[r]); } else if (r >= 20) { p.add('${o[r ~/ 10]}${r % 10 > 0 ? '-${k[r % 10]}' : ''}'); }
    if (ek.isNotEmpty) p.add(ek);
  }
  uclu(n ~/ 1000000000 % 1000, 'billion'); uclu(n ~/ 1000000 % 1000, 'million'); uclu(n ~/ 1000 % 1000, 'thousand'); uclu(n % 1000, '');
  return p.join(' ');
}

String _enSiraSayi(int n) {
  const ozel = {'one': 'first', 'two': 'second', 'three': 'third', 'five': 'fifth', 'eight': 'eighth', 'nine': 'ninth', 'twelve': 'twelfth'};
  final s = _enSayi(n);
  final i = math.max(s.lastIndexOf(' '), s.lastIndexOf('-')) + 1;
  final son = s.substring(i);
  return s.substring(0, i) + (ozel[son] ?? (son.endsWith('y') ? '${son.substring(0, son.length - 1)}ieth' : '${son}th'));
}

const _enBirim = {'km/h': ('kilometers per hour', 'kilometers per hour'), 'mph': ('mile per hour', 'miles per hour'), 'kWh': ('kilowatt hour', 'kilowatt hours'),
  'km': ('kilometer', 'kilometers'), 'cm': ('centimeter', 'centimeters'), 'mm': ('millimeter', 'millimeters'), 'kg': ('kilogram', 'kilograms'),
  'min': ('minute', 'minutes'), 'mi': ('mile', 'miles'), 'ft': ('foot', 'feet'), 'm': ('meter', 'meters'), 'L': ('liter', 'liters')};

const _enYol = {'Ave': 'Avenue', 'Rd': 'Road', 'Blvd': 'Boulevard', 'Ln': 'Lane', 'Hwy': 'Highway', 'Pkwy': 'Parkway', 'Ct': 'Court', 'Pl': 'Place', 'Sq': 'Square',
  'Fwy': 'Freeway', 'Expy': 'Expressway', 'Rte': 'Route', 'Ter': 'Terrace', 'Cir': 'Circle', 'Mt': 'Mount', 'Jr': 'Junior'};

String _enSes(String t) {
  t = t.replaceAllMapped(_r(r'(?<![\d.,])(\d{1,3}(?:,\d{3})+)(?![\d])'), (m) => m[1]!.replaceAll(',', ''));
  t = t.replaceAllMapped(_r('(?<![\\d.])(-?\\d+(?:\\.\\d+)?)\\s?°\\s?[CF]?$_ss'), (m) => '${m[1]} ${m[1] == '1' || m[1] == '-1' ? 'degree' : 'degrees'}').replaceAll('°', ' degrees ');
  t = t.replaceAllMapped(_r(r'%\s?(-?\d+(?:\.\d+)?)'), (m) => '${m[1]} percent').replaceAllMapped(_r(r'(\d)\s?%'), (m) => '${m[1]} percent');
  t = t.replaceAllMapped(_r('(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s?(${_enBirim.keys.map(RegExp.escape).join('|')})$_ss'), (m) { final b = _enBirim[m[2]]!; return '${m[1]} ${m[1] == '1' ? b.$1 : b.$2}'; });
  // "Main St" → Street, "St. John's" → Saint; "Park Dr" → Drive, "Dr. King" → Doctor
  t = t.replaceAllMapped(_r("(?<=[\\p{Lu}\\d][\\p{L}\\d'’]* )St(\\.?)$_ss"), (m) => 'Street${m[1] == '.' && _cumleSonu(m) ? '.' : ''}');
  t = t.replaceAll(_r('${_sb}St\\.?(?= \\p{Lu})'), 'Saint');
  t = t.replaceAllMapped(_r("(?<=[\\p{Lu}\\d][\\p{L}\\d'’]* )Dr(\\.?)$_ss"), (m) => 'Drive${m[1] == '.' && _cumleSonu(m) ? '.' : ''}');
  t = t.replaceAll(_r('${_sb}Dr\\.(?= \\p{Lu})'), 'Doctor');
  _enYol.forEach((k, v) => t = _kisaltma(t, k, v, unvan: k == 'Mt'));
  t = t.replaceAllMapped(_r('$_sb([A-Z]{1,2})[-.]?(\\d{1,4})$_ss'), (m) => '${m[1]} ${_enSayi(int.parse(m[2]!))}');
  t = t.replaceAllMapped(_r(r'(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])'), (m) {
    final dk = int.parse(m[2]!);
    return '${_enSayi(int.parse(m[1]!))} ${dk == 0 ? "o'clock" : '${dk < 10 ? 'oh ' : ''}${_enSayi(dk)}'}';
  });
  t = t.replaceAllMapped(_r('(?<![\\d.,])(\\d{1,6})(?:st|nd|rd|th)$_ss'), (m) => _enSiraSayi(int.parse(m[1]!)));
  t = _sayilariOku(t, oku: _enSayi, virgul: 'point', eksi: 'minus', ile: 'to', ondalikAyrac: '.', rakamRakam: true);
  return t.replaceAll('&', ' and ');
}

// Almanca, Rusça, Felemenkçe: birim ve kısaltma açılımı (sayıyı motor okur) -----

/// Ortak: binlik noktayı siler, ondalık noktayı virgüle çevirir (motor "1.2"yi tarih/sıra gibi okumasın), eksi işaretini sözcüğe çevirir.
String _ortakSayi(String t, String eksi) {
  t = t.replaceAllMapped(_r(r'(?<![\d.,])(\d{1,3}(?:\.\d{3})+)(?![\d])'), (m) => m[1]!.replaceAll('.', ''));
  t = t.replaceAllMapped(_r(r'(?<![\d.,])(\d+)\.(\d{1,2})(?![\d.])'), (m) => '${m[1]},${m[2]}');
  return t.replaceAll(_r('$_sb-(?=\\d)'), '$eksi ');
}

String _birimler(String t, Map<String, String Function(String)> birim) =>
    t.replaceAllMapped(_r('(?<![\\d.,])(\\d+(?:,\\d+)?)\\s?(${birim.keys.map(RegExp.escape).join('|')})$_ss'), (m) => '${m[1]} ${birim[m[2]]!(m[1]!)}');

String _deSes(String t) {
  t = _ortakSayi(t, 'minus');
  t = _birimler(t, {'km/h': (_) => 'Kilometer pro Stunde', 'kWh': (_) => 'Kilowattstunden', 'km': (_) => 'Kilometer', 'min': (s) => s == '1' ? 'Minute' : 'Minuten', 'm': (_) => 'Meter',
    '°C': (_) => 'Grad', '°': (_) => 'Grad', '%': (_) => 'Prozent'});
  t = t.replaceAllMapped(_r(r'%\s?(\d+(?:,\d+)?)'), (m) => '${m[1]} Prozent').replaceAll('°', ' Grad ');
  t = t.replaceAll(_r(r'(?<=\p{L})str\.'), 'straße').replaceAll(_r('${_sb}Str\\.'), 'Straße').replaceAll(_r('${_sb}Pl\\.'), 'Platz').replaceAll(_r('${_sb}St\\.(?= \\p{Lu})'), 'Sankt');
  return t.replaceAll('&', ' und ');
}

String _nlSes(String t) {
  t = _ortakSayi(t, 'min');
  t = _birimler(t, {'km/u': (_) => 'kilometer per uur', 'km/h': (_) => 'kilometer per uur', 'kWh': (_) => 'kilowattuur', 'km': (_) => 'kilometer', 'min': (s) => s == '1' ? 'minuut' : 'minuten',
    'm': (_) => 'meter', '°C': (s) => s == '1' ? 'graad' : 'graden', '°': (s) => s == '1' ? 'graad' : 'graden', '%': (_) => 'procent'});
  t = t.replaceAllMapped(_r(r'%\s?(\d+(?:,\d+)?)'), (m) => '${m[1]} procent').replaceAll('°', ' graden ');
  t = t.replaceAll(_r(r'(?<=\p{L})str\.'), 'straat').replaceAll(_r('${_sb}St\\.(?= \\p{Lu})'), 'Sint');
  return t.replaceAll('&', ' en ');
}

/// Rusça sayı uyumu: 1 километр · 2–4 километра · 5+ километров; kesirli sayıda tamlayan tekil ("1,5 километра").
String _ruCogul(String sayi, String bir, String iki, String bes) {
  if (sayi.contains(',') || sayi.contains('.')) return iki;
  final n = (int.tryParse(sayi) ?? 0).abs() % 100, b = n % 10;
  if (n >= 11 && n <= 14) return bes;
  if (b == 1) return bir;
  if (b >= 2 && b <= 4) return iki;
  return bes;
}

String _ruSes(String t) {
  t = _ortakSayi(t, 'минус');
  String km(String s) => _ruCogul(s, 'километр', 'километра', 'километров');
  String derece(String s) => _ruCogul(s, 'градус', 'градуса', 'градусов');
  String yuzde(String s) => _ruCogul(s, 'процент', 'процента', 'процентов');
  t = _birimler(t, {'км/ч': (s) => '${km(s)} в час', 'km/h': (s) => '${km(s)} в час', 'км': km, 'km': km, 'мин': (s) => _ruCogul(s, 'минута', 'минуты', 'минут'),
    'м': (s) => _ruCogul(s, 'метр', 'метра', 'метров'), 'm': (s) => _ruCogul(s, 'метр', 'метра', 'метров'), '°C': derece, '°': derece, '%': yuzde});
  t = t.replaceAllMapped(_r(r'%\s?(\d+(?:,\d+)?)'), (m) => '${m[1]} ${yuzde(m[1]!)}').replaceAll('°', ' градусов ');
  t = t.replaceAll(_r('$_sbул\\.'), 'улица').replaceAll(_r('$_sb(?:пр-т|просп\\.|пр\\.)'), 'проспект').replaceAll(_r('$_sbпер\\.'), 'переулок')
      .replaceAll(_r('$_sbпл\\.'), 'площадь').replaceAll(_r('$_sbш\\.'), 'шоссе').replaceAll(_r('$_sbнаб\\.'), 'набережная');
  return t.replaceAll('&', ' и ');
}

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {
      'ses_m_varis': 'hedefinize ulaşacaksınız', 'ses_m_varis_sag': 'hedefiniz sağda', 'ses_m_varis_sol': 'hedefiniz solda', 'ses_m_hafif_sag': 'hafif sağa dönün', 'ses_m_sag': 'sağa dönün', 'ses_m_keskin_sag': 'keskin sağa dönün', 'ses_m_u': 'U dönüşü yapın', 'ses_m_keskin_sol': 'keskin sola dönün', 'ses_m_sol': 'sola dönün', 'ses_m_hafif_sol': 'hafif sola dönün', 'ses_m_rampa_duz': 'bağlantı yoluna girin', 'ses_m_rampa_sag': 'sağdaki bağlantı yoluna girin', 'ses_m_rampa_sol': 'soldaki bağlantı yoluna girin', 'ses_m_catal_duz': 'yol ayrımında düz devam edin', 'ses_m_catal_sag': 'yol ayrımında sağdan devam edin', 'ses_m_catal_sol': 'yol ayrımında soldan devam edin', 'ses_m_donel_1': 'döner kavşakta birinci çıkıştan çıkın', 'ses_m_donel_2': 'döner kavşakta ikinci çıkıştan çıkın', 'ses_m_donel_3': 'döner kavşakta üçüncü çıkıştan çıkın', 'ses_m_donel_4': 'döner kavşakta dördüncü çıkıştan çıkın', 'ses_m_donel_5': 'döner kavşakta beşinci çıkıştan çıkın', 'ses_m_donel_6': 'döner kavşakta altıncı çıkıştan çıkın', 'ses_m_donel': 'döner kavşağa girin', 'ses_m_feribot': 'feribota binin',
      'ses_noral_baslik': 'Doğal ses', 'ses_noral_aciklama': 'İnsan sesine yakın, internetsiz çalışan yönlendirme sesi. İlk kullanımda yaklaşık {mb} MB iner.', 'ses_noral_iniyor': 'Doğal ses iniyor… %{p}', 'ses_noral_aciliyor': 'Doğal ses hazırlanıyor…', 'ses_noral_hazir': 'Doğal ses hazır', 'ses_noral_hata': 'Doğal ses indirilemedi, yeniden denenecek. Şimdilik telefonun sesi kullanılıyor.', 'ses_noral_sistem': 'Telefonun sesi kullanılıyor',
      'ses_isik': 'Trafik ışığına yaklaşıyorsunuz.',
      'ses_yaya': 'Yaya geçidine yaklaşıyorsunuz.', 'ses_dur': 'İleride dur levhası.', 'ses_mola': 'İki saattir yoldasınız. Uygun bir yerde mola verin.',
      'ses_kamera': 'İleride hız kamerası var{sinir}.', 'ses_sinir': 'hız sınırı', 'ses_sinir_yeni': 'Hız sınırı {n}.', 'ses_sinir_dustu': 'Hız sınırı düştü, {n}.', 'ses_sinir_yukseldi': 'Hız sınırı yükseldi, {n}.', 'ses_sinir_bitti': 'Hız sınırı bölgesi bitti.', 'nav_bildirim_baslik': 'Navigasyon sürüyor', 'nav_bildirim_metin': 'Konum ve yolculuk kaydı arka planda devam ediyor', 'ses_okul': 'Okul bölgesi, yavaşlayın.', 'ses_gps_yok': 'GPS sinyali kesildi, konumunuz tahmini olarak gösteriliyor.',
      'ses_dik_yokus': '{m} metre sonra yüzde {p} eğimli yokuş başlıyor.', 'ses_dik_inis': '{m} metre sonra yüzde {p} eğimli iniş başlıyor.','ses_sonra_m': '{m} metre sonra {y}', 'ses_sonra_1km': 'Bir kilometre sonra {y}', 'ses_sonra_km': '{km} kilometre sonra {y}', 'ses_simdi': 'Şimdi {y}', 'ses_sonra_hemen': '{a}, ardından hemen {b}', 'ses_donus_tamam': '{m} boyunca düz devam edin.', 'ses_km': 'kilometre', 'ses_metre': 'metre',
      'ses_serit_sag': 'Sağ şeridi kullanın.', 'ses_serit_sol': 'Sol şeridi kullanın.', 'ses_serit_orta': 'Orta şeridi kullanın.', 'ses_serit_sag_n': 'Sağdaki {n} şeritten birini kullanın.', 'ses_serit_sol_n': 'Soldaki {n} şeritten birini kullanın.',
      'ses_kivrim_sol': 'Yol sola kıvrılıyor.', 'ses_kivrim_sag': 'Yol sağa kıvrılıyor.', 'ses_kavsak_duz': 'Kavşakta düz devam edin.', 'ses_rotaya_don': 'Rotaya dönün.', 'ses_rota_hesaplandi': 'Rota yeniden hesaplandı.',
      'ses_rota_yeniden': 'Rota yeniden hesaplanıyor.', 'ses_hiz_asimi': 'Hız sınırını aşıyorsunuz, lütfen yavaşlayın.', 'ses_varis': 'Hedefinize ulaştınız.', 'ses_nav_basladi': 'Navigasyon başladı.', 'ses_nav_bitti': 'Navigasyon durduruldu.', 'ses_yakit_az': 'Yakıtınız hedefe yetmeyebilir. En yakın istasyona uğrayın.', 'ses_rota_disi': 'Rotadan ayrıldınız.'},
    'en': {
      'ses_m_varis': 'you will arrive at your destination', 'ses_m_varis_sag': 'your destination is on the right', 'ses_m_varis_sol': 'your destination is on the left', 'ses_m_hafif_sag': 'bear right', 'ses_m_sag': 'turn right', 'ses_m_keskin_sag': 'turn sharp right', 'ses_m_u': 'make a U-turn', 'ses_m_keskin_sol': 'turn sharp left', 'ses_m_sol': 'turn left', 'ses_m_hafif_sol': 'bear left', 'ses_m_rampa_duz': 'take the ramp', 'ses_m_rampa_sag': 'take the ramp on the right', 'ses_m_rampa_sol': 'take the ramp on the left', 'ses_m_catal_duz': 'at the fork, continue straight', 'ses_m_catal_sag': 'at the fork, keep right', 'ses_m_catal_sol': 'at the fork, keep left', 'ses_m_donel_1': 'at the roundabout, take the first exit', 'ses_m_donel_2': 'at the roundabout, take the second exit', 'ses_m_donel_3': 'at the roundabout, take the third exit', 'ses_m_donel_4': 'at the roundabout, take the fourth exit', 'ses_m_donel_5': 'at the roundabout, take the fifth exit', 'ses_m_donel_6': 'at the roundabout, take the sixth exit', 'ses_m_donel': 'enter the roundabout', 'ses_m_feribot': 'take the ferry',
      'ses_noral_baslik': 'Natural voice', 'ses_noral_aciklama': 'A human-like guidance voice that works offline. About {mb} MB is downloaded on first use.', 'ses_noral_iniyor': 'Downloading natural voice… {p}%', 'ses_noral_aciliyor': 'Preparing natural voice…', 'ses_noral_hazir': 'Natural voice ready', 'ses_noral_hata': 'Natural voice could not be downloaded and will be retried. Using the phone voice for now.', 'ses_noral_sistem': 'Using the phone voice',
      'ses_isik': 'Traffic light ahead.',
      'ses_yaya': 'Pedestrian crossing ahead.', 'ses_dur': 'Stop sign ahead.', 'ses_mola': 'You have been driving for two hours. Take a break when it is safe.',
      'ses_kamera': 'Speed camera ahead{sinir}.', 'ses_sinir': 'speed limit', 'ses_sinir_yeni': 'Speed limit {n}.', 'ses_sinir_dustu': 'Speed limit down to {n}.', 'ses_sinir_yukseldi': 'Speed limit up to {n}.', 'ses_sinir_bitti': 'End of speed limit zone.', 'nav_bildirim_baslik': 'Navigation in progress', 'nav_bildirim_metin': 'Location and trip recording continue in the background', 'ses_okul': 'School zone, slow down.', 'ses_gps_yok': 'GPS signal lost. Your position is being estimated.',
      'ses_dik_yokus': 'In {m} meters, a {p} percent uphill grade begins.', 'ses_dik_inis': 'In {m} meters, a {p} percent downhill grade begins.','ses_sonra_m': 'In {m} meters, {y}', 'ses_sonra_1km': 'In one kilometer, {y}', 'ses_sonra_km': 'In {km} kilometers, {y}', 'ses_simdi': 'Now, {y}', 'ses_sonra_hemen': '{a}, then immediately {b}', 'ses_donus_tamam': 'Continue straight for {m}.', 'ses_km': 'kilometers', 'ses_metre': 'meters',
      'ses_serit_sag': 'Use the right lane.', 'ses_serit_sol': 'Use the left lane.', 'ses_serit_orta': 'Use the middle lane.', 'ses_serit_sag_n': 'Use one of the {n} right lanes.', 'ses_serit_sol_n': 'Use one of the {n} left lanes.',
      'ses_kivrim_sol': 'The road bends to the left.', 'ses_kivrim_sag': 'The road bends to the right.', 'ses_kavsak_duz': 'Continue straight at the junction.', 'ses_rotaya_don': 'Return to the route.', 'ses_rota_hesaplandi': 'Route recalculated.',
      'ses_rota_yeniden': 'Recalculating route.', 'ses_hiz_asimi': 'You are over the speed limit. Please slow down.', 'ses_varis': 'You have arrived at your destination.', 'ses_nav_basladi': 'Navigation started.', 'ses_nav_bitti': 'Navigation stopped.', 'ses_yakit_az': 'You may not have enough fuel to reach your destination. Stop at the nearest station.', 'ses_rota_disi': 'You have left the route.'},
    'de': {
      'ses_m_varis': 'erreichen Sie Ihr Ziel', 'ses_m_varis_sag': 'liegt Ihr Ziel rechts', 'ses_m_varis_sol': 'liegt Ihr Ziel links', 'ses_m_hafif_sag': 'halten Sie sich rechts', 'ses_m_sag': 'biegen Sie rechts ab', 'ses_m_keskin_sag': 'biegen Sie scharf rechts ab', 'ses_m_u': 'wenden Sie', 'ses_m_keskin_sol': 'biegen Sie scharf links ab', 'ses_m_sol': 'biegen Sie links ab', 'ses_m_hafif_sol': 'halten Sie sich links', 'ses_m_rampa_duz': 'fahren Sie auf die Auffahrt', 'ses_m_rampa_sag': 'nehmen Sie die Ausfahrt rechts', 'ses_m_rampa_sol': 'nehmen Sie die Ausfahrt links', 'ses_m_catal_duz': 'fahren Sie an der Gabelung geradeaus', 'ses_m_catal_sag': 'halten Sie sich an der Gabelung rechts', 'ses_m_catal_sol': 'halten Sie sich an der Gabelung links', 'ses_m_donel_1': 'nehmen Sie im Kreisverkehr die erste Ausfahrt', 'ses_m_donel_2': 'nehmen Sie im Kreisverkehr die zweite Ausfahrt', 'ses_m_donel_3': 'nehmen Sie im Kreisverkehr die dritte Ausfahrt', 'ses_m_donel_4': 'nehmen Sie im Kreisverkehr die vierte Ausfahrt', 'ses_m_donel_5': 'nehmen Sie im Kreisverkehr die fünfte Ausfahrt', 'ses_m_donel_6': 'nehmen Sie im Kreisverkehr die sechste Ausfahrt', 'ses_m_donel': 'fahren Sie in den Kreisverkehr', 'ses_m_feribot': 'nehmen Sie die Fähre',
      'ses_noral_baslik': 'Natürliche Stimme', 'ses_noral_aciklama': 'Eine menschlich klingende Ansagestimme, die offline funktioniert. Bei der ersten Nutzung werden etwa {mb} MB geladen.', 'ses_noral_iniyor': 'Natürliche Stimme wird geladen… {p} %', 'ses_noral_aciliyor': 'Natürliche Stimme wird vorbereitet…', 'ses_noral_hazir': 'Natürliche Stimme bereit', 'ses_noral_hata': 'Die natürliche Stimme konnte nicht geladen werden, ein neuer Versuch folgt. Vorerst wird die Telefonstimme verwendet.', 'ses_noral_sistem': 'Telefonstimme wird verwendet',
      'ses_isik': 'Ampel voraus.',
      'ses_yaya': 'Fußgängerüberweg voraus.', 'ses_dur': 'Stoppschild voraus.', 'ses_mola': 'Sie fahren seit zwei Stunden. Machen Sie bei Gelegenheit eine Pause.',
      'ses_kamera': 'Blitzer voraus{sinir}.', 'ses_sinir': 'Tempolimit', 'ses_sinir_yeni': 'Tempolimit {n}.', 'ses_sinir_dustu': 'Tempolimit sinkt auf {n}.', 'ses_sinir_yukseldi': 'Tempolimit steigt auf {n}.', 'ses_sinir_bitti': 'Ende der Geschwindigkeitsbegrenzung.', 'nav_bildirim_baslik': 'Navigation läuft', 'nav_bildirim_metin': 'Standort und Fahrtaufzeichnung laufen im Hintergrund weiter', 'ses_okul': 'Schulzone, langsam fahren.', 'ses_gps_yok': 'GPS-Signal verloren. Ihre Position wird geschätzt.',
      'ses_dik_yokus': 'In {m} Metern beginnt eine Steigung von {p} Prozent.', 'ses_dik_inis': 'In {m} Metern beginnt ein Gefälle von {p} Prozent.','ses_sonra_m': 'In {m} Metern {y}', 'ses_sonra_1km': 'In einem Kilometer {y}', 'ses_sonra_km': 'In {km} Kilometern {y}', 'ses_simdi': 'Jetzt {y}', 'ses_sonra_hemen': '{a}, dann sofort {b}', 'ses_donus_tamam': 'Fahren Sie {m} geradeaus.', 'ses_km': 'Kilometer', 'ses_metre': 'Meter',
      'ses_serit_sag': 'Bitte die rechte Spur benutzen.', 'ses_serit_sol': 'Bitte die linke Spur benutzen.', 'ses_serit_orta': 'Bitte die mittlere Spur benutzen.', 'ses_serit_sag_n': 'Bitte eine der {n} rechten Spuren benutzen.', 'ses_serit_sol_n': 'Bitte eine der {n} linken Spuren benutzen.',
      'ses_kivrim_sol': 'Die Straße macht eine Linkskurve.', 'ses_kivrim_sag': 'Die Straße macht eine Rechtskurve.', 'ses_kavsak_duz': 'An der Kreuzung geradeaus weiterfahren.', 'ses_rotaya_don': 'Bitte kehren Sie zur Route zurück.', 'ses_rota_hesaplandi': 'Route neu berechnet.',
      'ses_rota_yeniden': 'Route wird neu berechnet.', 'ses_hiz_asimi': 'Sie überschreiten das Tempolimit. Bitte langsamer fahren.', 'ses_varis': 'Sie haben Ihr Ziel erreicht.', 'ses_nav_basladi': 'Navigation gestartet.', 'ses_nav_bitti': 'Navigation beendet.', 'ses_yakit_az': 'Der Kraftstoff reicht möglicherweise nicht bis zum Ziel. Suchen Sie die nächste Tankstelle.', 'ses_rota_disi': 'Sie haben die Route verlassen.'},
    'ru': {
      'ses_m_varis': 'вы прибудете в пункт назначения', 'ses_m_varis_sag': 'пункт назначения справа', 'ses_m_varis_sol': 'пункт назначения слева', 'ses_m_hafif_sag': 'держитесь правее', 'ses_m_sag': 'поверните направо', 'ses_m_keskin_sag': 'резко поверните направо', 'ses_m_u': 'развернитесь', 'ses_m_keskin_sol': 'резко поверните налево', 'ses_m_sol': 'поверните налево', 'ses_m_hafif_sol': 'держитесь левее', 'ses_m_rampa_duz': 'въезжайте на съезд', 'ses_m_rampa_sag': 'съезжайте направо', 'ses_m_rampa_sol': 'съезжайте налево', 'ses_m_catal_duz': 'на развилке двигайтесь прямо', 'ses_m_catal_sag': 'на развилке держитесь правее', 'ses_m_catal_sol': 'на развилке держитесь левее', 'ses_m_donel_1': 'на круговом движении сверните на первый съезд', 'ses_m_donel_2': 'на круговом движении сверните на второй съезд', 'ses_m_donel_3': 'на круговом движении сверните на третий съезд', 'ses_m_donel_4': 'на круговом движении сверните на четвёртый съезд', 'ses_m_donel_5': 'на круговом движении сверните на пятый съезд', 'ses_m_donel_6': 'на круговом движении сверните на шестой съезд', 'ses_m_donel': 'въезжайте на круговое движение', 'ses_m_feribot': 'заезжайте на паром',
      'ses_noral_baslik': 'Естественный голос', 'ses_noral_aciklama': 'Голос подсказок, близкий к человеческому, работает без интернета. При первом использовании загружается около {mb} МБ.', 'ses_noral_iniyor': 'Загрузка естественного голоса… {p}%', 'ses_noral_aciliyor': 'Подготовка естественного голоса…', 'ses_noral_hazir': 'Естественный голос готов', 'ses_noral_hata': 'Не удалось загрузить естественный голос, попытка будет повторена. Пока используется голос телефона.', 'ses_noral_sistem': 'Используется голос телефона',
      'ses_isik': 'Впереди светофор.',
      'ses_yaya': 'Впереди пешеходный переход.', 'ses_dur': 'Впереди знак «Стоп».', 'ses_mola': 'Вы в пути уже два часа. Сделайте остановку в удобном месте.',
      'ses_kamera': 'Впереди камера{sinir}.', 'ses_sinir': 'ограничение', 'ses_sinir_yeni': 'Ограничение скорости {n}.', 'ses_sinir_dustu': 'Ограничение скорости снижено, {n}.', 'ses_sinir_yukseldi': 'Ограничение скорости повышено, {n}.', 'ses_sinir_bitti': 'Конец зоны ограничения скорости.', 'nav_bildirim_baslik': 'Навигация активна', 'nav_bildirim_metin': 'Определение местоположения и запись поездки продолжаются в фоне', 'ses_okul': 'Школьная зона, снизьте скорость.', 'ses_gps_yok': 'Сигнал GPS потерян. Ваше положение определяется приблизительно.',
      'ses_dik_yokus': 'Через {m} метров начинается подъём с уклоном {p} процентов.', 'ses_dik_inis': 'Через {m} метров начинается спуск с уклоном {p} процентов.','ses_sonra_m': 'Через {m} метров {y}', 'ses_sonra_1km': 'Через один километр {y}', 'ses_sonra_km': 'Через {km} километров {y}', 'ses_simdi': 'Сейчас {y}', 'ses_sonra_hemen': '{a}, затем сразу {b}', 'ses_donus_tamam': 'Продолжайте движение прямо {m}.', 'ses_km': 'километров', 'ses_metre': 'метров',
      'ses_serit_sag': 'Держитесь правой полосы.', 'ses_serit_sol': 'Держитесь левой полосы.', 'ses_serit_orta': 'Держитесь средней полосы.', 'ses_serit_sag_n': 'Используйте одну из {n} правых полос.', 'ses_serit_sol_n': 'Используйте одну из {n} левых полос.',
      'ses_kivrim_sol': 'Дорога поворачивает налево.', 'ses_kivrim_sag': 'Дорога поворачивает направо.', 'ses_kavsak_duz': 'На перекрёстке двигайтесь прямо.', 'ses_rotaya_don': 'Вернитесь на маршрут.', 'ses_rota_hesaplandi': 'Маршрут пересчитан.',
      'ses_rota_yeniden': 'Маршрут пересчитывается.', 'ses_hiz_asimi': 'Вы превышаете скорость. Пожалуйста, сбавьте скорость.', 'ses_varis': 'Вы прибыли в пункт назначения.', 'ses_nav_basladi': 'Навигация начата.', 'ses_nav_bitti': 'Навигация остановлена.', 'ses_yakit_az': 'Топлива может не хватить до цели. Найдите ближайшую заправку.', 'ses_rota_disi': 'Вы отклонились от маршрута.'},
    'nl': {
      'ses_m_varis': 'bereikt u uw bestemming', 'ses_m_varis_sag': 'ligt uw bestemming rechts', 'ses_m_varis_sol': 'ligt uw bestemming links', 'ses_m_hafif_sag': 'houdt u rechts', 'ses_m_sag': 'slaat u rechtsaf', 'ses_m_keskin_sag': 'slaat u scherp rechtsaf', 'ses_m_u': 'keert u om', 'ses_m_keskin_sol': 'slaat u scherp linksaf', 'ses_m_sol': 'slaat u linksaf', 'ses_m_hafif_sol': 'houdt u links', 'ses_m_rampa_duz': 'neemt u de oprit', 'ses_m_rampa_sag': 'neemt u de afrit rechts', 'ses_m_rampa_sol': 'neemt u de afrit links', 'ses_m_catal_duz': 'gaat u bij de splitsing rechtdoor', 'ses_m_catal_sag': 'houdt u bij de splitsing rechts', 'ses_m_catal_sol': 'houdt u bij de splitsing links', 'ses_m_donel_1': 'neemt u op de rotonde de eerste afslag', 'ses_m_donel_2': 'neemt u op de rotonde de tweede afslag', 'ses_m_donel_3': 'neemt u op de rotonde de derde afslag', 'ses_m_donel_4': 'neemt u op de rotonde de vierde afslag', 'ses_m_donel_5': 'neemt u op de rotonde de vijfde afslag', 'ses_m_donel_6': 'neemt u op de rotonde de zesde afslag', 'ses_m_donel': 'gaat u de rotonde op', 'ses_m_feribot': 'neemt u de veerboot',
      'ses_noral_baslik': 'Natuurlijke stem', 'ses_noral_aciklama': 'Een menselijk klinkende navigatiestem die offline werkt. Bij het eerste gebruik wordt ongeveer {mb} MB gedownload.', 'ses_noral_iniyor': 'Natuurlijke stem wordt gedownload… {p}%', 'ses_noral_aciliyor': 'Natuurlijke stem wordt voorbereid…', 'ses_noral_hazir': 'Natuurlijke stem gereed', 'ses_noral_hata': 'De natuurlijke stem kon niet worden gedownload; er volgt een nieuwe poging. Voorlopig wordt de telefoonstem gebruikt.', 'ses_noral_sistem': 'Telefoonstem wordt gebruikt',
      'ses_isik': 'Verkeerslicht vooruit.',
      'ses_yaya': 'Zebrapad vooruit.', 'ses_dur': 'Stopbord vooruit.', 'ses_mola': 'Je rijdt al twee uur. Neem een pauze op een veilige plek.',
      'ses_kamera': 'Flitser vooruit{sinir}.', 'ses_sinir': 'maximumsnelheid', 'ses_sinir_yeni': 'Maximumsnelheid {n}.', 'ses_sinir_dustu': 'Maximumsnelheid omlaag naar {n}.', 'ses_sinir_yukseldi': 'Maximumsnelheid omhoog naar {n}.', 'ses_sinir_bitti': 'Einde snelheidsbeperking.', 'nav_bildirim_baslik': 'Navigatie actief', 'nav_bildirim_metin': 'Locatie en ritregistratie lopen door op de achtergrond', 'ses_okul': 'Schoolzone, langzaam rijden.', 'ses_gps_yok': 'Gps-signaal verloren. Uw positie wordt geschat.',
      'ses_dik_yokus': 'Over {m} meter begint een helling omhoog van {p} procent.', 'ses_dik_inis': 'Over {m} meter begint een afdaling van {p} procent.','ses_sonra_m': 'Over {m} meter {y}', 'ses_sonra_1km': 'Over één kilometer {y}', 'ses_sonra_km': 'Over {km} kilometer {y}', 'ses_simdi': 'Nu {y}', 'ses_sonra_hemen': '{a}, daarna direct {b}', 'ses_donus_tamam': 'Rijd {m} rechtdoor.', 'ses_km': 'kilometer', 'ses_metre': 'meter',
      'ses_serit_sag': 'Gebruik de rechter rijstrook.', 'ses_serit_sol': 'Gebruik de linker rijstrook.', 'ses_serit_orta': 'Gebruik de middelste rijstrook.', 'ses_serit_sag_n': 'Gebruik een van de {n} rechter rijstroken.', 'ses_serit_sol_n': 'Gebruik een van de {n} linker rijstroken.',
      'ses_kivrim_sol': 'De weg buigt naar links.', 'ses_kivrim_sag': 'De weg buigt naar rechts.', 'ses_kavsak_duz': 'Rij rechtdoor op de kruising.', 'ses_rotaya_don': 'Keer terug naar de route.', 'ses_rota_hesaplandi': 'Route opnieuw berekend.',
      'ses_rota_yeniden': 'Route wordt opnieuw berekend.', 'ses_hiz_asimi': 'U rijdt te hard. Verminder uw snelheid.', 'ses_varis': 'U bent op uw bestemming aangekomen.', 'ses_nav_basladi': 'Navigatie gestart.', 'ses_nav_bitti': 'Navigatie gestopt.', 'ses_yakit_az': 'De brandstof is mogelijk niet genoeg tot de bestemming. Zoek het dichtstbijzijnde station.', 'ses_rota_disi': 'U bent van de route afgeweken.'},
  });
}
