import 'dart:async';
import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';

import '../algila/nesne_algilayici.dart';
import '../algila/trafik_izleyici.dart';
import '../hesap/kullanici_ayarlari.dart';
import '../kayit/veritabani.dart';

/// `dashcam` tablosu satırı.
class DashcamKaydi {
  final int id;
  final int? yolculukId;
  final DateTime baslangic;
  final int sureSn;
  final String dosya;
  final int boyutBayt;
  final bool kilitli;
  final double? lat, lng;
  const DashcamKaydi({required this.id, this.yolculukId, required this.baslangic, required this.sureSn, required this.dosya, required this.boyutBayt, required this.kilitli, this.lat, this.lng});
  factory DashcamKaydi.fromMap(Map<String, dynamic> m) => DashcamKaydi(
        id: m['id'] as int, yolculukId: m['yolculuk_id'] as int?, baslangic: DateTime.fromMillisecondsSinceEpoch(m['baslangic'] as int),
        sureSn: (m['sure_sn'] as int?) ?? 0, dosya: m['dosya'] as String, boyutBayt: (m['boyut_bayt'] as int?) ?? 0, kilitli: m['kilitli'] == 1,
        lat: (m['lat'] as num?)?.toDouble(), lng: (m['lng'] as num?)?.toDouble(),
      );
}

/// Dash cam: arka kamera 1080p, döngüsel kayıt (3 dk parçalar), depolama sınırı (varsayılan 4 GB) aşılınca
/// en eski kilitsiz parça silinir. "Kilitle" olay anını korur; GPS hızından ani yavaşlama (>25 km/sa/sn) otomatik kilitler.
/// Kayıt ekrandan bağımsız sürer: harita ekranı DashcamEkrani'ni kapatsa da servis kaydı sürdürür (uygulama önde kaldıkça).
class DashcamServisi {
  DashcamServisi._();
  static final instance = DashcamServisi._();

  static const parcaSuresi = Duration(minutes: 3);
  /// km/sa/sn — bunun üstünde yavaşlama "olay" sayılır
  static const aniYavaslamaEsigi = 25.0;
  static const _asgariHizKmh = 30.0;

  CameraController? kamera;
  final hazir = ValueNotifier<bool>(false);
  final kayitta = ValueNotifier<bool>(false);
  final parcaNo = ValueNotifier<int>(0);
  final parcaSure = ValueNotifier<int>(0);        // mevcut parçanın saniyesi
  final mevcutKilitli = ValueNotifier<bool>(false);
  final hizKmh = ValueNotifier<double>(0);
  final kullanilanBayt = ValueNotifier<int>(0);
  /// Otomatik kilit sayacı: UI dinler, her artışta uyarı gösterir.
  final otoKilit = ValueNotifier<int>(0);
  String? hata;

  /// Kameradan yol nesnesi algılama (araç, yaya…): açıkken kayıtta ve önizlemede kareler taranır.
  final algilama = ValueNotifier<bool>(true);
  /// Son izlenen nesneler (bize göre konum, mesafe, hız) — harita ekranı 3D sahneye aktarır.
  final trafik = ValueNotifier<List<YolNesnesi>>(const []);
  final _algilayici = NesneAlgilayici();
  final _izleyici = TrafikIzleyici();
  int _donme = 90;
  DateTime _sonKare = DateTime(2000);
  bool _akisAcik = false;
  /// Harita/navigasyonun bildirdiği kendi hızımız (m/s) — dash cam GPS'i kapalıyken kullanılır.
  double disHizMs = 0;

  /// Navigasyon modülü aktif yolculuğu bildirir; parçalar bu yolculuğa bağlanır.
  int? yolculukId;

  Timer? _parcaSayaci, _saniye;
  DateTime? _parcaBaslangic;
  StreamSubscription<Position>? _gps;
  Position? _sonKonum;
  int? _sonParcaId;
  DateTime? _sonParcaBitis;
  bool _donuyor = false;

  Future<Directory> _dizin() async {
    final d = Directory(p.join((await getApplicationDocumentsDirectory()).path, 'dashcam'));
    if (!d.existsSync()) d.createSync(recursive: true);
    return d;
  }

