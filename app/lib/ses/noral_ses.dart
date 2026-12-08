import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';

import 'package:archive/archive_io.dart';
import 'package:audio_session/audio_session.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:just_audio/just_audio.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa;

/// Çevrimdışı nöral ses (Piper/VITS modelleri, sherpa-onnx). Ücretsiz, anahtarsız; sentez tümüyle cihazda.
/// Model uygulamaya gömülmez: dil ilk kullanıldığında arka planda iner (uygulama destek dizini), açılır ve
/// ayrı bir izlekte (Isolate) yüklenir. Hazır olana kadar ve her hata/eksikte çağıran sistem TTS'e düşer:
/// [soyle] okuyamadığı metni geri verir. Üretilen ses WAV olarak disk önbelleğine yazılır; aynı cümle
/// ikinci kez sentezlenmez ("Sağ şeridi kullanın." gibi sık cümleler anında çalar).
/// Saf yardımcılar dosyanın sonunda (test/noral_ses_test.dart).

// ── ayar sabitleri (ses karakteri ve sınırlar tek yerde) ───────────────────────

/// Modellerin indirildiği sürüm (k2-fsa/sherpa-onnx "tts-models"); arşiv = `<ad>.tar.bz2`.
const kNoralModelKok = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models';

/// Konuşma temposu (VITS length_scale): 1.0 modelin olağan hızı, büyüdükçe yavaşlar. Sürüşte yumuşak ve anlaşılır olsun diye bir tık yavaş.
const kNoralUzunluk = 1.05;

/// Sentez izlek sayısı (çok çekirdekli telefonda 2; daha fazlası ısıtır, kazancı az).
const kNoralIzlek = 2;

/// Manevra cümlesinin ilk parçası bu sürede hazır olmazsa o cümleyi sistem TTS okur (sentez sürer, önbelleğe girer).
const kNoralIlkParcaSiniri = Duration(milliseconds: 1400);

/// Acelesi olmayan bilgi cümlesinde (hava, onay) ilk parça için beklenen en uzun süre.
const kNoralBilgiSiniri = Duration(seconds: 4);

/// Bu uzunluğu aşan cümle virgülden bölünür; ilk parça hemen çalar, kalanı o sırada sentezlenir.
const kNoralUzunCumle = 90;

/// Disk önbelleği tavanı (22 kHz tek kanal ≈ 44 KB/sn; 30 MB ≈ 11 dakika ses). Aşılınca en eski dosyalar silinir.
const kNoralOnbellekSiniri = 30 * 1024 * 1024;

/// Bir dilin nöral modeli. [gurultu]/[gurultuW] = VITS noise_scale / noise_w (model kartındaki önerilen değer).
class NoralModel {
  const NoralModel(this.dil, this.ad, this.lisans, {this.mb = 67, this.gurultu = 0.667, this.gurultuW = 0.8, this.uzunluk = kNoralUzunluk});
  final String dil, ad, lisans;
  final int mb;
  final double gurultu, gurultuW, uzunluk;
  String get adres => '$kNoralModelKok/$ad.tar.bz2';
}

/// Dil → varsayılan model. Yalnız veri kümesi lisansı ticari kullanıma açık (CC0 / kamu malı) sesler:
/// tr_TR-dfki (CC BY-NC-SA), en_US-ryan / hfc (CC BY-NC-SA), en_US-lessac (Blizzard), ru_RU-ruslan (CC BY-NC-SA) bilerek YOK.
const kNoralModeller = <String, NoralModel>{
  'tr': NoralModel('tr', 'vits-piper-tr_TR-fahrettin-medium', 'CC0'),
  'en': NoralModel('en', 'vits-piper-en_US-ljspeech-medium', 'kamu malı (LJ Speech)'),
  'de': NoralModel('de', 'vits-piper-de_DE-thorsten-medium', 'CC0', gurultu: 0.5, gurultuW: 0.333),
  'ru': NoralModel('ru', 'vits-piper-ru_RU-denis-medium', 'CC0', gurultu: 0.5, gurultuW: 0.333),
  'nl': NoralModel('nl', 'vits-piper-nl_NL-pim-medium', 'CC0', gurultu: 0.5, gurultuW: 0.333),
};

enum NoralDurum { yok, iniyor, aciliyor, hazir, hata }

class NoralSes {
  NoralSes._();
  static final instance = NoralSes._();

  /// Geçerli dilin model durumu (ayarlar satırı için) ve indirme ilerlemesi (0..1).
  final ValueNotifier<NoralDurum> durum = ValueNotifier<NoralDurum>(NoralDurum.yok);
  final ValueNotifier<double> ilerleme = ValueNotifier<double>(0);

  String _dil = '';
  NoralModel? _model;                 // işçide yüklü model
  SendPort? _isciKapi;
  ReceivePort? _gelen;
  Future<void>? _hazirlik;
  int _hazirlikNo = 0, _hataSayisi = 0, _isNo = 0, _konusmaNo = 0;
  DateTime _sonrakiDeneme = DateTime(0);
  String? _kok, _onbellek;
  final Map<int, Completer<bool>> _isler = {};
  final Map<String, Future<String?>> _suren = {};
  final Queue<String> _isinacak = Queue<String>();
  bool _isiniyor = false;
  AudioPlayer? _calar;
  AudioSession? _oturum;
  bool _oturumAcik = false;

  static bool get _destekli => !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  /// [dil] için model yüklü ve sentez yapılabilir mi?
  bool hazir(String dil) => _isciKapi != null && _dil == dil && durum.value == NoralDurum.hazir;

  /// [dil] modelini hazırlar: diskte yoksa indirir, açar, işçi izleğe yükler. Yinelenen çağrı zararsızdır;
  /// hata sonrası artan aralıkla (20 sn, 1 dk, 5 dk) yeniden dener — kesilen indirme kaldığı yerden sürer.
  Future<void> hazirla(String dil) {
    if (!_destekli) return Future.value();
    if (_dil == dil) {
      if (_hazirlik != null) return _hazirlik!;
      if (hazir(dil)) return Future.value();
      if (durum.value == NoralDurum.hata && DateTime.now().isBefore(_sonrakiDeneme)) return Future.value();
    }
    _dil = dil;
    final no = ++_hazirlikNo;
    final onceki = _hazirlik;
    return _hazirlik = () async {
      if (onceki != null) { try { await onceki; } catch (_) {} }
      try { await _hazirlaIc(dil); } finally { if (no == _hazirlikNo) _hazirlik = null; }
    }();
  }

  Future<void> _hazirlaIc(String dil) async {
    if (_dil != dil) return;
    _isciKapat();
    final m = kNoralModeller[dil];
    if (m == null) { durum.value = NoralDurum.yok; return; }
    try {
      final kok = _kok ??= p.join((await getApplicationSupportDirectory()).path, 'noral-ses');
      if (_onbellek == null) {
        _onbellek = p.join((await getApplicationCacheDirectory()).path, 'noral-ses');
        await Directory(_onbellek!).create(recursive: true);
        unawaited(_onbellekBuda());
      }
      final dizin = noralModelDizini(kok, m);
      var d = noralModelDosyalari(dizin);
      if (d == null) {
        ilerleme.value = 0;
        durum.value = NoralDurum.iniyor;
        await _indirVeAc(m, kok);
        d = noralModelDosyalari(dizin);
        if (d == null) throw StateError('model dosyaları eksik');
      }
      if (_dil != dil) return;
      durum.value = NoralDurum.aciliyor;
      try {
        await _isciBaslat(m, d);
      } catch (_) {
        // model yüklenemedi: dosya bozuk say, sil; sonraki denemede yeniden iner
        try { await Directory(dizin).delete(recursive: true); } catch (_) {}
        rethrow;
      }
      if (_dil != dil) { _isciKapat(); return; }
      _hataSayisi = 0;
      durum.value = NoralDurum.hazir;
    } catch (e) {
      debugPrint('NoralSes: $dil hazırlanamadı: $e');
      if (_dil != dil) return;
      _isciKapat();
      _sonrakiDeneme = DateTime.now().add(Duration(seconds: const [20, 60, 300][_hataSayisi.clamp(0, 2)]));
      _hataSayisi++;
      durum.value = NoralDurum.hata;
    }
  }