  /// Kamerayı hazırlar (arka, 1080p, sesli). Hata → `hata` dolu, hazir=false.
  Future<bool> hazirla() async {
    if (kamera != null && kamera!.value.isInitialized) { hazir.value = true; return true; }
    hata = null;
    try {
      final liste = await availableCameras();
      final arka = liste.where((c) => c.lensDirection == CameraLensDirection.back).toList();
      if (arka.isEmpty) { hata = 'kamera_yok'; hazir.value = false; return false; }
      _donme = arka.first.sensorOrientation;
      // kare akışı (algılama) için ham YUV/BGRA; video kaydı etkilenmez
      final k = CameraController(arka.first, ResolutionPreset.veryHigh, enableAudio: true,
          imageFormatGroup: Platform.isIOS ? ImageFormatGroup.bgra8888 : ImageFormatGroup.yuv420);
      await k.initialize();
      kamera = k;
      hazir.value = true;
      unawaited(_algilayici.yukle().then((_) => onizlemeAlgila()).catchError((e) => debugPrint('model: $e')));
      await kullanilanHesapla();
      return true;
    } on CameraException catch (e) {
      hata = e.code.contains('Denied') || e.code.contains('denied') ? 'izin_yok' : e.code;
      hazir.value = false;
      return false;
    } catch (e) {
      hata = '$e';
      hazir.value = false;
      return false;
    }
  }

  Future<void> kayitBaslat() async {
    if (kayitta.value) return;
    if (!await hazirla()) return;
    await _parcaAc();
    kayitta.value = true;
    _gpsBaslat();
  }

  Future<void> kayitDurdur() async {
    if (!kayitta.value) return;
    kayitta.value = false;
    _parcaSayaci?.cancel();
    _saniye?.cancel();
    await _gps?.cancel();
    _gps = null;
    await _parcaKapat();
    unawaited(onizlemeAlgila());   // kayıt bitti, önizleme açıksa algılama sürer
  }

  /// Kamerayı serbest bırakır (kayıt yoksa). Ekran kapanırken kayıt sürüyorsa çağrılmaz.
  Future<void> kapat() async {
    if (kayitta.value) return;
    await _akisKapat();
    trafik.value = const [];
    await kamera?.dispose();
    kamera = null;
    hazir.value = false;
  }

  Future<void> _parcaAc() async {
    final k = kamera;
    if (k == null) return;
    await _akisKapat();   // önizleme akışı ile kayıt aynı anda açılamaz → kayıt kendi kare akışını verir
    await k.startVideoRecording(onAvailable: algilama.value ? _kare : null);
    _parcaBaslangic = DateTime.now();
    parcaNo.value++;
    parcaSure.value = 0;
    mevcutKilitli.value = false;
    _saniye?.cancel();
    _saniye = Timer.periodic(const Duration(seconds: 1), (_) => parcaSure.value = DateTime.now().difference(_parcaBaslangic!).inSeconds);
    _parcaSayaci?.cancel();
    _parcaSayaci = Timer(parcaSuresi, _dondur);
  }

  /// Parçayı kapatıp hemen yenisini açar (döngüsel kayıt).
  Future<void> _dondur() async {
    if (_donuyor || !kayitta.value) return;
    _donuyor = true;
    try {
      await _parcaKapat();
      if (kayitta.value) await _parcaAc();
    } finally {
      _donuyor = false;
    }
  }

  Future<void> _parcaKapat() async {
    final k = kamera;
    if (k == null || !k.value.isRecordingVideo) return;
    _saniye?.cancel();
    final XFile x;
    try {
      x = await k.stopVideoRecording();
    } catch (e) {
      debugPrint('dashcam durdurma: $e');
      return;
    }
    final bas = _parcaBaslangic ?? DateTime.now();
    final sure = DateTime.now().difference(bas).inSeconds;
    final dir = await _dizin();
    final uz = p.extension(x.path).isEmpty ? '.mp4' : p.extension(x.path);
    final hedef = p.join(dir.path, 'dc_${bas.millisecondsSinceEpoch}$uz');
    try {
      await File(x.path).rename(hedef);
    } catch (_) {
      await File(x.path).copy(hedef);
      try { await File(x.path).delete(); } catch (_) {}
    }
    final boyut = await File(hedef).length();
    final d = await Veritabani.instance.db;
    _sonParcaId = await d.insert('dashcam', {
      'yolculuk_id': yolculukId, 'baslangic': bas.millisecondsSinceEpoch, 'sure_sn': sure, 'dosya': hedef, 'boyut_bayt': boyut,
      'kilitli': mevcutKilitli.value ? 1 : 0, 'lat': _sonKonum?.latitude, 'lng': _sonKonum?.longitude,
    });
    _sonParcaBitis = DateTime.now();
    await _depolamaTemizle();
  }

  /// Olay anı: mevcut parça kilitlenir; parça yeni başladıysa (ilk 30 sn) önceki parça da kilitlenir (olay sınırda olabilir).
  Future<void> kilitle({bool otomatik = false}) async {
    if (!kayitta.value) return;
    mevcutKilitli.value = true;
    if (_sonParcaId != null && _sonParcaBitis != null && DateTime.now().difference(_sonParcaBitis!).inSeconds < 30) {
      final d = await Veritabani.instance.db;
      await d.update('dashcam', {'kilitli': 1}, where: 'id=?', whereArgs: [_sonParcaId]);
    }
    if (otomatik) otoKilit.value++;
  }