  // ── indirme ve arşiv ─────────────────────────────────────────────────────────

  Future<void> _indirVeAc(NoralModel m, String kok) async {
    final parca = File(noralArsivYolu(kok, m));
    await parca.parent.create(recursive: true);
    await _indir(m, parca);
    durum.value = NoralDurum.aciliyor;
    final gecici = Directory(p.join(kok, '.ac-${m.ad}'));
    try {
      if (gecici.existsSync()) await gecici.delete(recursive: true);
      await compute(_arsivAc, [parca.path, gecici.path]);   // bzip2 sağlaması (CRC) burada doğrulanır
      var kaynak = Directory(p.join(gecici.path, m.ad));
      if (!kaynak.existsSync()) kaynak = gecici.listSync().whereType<Directory>().first;
      if (noralModelDosyalari(kaynak.path) == null) throw StateError('arşiv içeriği beklenen düzende değil');
      final hedef = Directory(noralModelDizini(kok, m));
      if (hedef.existsSync()) await hedef.delete(recursive: true);
      await kaynak.rename(hedef.path);
    } catch (_) {
      try { await parca.delete(); } catch (_) {}   // bozuk arşiv: sil, sonraki denemede baştan iner
      rethrow;
    } finally {
      try { if (gecici.existsSync()) await gecici.delete(recursive: true); } catch (_) {}
    }
    try { await parca.delete(); } catch (_) {}
  }

  /// Arşivi [parca] dosyasına indirir; dosya yarımsa `Range` ile kaldığı yerden sürdürür.
  Future<void> _indir(NoralModel m, File parca) async {
    var bas = parca.existsSync() ? parca.lengthSync() : 0;
    final istemci = http.Client();
    try {
      final istek = http.Request('GET', Uri.parse(m.adres));
      if (bas > 0) istek.headers['Range'] = 'bytes=$bas-';
      final y = await istemci.send(istek).timeout(const Duration(seconds: 30));
      if (y.statusCode == 416) return;                       // dosya zaten tam (bozuksa açılırken silinir)
      if (y.statusCode != 200 && y.statusCode != 206) throw HttpException('indirme ${y.statusCode}');
      if (y.statusCode == 200) bas = 0;                      // sunucu aralığı yok saydı: baştan
      final toplam = bas + (y.contentLength ?? 0);
      final yazici = parca.openWrite(mode: bas > 0 ? FileMode.append : FileMode.write);
      var alinan = bas;
      try {
        await for (final b in y.stream.timeout(const Duration(seconds: 45))) {
          yazici.add(b);
          alinan += b.length;
          if (toplam > 0) {
            final oran = ((alinan / toplam) * 100).floor() / 100;
            if (oran != ilerleme.value) ilerleme.value = oran.clamp(0, 1).toDouble();
          }
        }
      } finally {
        await yazici.close();
      }
      if (toplam > bas && alinan != toplam) throw const HttpException('indirme yarıda kesildi');
    } finally {
      istemci.close();
    }
  }

  // ── işçi izlek (sentez) ──────────────────────────────────────────────────────

  Future<void> _isciBaslat(NoralModel m, ({String model, String belirtec, String veri}) d) async {
    final gelen = ReceivePort();
    final hazir = Completer<SendPort>();
    gelen.listen((ileti) {
      if (ileti is! List) {                                   // işçi kapandı/çöktü
        if (!hazir.isCompleted) hazir.completeError(StateError('işçi başlamadan kapandı'));
        if (identical(_gelen, gelen)) { _isciKapat(); if (durum.value == NoralDurum.hazir) durum.value = NoralDurum.yok; }
        gelen.close();
        return;
      }
      switch (ileti[0]) {
        case 'hazir': if (!hazir.isCompleted) hazir.complete(ileti[1] as SendPort);
        case 'hata': if (!hazir.isCompleted) hazir.completeError(StateError('${ileti[1]}'));
        case 'bitti': _isler.remove(ileti[1])?.complete(ileti[2] == true);
      }
    });
    Isolate? izlek;
    try {
      izlek = await Isolate.spawn(_isciGiris, [gelen.sendPort, d.model, d.belirtec, d.veri, m.gurultu, m.gurultuW, m.uzunluk, Platform.numberOfProcessors >= 4 ? kNoralIzlek : 1],
          onExit: gelen.sendPort, errorsAreFatal: true, debugName: 'noral-ses');
      _isciKapi = await hazir.future.timeout(const Duration(seconds: 30));
      _gelen = gelen;
      _model = m;
    } catch (_) {
      izlek?.kill(priority: Isolate.immediate);
      gelen.close();
      rethrow;
    }
  }

  void _isciKapat() {
    _isciKapi?.send(null);
    _isciKapi = null;
    _gelen = null;
    _model = null;
    _isinacak.clear();
    for (final c in _isler.values) { if (!c.isCompleted) c.complete(false); }
    _isler.clear();
  }

  /// [parca]yı sentezler (ya da önbellekten bulur); WAV dosyasının yolunu, olmazsa null döner.
  Future<String?> _sentezle(String parca) {
    final m = _model, kapi = _isciKapi, dizin = _onbellek;
    if (m == null || kapi == null || dizin == null) return Future.value();
    final yol = p.join(dizin, '${noralOnbellekAnahtari(m, parca)}.wav');
    final suren = _suren[yol];
    if (suren != null) return suren;
    if (File(yol).existsSync()) return Future.value(yol);
    return _suren[yol] = () async {
      final no = ++_isNo;
      final c = _isler[no] = Completer<bool>();
      kapi.send([no, parca, yol]);
      try { return await c.future ? yol : null; } finally { _suren.remove(yol); }
    }();
  }

  /// Sık geçecek cümleleri boşta önceden sentezler (önbelleğe yazar); gerçek anons beklerken araya girmez.
  void onIsit(String dil, Iterable<String> metinler) {
    if (!hazir(dil)) return;
    for (final t in metinler) { _isinacak.addAll(noralParcalar(t)); }
    unawaited(_isit());
  }

  Future<void> _isit() async {
    if (_isiniyor) return;
    _isiniyor = true;
    try {
      while (_isinacak.isNotEmpty && _isciKapi != null) {
        if (_isler.isNotEmpty) { await Future<void>.delayed(const Duration(milliseconds: 400)); continue; }
        await _sentezle(_isinacak.removeFirst());
      }
    } finally {
      _isiniyor = false;
    }
  }

  // ── konuşma ──────────────────────────────────────────────────────────────────

  /// [metin]i (okunuşa açılmış hâliyle) nöral sesle okur. Okunamayan kısmı geri verir: null = tamamı okundu ya da
  /// [sustur] ile kesildi; dolu = çağıran bu metni sistem TTS ile okumalı (model hazır değil, sentez gecikti/başarısız).
  /// [acele]: manevra cümlesi — ilk parça [kNoralIlkParcaSiniri] içinde hazır olmazsa beklenmez.
  Future<String?> soyle(String metin, String dil, {bool acele = true}) async {
    if (!hazir(dil)) {
      if (_destekli) unawaited(hazirla(dil));
      return metin;
    }
    final parcalar = noralParcalar(metin);
    if (parcalar.isEmpty) return null;
    final no = ++_konusmaNo;
    try {
      var sonraki = _sentezle(parcalar.first);
      var dosya = await sonraki.timeout(acele ? kNoralIlkParcaSiniri : kNoralBilgiSiniri, onTimeout: () => null);
      if (no != _konusmaNo) return null;
      if (dosya == null) return metin;
      await oturumAc();
      for (var i = 0; i < parcalar.length; i++) {
        if (i + 1 < parcalar.length) sonraki = _sentezle(parcalar[i + 1]);   // bu parça çalarken sıradaki sentezlenir
        await _cal(dosya!, no);
        if (no != _konusmaNo) return null;
        if (i + 1 < parcalar.length) {
          dosya = await sonraki;
          if (no != _konusmaNo) return null;
          if (dosya == null) return parcalar.sublist(i + 1).join(' ');
        }
      }
      return null;
    } catch (e) {
      debugPrint('NoralSes: okunamadı: $e');
      return no == _konusmaNo ? metin : null;
    }
  }