  void _gpsBaslat() {
    _gps?.cancel();
    _gps = Geolocator.getPositionStream(locationSettings: const LocationSettings(accuracy: LocationAccuracy.bestForNavigation, distanceFilter: 0)).listen((k) {
      final onceki = _sonKonum;
      _sonKonum = k;
      final hiz = k.speed.isFinite && k.speed >= 0 ? k.speed * 3.6 : 0.0;
      hizKmh.value = hiz;
      if (onceki == null) return;
      final dt = k.timestamp.difference(onceki.timestamp).inMilliseconds / 1000;
      if (dt < 0.3 || dt > 3) return;
      final oncekiHiz = onceki.speed * 3.6;
      final yavaslama = (oncekiHiz - hiz) / dt; // km/sa/sn
      if (oncekiHiz >= _asgariHizKmh && yavaslama >= aniYavaslamaEsigi && !mevcutKilitli.value) {
        unawaited(kilitle(otomatik: true));
      }
    }, onError: (_) {});
  }

  // ── Yol nesnesi algılama

  /// Kayıt yokken (yalnız önizleme) kare akışını açar.
  Future<void> onizlemeAlgila() async {
    final k = kamera;
    if (k == null || !k.value.isInitialized || kayitta.value || _akisAcik || !algilama.value || !_algilayici.hazir) return;
    try { await k.startImageStream(_kare); _akisAcik = true; } catch (e) { debugPrint('akış: $e'); }
  }

  Future<void> _akisKapat() async {
    if (!_akisAcik) return;
    _akisAcik = false;
    try { await kamera?.stopImageStream(); } catch (_) {}
  }

  Future<void> algilamaAyarla(bool acik) async {
    algilama.value = acik;
    if (!acik) { await _akisKapat(); trafik.value = const []; _izleyici.sifirla(); }
    else { await onizlemeAlgila(); }
  }

  void _kare(CameraImage k) {
    if (!algilama.value) return;
    final simdi = DateTime.now();
    if (simdi.difference(_sonKare).inMilliseconds < 230) return;   // ≈ 4 kare/sn yeter, pil korunur
    _sonKare = simdi;
    final dik = _donme == 90 || _donme == 270;
    final oran = dik ? k.height / k.width : k.width / k.height;
    _algilayici.algila(k, _donme).then((t) {
      if (t == null) return;
      trafik.value = _izleyici.guncelle(t, oran, kayitta.value && hizKmh.value > 0 ? hizKmh.value / 3.6 : disHizMs, simdi.millisecondsSinceEpoch / 1000);
    });
  }

  // ── Depolama

  Future<int> kullanilanHesapla() async {
    final d = await Veritabani.instance.db;
    final r = await d.rawQuery('SELECT COALESCE(SUM(boyut_bayt),0) t FROM dashcam');
    final t = (r.first['t'] as num?)?.toInt() ?? 0;
    kullanilanBayt.value = t;
    return t;
  }

  int get sinirBayt => (KullaniciAyarlari.instance.dashcamSinirGb.value * 1024 * 1024 * 1024).round();

  /// Sınır aşılınca en eski kilitsiz parçalar silinir.
  Future<void> _depolamaTemizle() async {
    final d = await Veritabani.instance.db;
    var toplam = await kullanilanHesapla();
    if (toplam <= sinirBayt) return;
    final adaylar = await d.query('dashcam', where: 'kilitli=0', orderBy: 'baslangic ASC');
    for (final s in adaylar) {
      if (toplam <= sinirBayt) break;
      final k = DashcamKaydi.fromMap(s);
      await _dosyaVeSatirSil(d, k);
      toplam -= k.boyutBayt;
    }
    kullanilanBayt.value = toplam < 0 ? 0 : toplam;
  }

  Future<void> _dosyaVeSatirSil(Database d, DashcamKaydi k) async {
    try { final f = File(k.dosya); if (f.existsSync()) await f.delete(); } catch (_) {}
    await d.delete('dashcam', where: 'id=?', whereArgs: [k.id]);
  }

  // ── Galeri

  Future<List<DashcamKaydi>> kayitlar() async {
    final d = await Veritabani.instance.db;
    final r = await d.query('dashcam', orderBy: 'baslangic DESC');
    return r.map(DashcamKaydi.fromMap).toList();
  }

  Future<void> sil(DashcamKaydi k) async {
    final d = await Veritabani.instance.db;
    await _dosyaVeSatirSil(d, k);
    await kullanilanHesapla();
  }

  Future<void> kilitDegistir(DashcamKaydi k, bool kilitli) async {
    final d = await Veritabani.instance.db;
    await d.update('dashcam', {'kilitli': kilitli ? 1 : 0}, where: 'id=?', whereArgs: [k.id]);
  }
}