  Future<void> _cal(String yol, int no) async {
    final c = _calar ??= AudioPlayer(handleInterruptions: false, handleAudioSessionActivation: false);
    try {
      await c.setFilePath(yol);
    } catch (_) {
      try { File(yol).deleteSync(); } catch (_) {}            // çalınamayan dosya önbellekte kalmasın
      rethrow;
    }
    if (no != _konusmaNo) return;
    await c.play().timeout(const Duration(seconds: 45), onTimeout: () {});   // çalma bitince (ya da durdurulunca) döner
    if (no == _konusmaNo) await c.pause();                    // "çalıyor" bayrağı insin; sıradaki play() yeniden başlatabilsin
  }

  /// Ses oturumu: iOS playback + duckOthers (müzik kısılır, podcast duraklar, sessiz anahtarı kesmez; arka planda konuşur),
  /// Android navigasyon anonsu + geçici "kısılabilir" odak. flutter_tts yolundaki ayarın aynısı.
  Future<void> oturumAc() async {
    try {
      final o = _oturum ??= await AudioSession.instance;
      await o.configure(AudioSessionConfiguration(
        avAudioSessionCategory: AVAudioSessionCategory.playback,
        avAudioSessionCategoryOptions: AVAudioSessionCategoryOptions.duckOthers | AVAudioSessionCategoryOptions.interruptSpokenAudioAndMixWithOthers,
        avAudioSessionMode: AVAudioSessionMode.voicePrompt,
        avAudioSessionSetActiveOptions: AVAudioSessionSetActiveOptions.notifyOthersOnDeactivation,
        androidAudioAttributes: const AndroidAudioAttributes(contentType: AndroidAudioContentType.speech, usage: AndroidAudioUsage.assistanceNavigationGuidance),
        androidAudioFocusGainType: AndroidAudioFocusGainType.gainTransientMayDuck,
        androidWillPauseWhenDucked: false,
      ));
      await o.setActive(true);
      _oturumAcik = true;
    } catch (e) {
      debugPrint('NoralSes: ses oturumu açılamadı: $e');      // oturumsuz da çalar; yalnız müzik kısılmaz
    }
  }

  /// Anons kuyruğu boşalınca çağrılır: odak bırakılır, kısılan müzik eski sesine döner.
  Future<void> oturumBirak() async {
    if (!_oturumAcik) return;
    _oturumAcik = false;
    try { await _oturum?.setActive(false); } catch (_) {}
  }

  /// Süren nöral konuşmayı keser (sentezi biten parça önbellekte kalır).
  Future<void> sustur() async {
    _konusmaNo++;
    try { await _calar?.stop(); } catch (_) {}
  }

  /// Nöral sesi kapatır: konuşma kesilir, işçi izlek ve bellekteki model bırakılır (diskteki model kalır).
  Future<void> kapat() async {
    _dil = '';
    _hazirlikNo++;
    await sustur();
    await oturumBirak();
    _isciKapat();
    durum.value = NoralDurum.yok;
  }

  /// [dil] modelini diskten siler (yer açmak için); gerekirse yeniden iner.
  Future<void> modelSil(String dil) async {
    final m = kNoralModeller[dil], kok = _kok;
    if (m == null || kok == null) return;
    if (_dil == dil) await kapat();
    try { await Directory(noralModelDizini(kok, m)).delete(recursive: true); } catch (_) {}
    try { await File(noralArsivYolu(kok, m)).delete(); } catch (_) {}
  }

  Future<void> _onbellekBuda() async {
    try {
      final dosyalar = <({String yol, int boyut, DateTime zaman})>[];
      await for (final f in Directory(_onbellek!).list()) {
        if (f is! File) continue;
        final s = await f.stat();
        dosyalar.add((yol: f.path, boyut: s.size, zaman: s.modified));
      }
      for (final yol in noralOnbellekSilinecekler(dosyalar, kNoralOnbellekSiniri)) {
        try { await File(yol).delete(); } catch (_) {}
      }
    } catch (_) {}
  }
}

// ══ işçi izlek girişleri (üst düzey: kapanış yakalamaz) ═════════════════════════

Future<void> _arsivAc(List<String> a) => extractFileToDisk(a[0], a[1], verify: true);

/// Sentez izleği: modeli bir kez yükler, gelen `[no, metin, wavYolu]` işlerini sırayla üretip dosyaya yazar.
/// sherpa-onnx bağlaması izleğe özeldir; `initBindings` burada ayrıca çağrılır.
void _isciGiris(List<Object?> a) {
  final ana = a[0] as SendPort;
  final sherpa.OfflineTts tts;
  try {
    sherpa.initBindings();
    tts = sherpa.OfflineTts(sherpa.OfflineTtsConfig(
      model: sherpa.OfflineTtsModelConfig(
        vits: sherpa.OfflineTtsVitsModelConfig(model: a[1] as String, tokens: a[2] as String, dataDir: a[3] as String,
            noiseScale: a[4] as double, noiseScaleW: a[5] as double, lengthScale: a[6] as double),
        numThreads: a[7] as int, debug: false, provider: 'cpu'),
      maxNumSentences: 1,
    ));
  } catch (e) {
    ana.send(['hata', '$e']);
    return;
  }
  final gelen = ReceivePort();
  gelen.listen((ileti) {
    if (ileti is! List) { try { tts.free(); } catch (_) {} gelen.close(); return; }
    final yol = ileti[2] as String;
    var tamam = false;
    try {
      final ses = tts.generate(text: ileti[1] as String, sid: 0, speed: 1.0);
      if (ses.samples.isNotEmpty && ses.sampleRate > 0) {
        final gecici = File('$yol.yaz');
        gecici.writeAsBytesSync(noralWav(ses.samples, ses.sampleRate), flush: true);
        gecici.renameSync(yol);
        tamam = true;
      }
    } catch (_) {}
    ana.send(['bitti', ileti[0], tamam]);
  });
  ana.send(['hazir', gelen.sendPort]);
}

// ══ saf yardımcılar (cihaz gerektirmez; test/noral_ses_test.dart) ═══════════════

/// Açılmış modelin dizini: `<kök>/<model adı>`.
String noralModelDizini(String kok, NoralModel m) => p.join(kok, m.ad);

/// İndirilmekte olan arşivin yolu (yarım dosya burada bekler, sürdürülür).
String noralArsivYolu(String kok, NoralModel m) => p.join(kok, '${m.ad}.tar.bz2.parca');

/// [dizin]de eksiksiz bir Piper modeli varsa dosya yollarını verir, yoksa null (eksik/yarım model yüklenmez:
/// sherpa-onnx eksik dosyada süreci sonlandırabildiği için denetim burada yapılır).
({String model, String belirtec, String veri})? noralModelDosyalari(String dizin) {
  try {
    final d = Directory(dizin);
    if (!d.existsSync()) return null;
    final belirtec = File(p.join(dizin, 'tokens.txt'));
    final veri = Directory(p.join(dizin, 'espeak-ng-data'));
    if (!belirtec.existsSync() || belirtec.lengthSync() == 0 || !File(p.join(veri.path, 'phontab')).existsSync()) return null;
    final modeller = d.listSync().whereType<File>().where((f) => f.path.endsWith('.onnx') && f.lengthSync() > 1024 * 1024).toList()
      ..sort((a, b) => a.path.compareTo(b.path));
    if (modeller.isEmpty) return null;
    return (model: modeller.first.path, belirtec: belirtec.path, veri: veri.path);
  } catch (_) {
    return null;
  }
}

/// Önbellek anahtarı: model + ses ayarı + metin (boşlukları toparlanmış). Ayar ya da model değişirse eski dosyalar eşleşmez.
String noralOnbellekAnahtari(NoralModel m, String metin) {
  final t = metin.trim().replaceAll(RegExp(r'\s+'), ' ');
  return sha1.convert(utf8.encode('${m.ad}|${m.uzunluk}|${m.gurultu}|${m.gurultuW}|$t')).toString().substring(0, 24);
}

/// Metni sentez parçalarına böler: önce cümleler ("2. çıkış", "A. Menderes" bölünmez), [uzun]u aşan cümle virgül/noktalı
/// virgülden. Kısa parça hem çabuk sentezlenir hem önbellekte yeniden kullanılır ("Sağ şeridi kullanın.").
List<String> noralParcalar(String metin, {int uzun = kNoralUzunCumle}) {
  final t = metin.trim().replaceAll(RegExp(r'\s+'), ' ');
  if (t.isEmpty) return const [];
  final cikti = <String>[];
  for (final c in t.split(RegExp(r'(?<=[^\d\s][^\d\s.][.!?…])\s+', unicode: true))) {
    if (c.length <= uzun) { cikti.add(c); continue; }
    var biriken = '';
    for (final b in c.split(RegExp(r'(?<=[,;:])\s+'))) {
      if (biriken.isEmpty) { biriken = b; continue; }
      // çok kısa parça tek başına kalmasın (tonlama bozulur); sığıyorsa öncekine eklenir
      if (biriken.length < 30 || b.length < 20 && biriken.length + b.length + 1 <= uzun) { biriken = '$biriken $b'; } else { cikti.add(biriken); biriken = b; }
    }
    if (biriken.isNotEmpty) cikti.add(biriken);
  }
  return cikti;
}

/// Önbellek [sinir] baytı aşıyorsa silinecek dosyalar: en eskiden başlayarak, toplam sınırın %70'ine inene kadar.
List<String> noralOnbellekSilinecekler(List<({String yol, int boyut, DateTime zaman})> dosyalar, int sinir) {
  var toplam = dosyalar.fold<int>(0, (t, d) => t + d.boyut);
  if (toplam <= sinir) return const [];
  final sirali = [...dosyalar]..sort((a, b) => a.zaman.compareTo(b.zaman));
  final sil = <String>[];
  for (final d in sirali) {
    if (toplam <= sinir * 0.7) break;
    sil.add(d.yol);
    toplam -= d.boyut;
  }
  return sil;
}

/// Kayan noktalı örnekleri (-1..1) 16 bit tek kanal PCM WAV'a çevirir.
Uint8List noralWav(Float32List ornekler, int hz) {
  final n = ornekler.length * 2;
  final b = ByteData(44 + n);
  void yaz(int konum, String s) { for (var i = 0; i < s.length; i++) { b.setUint8(konum + i, s.codeUnitAt(i)); } }
  yaz(0, 'RIFF'); b.setUint32(4, 36 + n, Endian.little); yaz(8, 'WAVE');
  yaz(12, 'fmt '); b.setUint32(16, 16, Endian.little); b.setUint16(20, 1, Endian.little); b.setUint16(22, 1, Endian.little);
  b.setUint32(24, hz, Endian.little); b.setUint32(28, hz * 2, Endian.little); b.setUint16(32, 2, Endian.little); b.setUint16(34, 16, Endian.little);
  yaz(36, 'data'); b.setUint32(40, n, Endian.little);
  for (var i = 0; i < ornekler.length; i++) {
    final v = ornekler[i];
    b.setInt16(44 + i * 2, v.isNaN ? 0 : (v.clamp(-1.0, 1.0) * 32767).round(), Endian.little);
  }
  return b.buffer.asUint8List();
}
