import 'dart:math' as math;
import '../hesap/hesap_servisi.dart' show kKapiAtla;
import 'dart:async';
import 'package:battery_plus/battery_plus.dart';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/intl.dart';
import 'package:latlong2/latlong.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../arac/arac_deposu.dart';
import '../arac/arac_ekrani.dart' show evKonumu, AracFormu;
import '../dashcam/dashcam_ekrani.dart';
import '../dashcam/dashcam_servisi.dart';
import '../hava/hava_canli.dart';
import '../hava/hava_cizelgesi.dart';
import '../hava/hava_servisi.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../rota/geo.dart';
import '../rota/egim_servisi.dart';
import '../rota/navigasyon_servisi.dart';
import '../rota/rota_servisi.dart';
import '../ses/noral_ses.dart';
import '../ses/ses_uyarilari.dart';
import '../ses/sesli_komut.dart';
import '../ses/sesli_yonlendirme.dart';
import '../tema/tema.dart';
import 'yuzen_ok.dart';
import '../tema/tema_servisi.dart';
import '../yakit/fiyat_servisi.dart';
import '../yakit/tuketim_modeli.dart';
import 'nokta_verisi.dart';
import 'vektor_altlik.dart';
import 'yer_arama.dart';

const _kAcikMavi = Color(0xFF8FA2FF);
// 2D altlık: OpenFreeMap vektör karoları (vektor_altlik.dart) — ücretsiz ve kotasız; Esri kaldırıldı (30 Kas 2026).
/// Kamera kipleri (KOPRU.md): arac | rota | kus | kuzey | serbest | genel | 2d
/// Harita sekmesi ekranda mı (main.dart alt gezinme): değilken 3D motor kare çizmez (pil).
final ValueNotifier<bool> haritaSekmesiAcik = ValueNotifier<bool>(true);

const _kKipler = ['arac', 'yakin', 'omuz', 'uzak', 'genis', 'tepe', 'surucu', 'teker', 'yan', 'rota', 'kus', 'kuzey', 'sinematik', 'helikopter', 'drone', 'capraz', 'alcak', 'on', 'serbest', 'genel', '2d'];

/// Harita / navigasyon ekranı (3D motor WebView + 2D flutter_map). Reklam/sponsor alanı YOK.
class HaritaEkrani extends StatefulWidget {
  const HaritaEkrani({super.key});
  @override
  State<HaritaEkrani> createState() => _HaritaEkraniState();
}

class _HaritaEkraniState extends State<HaritaEkrani> with WidgetsBindingObserver {
  late final WebViewController _wv;
  bool _motorHazir = false;
  String? _motorHata;
  final _harita2d = MapController();
  bool _harita2dHazir = false;
  String _kip = 'arac';
  EgimProfili? _egim;
  String _imlec = 'arac';
  bool _havaEfekt = true;
  // bina ve gökyüzü görünümü (6 Ara 2026): yükseklik çarpanı, köşe yarıçapı (m), saydamlık, renk şeması, 3D bulut
  double _binaKose = 0, _binaOpak = 1;   // yükseklik ayarı yok: binalar her zaman gerçek yüksekliğinde (Serkan 6 Ara)
  String _binaRenk = 'oto';
  bool _bulut3d = true;
  String _grafik = 'oto';
  String _palet = 'lacivert';   // 3B sahne görünümü: lacivert | gercekci (kiremit çatı, krem duvar, yeşil ağaç)   // grafik kalitesi: oto/dusuk/orta/yuksek (motor kalite.js)   // 3D sahnede yağmur/kar/sis/dolu ve ıslak-karlı zemin (ayardan kapatılabilir)
  bool _uydu = true;   // zemin: gerçek uydu görüntüsü (kapalı = vektör renkli zemin; zayıf telefonda/kotada kapatılabilir)
  bool _aramaAcik = false;   // sağ sütundaki arama baloncuğu
  bool _radarSoluk = true;   // 2D'de yakın ölçekte radar pikseli (2,4 km) iri blok olur: soluk çizilir
  bool _takip2dDurdu = false; // 2D'de kullanıcı haritayı sürükledi → konumum'a kadar takip yok   // 'arac' | 'ok' (KD.imlec)
  double _ustBosluk = 0, _altBosluk = 0;   // motora gönderilen güvenli alan (px)
  String _son3dKip = 'arac';
  bool _kuzeyYukari = false;

  final _nav = NavigasyonServisi.instance;
  StreamSubscription<Position>? _konumAbone;
  StreamSubscription<NavOlay>? _olayAbone;
  LatLng? _konum;
  double _yon = 0;
  bool _ilkKonum = true;
  bool _konumGecikti = false;   // 20 sn içinde konum gelmedi
  Timer? _konumZaman;
  // 8 Ara (Serkan "daha iyi pil optimizasyonu"): pil %20 ve altına inip şarjda değilken pil tasarrufu kendiliğinden açılır
  // (kullanıcının kendi ayarı değişmez; şarja takılınca ya da %25'i geçince kapanır). Dakikada bir yoklanır.
  final Battery _batarya = Battery();
  Timer? _pilZaman;
  bool _dusukPil = false;
  bool get _pilEtkin => _pil || _dusukPil;
  Future<void> _pilYokla() async {
    try {
      final seviye = await _batarya.batteryLevel;
      final durum = await _batarya.batteryState;
      final sarjda = durum == BatteryState.charging || durum == BatteryState.full || durum == BatteryState.connectedNotCharging;
      final yeni = !sarjda && (seviye <= 20 || (_dusukPil && seviye < 25));
      if (yeni != _dusukPil) { _dusukPil = yeni; if (_motorHazir) _kd('ayarla', {'pilTasarruf': _pilEtkin}); }
    } catch (_) {}
  }
  Arac? _arac;

  // hedef / rota
  LatLng? _hedef;
  String _hedefAd = '';
  List<Rota> _rotalar = const [];
  int _secili = 0;
  List<HavaNoktasi> _hava = const [];
  HavaNoktasi? _canli;                    // bulunulan yerin anlık havası (canlı şerit)
  Map<String, dynamic>? _radarDurum;      // motordan: en yakın yağış km / yön / eğilim
  bool _radar = true, _pil = false;
  DateTime? _kalkis;                      // planlanan kalkış (null = şimdi)
  Timer? _radarSayac; int _radarSira = 0;
  HavaNoktasi? _hedefHava;
  TuketimSonucu? _tahmin;
  List<RotaSegmenti> _segmentler = const [];
  double _fiyat = 0;
  int _kisi = 1;
  bool _hesaplaniyor = false;
  String? _hata;
  RotaSecenekleri _secenekler = const RotaSecenekleri();

  // arama
  final _arama = TextEditingController();
  final _aramaOdak = FocusNode();
  List<YerSonucu> _sonuclar = const [];
  Timer? _aramaZaman;

  // bant (sesli yanıt / olay)
  String? _bant;
  Timer? _bantZaman;

  Rota? get _rota => _nav.aktif ? _nav.rota.value : (_rotalar.isEmpty ? null : _rotalar[_secili]);
  String get _dil => uygulamaDili.value;
  bool get _gece => temaKipi.value == ThemeMode.dark || (temaKipi.value == ThemeMode.system && WidgetsBinding.instance.platformDispatcher.platformBrightness == Brightness.dark);

  @override
  void initState() {
    super.initState();
    _metinleriKaydet();
    canliHavaMetinleri();
    haritaSekmesiAcik.addListener(_sekmeDegisti);
    // doğal ses modeli ilk anonsu beklemeden arka planda insin (harita yüklendikten sonra; açılışı yavaşlatmasın)
    Future.delayed(const Duration(seconds: 12), () { if (mounted) unawaited(SesliYonlendirme.instance.dilAyarla(uygulamaDili.value)); });
    WidgetsBinding.instance.addObserver(this);
    _wv = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(kGece)
      ..addJavaScriptChannel('DriveUyg', onMessageReceived: _ileti)
      ..setNavigationDelegate(NavigationDelegate(onWebResourceError: (e) { if ((e.isForMainFrame ?? false) && mounted) setState(() => _motorHata = e.description); }));
    // 3D motor başarım ölçümü ("[perf]" satırları) → logcat / konsol (telefon hız çalışması, 1 Ara 2026)
    unawaited(_wv.setOnConsoleMessage((c) { if (c.message.startsWith('[perf]')) debugPrint(c.message); }));
    unawaited(_wv.loadFlutterAsset('assets/harita3d/index.html'));
    _tercihYukle();
    AracDeposu.instance.aktif.addListener(_aracDegisti);
    AracDeposu.instance.yukle().then((_) => _aracDegisti());
    temaKipi.addListener(_temaDegisti);
    uygulamaDili.addListener(_dilDegisti);
    _nav.durum.addListener(_navDurumDegisti);
    _nav.rota.addListener(_navRotaDegisti);
    _olayAbone = _nav.olaylar.listen(_navOlay);
    _konumAbone = _nav.konumAkisi.listen(_konumGeldi);
    SesliKomut.instance.dinliyor.addListener(_dinlemeDegisti);
    _nav.konumSorunu.addListener(_konumSorunuDegisti);
    _konumIste();
    DashcamServisi.instance.trafik.addListener(_trafikGeldi);
  }

  /// Kameradan tanınan araç/yaya → 3D sahnede bize göre gerçek konumlarında (KD.trafik). Liste boşsa sahnedekiler silinir.
  void _trafikGeldi() => _kd('trafik', [for (final n in DashcamServisi.instance.trafik.value) n.toMap()]);

  /// İzin + GPS akışı; konum 20 sn gelmezse ekrandaki uyarı "alınamadı"ya döner (Serkan: konum otomatik çizilsin, gelmezse açık uyarı).
  bool _gpsBirakildi = false;   // arka planda (navigasyonsuz) GPS kapatıldı
  void _konumIste() {
    _konumZaman?.cancel();
    _konumGecikti = false;
    unawaited(_nav.konumBaslat());
    _konumZaman = Timer(const Duration(seconds: 20), () { if (mounted && _konum == null) setState(() => _konumGecikti = true); });
  }

  void _konumSorunuDegisti() { if (mounted) setState(() {}); }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _pilZaman?.cancel();
    DashcamServisi.instance.trafik.removeListener(_trafikGeldi);
    AracDeposu.instance.aktif.removeListener(_aracDegisti);
    temaKipi.removeListener(_temaDegisti);
    uygulamaDili.removeListener(_dilDegisti);
    _nav.durum.removeListener(_navDurumDegisti);
    _nav.rota.removeListener(_navRotaDegisti);
    SesliKomut.instance.dinliyor.removeListener(_dinlemeDegisti);
    _nav.konumSorunu.removeListener(_konumSorunuDegisti);
    _konumZaman?.cancel();
    _olayAbone?.cancel(); _konumAbone?.cancel(); _aramaZaman?.cancel(); _bantZaman?.cancel();
    _radarSayac?.cancel();
    haritaSekmesiAcik.removeListener(_sekmeDegisti);
    _arama.dispose(); _aramaOdak.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    // pil (7 Ara): dönüşte 3B yalnız harita sekmesi ve 3B kipteyken çizilir (2D'de/başka sekmede arkada tam hızda çiziliyordu);
    // navigasyon yokken arka planda GPS kapatılır (iOS'ta en yüksek doğrulukta açık kalıyordu), dönünce yeniden açılır.
    if (s == AppLifecycleState.resumed) {
      if (_kip != '2d' && haritaSekmesiAcik.value) _kd('devam');
      if (_konum == null || _nav.konumSorunu.value != null || _gpsBirakildi) { _gpsBirakildi = false; _konumIste(); }
    } else if (s == AppLifecycleState.paused || s == AppLifecycleState.hidden) {
      _kd('dur');
      if (!_nav.aktif && !_gpsBirakildi) { _gpsBirakildi = true; _nav.konumDurdur(); }
    }
  }

  Future<void> _tercihYukle() async {
    final p = await SharedPreferences.getInstance();
    final k = p.getString('kamera_kip');
    if (!mounted) return;
    setState(() { if (k != null && _kKipler.contains(k)) { _kip = k; if (k != '2d') _son3dKip = k; } _kuzeyYukari = p.getBool('kuzey_yukari') ?? false; _imlec = p.getString('imlec') ?? 'arac'; _uydu = p.getBool('uydu') ?? true; _radar = p.getBool('radar') ?? true; _pil = p.getBool('pil_tasarruf') ?? false; _havaEfekt = p.getBool('hava_efekt') ?? true; _grafik = p.getString('grafik') ?? 'oto'; _palet = const String.fromEnvironment('TEST_PALET').isNotEmpty ? const String.fromEnvironment('TEST_PALET') : (p.getString('palet3') ?? 'lacivert');   /* 7 Ara (Serkan): varsayılan lacivert; tema seçimi Ayarlar'da geri açıldı */   /* 7 Ara (Serkan): gözü yormayan lacivert görünüm varsayılan; yeni anahtar eski 'açık' seçimini sıfırlar. Uydu tercihi olduğu gibi kalır (Serkan: uydu varsayılanı açık kalsın) */ _binaKose = p.getDouble('bina_kose') ?? 0; _binaOpak = p.getDouble('bina_opak') ?? 1; _binaRenk = p.getString('bina_renk') ?? 'oto'; _bulut3d = p.getBool('bulut3d') ?? true; });
  }

  // ── köprü ───────────────────────────────────────────────────────────────────

  void _kd(String fn, [Object? arg]) {
    if (!_motorHazir) return;
    final j = arg == null ? '' : jsonEncode(arg);
    unawaited(_wv.runJavaScript('window.KD&&window.KD.$fn&&window.KD.$fn($j)'));
  }

  void _ileti(JavaScriptMessage msg) {
    Map<String, dynamic> j;
    try { j = Map<String, dynamic>.from(jsonDecode(msg.message) as Map); } catch (_) { return; }
    if (kDebugMode && j['t'] != 'kamera') debugPrint('[motor] ${msg.message.length > 300 ? msg.message.substring(0, 300) : msg.message}');
    switch (j['t']) {
      case 'hazir':
        _motorHazir = true;
        _kd('ayarla', {'karoUrl': 'https://tiles.openfreemap.org/planet', 'binalar': true, 'agaclar': true, 'dil': _dil, 'birim': 'km', 'gece': _gece, 'karoSekli': 'openfreemap', 'uydu': _uydu, 'havaEfekt': _havaEfekt, 'kalite': _grafik, 'palet': _palet, 'binaKose': _binaKose, 'binaOpak': _binaOpak, 'binaRenk': _binaRenk, 'bulut3d': _bulut3d});
        _kameraUygula();
        _kd('imlec', _imlec);
        _kd('ayarla', {'radar': _radar, 'pilTasarruf': _pilEtkin});
        _pilZaman ??= Timer.periodic(const Duration(minutes: 1), (_) => _pilYokla());
        unawaited(_pilYokla());
        NoktaVerisi.instance.sifirla();
        unawaited(_noktalariGonder());
        _kd('ayarla', {'ustBosluk': _ustBosluk, 'altBosluk': _altBosluk});
        if (_konum != null) _kd('konum', {'lat': _konum!.latitude, 'lng': _konum!.longitude, 'hiz_kmh': _nav.durum.value.hizKmh, 'yon_deg': _yon, 'dogruluk_m': _nav.durum.value.dogrulukM, 'zaman_ms': DateTime.now().millisecondsSinceEpoch});
        final r = _rota;
        if (r != null) { _kd('rota', r.toKopru()); _kd('hava', HavaServisi.kopru(_hava, _hava.isEmpty ? null : _hava.first)); }
        if (_hedef != null) _kd('hedef', {'lat': _hedef!.latitude, 'lng': _hedef!.longitude, 'ad': _hedefAd});
        _menzilGonder();
        if (mounted) setState(() => _motorHata = null);
      case 'hata':
        if (mounted) setState(() => _motorHata = (j['mesaj'] as String?) ?? 'hata');
      case 'dokun':
        _hedefSec(LatLng((j['lat'] as num).toDouble(), (j['lng'] as num).toDouble()), '');
      case 'rotaIstek':
        _hedefSec(LatLng((j['lat'] as num).toDouble(), (j['lng'] as num).toDouble()), (j['ad'] as String?) ?? '');
      case 'isletme':
        _hedefSec(LatLng((j['lat'] as num).toDouble(), (j['lng'] as num).toDouble()), (j['ad'] as String?) ?? '');
      case 'serit':
        // 8 Ara: dönüşe yaklaşırken araç dönüş şeridinde değilse motor haber verir → "Sağ/Sol şeridi kullanın."
        final c = metin(_dil)[j['yon'] == 'sol' ? 'ses_serit_sol' : 'ses_serit_sag'];
        if (c != null && _nav.aktif) _yanit(c);
      case 'radar':
        if (mounted) setState(() => _radarDurum = j);
      case 'kamera':
        final k = j['kip'] as String?;
        if (k != null && _kip != '2d' && _kKipler.contains(k) && k != _kip && mounted) { setState(() { _kip = k; if (k != '2d') _son3dKip = k; }); _tercihKaydet(); }
      default:
        break;
    }
  }

  void _menzilGonder() {
    final a = _arac;
    if (a == null || _konum == null) return;
    final km = _nav.aktif ? _nav.durum.value.menzilKm : TuketimModeli.menzilKm(a, _tahmin?.birim100 ?? a.tuketimEtkin);
    _kd('menzil', {'km': km, 'lat': _konum!.latitude, 'lng': _konum!.longitude});
  }

  void _temaDegisti() { _kd('tema', _gece); if (mounted) setState(() {}); }
  void _dilDegisti() { _kd('ayarla', {'dil': _dil}); if (mounted) setState(() {}); }
  void _aracDegisti() { if (mounted) setState(() => _arac = AracDeposu.instance.aktif.value); _menzilGonder(); if (_rotalar.isNotEmpty && !_nav.aktif) _tahminYenile(); }
  void _dinlemeDegisti() { if (SesliKomut.instance.dinliyor.value) _bantGoster(m(context)['kom_dinliyor']!, sure: 8); }

  // ── konum / navigasyon dinleyicileri ────────────────────────────────────────

  void _konumGeldi(Position p) {
    final onceki = _konum;
    _konum = LatLng(p.latitude, p.longitude);
    DashcamServisi.instance.disHizMs = p.speed.isFinite && p.speed > 0 ? p.speed : 0;
    if (p.heading >= 0 && p.speed > 1) { _yon = p.heading; }
    else if (onceki != null && Geo.mesafeM(onceki, _konum!) > 4) { _yon = Geo.kerteriz(onceki, _konum!); }   // cihaz yön vermiyorsa hareketten
    unawaited(_noktalariGonder());
    unawaited(_canliHava());
    if (!_nav.aktif) {
      _kd('konum', {'lat': p.latitude, 'lng': p.longitude, 'hiz_kmh': p.speed * 3.6, 'yon_deg': _yon, 'dogruluk_m': p.accuracy, 'zaman_ms': DateTime.now().millisecondsSinceEpoch});   // GPS saati değil: motor Date.now() ile kıyaslıyor, saat kayması aracı durdurup sıçratıyordu
      if (_ilkKonum) { _ilkKonum = false; _konumZaman?.cancel(); _konumGecikti = false; _menzilGonder(); if (_kip == '2d' && _harita2dHazir) _harita2d.move(_konum!, 15); unawaited(_testRotasi()); }
      else if (_kip == '2d') { _takip2d(); }
      if (mounted) setState(() {});
    }
  }

  // Canlı hava (2 Ara 2026: "meteoroloji motoru — yağış, kar, yol durumu"): rota olmasa da bulunulan yerin havası 10 dk'da
  // bir (ya da 5 km ilerleyince) alınır ve 3D motora verilir → yağmur/kar parçacıkları, sis, ıslak-karlı yol görünümü.
  DateTime _sonCanliHava = DateTime.fromMillisecondsSinceEpoch(0);
  LatLng? _sonHavaKonum;
  Future<void> _canliHava() async {
    final k = _konum;
    if (k == null) return;
    final simdi = DateTime.now();
    final uzak = _sonHavaKonum == null ? double.infinity : Geo.mesafeM(_sonHavaKonum!, k);
    if (simdi.difference(_sonCanliHava).inMinutes < 10 && uzak < 5000) return;
    _sonCanliHava = simdi; _sonHavaKonum = k;
    try {
      final h = await HavaServisi.instance.noktaHavasi(k);
      if (h == null || !mounted) return;
      setState(() => _canli = h);
      _kd('hava', HavaServisi.kopru(_hava, h));   // rota noktaları korunur; "güncel" hava bulunulan yerin
    } catch (_) {/* ağ yok: bir sonraki denemede */}
  }

  HavaNoktasi? _anonsOlay; DateTime _sonRadarAnons = DateTime.fromMillisecondsSinceEpoch(0);
  /// Sesli hava uyarısı: sıradaki önemli olaya 5 km kala bir kez; radar yağışı 15 km içinde yaklaşıyorsa 20 dk'da bir.
  void _havaAnonslari() {
    if (!SesUyarilari.acik('hava')) return;
    final s = metin(_dil);
    final so = sonrakiOlay(_hava, _gidilenKm);
    if (so != null && !identical(so, _anonsOlay) && so.mesafeKm - _gidilenKm <= 5) {
      _anonsOlay = so;
      unawaited(SesliYonlendirme.instance.havaAnonsu('${(so.mesafeKm - _gidilenKm).round().clamp(1, 5)} km ${s['hava_cl_sonra']}: ${olayAdi(so, s)}', dil: _dil));
    }
    final r = _radar ? _radarDurum : null;
    final km = (r?['enYakinKm'] as num?)?.toDouble();
    if (km != null && km > 2.5 && km <= 15 && r?['egilim'] == 'yaklasiyor' && DateTime.now().difference(_sonRadarAnons).inMinutes >= 20) {
      _sonRadarAnons = DateTime.now();
      final c = radarCumlesi(r, s, sesli: true);
      if (c != null) unawaited(SesliYonlendirme.instance.havaAnonsu(c, dil: _dil));
    }
  }

  void _radarAyarla(bool v) {
    setState(() { _radar = v; if (!v) _radarDurum = null; });
    _kd('ayarla', {'radar': v}); _radarOynat(); _tercihKaydet();
    _bantGoster('${m(context)['hava_cl_radar']}: ${m(context)[v ? 'hava_cl_acik' : 'hava_cl_kapali']}');
  }

  /// Şu anki hava + yol durumu + sıradaki olay + radar tek cümlede sesli okunur (şeride dokununca, navigasyon başlarken).
  void _havaSoyle() {
    final c = havaOzetCumlesi(_canli, _radar ? _radarDurum : null, _hava, _gidilenKm, metin(_dil));
    if (c != null) unawaited(SesliYonlendirme.instance.soyle(c, dil: _dil));
  }

  void _navDurumDegisti() {
    if (!_nav.aktif) return;
    unawaited(_canliHava());
    _havaAnonslari();
    final d = _nav.durum.value;
    if (d.konum != null) {
      _konum = d.konum; _yon = d.yonDeg;
      _kd('konum', {'lat': d.konum!.latitude, 'lng': d.konum!.longitude, 'hiz_kmh': d.hizKmh, 'yon_deg': d.yonDeg, 'dogruluk_m': d.dogrulukM, 'egim': d.egimYuzde, if (!d.rotaDisi) 'kalan_m': d.kalanM, 'zaman_ms': DateTime.now().millisecondsSinceEpoch});
      if (_kip == '2d') _takip2d();
    }
    final km = d.kopruManevra;
    if (km != null) _kd('manevra', km);
    _menzilGonder();
    if (_kip == '2d') _takip2d();
    if (mounted) setState(() {});
  }

  void _navRotaDegisti() {
    final r = _nav.rota.value;
    if (r != null) { _kd('rota', r.toKopru()); if (_kip == '2d' && _harita2dHazir && _kip == 'genel') _rotayaSigdir(r); }
    if (mounted) setState(() {});
  }

  void _navOlay(NavOlay o) {
    if (!mounted) return;
    if (o.tur == 'bitti') {
      WakelockPlus.disable();
      _kd('rotaSil');
      setState(() { _hedef = null; _hedefAd = ''; _rotalar = const []; _hava = const []; _kalkis = null; _hedefHava = null; _tahmin = null; _segmentler = const []; _hata = null; });
      return;
    }
    if (o.metin.isNotEmpty) _bantGoster(o.metin);
  }

  /// Konum yokken kalıcı uyarı: bekleniyor / alınamadı / izin yok / cihazda kapalı (+ Ayarları aç).
  Widget _konumUyarisi(BuildContext c) {
    final t = m(c);
    final sorun = _nav.konumSorunu.value;
    final hata = sorun != null || _konumGecikti;
    final metin = switch (sorun) { 'servis' => t['har_konum_kapali']!, 'izin' => t['har_konum_izni']!, _ => _konumGecikti ? t['har_konum_yok']! : t['har_konum_bekleniyor']! };
    return Material(
      color: hata ? kKirmizi : const Color(0xFF19256F),
      borderRadius: BorderRadius.circular(14),
      elevation: 3,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
        child: Row(children: [
          if (!hata) const Padding(padding: EdgeInsets.only(right: 10), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))),
          Expanded(child: Text(metin, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600))),
          if (sorun != null) TextButton(
            onPressed: () => sorun == 'servis' ? Geolocator.openLocationSettings() : Geolocator.openAppSettings(),
            child: Text(t['har_ayarlar']!, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, decoration: TextDecoration.underline, decorationColor: Colors.white)),
          ) else if (_konumGecikti) TextButton(
            onPressed: () { _nav.konumDurdur(); setState(_konumIste); },
            child: Text(t['har_tekrar']!, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, decoration: TextDecoration.underline, decorationColor: Colors.white)),
          ),
        ]),
      ),
    );
  }

  void _bantGoster(String s, {int sure = 6}) {
    _bantZaman?.cancel();
    setState(() => _bant = s);
    _bantZaman = Timer(Duration(seconds: sure), () { if (mounted) setState(() => _bant = null); });
  }

  // ── kamera ──────────────────────────────────────────────────────────────────

  Future<void> _tercihKaydet() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('kamera_kip', _kip);
    await p.setBool('kuzey_yukari', _kuzeyYukari);
    await p.setString('imlec', _imlec);
    await p.setBool('uydu', _uydu);
    await p.setBool('hava_efekt', _havaEfekt);
    await p.setBool('radar', _radar); await p.setBool('pil_tasarruf', _pil);
    await p.setString('grafik', _grafik);
    await p.setString('palet3', _palet);
    await p.setDouble('bina_kose', _binaKose); await p.setDouble('bina_opak', _binaOpak); await p.setString('bina_renk', _binaRenk); await p.setBool('bulut3d', _bulut3d);
  }

  void _kipSec(String k) {
    final onceki = _kip;
    setState(() { _kip = k; if (k != '2d') _son3dKip = k; });
    if (onceki != '2d' && k == '2d') _kd('dur');
    if (onceki == '2d' && k != '2d') _kd('devam');
    _kameraUygula();
    _tercihKaydet();
  }

  /// Hava olayına git: 2D haritada o noktayı ortalar (3D karolar yalnız araç çevresinde yüklü).
  void _olayaGit(HavaNoktasi n) {
    if (_kip != '2d') _kipSec('2d');
    _takip2dDurdu = true;
    Future.delayed(Duration(milliseconds: _harita2dHazir ? 60 : 500), () { if (mounted && _harita2dHazir) _harita2d.move(n.konum, 11.5); });
  }

  /// 2D haritada radar: son 1 saatin karelerini sırayla oynatır (kare 0,8 sn, son karede 2,4 sn).
  void _radarOynat() {
    _radarSayac?.cancel(); _radarSayac = null;
    if (!_radar || _kip != '2d') return;
    RadarServisi.instance.yenile().then((_) {
      if (!mounted || !_radar || _kip != '2d') return;
      final n = RadarServisi.instance.kareler.length;
      if (n == 0) return;
      setState(() => _radarSira = n - 1);
      var bekle = 0;
      _radarSayac = Timer.periodic(const Duration(milliseconds: 800), (t) {
        if (!mounted || !_radar || _kip != '2d') { t.cancel(); return; }
        final k = RadarServisi.instance.kareler.length;
        if (k < 2) return;
        if (_radarSira >= k - 1 && bekle < 2) { bekle++; return; }
        bekle = 0;
        setState(() => _radarSira = (_radarSira + 1) % k);
        if (_radarSira == k - 1) RadarServisi.instance.yenile();
      });
    });
  }

  Future<void> _kalkisSec() async {
    final r = _rota;
    if (r == null) return;
    final sonuc = await kalkisPlanla(context, r, _dil, _kalkis);
    if (sonuc == null || !mounted) return;
    setState(() => _kalkis = sonuc.kalkis);
    await _rotaAyrinti();
    if (mounted) setState(() {});
  }

  double get _gidilenKm => _rota == null || !_nav.aktif ? 0 : (_rota!.kumulatifM.last - _nav.durum.value.kalanM) / 1000;

  void _sekmeDegisti() { if (!_motorHazir) return; if (!haritaSekmesiAcik.value) { _kd('dur'); } else if (_kip != '2d') { _kd('devam'); } }

  void _kameraUygula() {
    _radarOynat();
    _kd('kamera', _kip);
    _kd('kameraAyar', {'kip': _kip, 'kuzeyYukari': _kuzeyYukari, 'otoYukselme': true, 'fovTaban': 55, 'pusula': false});
    if (_kip == '2d' && _harita2dHazir) {
      final r = _rota;
      if (_kip == 'genel' && r != null) { _rotayaSigdir(r); } else { _takip2d(); }
    }
  }

  void _kuzeyDugmesi() {
    setState(() => _kuzeyYukari = !_kuzeyYukari);
    if (_kip == '2d' && _harita2dHazir) { if (_kuzeyYukari) _harita2d.rotate(0); _takip2d(); }
    _kd('kameraAyar', {'kip': _kip, 'kuzeyYukari': _kuzeyYukari, 'otoYukselme': true, 'fovTaban': 55, 'pusula': false});
    _tercihKaydet();
  }

  void _ikiUcGecis() => _kipSec(_kip == '2d' ? _son3dKip : '2d');

  /// 2D takip: kipe göre merkez/zoom/döndürme.
  void _takip2d() {
    if (!_harita2dHazir || _konum == null) return;
    // 2D kipinde takip davranışı son 3D kipine göre (serbest/genel → araç takibi); kullanıcı sürüklediyse takip yok
    final k = _kip != '2d' ? _kip : _takip2dDurdu ? 'serbest' : (_son3dKip == 'serbest' || _son3dKip == 'genel' || _son3dKip == '2d' ? 'arac' : _son3dKip);
    final donus = _kuzeyYukari || k == 'kuzey' ? 0.0 : -_okYonu();
    switch (k) {
      case 'arac': case 'yakin': case 'uzak': case 'omuz': case 'genis': case 'tepe': case 'sinematik': case 'kuzey': case 'surucu': case 'teker': case 'yan':
        if (_nav.aktif) {
          // navigasyonda araç ekranın alt üçte birinde: merkez, gidiş yönünde ~120 m ileride
          final merkez = const Distance().offset(_konum!, donus == 0 ? 0 : 120, _okYonu());
          _harita2d.moveAndRotate(merkez, 17, donus);
        } else {
          _harita2d.moveAndRotate(_konum!, 15.5, donus);
        }
      case 'rota':
        // kamera rotanın ilerisine kayar: eşlenen noktadan ~250 m ileri
        final r = _rota;
        LatLng merkez;
        if (r != null) { final es = Geo.cizgiyeEsle(_konum!, r.sekil, r.kumulatifM); merkez = Geo.yoldaNokta(r.sekil, r.kumulatifM, es.yolM + 250); }
        else { merkez = const Distance().offset(_konum!, 250, _yon); }
        _harita2d.moveAndRotate(merkez, 16, donus);
      case 'kus':
        _harita2d.moveAndRotate(_konum!, 12.5, 0);
      case 'genel':
        final r = _rota; if (r != null) _rotayaSigdir(r);
      default:
        break; // serbest / 2d: kullanıcı yönetir
    }
  }

  /// Okun baktığı yön (derece, kuzeyden saat yönünde): navigasyonda rotanın bulunduğumuz noktadaki gidiş yönü
  /// (araç dururken de doğru), rota dışında ya da navigasyon yokken GPS hareket yönü.
  double _okYonu() {
    final r = _nav.aktif ? _nav.rota.value : null;
    final k = _konum;
    if (r != null && k != null && r.sekil.length > 1 && !_nav.durum.value.rotaDisi) {
      final es = Geo.cizgiyeEsle(k, r.sekil, r.kumulatifM);
      final a = Geo.yoldaNokta(r.sekil, r.kumulatifM, es.yolM);
      final b = Geo.yoldaNokta(r.sekil, r.kumulatifM, math.min(r.kumulatifM.last, es.yolM + 25));
      if (a != b) return Geo.kerteriz(a, b);
    }
    return _yon;
  }

  /// Navigasyonda rota biz gittikçe kısalır (Serkan 30 Kas): yalnız araçtan hedefe kalan kısım çizilir.
  /// Konum, servisin rotaya eşlediği kalan mesafeden (bölünmüş yolda karşı kola atlamaz).
  List<LatLng> _kalanRota(Rota r) {
    if (!_nav.aktif || r.sekil.length < 2) return r.sekil;
    final kum = r.kumulatifM;
    final s = (kum.last - _nav.durum.value.kalanM).clamp(0.0, kum.last);
    var lo = 0, hi = kum.length - 1;
    while (lo < hi) { final m = (lo + hi + 1) >> 1; if (kum[m] <= s) { lo = m; } else { hi = m - 1; } }
    if (lo >= r.sekil.length - 1) return [r.sekil.last, r.sekil.last];
    return [Geo.yoldaNokta(r.sekil, kum, s), ...r.sekil.sublist(lo + 1)];
  }

  void _rotayaSigdir(Rota r) {
    if (!_harita2dHazir) return;
    final pts = [...r.sekil, ?_konum];
    _harita2d.fitCamera(CameraFit.bounds(bounds: LatLngBounds.fromPoints(pts), padding: const EdgeInsets.fromLTRB(40, 140, 40, 280)));
  }

  // ── hedef / rota ────────────────────────────────────────────────────────────

  Future<void> _hedefSec(LatLng p, String ad) async {
    if (_nav.aktif) return;
    _aramaOdak.unfocus();
    _aramaAcik = false;
    setState(() { _hedef = p; _hedefAd = ad.isNotEmpty ? ad : '${p.latitude.toStringAsFixed(4)}, ${p.longitude.toStringAsFixed(4)}'; _sonuclar = const []; _arama.text = _hedefAd; _hata = null; });
    _kd('hedef', {'lat': p.latitude, 'lng': p.longitude, 'ad': _hedefAd});
    await _rotaHesapla();
  }

  Future<void> _rotaHesapla() async {
    final hedef = _hedef;
    if (hedef == null) return;
    setState(() { _hesaplaniyor = true; _hata = null; });
    try {
      final bas = _konum ?? await _nav.sonKonum();
      if (bas == null) throw RotaHatasi(metin(_dil)['har_konum_yok']!);
      final rotalar = await RotaServisi.instance.hesapla(bas, hedef, dil: _dil, secenekler: _secenekler, yonDeg: _nav.durum.value.hizKmh > 5 ? _yon : null);
      if (!mounted || _hedef != hedef) return;
      setState(() { _rotalar = rotalar; _secili = 0; });
      await _rotaAyrinti();
    } catch (e) {
      if (mounted) setState(() { _hata = e is RotaHatasi ? e.mesaj : m(context)['rota_sunucu_hatasi']; _rotalar = const []; });
    } finally {
      if (mounted) setState(() => _hesaplaniyor = false);
    }
  }

  /// Seçili rota için hava + yükseklik + fiyat → tahmin; köprüye gönder.
  Future<void> _rotaAyrinti() async {
    final r = _rota;
    if (r == null) return;
    _kd('rota', r.toKopru());
    if (_kip == '2d') _rotayaSigdir(r);
    final a = _arac;
    final sonuclar = await Future.wait<Object?>([
      HavaServisi.instance.rotaHavasi(r, kalkis: _kalkis).catchError((_) => <HavaNoktasi>[]),
      RotaServisi.instance.segmentler(r),
      a == null ? Future.value(0.0) : FiyatServisi.instance.birimFiyat(a),
    ]);
    if (!mounted || _rota != r) return;
    unawaited(EgimServisi.instance.profil(r).then((p) { if (mounted && _rota == r) setState(() => _egim = p); }));
    _hava = sonuclar[0] as List<HavaNoktasi>;
    _segmentler = sonuclar[1] as List<RotaSegmenti>;
    _fiyat = sonuclar[2] as double;
    _hedefHava = _hava.isEmpty ? null : _hava.last;
    _kd('hava', HavaServisi.kopru(_hava, _hava.isEmpty ? null : _hava.first));
    _tahminYenile();
    // hava uyarıları yalnız ekranda (7 Ara sade ses: rota hesaplanınca kendiliğinden konuşmaz)
  }

  void _tahminYenile() {
    final a = _arac;
    if (a == null || _segmentler.isEmpty) { setState(() => _tahmin = null); return; }
    final kosul = HavaServisi.kosullar(_hava, kisi: _kisi);
    setState(() => _tahmin = TuketimModeli.hesapla(arac: a, kosul: kosul, segmentler: _segmentler, hava: _hava, birimFiyat: _fiyat));
    _menzilGonder();
  }

  void _alternatifSec(int i) { setState(() => _secili = i); unawaited(_rotaAyrinti()); }

  void _hedefKapat() {
    _kd('rotaSil');
    setState(() { _hedef = null; _hedefAd = ''; _rotalar = const []; _hava = const []; _kalkis = null; _hedefHava = null; _tahmin = null; _segmentler = const []; _hata = null; _arama.clear(); });
  }

  /// Yalnız geliştirme (KAPI_ATLA): --dart-define=TEST_ROTA=lat,lng → ilk konumdan rota hesaplanır, sanal sürüş kendiliğinden başlar
  /// (simülatörde dokunmadan baştan sona yol/rota denetimi; Serkan 2 Ara "rotayı sür"). Yayın derlemesinde kKapiAtla hep false.
  Future<void> _testRotasi() async {
    const hedef = String.fromEnvironment('TEST_ROTA');
    if (!kKapiAtla || hedef.isEmpty) return;
    final p = hedef.split(',').map(double.tryParse).toList();
    if (p.length < 2 || p[0] == null || p[1] == null) return;
    await Future.delayed(const Duration(seconds: 8));   // motor ve karolar otursun
    await _hedefSec(LatLng(p[0]!, p[1]!), const String.fromEnvironment('TEST_AD', defaultValue: 'TEST'));
    final r = _rota, a = _arac;
    if (r == null || a == null || !mounted) return;
    await _nav.basla(r: r, arac: a, hedefAd: _hedefAd, dil: _dil, tahmin: _tahmin, kaydet: false, rotaHavasi: _hava);
    if (_kip == 'genel' || _kip == 'serbest') _kipSec('arac');
    _nav.simulasyonBaslat(hizKmh: const int.fromEnvironment('TEST_HIZ', defaultValue: 70).toDouble());
    // TEST_KIP=arac,surucu,teker,yan → kameralar 12 sn'de bir sırayla (simülatörde kamera doğrulaması)
    const kipler = String.fromEnvironment('TEST_KIP');
    const testYakin = int.fromEnvironment('TEST_YAKIN');   // TEST_YAKIN=n → her kipte n kez uzaklaştır (tanıtım görüntüleri)
    if (kipler.isNotEmpty) { final l = kipler.split(','); var i = 0; _kipSec(l[0]); if (testYakin > 0) _kd('yakinlastir', -testYakin); Timer.periodic(const Duration(seconds: 12), (t) { if (!mounted || !_nav.aktif) { t.cancel(); return; } i++; _kipSec(l[i % l.length]); if (testYakin > 0) _kd('yakinlastir', -testYakin); }); }
    if (mounted) setState(() {});
  }

  Future<void> _navBasla() async {
    final r = _rota;
    if (r == null) return;
    // Serkan 1 Ara: navigasyondan önce araç seçilsin; yakıt türü, tüketim, plaka, depo/batarya girilmiş olsun
    final a = await _aracOnayla();
    if (a == null || !mounted) return;
    if (a.id != _arac?.id) { await AracDeposu.instance.aktifYap(a.id!); _arac = a; _tahminYenile(); }
    final kaydet = await _kayitSor();
    if (kaydet == null || !mounted) return;   // soru kapatıldı → başlatma
    final ozet = _hedefHava == null ? '' : HavaServisi.instance.ozet(_hedefHava!, _dil);
    await _nav.basla(r: r, arac: a, hedefAd: _hedefAd, dil: _dil, tahmin: _tahmin, havaOzeti: ozet, kosul: HavaServisi.kosullar(_hava, kisi: _kisi),
        kaydet: kaydet, rotaHavasi: _hava);
    Future.delayed(const Duration(seconds: 6), () { if (mounted && _nav.aktif) _havaSoyle(); });   // ilk manevra cümlesinden sonra hava özeti
    unawaited(WakelockPlus.enable());
    unawaited(RotaServisi.instance.hizSinirlari(r, _dil).then(_nav.hizSinirlariAyarla));
    if (_kip == 'genel' || _kip == 'serbest') _kipSec('arac');
    if (mounted) setState(() {});
  }

  /// Aracın navigasyon öncesi eksik bilgileri (metin anahtarları).
  static List<String> aracEksikleri(Arac a) => [
        if ((a.plaka ?? '').trim().isEmpty) 'arac_plaka',
        if (a.tuketim100 <= 0) 'arac_tuketim',
        if (a.yakit.fosil && a.depoKapasite <= 0) 'arac_depo',
        if (a.yakit.elektrikli && a.bataryaKwh <= 0) 'arac_batarya',
      ];

  /// Başla'dan önce araç seçimi ve bilgi kontrolü. Araç yoksa ekleme formu açılır; eksik bilgili araçla başlanmaz.
  Future<Arac?> _aracOnayla() async {
    var liste = await AracDeposu.instance.hepsi();
    if (liste.isEmpty) {
      if (!mounted) return null;
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AracFormu(sihirbaz: true)));
      liste = await AracDeposu.instance.hepsi();
      if (liste.isEmpty) return null;
    }
    if (!mounted) return null;
    int? secili = _arac?.id ?? liste.first.id;
    return showModalBottomSheet<Arac>(context: context, isScrollControlled: true, showDragHandle: true, builder: (d) => StatefulBuilder(builder: (d, ss) {
      final s = m(d);
      final sec = liste.firstWhere((x) => x.id == secili, orElse: () => liste.first);
      final eksik = aracEksikleri(sec);
      Future<void> duzenle(Arac x) async {
        await Navigator.of(d).push(MaterialPageRoute(builder: (_) => AracFormu(arac: x)));
        final yeni = await AracDeposu.instance.hepsi();
        ss(() { liste = yeni; if (!liste.any((y) => y.id == secili) && liste.isNotEmpty) secili = liste.first.id; });
      }
      return SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s['ao_baslik']!, style: Theme.of(d).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        Text(s['ao_aciklama']!, style: TextStyle(color: kGriYazi)),
        const SizedBox(height: 12),
        ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(d).height * 0.45), child: ListView(shrinkWrap: true, children: [
          for (final x in liste) Card(
            margin: const EdgeInsets.only(bottom: 8),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: x.id == secili ? kLacivert : Colors.transparent, width: 2)),
            child: InkWell(borderRadius: BorderRadius.circular(14), onTap: () => ss(() => secili = x.id), child: Padding(padding: const EdgeInsets.all(12), child: Row(children: [
              Icon(x.id == secili ? Icons.radio_button_checked : Icons.radio_button_off, color: d.yazi),
              const SizedBox(width: 10),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${x.ad}${(x.plaka ?? '').isEmpty ? '' : ' · ${x.plaka}'}', style: TextStyle(fontWeight: FontWeight.w800, color: d.yazi)),
                Text([
                  s['yakit_${x.yakit.name}'] ?? x.yakit.name,
                  if (x.yakit.elektrikli) s['ao_elektrikli']!,
                  '${x.tuketimEtkin.toStringAsFixed(1)} ${x.yakit.birim}/100',
                  if (x.yakit.fosil) '${s['arac_depo']} ${x.depoKapasite.toStringAsFixed(0)} L',
                  if (x.yakit.elektrikli) '${s['arac_batarya']} ${x.bataryaKwh.toStringAsFixed(0)} kWh',
                  '%${(x.doluluk * 100).round()}',
                ].join(' · '), style: TextStyle(color: kGriYazi, fontSize: 12)),
                if (aracEksikleri(x).isNotEmpty) Text('${s['ao_eksik']}: ${aracEksikleri(x).map((k) => s[k] ?? k).join(', ')}', style: const TextStyle(color: kKirmizi, fontSize: 12, fontWeight: FontWeight.w700)),
              ])),
              IconButton(tooltip: s['arac_duzenle'], icon: Icon(Icons.edit_outlined, color: d.yazi), onPressed: () => duzenle(x)),
            ]))),
          ),
        ])),
        TextButton.icon(onPressed: () async { await Navigator.of(d).push(MaterialPageRoute(builder: (_) => const AracFormu())); final yeni = await AracDeposu.instance.hepsi(); ss(() => liste = yeni); },
            icon: Icon(Icons.add, color: d.yazi), label: Text(s['arac_ekle']!, style: TextStyle(color: d.yazi))),
        const SizedBox(height: 8),
        if (eksik.isNotEmpty) FilledButton(onPressed: () => duzenle(sec), child: Text(s['ao_tamamla']!))
        else FilledButton.icon(onPressed: () => Navigator.pop(d, sec), icon: const Icon(Icons.navigation), label: Text(s['ao_basla']!)),
      ])));
    }));
  }

  /// "Bir daha sorma" seçildiyse hatırlanan kayıt tercihi; dokununca soru yeniden açılır.
  Widget _kayitTercihi(BuildContext c) => FutureBuilder<SharedPreferences>(
        future: SharedPreferences.getInstance(),
        builder: (_, snap) {
          final p = snap.data;
          if (p == null || !(p.getBool('kayit_sorma') ?? false)) return const SizedBox.shrink();
          final acik = p.getBool('kayit_varsayilan') ?? true;
          final s = m(c);
          return Align(alignment: Alignment.centerLeft, child: TextButton(
            style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 30), tapTargetSize: MaterialTapTargetSize.shrinkWrap),
            onPressed: () async { await p.setBool('kayit_sorma', false); if (mounted) setState(() {}); },
            child: Text('${acik ? s['kay_acik'] : s['kay_kapali']} · ${s['kay_tekrar_sor']}', style: TextStyle(fontSize: 12, color: c.yazi, decoration: TextDecoration.underline, decorationColor: c.yazi)),
          ));
        },
      );

  /// Hedef seçilip Başla'ya basınca: "Bu navigasyon kaydedilsin mi?" (Serkan 30 Kas). "Bir daha sorma" seçilirse yanıt hatırlanır;
  /// hatırlanan tercih rota panelindeki "Kaydet" düğmesiyle değiştirilir. null = soru kapatıldı.
  Future<bool?> _kayitSor() async {
    final p = await SharedPreferences.getInstance();
    if (p.getBool('kayit_sorma') ?? false) return p.getBool('kayit_varsayilan') ?? true;
    if (!mounted) return null;
    final s = m(context);
    var hatirla = false;
    final y = await showDialog<bool>(context: context, builder: (d) => StatefulBuilder(builder: (d, ss) => AlertDialog(
      title: Text(s['kay_soru']!),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s['kay_aciklama']!),
        const SizedBox(height: 8),
        CheckboxListTile(value: hatirla, onChanged: (v) => ss(() => hatirla = v ?? false), contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, title: Text(s['kay_hatirla']!)),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d, false), child: Text(s['kay_hayir']!)),
        FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(96, 44)), onPressed: () => Navigator.pop(d, true), child: Text(s['kay_evet']!)),
      ],
    )));
    if (y != null && hatirla) { await p.setBool('kayit_sorma', true); await p.setBool('kayit_varsayilan', y); }
    return y;
  }

  /// "Varışımı paylaş": hedef, tahmini varış saati ve konum bağlantısı (OSM) metin olarak.
  Future<void> _varisPaylas() async {
    final d = _nav.durum.value;
    final s = m(context);
    final varis = d.varis == null ? '' : DateFormat.Hm(_dil).format(d.varis!);
    final k = _hedef;
    final link = k == null ? '' : 'https://www.openstreetmap.org/?mlat=${k.latitude.toStringAsFixed(5)}&mlon=${k.longitude.toStringAsFixed(5)}#map=15/${k.latitude.toStringAsFixed(5)}/${k.longitude.toStringAsFixed(5)}';
    await Share.share(s['har_paylas_metin']!.replaceAll('{hedef}', _hedefAd).replaceAll('{saat}', varis).replaceAll('{kalan}', _mesafe(d.kalanM)).replaceAll('{link}', link));
  }

  /// Yakıt hedefe yetmiyor: en yakın istasyonu (araç türüne göre şarj/benzin) hedef yap.
  Future<void> _enYakinIstasyonaGit() async {
    final k = _konum; final a = _arac;
    if (k == null || a == null) return;
    final l = await YerArama.instance.enYakin(k, sarj: a.yakit == YakitTuru.elektrik, dil: _dil);
    if (!mounted) return;
    if (l.isEmpty) { _bantGoster(m(context)['har_istasyon_yok']!); return; }
    if (_nav.aktif) await _nav.bitir(iptal: true);
    _hedefSec(l.first.konum, l.first.ad);
  }

  Future<void> _navBitir() async {
    final y = await _nav.bitir(iptal: true);
    if (y != null && mounted) {
      final s = m(context);
      _bantGoster(s['har_yolculuk_ozeti']!.replaceAll('{km}', y.mesafeKm.toStringAsFixed(1)).replaceAll('{t}', y.gercekTuketim.toStringAsFixed(1)).replaceAll('{b}', _arac?.yakit.birim ?? ''), sure: 8);
    }
  }

  // ── arama ───────────────────────────────────────────────────────────────────

  void _aramaDegisti(String v) {
    _aramaZaman?.cancel();
    if (v.trim().length < 2) { setState(() => _sonuclar = const []); return; }
    _aramaZaman = Timer(const Duration(milliseconds: 450), () async {
      final l = await YerArama.instance.ara(v, yakin: _konum, dil: _dil);
      if (mounted && _arama.text == v) setState(() => _sonuclar = l);
    });
  }

  // ── sesli komut ─────────────────────────────────────────────────────────────

  Future<void> _mikrofon() async {
    final ok = await SesliKomut.instance.dinle(dil: _dil, onKomut: _komutIsle);
    if (!ok && mounted && !SesliKomut.instance.dinliyor.value) _bantGoster(m(context)['kom_mikrofon_yok']!);
  }

  void _yanit(String s) { _bantGoster(s); unawaited(SesliYonlendirme.instance.soyle(s, dil: _dil)); }

  Future<void> _komutIsle(Komut k) async {
    final s = m(context);
    switch (k.tur) {
      case KomutTuru.git:
        final l = await YerArama.instance.ara(k.hedef!, yakin: _konum, dil: _dil);
        if (l.isEmpty) { _yanit(s['kom_hedef_bulunamadi']!.replaceAll('{h}', k.hedef!)); return; }
        _yanit(s['kom_gidiliyor']!.replaceAll('{h}', l.first.ad));
        if (_nav.aktif) await _nav.bitir(iptal: true);
        await _hedefSec(l.first.konum, l.first.ad);
      case KomutTuru.digerRota:
        if (_rotalar.length < 2) { _yanit(s['kom_alternatif_yok']!); return; }
        final i = (_secili + 1) % _rotalar.length;
        setState(() => _secili = i);
        if (_nav.aktif) { _nav.rotaGuncelle(_rotalar[i]); unawaited(RotaServisi.instance.hizSinirlari(_rotalar[i], _dil).then(_nav.hizSinirlariAyarla)); }
        await _rotaAyrinti();
        _yanit(s['kom_rota_degisti']!);
      case KomutTuru.otoyolKacin:
      case KomutTuru.ucretliKacin:
        _secenekler = k.tur == KomutTuru.otoyolKacin ? _secenekler.copyWith(otoyolKacin: true) : _secenekler.copyWith(ucretliKacin: true);
        _yanit(s[k.tur == KomutTuru.otoyolKacin ? 'kom_otoyol_kacin' : 'kom_ucretli_kacin']!);
        await _secenekDegisti();
      case KomutTuru.enYakinBenzinlik:
      case KomutTuru.enYakinSarj:
        final sarj = k.tur == KomutTuru.enYakinSarj;
        _yanit(s['kom_istasyon_araniyor']!.replaceAll('{t}', s[sarj ? 'kom_sarj' : 'kom_benzinlik']!));
        final konum = _konum ?? await _nav.sonKonum();
        if (konum == null) { _yanit(s['har_konum_yok']!); return; }
        final l = await YerArama.instance.enYakin(konum, sarj: sarj, dil: _dil);
        if (l.isEmpty) { _yanit(s['kom_hedef_bulunamadi']!.replaceAll('{h}', s[sarj ? 'kom_sarj' : 'kom_benzinlik']!)); return; }
        if (_nav.aktif) await _nav.bitir(iptal: true);
        await _hedefSec(l.first.konum, l.first.ad);
      case KomutTuru.eveGit:
        final ev = await evKonumu();
        if (ev == null) { _yanit(s['kom_ev_yok']!); return; }
        _yanit(s['kom_gidiliyor']!.replaceAll('{h}', ev.$2.isEmpty ? s['har_ev']! : ev.$2));
        if (_nav.aktif) await _nav.bitir(iptal: true);
        await _hedefSec(ev.$1, ev.$2.isEmpty ? s['har_ev']! : ev.$2);
      case KomutTuru.dur:
        if (_nav.aktif) { await _navBitir(); } else if (_hedef != null) { _hedefKapat(); } else { _yanit(s['kom_nav_yok']!); }
      case KomutTuru.geceModu:
        await TemaServisi.instance.sec('gece'); _yanit(s['kom_gece']!);
      case KomutTuru.gunduzModu:
        await TemaServisi.instance.sec('gunduz'); _yanit(s['kom_gunduz']!);
      case KomutTuru.hava:
        final konum = _konum ?? await _nav.sonKonum();
        HavaNoktasi? h;
        if (konum != null) { try { h = await HavaServisi.instance.noktaHavasi(konum); } catch (_) {} }
        if (h == null) { _yanit(s['kom_hava_yok']!); return; }
        var cevap = HavaServisi.instance.ozet(h, _dil);
        if (_hedefHava != null) cevap += '. ${s['hava_hedefte']}: ${HavaServisi.instance.ozet(_hedefHava!, _dil)}';
        _yanit(cevap);
      case KomutTuru.yakit:
        final a = _arac;
        if (a == null) { _yanit(s['har_arac_yok']!); return; }
        final kalan = _nav.aktif ? _nav.durum.value.yakitKalan : a.kalanEnerjiBirim;
        final menzil = _nav.aktif ? _nav.durum.value.menzilKm : TuketimModeli.menzilKm(a, a.tuketimEtkin);
        _yanit(s['kom_yakit']!.replaceAll('{m}', kalan.toStringAsFixed(0)).replaceAll('{b}', a.yakit == YakitTuru.elektrik ? 'kWh' : s['har_litre']!).replaceAll('{km}', menzil.round().toString()));
      case KomutTuru.anlasilmadi:
        _yanit(s['kom_anlasilmadi']!);
    }
  }

  Future<void> _secenekDegisti() async {
    if (_nav.aktif) {
      final r = _nav.rota.value!;
      final bas = _konum ?? r.sekil.first;
      try {
        final yeni = await RotaServisi.instance.hesapla(bas, r.hedef, dil: _dil, secenekler: _secenekler, yonDeg: _nav.durum.value.hizKmh > 10 ? _yon : null);
        setState(() { _rotalar = yeni; _secili = 0; });
        _nav.rotaGuncelle(yeni.first);
        await _rotaAyrinti();
        if (_tahmin != null) _nav.rotaGuncelle(yeni.first, tahmin: _tahmin);
      } catch (e) { _bantGoster(e.toString()); }
    } else {
      await _rotaHesapla();
    }
  }

  // ── görünüm ─────────────────────────────────────────────────────────────────

  /// Motor etiketleri durum çubuğu/arama kutusu ve alt panelin altına girmesin: güvenli alanı px olarak gönder.
  void _bosluklariGonder(BuildContext context, bool nav) {
    final pad = MediaQuery.paddingOf(context);
    final ust = pad.top + (nav ? 128 : 84) + (_bant != null ? 56 : 0) + (_aramaAcik ? 60 : 0);
    final alt = pad.bottom + (nav ? 56 : _hedef != null ? 290 : 0) + 8;
    if ((ust - _ustBosluk).abs() < 1 && (alt - _altBosluk).abs() < 1) return;
    _ustBosluk = ust; _altBosluk = alt;
    if (_motorHazir) _kd('ayarla', {'ustBosluk': ust, 'altBosluk': alt});
  }

  /// Gömülü trafik ışığı / yaya geçidi / dur verisini konum çevresi için motora gönder (yalnız yeni karolar).
  Future<void> _noktalariGonder() async {
    final k = _konum;
    if (k == null || !_motorHazir) return;
    for (final karo in await NoktaVerisi.instance.yeniKarolar(k.latitude, k.longitude)) { _kd('noktaVeri', karo); }
  }

  void _zoom(int d) {
    if (_kip == '2d') { if (_harita2dHazir) _harita2d.move(_harita2d.camera.center, (_harita2d.camera.zoom + d).clamp(3, 19)); return; }
    _kd('yakinlastir', d);
  }

  /// Navigasyon dışında da anlık sürat görünsün (sol altta küçük rozet).
  Widget _hizRozeti(BuildContext c) => ValueListenableBuilder<NavDurum>(valueListenable: _nav.durum, builder: (_, d, _) => Card(child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Row(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('${d.hizKmh.round()}', style: TextStyle(fontSize: 68, fontWeight: FontWeight.w900, color: c.yazi, height: 1)),
          const SizedBox(width: 4),
          Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('km/h', style: TextStyle(fontSize: 15, color: kGriYazi))),
        ]))));

  @override
  Widget build(BuildContext context) {
    final nav = _nav.aktif;
    _bosluklariGonder(context, nav);
    return Scaffold(
      resizeToAvoidBottomInset: false,   // klavye açılınca harita düzeni sıkışmasın (arama baloncuğu üstte)
      body: Stack(children: [
        // 2D = normal 2D harita (Serkan 30 Kas: "2d normal 2d map olsun"); 3D = motor (WebView). 2D'de motor çizimi durur.
        Positioned.fill(child: Offstage(offstage: _kip == '2d', child: WebViewWidget(controller: _wv))),
        if (_kip == '2d') Positioned.fill(child: _harita2dWidget(context)),
        if (_kip != '2d' && _motorHata != null) Positioned(left: 16, right: 16, top: MediaQuery.paddingOf(context).top + 90, child: Card(color: kKirmizi, child: Padding(padding: const EdgeInsets.all(12), child: Text('${m(context)['har_motor_hata']}: $_motorHata', style: const TextStyle(color: Colors.white))))),
        if (_kip != '2d' && !_motorHazir && _motorHata == null) const Positioned.fill(child: IgnorePointer(child: Center(child: CircularProgressIndicator(color: Colors.white)))),
        SafeArea(child: Column(children: [
          // ÜST ŞERİT (Serkan 30 Kas): hız + navigasyon bilgileri en üstte; arama sağ sütunda açılır baloncuk
          Padding(padding: const EdgeInsets.fromLTRB(12, 8, 12, 0), child: nav ? _ustNav(context) : _ustBilgi(context)),
          // 8 Ara (Serkan "üst çok karmaşık, kompakt yap"): sürüşte hava şeridi yalnız yolda hava olayı varken; yoksa hız kartındaki bulut düğmesi
          if (nav && _havaOnemli && !(_hava.length >= 2 && _nav.durum.value.hizKmh <= 3)) Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: _havaSeridi(context)),
          if (_bant != null) Padding(padding: const EdgeInsets.fromLTRB(12, 8, 12, 0), child: _bantWidget(context)),
          if (_konum == null && !nav) Padding(padding: const EdgeInsets.fromLTRB(12, 8, 70, 0), child: _konumUyarisi(context)),
          Expanded(child: Stack(children: [
            Align(alignment: Alignment.topRight, child: Padding(padding: const EdgeInsets.fromLTRB(0, 8, 12, 0), child: _yanDugmeler(context))),
            if (_aramaAcik) Positioned(left: 12, right: 70, top: 8, child: _aramaBaloncugu(context)),
          ])),
          if (nav || _hedef != null) Padding(padding: const EdgeInsets.fromLTRB(12, 0, 12, 8), child: nav ? _navKontrol(context) : _rotaPaneli(context)),
        ])),
      ]),
    );
  }

  /// Normal 2D harita (flutter_map + OpenFreeMap vektör karoları; gündüz liberty, gece fiord; anahtarsız).
  Widget _harita2dWidget(BuildContext c) {
    final r = _rota;
    final a = _arac;
    final menzilKm = a == null ? 0.0 : (_nav.aktif ? _nav.durum.value.menzilKm : TuketimModeli.menzilKm(a, _tahmin?.birim100 ?? a.tuketimEtkin));
    return FlutterMap(
      mapController: _harita2d,
      options: MapOptions(
        initialCenter: _konum ?? const LatLng(39.0, 35.0), initialZoom: _konum == null ? 5.5 : 15,
        interactionOptions: InteractionOptions(flags: _kuzeyYukari ? InteractiveFlag.all & ~InteractiveFlag.rotate : InteractiveFlag.all),
        onLongPress: (_, p) => _hedefSec(p, ''),
        onPositionChanged: (k, byUser) { if (byUser) _takip2dDurdu = true; final sl = k.zoom > 10.5; if (sl != _radarSoluk && mounted) setState(() => _radarSoluk = sl); },
        onMapReady: () { _harita2dHazir = true; if (_konum != null) _takip2d(); },
      ),
      children: [
        VektorAltlik.katman(_gece),
        if (_radar && RadarServisi.instance.kareler.isNotEmpty) Opacity(opacity: _radarSoluk ? .28 : .62, child: TileLayer(
            key: ValueKey(RadarServisi.instance.kareler[_radarSira.clamp(0, RadarServisi.instance.kareler.length - 1)].yol),
            urlTemplate: RadarServisi.karoUrl(RadarServisi.instance.kareler[_radarSira.clamp(0, RadarServisi.instance.kareler.length - 1)].yol),
            maxNativeZoom: 7, userAgentPackageName: 'com.kalynda.kalyndaDrive', tileDisplay: const TileDisplay.instantaneous())),
        if (!_nav.aktif && _rotalar.length > 1) PolylineLayer(polylines: [for (var i = 0; i < _rotalar.length; i++) if (i != _secili) Polyline(points: _rotalar[i].sekil, color: _kAcikMavi.withValues(alpha: .7), strokeWidth: 5)]),
        // Rota yolu doldursun (Serkan 30 Kas): genişlik metre cinsinden (yol genişliği ~10 m) + uzakta kaybolmasın diye altta piksel tabanlı ince çizgi;
        // başlangıçta araçtan rotaya, sonda rotadan hedef iğnesine kesikli bağlantı (hedef yol dışındaysa boşluk kalmasın).
        if (r != null) PolylineLayer(polylines: [
          Polyline(points: _kalanRota(r), color: kVurgu, strokeWidth: 6, borderColor: Colors.white, borderStrokeWidth: 1.5),
          Polyline(points: _kalanRota(r), color: kVurgu.withValues(alpha: .85), strokeWidth: 11, useStrokeWidthInMeter: true),
          if (_konum != null && !_nav.aktif) Polyline(points: [_konum!, r.sekil.first], color: kVurgu, strokeWidth: 3, pattern: StrokePattern.dashed(segments: const [6, 5])),
          if (_hedef != null) Polyline(points: [r.sekil.last, _hedef!], color: kVurgu, strokeWidth: 3, pattern: StrokePattern.dashed(segments: const [6, 5])),
        ]),
        if (_konum != null && a != null && menzilKm > 0) CircleLayer(circles: [CircleMarker(point: _konum!, radius: menzilKm * 1000, useRadiusInMeter: true, color: kYesil.withValues(alpha: .07), borderColor: kYesil.withValues(alpha: .6), borderStrokeWidth: 2)]),
        MarkerLayer(markers: [
          for (final h in _hava) Marker(point: h.konum, width: 46, height: 22, child: Container(alignment: Alignment.center,
              decoration: BoxDecoration(color: HavaCizelgesi.durumRengi(h.yolDurumu), borderRadius: BorderRadius.circular(11), border: Border.all(color: Colors.white, width: 2)),
              child: Text('${h.sicaklikC.round()}°', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12)))),
          if (_hedef != null) Marker(point: _hedef!, width: 40, height: 40, alignment: Alignment.topCenter, child: Icon(Icons.location_on, color: kKirmizi, size: 40)),
          // 3D yüzen ok (Serkan 30 Kas): ucu navigasyonda rotanın gidiş yönünü, değilse hareket yönünü gösterir.
          // rotate: true → işaretçi ekrana sabit (gölge hep aşağıda); haritanın dönüşü açıya bir kez eklenir
          if (_konum != null) Marker(point: _konum!, width: 64, height: 72, rotate: true, child: Builder(builder: (mc) {
            final ekranAci = (_okYonu() + MapCamera.of(mc).rotation) * math.pi / 180;
            return YuzenOk(aciRad: ekranAci, gece: _gece);
          })),
        ]),
        if (_radar && RadarServisi.instance.kareler.isNotEmpty) Align(alignment: Alignment.bottomRight, child: Padding(padding: const EdgeInsets.fromLTRB(0, 0, 76, 6),
            child: Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), decoration: BoxDecoration(color: kLacivert, borderRadius: BorderRadius.circular(8)),
                child: Text('Radar ${DateFormat.Hm(_dil).format(RadarServisi.instance.kareler[_radarSira.clamp(0, RadarServisi.instance.kareler.length - 1)].zaman)}', style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700))))),
      ],
    );
  }


  /// Navigasyon dışı üst şerit: hız rozeti + araç/yakıt özeti.
  Widget _ustBilgi(BuildContext c) => Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
        _hizRozeti(c),
        const SizedBox(width: 14),   // hız ile hava ayrı kartlar gibi dursun (Serkan 7 Ara: "birleşik gibi görünüyor")
        // 7 Ara (Serkan): "hedef için haritaya uzun bas" kartı kalktı, yerine meteoroloji şeridi geldi
        Expanded(child: Align(alignment: Alignment.topCenter, child: _havaSeridi(c))),
      ]);

  bool get _havaOnemli => sonrakiOlay(_hava, _gidilenKm) != null || (_canli?.yolDurumu ?? 'kuru') != 'kuru';
  void _havaAc(BuildContext context) { _havaSoyle(); if (_hava.length >= 2) { HavaCizelgesi.ayrintiAc(context, noktalar: _hava, dil: _dil, gidilenKm: _nav.aktif ? _gidilenKm : null, varis: _nav.aktif ? _nav.durum.value.varis : null, onGit: _olayaGit); } else if (_canli != null) { canliRaporAc(context, _canli!, _radar ? _radarDurum : null, _dil); } }
  Widget _havaSeridi(BuildContext context) => CanliHavaSeridi(dil: _dil, canli: _canli, radar: _radar ? _radarDurum : null, noktalar: _hava, gidilenKm: _gidilenKm,
      onTap: () => _havaAc(context));

  /// Navigasyonda üst şerit: manevra kartı + (hız, sınır, eğim | kalan, varış, anlık | yakıt/menzil).
  Widget _ustNav(BuildContext c) => Column(children: [
        _manevraKompakt(c),
        const SizedBox(height: 2),
        Card(margin: EdgeInsets.zero, child: Padding(padding: const EdgeInsets.fromLTRB(10, 0, 8, 0), child: _navBilgiKompakt(c))),
        // 7 Ara 2026 (Serkan: "yol boyu penceresi kocaman, böyle olmaz"): dururken açılan yol üstü hava çizelgesi üst şeritten kalktı;
        // ayrıntı hava rozetine dokununca alt sayfada açılır (HavaCizelgesi.ayrintiAc).
      ]);

  /// Kompakt manevra satırı (Serkan 30 Kas "ekranın üstünü kapatıyor"): ok + mesafe + sokak + sonra, tek satır ~56 px.
  Widget _manevraKompakt(BuildContext c) {
    final d = _nav.durum.value;
    final s = m(c);
    final mnv = d.sonraki;
    if (mnv == null) return const SizedBox();
    final ikinci = d.ikinci;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      decoration: BoxDecoration(color: d.rotaDisi ? kKirmizi : kLacivert, borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        Icon(_manevraSimgesi(mnv.turAdi), color: Colors.white, size: 28),
        const SizedBox(width: 10),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            Text(d.rotaDisi ? s['ses_rotaya_don']! : _mesafe(d.sonrakiKalanM), style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800, height: 1.05)),
            if (mnv.seritSayisi > 1 && !mnv.varis) Padding(padding: const EdgeInsets.only(left: 8), child: _SeritSemasi(sayi: mnv.seritSayisi, gidilecek: mnv.gidilecekSerit)),
          ]),
          Text(mnv.sokak.isNotEmpty ? mnv.sokak : mnv.metin, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600, height: 1.1)),
        ])),
        if (d.kivrim != null) Padding(padding: const EdgeInsets.only(left: 6), child: Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4), decoration: BoxDecoration(color: kSari, borderRadius: BorderRadius.circular(8)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(d.kivrim!.aciDeg < 0 ? Icons.turn_slight_left : Icons.turn_slight_right, color: kLacivert, size: 18), Text(_mesafe(d.kivrimKalanM), style: const TextStyle(color: kLacivert, fontWeight: FontWeight.w700, fontSize: 12))]))),
        // 8 Ara (Serkan: "ilk sağ, sonraki sağ gibi"): ikinci dönüş 250 m içindeyse sarı kutuda büyük okla öne çıkar (arka arkaya dönüş)
        if (ikinci != null && mnv.uzunlukKm * 1000 <= 250) Padding(padding: const EdgeInsets.only(left: 6), child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: kSari, borderRadius: BorderRadius.circular(10)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Text(s['har_sonra']!, style: const TextStyle(color: kLacivert, fontSize: 10, fontWeight: FontWeight.w700)),
              Icon(_manevraSimgesi(ikinci.turAdi), color: kLacivert, size: 26),
              Text(_mesafe(mnv.uzunlukKm * 1000), style: const TextStyle(color: kLacivert, fontSize: 13, fontWeight: FontWeight.w800)),
            ])))
        else if (ikinci != null) Padding(padding: const EdgeInsets.only(left: 6), child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(s['har_sonra']!, style: const TextStyle(color: Colors.white70, fontSize: 10)),
          Row(mainAxisSize: MainAxisSize.min, children: [Icon(_manevraSimgesi(ikinci.turAdi), color: Colors.white, size: 20), Text(_mesafe(mnv.uzunlukKm * 1000), style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700))]),
        ])),
      ]),
    );
  }

  /// Kompakt bilgi satırı: hız · sınır · eğim · kalan/varış · yakıt — tek satır ~44 px.
  Widget _navBilgiKompakt(BuildContext c) {
    final d = _nav.durum.value;
    final s = m(c);
    final a = _arac;
    final yd = d.yakitDurumu;
    return Row(children: [
      Text('${d.hizKmh.round()}', style: TextStyle(fontSize: 46, fontWeight: FontWeight.w900, height: 1.05, color: d.hizAsimi ? kKirmizi : c.yazi)),
      const SizedBox(width: 3),
      Text('km/h', style: TextStyle(color: kGriYazi, fontSize: 12)),
      if (d.hizSiniri != null) Padding(padding: const EdgeInsets.only(left: 8), child: Container(width: 30, height: 30, alignment: Alignment.center,
          decoration: BoxDecoration(shape: BoxShape.circle, color: d.hizAsimi ? kKirmizi : Colors.white, border: Border.all(color: kKirmizi, width: 3)),
          child: Text('${d.hizSiniri}', style: TextStyle(fontWeight: FontWeight.w800, color: d.hizAsimi ? Colors.white : kLacivert, fontSize: 11)))),
      if (d.egimYuzde.abs() >= 1 || (d.dik != null && d.dikKalanM <= 1500)) Padding(padding: const EdgeInsets.only(left: 8), child: Text(
          d.dik != null && d.dikKalanM > 0 && d.dikKalanM <= 1500 ? '${_mesafe(d.dikKalanM)} ${d.dik!.egim > 0 ? '↗' : '↘'}%${d.dik!.egim.abs().round()}' : '${d.egimYuzde >= 0 ? '↗' : '↘'} %${d.egimYuzde.abs().round()}',
          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: (d.egimYuzde.abs() >= 8 || d.dik != null) ? kKirmizi : c.yazi))),
      if (d.gpsKesik) Padding(padding: const EdgeInsets.only(left: 6), child: Icon(Icons.gps_off, color: kKirmizi, size: 18)),
      // yaklaşan trafik ışığı (≤ 300 m) ya da hız kamerası (≤ 600 m): simge + mesafe
      if (d.yaklasanNokta != null && ((d.yaklasanNokta!.tur == 'isik' && d.noktaKalanM <= 300) || (d.yaklasanNokta!.tur == 'kamera' && d.noktaKalanM <= 600)))
        Padding(padding: const EdgeInsets.only(left: 8), child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(d.yaklasanNokta!.tur == 'isik' ? Icons.traffic : Icons.speed, color: kKirmizi, size: 20),
          const SizedBox(width: 2),
          Text(_mesafe(d.noktaKalanM), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: c.yazi)),
        ])),
      const SizedBox(width: 10),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text('${_sure(d.kalanSn)} · ${_mesafe(d.kalanM)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: c.yazi, height: 1.1)),
        Text('${s['har_varis']} ${d.varis == null ? '' : DateFormat.Hm(_dil).format(d.varis!)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: kGriYazi, fontSize: 11)),
      ])),
      if (!_havaOnemli && (_canli != null || _hava.length >= 2)) InkWell(onTap: () => _havaAc(c), borderRadius: BorderRadius.circular(16), child: Padding(padding: const EdgeInsets.all(6), child: Icon(Icons.cloud_outlined, size: 20, color: c.yazi))),
      Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), decoration: BoxDecoration(color: _yakitZemin(yd), borderRadius: BorderRadius.circular(8)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(a?.yakit == YakitTuru.elektrik ? Icons.bolt : Icons.local_gas_station, color: _yakitYazi(yd, c), size: 16),
          const SizedBox(width: 3),
          Text('${d.menzilKm.round()} km', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: _yakitYazi(yd, c))),
        ])),
    ]);
  }

  /// Arama baloncuğu: sağ sütundaki büyükçe arama düğmesiyle açılır/kapanır.
  Widget _aramaBaloncugu(BuildContext c) {
    final s = m(c);
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Card(elevation: 4, child: Row(children: [
        const SizedBox(width: 8),
        Icon(Icons.search, color: kGriYazi),
        Expanded(child: TextField(
          controller: _arama, focusNode: _aramaOdak, autofocus: true, onChanged: _aramaDegisti, textInputAction: TextInputAction.search,
          onSubmitted: (v) async { final l = await YerArama.instance.ara(v, yakin: _konum, dil: _dil); if (l.isNotEmpty) _hedefSec(l.first.konum, l.first.ad); },
          decoration: InputDecoration(hintText: s['har_ara'], border: InputBorder.none, filled: false, hintStyle: TextStyle(color: kGriYazi)),
        )),
        if (_arama.text.isNotEmpty) IconButton(icon: const Icon(Icons.close), onPressed: _hedefKapat),
        IconButton(tooltip: s['har_sesli_komut'], icon: Icon(Icons.mic, color: SesliKomut.instance.dinliyor.value ? kKirmizi : c.yazi), onPressed: _mikrofon),
      ])),
      if (_sonuclar.isNotEmpty) Card(elevation: 4, margin: const EdgeInsets.only(top: 6), child: Column(children: [
        for (final y in _sonuclar.take(6)) ListTile(dense: true, leading: Icon(_yerSimgesi(y.tur), color: kVurgu), title: Text(y.ad, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: y.altBilgi.isEmpty ? null : Text(y.altBilgi, maxLines: 1, overflow: TextOverflow.ellipsis), onTap: () => _hedefSec(y.konum, y.ad)),
      ])),
    ]);
  }

  void _aramaAcKapat() {
    setState(() => _aramaAcik = !_aramaAcik);
    if (_aramaAcik) { WidgetsBinding.instance.addPostFrameCallback((_) => _aramaOdak.requestFocus()); } else { _aramaOdak.unfocus(); }
  }

  // ignore: unused_element
  Widget _aramaCubugu(BuildContext c) {
    final s = m(c);
    return Column(children: [
      Card(child: Row(children: [
        const SizedBox(width: 8),
        Icon(Icons.search, color: kGriYazi),
        Expanded(child: TextField(
          controller: _arama, focusNode: _aramaOdak, onChanged: _aramaDegisti, textInputAction: TextInputAction.search,
          onSubmitted: (v) async { final l = await YerArama.instance.ara(v, yakin: _konum, dil: _dil); if (l.isNotEmpty) _hedefSec(l.first.konum, l.first.ad); },
          decoration: InputDecoration(hintText: s['har_ara'], border: InputBorder.none, filled: false, hintStyle: TextStyle(color: kGriYazi)),
        )),
        if (_arama.text.isNotEmpty) IconButton(icon: const Icon(Icons.close), onPressed: _hedefKapat),
        IconButton(tooltip: s['har_sesli_komut'], icon: Icon(Icons.mic, color: SesliKomut.instance.dinliyor.value ? kKirmizi : c.yazi), onPressed: _mikrofon),
      ])),
      if (_sonuclar.isNotEmpty) Card(margin: const EdgeInsets.only(top: 6), child: Column(children: [
        for (final y in _sonuclar.take(6)) ListTile(dense: true, leading: Icon(_yerSimgesi(y.tur), color: kVurgu), title: Text(y.ad, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: y.altBilgi.isEmpty ? null : Text(y.altBilgi, maxLines: 1, overflow: TextOverflow.ellipsis), onTap: () => _hedefSec(y.konum, y.ad)),
      ])),
    ]);
  }

  IconData _yerSimgesi(String? tur) {
    if (tur == null) return Icons.place_outlined;
    if (tur.contains('fuel')) return Icons.local_gas_station;
    if (tur.contains('charging')) return Icons.ev_station;
    if (tur.startsWith('highway') || tur.contains('street')) return Icons.signpost_outlined;
    if (tur.startsWith('place')) return Icons.location_city;
    return Icons.place_outlined;
  }

  Widget _bantWidget(BuildContext c) => Container(
        width: double.infinity, padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(color: kLacivert, borderRadius: BorderRadius.circular(12)),
        child: Text(_bant!, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
      );

  bool _kamMenu = false;
  /// Kamera şeridi: sağ sütunun solunda dikey, kaydırılabilir; her kamera küçük yuvarlak düğme, seçili olan lacivert.
  Widget _kamSeridi(BuildContext c) {
    final s = m(c);
    return Container(
      margin: const EdgeInsets.only(right: 6), padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
      constraints: const BoxConstraints(maxHeight: 330),
      decoration: BoxDecoration(color: c.kart, borderRadius: BorderRadius.circular(24), boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 6)]),
      child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        for (final k in _kKipler.where((k) => k != 'serbest' && k != '2d')) Padding(padding: const EdgeInsets.symmetric(vertical: 2),
            child: _yuvarlak(c, _kipSimgesi(k), s['kam_$k']!, () { setState(() => _kamMenu = false); _kipSec(k); }, aktif: k == _kip, boyut: 36)),
      ])),
    );
  }

  Widget _yanDugmeler(BuildContext c) {
    if (_kamMenu) return Row(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [_kamSeridi(c), _yanDugmelerSutun(c)]);
    return _yanDugmelerSutun(c);
  }

  Widget _yanDugmelerSutun(BuildContext c) {
    final s = m(c);
    return SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
      if (!_nav.aktif) ...[_yuvarlak(c, _aramaAcik ? Icons.close : Icons.search, s['har_ara']!, _aramaAcKapat, aktif: _aramaAcik), const SizedBox(height: 8)],
      // 8 Ara (Serkan: "kameraları sağda ayrı bir menüde ekle"): dokununca sağ sütunun yanında kamera şeridi açılır; uzun basınca tam liste
      _yuvarlak(c, _kipSimgesi(_kip), s['kam_$_kip']!, () => setState(() => _kamMenu = !_kamMenu), uzun: () => _kipListesi(c), aktif: _kamMenu),
      const SizedBox(height: 8),
      // 7 Ara (Serkan: "menü ve tasarım hataları", 6 Ara 23:39 görüntüleri): sinema ve radar düğmeleri sütundan kalktı — sinema kipleri
      // kamera düğmesine uzun basınca listede, radar Harita ayarlarında. Sütun alt çubuğun altına taşmaz.
      _yuvarlak(c, Icons.explore, s['har_kuzey']!, _kuzeyDugmesi, aktif: _kuzeyYukari),
      const SizedBox(height: 8),
      _metinDugme(c, _kip == '2d' ? '3D' : '2D', _ikiUcGecis),
      const SizedBox(height: 8),
      _yuvarlak(c, Icons.my_location, s['har_konumum']!, () { if (_kip == '2d') { _takip2dDurdu = false; _takip2d(); } else { _kipSec('arac'); } }),
      const SizedBox(height: 8),
      _yuvarlak(c, Icons.add, s['har_yakinlastir']!, () => _zoom(1)),
      const SizedBox(height: 8),
      _yuvarlak(c, Icons.remove, s['har_uzaklastir']!, () => _zoom(-1)),
      if (!_nav.aktif) ...[const SizedBox(height: 8), _yuvarlak(c, _gece ? Icons.light_mode : Icons.dark_mode, s['har_tema']!, () => TemaServisi.instance.sec(_gece ? 'gunduz' : 'gece'))],
      // 7 Ara (Serkan): kameralar + harita görünümü + tüm ayarlar menüsü sağ sütunda görünür düğmeyle açılır (önceden yalnız uzun basış)
      const SizedBox(height: 8),
      _yuvarlak(c, Icons.tune, s['har_ayarlar']!, () => _kipListesi(c)),
    ]));
  }

  static const _kImlecler = ['arac', 'sedan2', 'spor2', 'suv', 'suv2', 'hatchback', 'spor', 'van', 'kamyonet', 'taksi', 'ok'];
  void _imlecListesi(BuildContext c) {
    final s = m(c);
    showModalBottomSheet(context: c, showDragHandle: true, isScrollControlled: true, builder: (_) => SafeArea(child: ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.75), child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
      for (final k in _kImlecler) ListTile(
          leading: Icon(k == 'ok' ? Icons.navigation : k == 'van' ? Icons.airport_shuttle : k == 'kamyonet' ? Icons.local_shipping : k == 'taksi' ? Icons.local_taxi : Icons.directions_car, color: k == _imlec ? kVurgu : kGriYazi),
          title: Text(s['imlec_$k'] ?? k), trailing: k == _imlec ? Icon(Icons.check, color: kVurgu) : null,
          onTap: () { Navigator.pop(c); setState(() => _imlec = k); _kd('imlec', _imlec); _tercihKaydet(); }),
    ])))));
  }

  static const _kBinaRenk = {'oto': null, 'mavi': Color(0xFF4169E1), 'turkuaz': Color(0xFF0E8C96), 'mor': Color(0xFF6A3FC0), 'yesil': Color(0xFF1F8F5A), 'gul': Color(0xFFC2386B)};
  /// Bina ve gökyüzü ayarları: kaydırıcı oynarken sahne anında değişir (köşe yarıçapı bırakınca: binalar yeniden kurulur).
  /// Sesli uyarı türlerini tek tek açıp kapatma sayfası.
  void _sesUyariSayfasi(BuildContext c) {
    showModalBottomSheet(context: c, showDragHandle: true, isScrollControlled: true, builder: (_) => SafeArea(child: ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.of(c).size.height * .8),
      child: ValueListenableBuilder<Set<String>>(valueListenable: SesUyarilari.kapali, builder: (_, kapali, _) => ListView(shrinkWrap: true, children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(SesUyarilari.baslik(_dil), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18))),
        for (final t in SesUyarilari.turler) SwitchListTile(title: Text(SesUyarilari.ad(_dil, t)), value: !kapali.contains(t), activeThumbColor: kVurgu,
            onChanged: (v) => unawaited(SesUyarilari.ayarla(t, v))),
      ])))));
  }

  void _binaAyarlari(BuildContext c) {
    final s = m(c);
    showModalBottomSheet(context: c, showDragHandle: true, isScrollControlled: true, barrierColor: Colors.transparent, builder: (_) => StatefulBuilder(builder: (_, yenile) {
      Widget satir(String ad, String deger, double v, double enAz, double enCok, int bolme, void Function(double) degisti, {void Function(double)? bitti}) => Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Row(children: [
            SizedBox(width: 118, child: Text(ad, style: TextStyle(color: c.yazi, fontWeight: FontWeight.w600))),
            Expanded(child: Slider(value: v, min: enAz, max: enCok, divisions: bolme, activeColor: kVurgu, onChanged: (x) { yenile(() => degisti(x)); setState(() {}); }, onChangeEnd: (x) { bitti?.call(x); _tercihKaydet(); })),
            SizedBox(width: 44, child: Text(deger, textAlign: TextAlign.end, style: TextStyle(color: c.yazi, fontWeight: FontWeight.w800))),
          ]));
      return SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        satir(s['bina_kose']!, '${_binaKose.round()} m', _binaKose, 0, 5, 5, (x) { _binaKose = x; }, bitti: (x) => _kd('ayarla', {'binaKose': x})),
        satir(s['bina_opak']!, '%${(_binaOpak * 100).round()}', _binaOpak, 0.3, 1, 14, (x) { _binaOpak = x; _kd('ayarla', {'binaOpak': x}); }),
        Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 4), child: Row(children: [
          SizedBox(width: 118, child: Text(s['bina_renk']!, style: TextStyle(color: c.yazi, fontWeight: FontWeight.w600))),
          Expanded(child: Wrap(spacing: 8, runSpacing: 6, children: [
            for (final e in _kBinaRenk.entries) Tooltip(message: s['bina_renk_${e.key}']!, child: InkWell(customBorder: const CircleBorder(),
                onTap: () { yenile(() => _binaRenk = e.key); setState(() {}); _kd('ayarla', {'binaRenk': e.key}); _tercihKaydet(); },
                child: Container(width: 34, height: 34, alignment: Alignment.center,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: e.value ?? c.kart, border: Border.all(color: e.key == _binaRenk ? c.yazi : kGriYazi, width: e.key == _binaRenk ? 3 : 1)),
                    child: e.value == null ? Text('A', style: TextStyle(color: c.yazi, fontWeight: FontWeight.w800)) : null))),
          ])),
        ])),
        SwitchListTile(title: Text(s['bulut_3d']!), value: _bulut3d, activeThumbColor: kVurgu, onChanged: (v) { yenile(() => _bulut3d = v); setState(() {}); _kd('ayarla', {'bulut3d': v}); _tercihKaydet(); }),
      ]));
    }));
  }

  IconData _kipSimgesi(String k) => switch (k) {
        'arac' => Icons.directions_car, 'yakin' => Icons.directions_car_filled, 'uzak' => Icons.landscape, 'omuz' => Icons.airline_seat_recline_normal, 'genis' => Icons.panorama_wide_angle, 'tepe' => Icons.vertical_align_top, 'sinematik' => Icons.movie, 'helikopter' => Icons.threesixty, 'drone' => Icons.height, 'capraz' => Icons.switch_camera, 'alcak' => Icons.vertical_align_bottom, 'on' => Icons.flip_camera_android, 'surucu' => Icons.airline_seat_recline_normal, 'teker' => Icons.tire_repair, 'yan' => Icons.switch_video, 'rota' => Icons.route, 'kus' => Icons.flight, 'kuzey' => Icons.north, 'serbest' => Icons.open_with, 'genel' => Icons.fit_screen, _ => Icons.map,
      };

  Widget _yuvarlak(BuildContext c, IconData i, String ipucu, VoidCallback onTap, {VoidCallback? uzun, bool aktif = false, double boyut = 42}) => Tooltip(message: ipucu, child: Material(
        color: aktif ? kLacivert : c.kart, shape: const CircleBorder(), elevation: 2,
        child: InkWell(customBorder: const CircleBorder(), onTap: onTap, onLongPress: uzun, child: SizedBox(width: boyut, height: boyut, child: Icon(i, color: aktif ? Colors.white : c.yazi, size: boyut > 50 ? 26 : 20))),
      ));

  Widget _metinDugme(BuildContext c, String t, VoidCallback onTap) => Material(color: c.kart, shape: const CircleBorder(), elevation: 2,
      child: InkWell(customBorder: const CircleBorder(), onTap: onTap, child: SizedBox(width: 46, height: 46, child: Center(child: Text(t, style: TextStyle(fontWeight: FontWeight.w800, color: c.yazi))))));

  void _kipListesi(BuildContext c, {List<String>? yalniz}) {
    final s = m(c);
    final yetmez = _nav.durum.value.yakitDurumu == 'yetmez';
    showModalBottomSheet(context: c, showDragHandle: true, isScrollControlled: true, builder: (_) => SafeArea(child: ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.75), child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
      // navigasyondayken eski alt ⋯ menüsünün işlemleri (7 Ara: alt çubuk sadeleşti)
      if (_nav.aktif) ...[
        ListTile(leading: Icon(Icons.ios_share, color: kVurgu), title: Text(s['har_paylas']!), onTap: () { Navigator.pop(c); _varisPaylas(); }),
        ListTile(leading: Icon(Icons.local_gas_station, color: yetmez ? kKirmizi : kVurgu), title: Text(s['har_en_yakin_istasyon']!), onTap: () { Navigator.pop(c); _enYakinIstasyonaGit(); }),
        if (_nav.simulasyon) ListTile(leading: Icon(Icons.stop_circle_outlined, color: kVurgu), title: Text(s['har_onizle']!), onTap: () { Navigator.pop(c); setState(_nav.simulasyonDurdur); }),
        const Divider(height: 1),
      ],
      for (final k in yalniz ?? _kKipler) ListTile(leading: Icon(_kipSimgesi(k), color: k == _kip ? kVurgu : kGriYazi), title: Text(s['kam_$k']!), trailing: k == _kip ? Icon(Icons.check, color: kVurgu) : null, onTap: () { Navigator.pop(c); _kipSec(k); }),
      const Divider(height: 1),
      SwitchListTile(secondary: Icon(Icons.satellite_alt, color: kVurgu), title: Text(s['har_uydu']!), value: _uydu, activeThumbColor: kVurgu,
          onChanged: (v) { Navigator.pop(c); setState(() => _uydu = v); _kd('ayarla', {'uydu': v}); _tercihKaydet(); }),
      ListTile(leading: Icon(Icons.palette_outlined, color: kVurgu), title: Text(s['har_gorunum']!),
          subtitle: Padding(padding: const EdgeInsets.only(top: 6), child: SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [for (final g in const ['lacivert', 'acik', 'gercekci', 'klasik', 'menekse']) ButtonSegment(value: g, label: Text(s['har_gorunum_$g']!, style: const TextStyle(fontSize: 11.5), maxLines: 1, softWrap: false))],
            selected: {_palet},
            onSelectionChanged: (v) { Navigator.pop(c); setState(() { _palet = v.first; if (_palet == 'acik' || _palet == 'klasik' || _palet == 'menekse') _uydu = false; }); _kd('ayarla', {'palet': _palet, 'uydu': _uydu}); _tercihKaydet(); },
          ))),
      ListTile(leading: Icon(Icons.tune, color: kVurgu), title: Text(s['har_grafik']!),
          subtitle: Padding(padding: const EdgeInsets.only(top: 6), child: SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [for (final g in const ['oto', 'dusuk', 'orta', 'yuksek']) ButtonSegment(value: g, label: Text(s['har_grafik_$g']!, style: const TextStyle(fontSize: 12)))],
            selected: {_grafik},
            onSelectionChanged: (v) { Navigator.pop(c); setState(() => _grafik = v.first); _kd('ayarla', {'kalite': _grafik}); _tercihKaydet(); },
          ))),
      SwitchListTile(secondary: Icon(Icons.cloud, color: kVurgu), title: Text(s['har_hava_efekt']!), value: _havaEfekt, activeThumbColor: kVurgu,
          onChanged: (v) { Navigator.pop(c); setState(() => _havaEfekt = v); _kd('ayarla', {'havaEfekt': v}); _tercihKaydet(); }),
      SwitchListTile(secondary: Icon(Icons.radar, color: kVurgu), title: Text(s['hava_cl_radar']!), subtitle: Text(s['hava_cl_radar_alt']!), value: _radar, activeThumbColor: kVurgu,
          onChanged: (v) { Navigator.pop(c); _radarAyarla(v); }),
      ListTile(leading: Icon(Icons.campaign, color: kVurgu), title: Text(SesUyarilari.baslik(_dil)), subtitle: Text(SesUyarilari.altBaslik(_dil)), trailing: const Icon(Icons.chevron_right),
          onTap: () { Navigator.pop(c); _sesUyariSayfasi(c); }),
      ListenableBuilder(listenable: SesliYonlendirme.instance.noralDurum, builder: (_, _) => SwitchListTile(
          secondary: Icon(Icons.record_voice_over, color: kVurgu), title: Text(metin(_dil)['ses_noral_baslik']!),
          subtitle: Text('${metin(_dil)['ses_noral_aciklama']!.replaceAll('{mb}', '${kNoralModeller[_dil]?.mb ?? 67}')}\n${SesliYonlendirme.instance.noralDurumMetni(_dil)}'),
          isThreeLine: true, value: SesliYonlendirme.instance.noralSes.value, activeThumbColor: kVurgu,
          onChanged: (v) => unawaited(SesliYonlendirme.instance.noralSesAyarla(v)))),
      SwitchListTile(secondary: Icon(Icons.battery_saver, color: kVurgu), title: Text(s['hava_cl_pil']!), subtitle: Text(s['hava_cl_pil_alt']!), value: _pil, activeThumbColor: kVurgu,
          onChanged: (v) { Navigator.pop(c); setState(() => _pil = v); _kd('ayarla', {'pilTasarruf': _pilEtkin}); _tercihKaydet(); }),
      ListTile(leading: Icon(Icons.apartment, color: kVurgu), title: Text(s['har_bina_ayar']!), subtitle: Text('${_binaKose.round()} m · ${s['bina_renk_$_binaRenk']}'),
          trailing: Icon(Icons.chevron_right, color: kGriYazi), onTap: () { Navigator.pop(c); _binaAyarlari(c); }),
      // araç modeli seçimi (2 Ara 2026): sedan, SUV, hatchback, spor sedan, minibüs, kamyonet, taksi ya da süzülen ok
      ListTile(leading: Icon(_imlec == 'ok' ? Icons.navigation : Icons.directions_car, color: kVurgu), title: Text(s['har_imlec']!), subtitle: Text(s['imlec_$_imlec'] ?? s['imlec_arac']!),
          trailing: Icon(Icons.chevron_right, color: kGriYazi), onTap: () { Navigator.pop(c); _imlecListesi(c); }),
    ])))));
  }

  // ignore: unused_element
  Widget _bosPanel(BuildContext c) {
    final s = m(c);
    final a = _arac;
    if (a == null) return Card(child: Padding(padding: const EdgeInsets.all(14), child: Text(s['har_arac_yok']!, style: TextStyle(color: c.yazi))));
    final menzil = TuketimModeli.menzilKm(a, a.tuketimEtkin);
    return Card(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), child: Row(children: [
      Icon(a.yakit == YakitTuru.elektrik ? Icons.ev_station : Icons.local_gas_station, color: menzil < 50 ? kKirmizi : kYesil),
      const SizedBox(width: 10),
      Expanded(child: Text('${a.ad} · ${a.kalanEnerjiBirim.toStringAsFixed(0)} ${a.yakit.birim} · ${s['har_menzil']} ${menzil.round()} km', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: c.yazi))),
      Text(s['har_uzun_bas']!, style: TextStyle(color: kGriYazi, fontSize: 11)),
    ])));
  }

  // ── rota paneli ─────────────────────────────────────────────────────────────

  Widget _rotaPaneli(BuildContext c) {
    final s = m(c);
    final r = _rota;
    final t = _tahmin;
    final a = _arac;
    final uyarilar = HavaServisi.instance.uyarilar(_hava);
    return Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Icon(Icons.location_on, color: kKirmizi),
        const SizedBox(width: 6),
        Expanded(child: Text(_hedefAd, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: c.yazi))),
        IconButton(icon: const Icon(Icons.close), onPressed: _hedefKapat, visualDensity: VisualDensity.compact),
      ]),
      if (_hesaplaniyor) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: LinearProgressIndicator()),
      if (_hata != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_hata!, style: TextStyle(color: kKirmizi, fontWeight: FontWeight.w600))),
      if (r != null) _aracSecici(c),
      if (r != null) _kayitTercihi(c),
      if (r != null) ...[
        if (_rotalar.length > 1) SizedBox(height: 36, child: ListView(scrollDirection: Axis.horizontal, children: [
          for (var i = 0; i < _rotalar.length; i++) Padding(padding: const EdgeInsets.only(right: 6), child: ChoiceChip(
            label: Text('${_rotalar[i].ozetAd ?? '${s['har_rota']} ${i + 1}'} · ${_sure(_rotalar[i].sureSn)} · ${_rotalar[i].mesafeKm.toStringAsFixed(0)} km'),
            selected: i == _secili, onSelected: (_) => _alternatifSec(i), showCheckmark: false, selectedColor: kLacivert, labelStyle: TextStyle(color: i == _secili ? Colors.white : c.yazi, fontSize: 12),
          )),
        ])),
        const SizedBox(height: 8),
        Row(children: [
          _buyuk(c, _sure(r.sureSn), s['har_sure']!),
          _buyuk(c, '${r.mesafeKm.toStringAsFixed(r.mesafeKm < 10 ? 1 : 0)} km', s['har_mesafe']!),
          _buyuk(c, DateFormat.Hm(_dil).format(r.varis(_kalkis)), s['har_varis']!),
        ]),
        const SizedBox(height: 8),
        if (t != null && a != null) Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: _yakitZemin(t.durum), borderRadius: BorderRadius.circular(10)),
          child: Row(children: [
            Icon(a.yakit == YakitTuru.elektrik ? Icons.bolt : Icons.local_gas_station, color: _yakitYazi(t.durum, c)),
            const SizedBox(width: 8),
            Expanded(child: Text('${t.toplamBirim.toStringAsFixed(1)} ${a.yakit.birim} · ${t.birim100.toStringAsFixed(1)}/100 · ${t.maliyet.toStringAsFixed(0)} ₺ · ${s['har_varista_kalan']} ${t.hedefteKalanYuzde.round()} %',
                style: TextStyle(fontWeight: FontWeight.w700, color: _yakitYazi(t.durum, c)))),
            Text(s['har_yakit_${t.durum}']!, style: TextStyle(fontWeight: FontWeight.w700, color: _yakitYazi(t.durum, c))),
          ]),
        ),
        if (_hedefHava != null || uyarilar.isNotEmpty || (_egim?.dikler.isNotEmpty ?? false)) Padding(padding: const EdgeInsets.only(top: 8), child: Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (_hedefHava != null && _hava.length < 2) Text('${s['hava_hedefte']}: ${HavaServisi.instance.ozet(_hedefHava!, _dil)}', style: TextStyle(color: c.yazi)),
          for (final d in (_egim?.dikler ?? const <EgimBolumu>[]).take(_hava.length >= 2 ? 2 : 4)) Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), decoration: BoxDecoration(color: kSari, borderRadius: BorderRadius.circular(8)),
              child: Text('${_mesafe(d.basM)}: ${d.egim > 0 ? '↗' : '↘'} %${d.egim.abs().round()} · ${_mesafe(d.uzunlukM)}', style: TextStyle(color: kLacivert, fontWeight: FontWeight.w700, fontSize: 12))),
          for (final u in uyarilar) Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), decoration: BoxDecoration(color: u.contains('buzlanma') || u.contains('kar') ? kKirmizi : kSari, borderRadius: BorderRadius.circular(8)),
              child: Text(s[u]!, style: TextStyle(color: u.contains('buzlanma') || u.contains('kar') ? Colors.white : kLacivert, fontWeight: FontWeight.w700, fontSize: 12))),
        ])),
        if (_hava.length >= 2) Padding(padding: const EdgeInsets.only(top: 8), child: HavaCizelgesi(noktalar: _hava, dil: _dil, varis: r.varis(_kalkis), onGit: _olayaGit,
            baslikEk: InkWell(onTap: _kalkisSec, borderRadius: BorderRadius.circular(8), child: Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), decoration: BoxDecoration(border: Border.all(color: kVurgu), borderRadius: BorderRadius.circular(8)),
                child: Text('${s['hava_cl_kalkis']}: ${_kalkis == null ? s['hava_cl_simdi'] : DateFormat('EEE HH:mm', _dil).format(_kalkis!)} ▾', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: kVurgu)))))),
        const SizedBox(height: 8),
        Row(children: [
          Text(s['har_kisi']!, style: TextStyle(color: kGriYazi)),
          IconButton(icon: const Icon(Icons.remove_circle_outline), visualDensity: VisualDensity.compact, onPressed: _kisi > 1 ? () { setState(() => _kisi--); _tahminYenile(); } : null),
          Text('$_kisi', style: TextStyle(fontWeight: FontWeight.w700, color: c.yazi)),
          IconButton(icon: const Icon(Icons.add_circle_outline), visualDensity: VisualDensity.compact, onPressed: _kisi < 8 ? () { setState(() => _kisi++); _tahminYenile(); } : null),
          const Spacer(),
          FilterChip(label: Text(s['har_otoyol_yok']!, style: const TextStyle(fontSize: 11)), selected: _secenekler.otoyolKacin, showCheckmark: false, selectedColor: kLacivert, labelStyle: TextStyle(color: _secenekler.otoyolKacin ? Colors.white : c.yazi),
              onSelected: (v) { _secenekler = _secenekler.copyWith(otoyolKacin: v); _secenekDegisti(); }),
          const SizedBox(width: 6),
          FilterChip(label: Text(s['har_ucretli_yok']!, style: const TextStyle(fontSize: 11)), selected: _secenekler.ucretliKacin, showCheckmark: false, selectedColor: kLacivert, labelStyle: TextStyle(color: _secenekler.ucretliKacin ? Colors.white : c.yazi),
              onSelected: (v) { _secenekler = _secenekler.copyWith(ucretliKacin: v); _secenekDegisti(); }),
        ]),
        const SizedBox(height: 6),
        Row(children: [
          Expanded(child: FilledButton.icon(onPressed: _hesaplaniyor ? null : _navBasla, icon: const Icon(Icons.navigation), label: Text(s['har_basla']!))),
          const SizedBox(width: 8),
          // Rota önizleme: 3D simülatörde sanal sürüş (GPS yerine rota boyunca sentetik konum)
          Tooltip(message: s['har_onizle']!, child: OutlinedButton(onPressed: _hesaplaniyor ? null : () async { await _navBasla(); _nav.simulasyonBaslat(); }, style: OutlinedButton.styleFrom(minimumSize: const Size(54, 50), padding: EdgeInsets.zero), child: const Icon(Icons.play_circle_outline))),
        ]),
      ],
    ])));
  }

  /// Navigasyonda kullanılacak araç: yakıt/şarj tahmini, menzil ve yolculuk kaydı bu araca göre (Serkan 30 Kas: "araç seçme").
  Widget _aracSecici(BuildContext c) {
    final s = m(c);
    final a = _arac;
    return FutureBuilder<List<Arac>>(
      future: AracDeposu.instance.hepsi(),
      builder: (_, snap) {
        final liste = snap.data ?? const <Arac>[];
        final metin = a == null ? s['har_arac_yok']! : '${a.ad} · ${a.kalanEnerjiBirim.toStringAsFixed(a.yakit == YakitTuru.elektrik ? 0 : 1)} ${a.yakit.birim} (%${(a.doluluk * 100).round()})';
        return Padding(padding: const EdgeInsets.only(top: 2, bottom: 6), child: PopupMenuButton<int>(
          enabled: liste.length > 1,
          tooltip: s['har_arac_sec'],
          onSelected: (id) async { await AracDeposu.instance.aktifYap(id); },
          itemBuilder: (_) => [for (final x in liste) PopupMenuItem<int>(value: x.id, child: Text('${x.ad}${x.plaka == null ? '' : ' · ${x.plaka}'}', style: TextStyle(fontWeight: x.id == a?.id ? FontWeight.w800 : FontWeight.w500)))],
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(border: Border.all(color: c.yazi.withValues(alpha: .18)), borderRadius: BorderRadius.circular(10)),
            child: Row(children: [
              Icon(a?.yakit == YakitTuru.elektrik ? Icons.ev_station : Icons.directions_car, size: 18, color: c.yazi),
              const SizedBox(width: 8),
              Expanded(child: Text(metin, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: c.yazi))),
              if (liste.length > 1) Icon(Icons.expand_more, size: 20, color: c.yazi),
            ]),
          ),
        ));
      },
    );
  }

  Widget _buyuk(BuildContext c, String deger, String etiket) => Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(deger, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: c.yazi)), Text(etiket, style: TextStyle(color: kGriYazi, fontSize: 12)),
      ]));

  Color _yakitZemin(String d) => switch (d) { 'yetmez' => kKirmizi, 'sinirda' => kSari, _ => kYesil.withValues(alpha: .18) };
  Color _yakitYazi(String d, BuildContext c) => switch (d) { 'yetmez' => Colors.white, 'sinirda' => kLacivert, _ => c.gece ? Colors.white : kYesil };

  // ── navigasyon HUD ──────────────────────────────────────────────────────────

  // ignore: unused_element
  Widget _manevraKarti(BuildContext c) {
    final d = _nav.durum.value;
    final s = m(c);
    final mnv = d.sonraki;
    if (mnv == null) return const SizedBox();
    final ikinci = d.ikinci;
    return Column(children: [
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: d.rotaDisi ? kKirmizi : kLacivert, borderRadius: BorderRadius.circular(16)),
        child: Row(children: [
          Icon(_manevraSimgesi(mnv.turAdi), color: Colors.white, size: 64),
          const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d.rotaDisi ? s['ses_rotaya_don']! : _mesafe(d.sonrakiKalanM), style: const TextStyle(color: Colors.white, fontSize: 34, fontWeight: FontWeight.w800, height: 1)),
            const SizedBox(height: 4),
            Text(mnv.sokak.isNotEmpty ? mnv.sokak : mnv.metin, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w600)),
            if (mnv.seritSayisi > 1 && !mnv.varis) Padding(padding: const EdgeInsets.only(top: 6), child: _SeritSemasi(sayi: mnv.seritSayisi, gidilecek: mnv.gidilecekSerit)),
          ])),
        ]),
      ),
      if (ikinci != null || d.kivrim != null) Padding(padding: const EdgeInsets.only(top: 6), child: Row(children: [
        if (ikinci != null) Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(color: c.kart, borderRadius: BorderRadius.circular(10)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [Text(s['har_sonra']!, style: TextStyle(color: kGriYazi)), const SizedBox(width: 6), Icon(_manevraSimgesi(ikinci.turAdi), color: c.yazi, size: 22), const SizedBox(width: 6), Text(_mesafe(mnv.uzunlukKm * 1000), style: TextStyle(color: c.yazi, fontWeight: FontWeight.w700))]),
        ),
        const Spacer(),
        if (d.kivrim != null) Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(color: kSari, borderRadius: BorderRadius.circular(10)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(d.kivrim!.aciDeg < 0 ? Icons.turn_slight_left : Icons.turn_slight_right, color: kLacivert, size: 22), const SizedBox(width: 4), Text(_mesafe(d.kivrimKalanM), style: const TextStyle(color: kLacivert, fontWeight: FontWeight.w700))]),
        ),
      ])),
    ]);
  }

  IconData _manevraSimgesi(String t) => switch (t) {
        'sol' => Icons.turn_left, 'sag' => Icons.turn_right, 'hafif_sol' => Icons.turn_slight_left, 'hafif_sag' => Icons.turn_slight_right,
        'keskin_sol' => Icons.turn_sharp_left, 'keskin_sag' => Icons.turn_sharp_right, 'u_donus_sol' => Icons.u_turn_left, 'u_donus_sag' => Icons.u_turn_right,
        'rampa_sol' => Icons.ramp_left, 'rampa_sag' => Icons.ramp_right, 'birles' => Icons.merge, 'donel_giris' || 'donel_cikis' => Icons.roundabout_right,
        'feribot' => Icons.directions_boat, 'varis' => Icons.flag, 'baslangic' => Icons.trip_origin, _ => Icons.straight,
      };

  // ignore: unused_element
  Widget _navBilgiSatiri(BuildContext c) {
    final d = _nav.durum.value;
    final s = m(c);
    final a = _arac;
    final yd = d.yakitDurumu;
    final birim = a?.yakit.birim ?? '';
    return Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
        // hız + sınır
        Column(children: [
          Text('${d.hizKmh.round()}', style: TextStyle(fontSize: 68, fontWeight: FontWeight.w900, height: 1, color: d.hizAsimi ? kKirmizi : c.yazi)),
          Text('km/h', style: TextStyle(color: kGriYazi, fontSize: 14)),
        ]),
        if (d.hizSiniri != null) Padding(padding: const EdgeInsets.only(left: 8), child: Container(
          width: 40, height: 40, alignment: Alignment.center,
          decoration: BoxDecoration(shape: BoxShape.circle, color: d.hizAsimi ? kKirmizi : Colors.white, border: Border.all(color: kKirmizi, width: 4)),
          child: Text('${d.hizSiniri}', style: TextStyle(fontWeight: FontWeight.w800, color: d.hizAsimi ? Colors.white : kLacivert, fontSize: 14)),
        )),
        // anlık eğim: ↗ %7 / ↘ %4 (|eğim| ≥ 1); dik bölüm yaklaşıyorsa (≤ 1500 m) kırmızı alt satır
        if (d.egimYuzde.abs() >= 1 || d.dik != null) Padding(padding: const EdgeInsets.only(left: 8), child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('${d.egimYuzde >= 0 ? '↗' : '↘'} %${d.egimYuzde.abs().round()}', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: d.egimYuzde.abs() >= 8 ? kKirmizi : c.yazi)),
          if (d.dik != null && d.dikKalanM > 0 && d.dikKalanM <= 1500) Text('${_mesafe(d.dikKalanM)} → ${d.dik!.egim > 0 ? '↗' : '↘'} %${d.dik!.egim.abs().round()}', style: TextStyle(fontSize: 11, color: kKirmizi, fontWeight: FontWeight.w700)),
        ])),
        const SizedBox(width: 12),
        // kalan
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${_sure(d.kalanSn)} · ${_mesafe(d.kalanM)}', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: c.yazi)),
          Text('${s['har_varis']} ${d.varis == null ? '' : DateFormat.Hm(_dil).format(d.varis!)}', style: TextStyle(color: kGriYazi, fontSize: 12)),
          Text('${s['har_anlik']} ${d.anlikBirim100 > 0 ? d.anlikBirim100.toStringAsFixed(1) : d.anlikBirimSaat.toStringAsFixed(1)} ${d.anlikBirim100 > 0 ? '$birim/100' : '$birim/h'}', style: TextStyle(color: kGriYazi, fontSize: 12)),
        ])),
        // yakıt / menzil göstergesi
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(color: _yakitZemin(yd), borderRadius: BorderRadius.circular(10)),
          child: Column(children: [
            Icon(a?.yakit == YakitTuru.elektrik ? Icons.bolt : Icons.local_gas_station, color: _yakitYazi(yd, c), size: 20),
            Text('${d.menzilKm.round()} km', style: TextStyle(fontWeight: FontWeight.w800, color: _yakitYazi(yd, c))),
            Text('${d.yakitKalan.toStringAsFixed(d.yakitKalan < 10 ? 1 : 0)} $birim', style: TextStyle(color: _yakitYazi(yd, c), fontSize: 11)),
          ]),
        ),
      ]);
  }

  /// Navigasyon alt kontrol satırı: mikrofon · dash cam · ses · ⋯ (paylaş, önizlemeyi durdur, en yakın istasyon) · Durdur.
  Widget _navKontrol(BuildContext c) {
    final s = m(c);
    final yetmez = _nav.durum.value.yakitDurumu == 'yetmez';
    // 8 Ara (Serkan "alttaki mikrofon/kamera çubuğu çok yer kaplıyor, kompakt yap"): tam genişlik kart yok; solda küçük hap, sağda durdur
    Widget d(IconData i, String ipucu, VoidCallback f, {Color? renk}) => IconButton(tooltip: ipucu, onPressed: f, visualDensity: VisualDensity.compact, padding: EdgeInsets.zero, constraints: const BoxConstraints(minWidth: 34, minHeight: 32), icon: Icon(i, size: 18, color: renk ?? c.yazi));
    return Row(children: [
      Card(margin: EdgeInsets.zero, shape: const StadiumBorder(), child: Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Row(mainAxisSize: MainAxisSize.min, children: [
      d(Icons.mic, s['har_sesli_komut']!, _mikrofon, renk: SesliKomut.instance.dinliyor.value ? kKirmizi : null),
      d(Icons.videocam, s['har_dashcam']!, () => Navigator.of(c).push(MaterialPageRoute(builder: (_) => const DashcamEkrani()))),
      ValueListenableBuilder<bool>(valueListenable: SesliYonlendirme.instance.acik, builder: (_, acik, _) => d(acik ? Icons.volume_up : Icons.volume_off, s['har_ses']!, () => SesliYonlendirme.instance.ac(!acik))),
      if (yetmez) d(Icons.local_gas_station, s['har_en_yakin_istasyon']!, _enYakinIstasyonaGit, renk: kKirmizi),
      ]))),
      const Spacer(),
      // 7 Ara (Serkan: "kayıt durdur kısmı daha minimalist"): yazılı kırmızı düğme yerine küçük yuvarlak durdur
      IconButton.filled(tooltip: s['har_durdur'], onPressed: _navBitir, style: IconButton.styleFrom(backgroundColor: kKirmizi, minimumSize: const Size(36, 36)), icon: const Icon(Icons.stop_rounded, size: 20, color: Colors.white)),
    ]);
  }

  String _mesafe(double mt) {
    if (mt >= 10000) return '${(mt / 1000).round()} km';
    if (mt >= 1000) return '${(mt / 1000).toStringAsFixed(1)} km';
    return '${((mt / 10).round() * 10).clamp(0, 990)} m';
  }

  String _sure(int sn) {
    final s = m(context);
    final h = sn ~/ 3600, dk = (sn % 3600) ~/ 60;
    if (h > 0) return '$h ${s['har_saat']} $dk ${s['har_dakika']}';
    return '${dk < 1 ? 1 : dk} ${s['har_dakika']}';
  }
}

/// Şerit şeması: küçük kutular, gidilecek şerit dolu mavi.
class _SeritSemasi extends StatelessWidget {
  final int sayi;
  final List<int> gidilecek;
  const _SeritSemasi({required this.sayi, required this.gidilecek});
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        for (var i = 0; i < sayi; i++) Container(
          width: 16, height: 24, margin: const EdgeInsets.only(right: 4),
          decoration: BoxDecoration(color: gidilecek.contains(i) ? kVurgu : Colors.transparent, border: Border.all(color: Colors.white, width: 1.5), borderRadius: BorderRadius.circular(3)),
          child: gidilecek.contains(i) ? const Icon(Icons.arrow_upward, size: 12, color: Colors.white) : null,
        ),
      ]);
}

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'har_bina_ayar': 'Bina ve gökyüzü', 'bina_yukseklik': 'Bina yüksekliği', 'bina_kose': 'Köşe yuvarlama', 'bina_opak': 'Saydamlık', 'bina_renk': 'Bina rengi', 'bina_renk_oto': 'Görünüme göre', 'bina_renk_mavi': 'Mavi', 'bina_renk_turkuaz': 'Turkuaz', 'bina_renk_mor': 'Mor', 'bina_renk_yesil': 'Yeşil', 'bina_renk_gul': 'Gül', 'bulut_3d': '3D bulut, yağış perdesi, şimşek', 'ao_baslik': 'Hangi araçla gidiyorsun?', 'ao_aciklama': 'Yakıt tahmini, menzil ve yolculuk kaydı seçtiğin araca göre yapılır.', 'ao_elektrikli': 'elektrikli', 'ao_eksik': 'Eksik bilgi', 'ao_tamamla': 'Eksik bilgileri tamamla', 'ao_basla': 'Bu araçla başla', 'kay_acik': 'Kayıt: açık', 'kay_kapali': 'Kayıt: kapalı', 'kay_tekrar_sor': 'her seferinde sor', 'kay_soru': 'Bu navigasyon kaydedilsin mi?', 'kay_aciklama': 'Kaydedilirse GPS ve meteoroloji verileri istatistik ve geri oynatma için saklanır. Kaydedilmese de aracın yakıt seviyesi güncellenir.', 'kay_hatirla': 'Bir daha sorma, seçimimi hatırla', 'kay_evet': 'Kaydet', 'kay_hayir': 'Kaydetme', 'har_arac_sec': 'Araç seç', 'har_konum_bekleniyor': 'Konumun alınıyor… Harita bulunduğun yerde açılacak.', 'har_konum_kapali': 'Telefonda konum kapalı. Haritanın bulunduğun yerde açılması için konumu aç.', 'har_ayarlar': 'Ayarları aç', 'har_tekrar': 'Tekrar dene', 'kam_yakin': 'Yakın takip', 'kam_uzak': 'Uzak takip', 'kam_omuz': 'Omuz üstü', 'kam_genis': 'Geniş açı', 'kam_tepe': 'Tepeden', 'kam_sinematik': 'Sinematik', 'kam_surucu': 'Sürücü gözü', 'kam_teker': 'Tekerlek hizası', 'kam_yan': 'Yandan', 'har_onizle': 'Rota önizleme (sanal sürüş)', 'har_paylas': 'Varışımı paylaş', 'har_paylas_metin': 'Yoldayım: {hedef} · tahmini varış {saat} · kalan {kalan}\n{link}', 'har_en_yakin_istasyon': 'En yakın istasyon', 'har_istasyon_yok': 'Yakında istasyon bulunamadı.', 'har_yakinlastir': 'Yakınlaştır', 'har_uzaklastir': 'Uzaklaştır', 'har_imlec': 'Araç imleci', 'har_uydu': 'Uydu görüntüsü', 'har_hava_efekt': 'Hava efektleri (yağmur, kar, sis)', 'har_gorunum': 'Harita görünümü', 'har_gorunum_acik': 'Açık', 'har_gorunum_lacivert': 'Lacivert', 'har_gorunum_gercekci': 'Gerçekçi', 'har_gorunum_klasik': 'Klasik', 'har_gorunum_menekse': 'Menekşe', 'har_grafik': 'Grafik kalitesi', 'har_grafik_oto': 'Otomatik', 'har_grafik_dusuk': 'Düşük', 'har_grafik_orta': 'Orta', 'har_grafik_yuksek': 'Yüksek', 'imlec_arac': '3D araba', 'imlec_ok': 'Süzülen 3D üçgen', 'imlec_suv': 'SUV', 'imlec_hatchback': 'Hatchback', 'imlec_spor': 'Spor sedan', 'imlec_van': 'Minibüs', 'imlec_kamyonet': 'Kamyonet', 'imlec_sedan2': 'Klasik sedan', 'imlec_spor2': 'Spor coupe', 'imlec_suv2': 'Büyük SUV', 'imlec_taksi': 'Taksi', 'har_ara': 'Nereye?', 'har_basla': 'Başla', 'har_durdur': 'Durdur', 'har_varis': 'Varış', 'har_sure': 'Süre', 'har_mesafe': 'Mesafe', 'har_rota': 'Rota', 'har_kisi': 'Kişi', 'har_otoyol_yok': 'Otoyolsuz', 'har_ucretli_yok': 'Ücretsiz yol', 'har_varista_kalan': 'varışta', 'har_yakit_yeterli': 'Yeterli', 'har_yakit_sinirda': 'Sınırda', 'har_yakit_yetmez': 'Yetmez', 'har_menzil': 'menzil', 'har_anlik': 'Anlık', 'har_uzun_bas': 'Hedef için haritaya uzun bas', 'har_arac_yok': 'Önce Araçlar sekmesinden bir araç ekle.', 'har_konum_izni': 'Konum izni verilmedi; navigasyon için ayarlardan izin ver.', 'har_konum_yok': 'Konum alınamadı. Açık alanda birkaç saniye bekle ya da tekrar dene.', 'har_motor_hata': '3D motor hatası', 'har_sesli_komut': 'Sesli komut', 'har_dashcam': 'Dash cam', 'har_ses': 'Sesli yönlendirme', 'har_kuzey': 'Kuzey yukarı', 'har_konumum': 'Konumum', 'har_tema': 'Gece / gündüz', 'har_sonra': 'sonra', 'har_saat': 'sa', 'har_dakika': 'dk', 'har_litre': 'litre', 'har_ev': 'Ev', 'har_yolculuk_ozeti': 'Yolculuk kaydedildi: {km} km, {t} {b}',
      'kam_sinema_liste': 'Sinematik kameralar', 'kam_helikopter': 'Helikopter turu', 'kam_drone': 'Drone (yüksek takip)', 'kam_capraz': 'Arka çapraz', 'kam_alcak': 'Alçak takip', 'kam_on': 'Önden bakış', 'kam_arac': 'Araç takibi', 'kam_rota': 'Rota takibi', 'kam_kus': 'Kuş bakışı', 'kam_kuzey': 'Kuzey yukarı', 'kam_serbest': 'Serbest', 'kam_genel': 'Rota özeti', 'kam_2d': '2D'},
    'en': {'har_bina_ayar': 'Buildings and sky', 'bina_yukseklik': 'Building height', 'bina_kose': 'Corner rounding', 'bina_opak': 'Opacity', 'bina_renk': 'Building colour', 'bina_renk_oto': 'Follow map look', 'bina_renk_mavi': 'Blue', 'bina_renk_turkuaz': 'Teal', 'bina_renk_mor': 'Violet', 'bina_renk_yesil': 'Green', 'bina_renk_gul': 'Rose', 'bulut_3d': '3D clouds, rain shafts, lightning', 'ao_baslik': 'Which vehicle are you driving?', 'ao_aciklama': 'Fuel estimate, range and the trip record use the vehicle you choose.', 'ao_elektrikli': 'electric', 'ao_eksik': 'Missing', 'ao_tamamla': 'Complete missing details', 'ao_basla': 'Start with this vehicle', 'kay_acik': 'Recording: on', 'kay_kapali': 'Recording: off', 'kay_tekrar_sor': 'ask every time', 'kay_soru': 'Save this navigation?', 'kay_aciklama': 'If saved, GPS and weather data are kept for statistics and replay. The vehicle fuel level is updated either way.', 'kay_hatirla': 'Don\'t ask again, remember my choice', 'kay_evet': 'Save', 'kay_hayir': 'Don\'t save', 'har_arac_sec': 'Choose vehicle', 'har_konum_bekleniyor': 'Getting your location… The map will open where you are.', 'har_konum_kapali': 'Location is off on this phone. Turn it on so the map opens where you are.', 'har_ayarlar': 'Open settings', 'har_tekrar': 'Try again', 'kam_yakin': 'Close follow', 'kam_uzak': 'Far follow', 'kam_omuz': 'Over the shoulder', 'kam_genis': 'Wide angle', 'kam_tepe': 'Top down', 'kam_sinematik': 'Cinematic', 'kam_surucu': 'Driver view', 'kam_teker': 'Wheel view', 'kam_yan': 'Side view', 'har_onizle': 'Route preview (virtual drive)', 'har_paylas': 'Share my arrival', 'har_paylas_metin': 'On my way: {hedef} · ETA {saat} · {kalan} left\n{link}', 'har_en_yakin_istasyon': 'Nearest station', 'har_istasyon_yok': 'No station found nearby.', 'har_yakinlastir': 'Zoom in', 'har_uzaklastir': 'Zoom out', 'har_imlec': 'Vehicle marker', 'har_uydu': 'Satellite imagery', 'har_hava_efekt': 'Weather effects (rain, snow, fog)', 'har_gorunum': 'Map look', 'har_gorunum_acik': 'Light', 'har_gorunum_lacivert': 'Navy', 'har_gorunum_gercekci': 'Realistic', 'har_gorunum_klasik': 'Classic', 'har_gorunum_menekse': 'Violet', 'har_grafik': 'Graphics quality', 'har_grafik_oto': 'Auto', 'har_grafik_dusuk': 'Low', 'har_grafik_orta': 'Medium', 'har_grafik_yuksek': 'High', 'imlec_arac': '3D car', 'imlec_ok': 'Hovering 3D triangle', 'imlec_suv': 'SUV', 'imlec_hatchback': 'Hatchback', 'imlec_spor': 'Sports sedan', 'imlec_van': 'Van', 'imlec_kamyonet': 'Pickup', 'imlec_sedan2': 'Classic sedan', 'imlec_spor2': 'Sports coupé', 'imlec_suv2': 'Large SUV', 'imlec_taksi': 'Taxi', 'har_ara': 'Where to?', 'har_basla': 'Start', 'har_durdur': 'Stop', 'har_varis': 'Arrival', 'har_sure': 'Time', 'har_mesafe': 'Distance', 'har_rota': 'Route', 'har_kisi': 'People', 'har_otoyol_yok': 'No highways', 'har_ucretli_yok': 'No tolls', 'har_varista_kalan': 'at arrival', 'har_yakit_yeterli': 'Enough', 'har_yakit_sinirda': 'Tight', 'har_yakit_yetmez': 'Not enough', 'har_menzil': 'range', 'har_anlik': 'Now', 'har_uzun_bas': 'Long-press the map for a destination', 'har_arac_yok': 'Add a vehicle in the Vehicles tab first.', 'har_konum_izni': 'Location permission denied; allow it in settings for navigation.', 'har_konum_yok': 'Could not get your location. Wait a few seconds in the open or try again.', 'har_motor_hata': '3D engine error', 'har_sesli_komut': 'Voice command', 'har_dashcam': 'Dash cam', 'har_ses': 'Voice guidance', 'har_kuzey': 'North up', 'har_konumum': 'My location', 'har_tema': 'Night / day', 'har_sonra': 'then', 'har_saat': 'h', 'har_dakika': 'min', 'har_litre': 'liters', 'har_ev': 'Home', 'har_yolculuk_ozeti': 'Trip saved: {km} km, {t} {b}',
      'kam_sinema_liste': 'Cinematic cameras', 'kam_helikopter': 'Helicopter orbit', 'kam_drone': 'Drone (high follow)', 'kam_capraz': 'Rear quarter', 'kam_alcak': 'Low chase', 'kam_on': 'Front view', 'kam_arac': 'Follow car', 'kam_rota': 'Follow route', 'kam_kus': 'Bird\'s eye', 'kam_kuzey': 'North up', 'kam_serbest': 'Free', 'kam_genel': 'Route overview', 'kam_2d': '2D'},
    'de': {'har_bina_ayar': 'Gebäude und Himmel', 'bina_yukseklik': 'Gebäudehöhe', 'bina_kose': 'Eckenrundung', 'bina_opak': 'Deckkraft', 'bina_renk': 'Gebäudefarbe', 'bina_renk_oto': 'Wie Kartenstil', 'bina_renk_mavi': 'Blau', 'bina_renk_turkuaz': 'Türkis', 'bina_renk_mor': 'Violett', 'bina_renk_yesil': 'Grün', 'bina_renk_gul': 'Rosé', 'bulut_3d': '3D-Wolken, Regenschleier, Blitze', 'ao_baslik': 'Mit welchem Fahrzeug fährst du?', 'ao_aciklama': 'Verbrauchsschätzung, Reichweite und Fahrtaufzeichnung richten sich nach dem gewählten Fahrzeug.', 'ao_elektrikli': 'elektrisch', 'ao_eksik': 'Fehlt', 'ao_tamamla': 'Fehlende Angaben ergänzen', 'ao_basla': 'Mit diesem Fahrzeug starten', 'kay_acik': 'Aufzeichnung: an', 'kay_kapali': 'Aufzeichnung: aus', 'kay_tekrar_sor': 'jedes Mal fragen', 'kay_soru': 'Diese Navigation speichern?', 'kay_aciklama': 'Beim Speichern werden GPS- und Wetterdaten für Statistik und Wiedergabe aufbewahrt. Der Tankstand wird in jedem Fall aktualisiert.', 'kay_hatirla': 'Nicht mehr fragen, Auswahl merken', 'kay_evet': 'Speichern', 'kay_hayir': 'Nicht speichern', 'har_arac_sec': 'Fahrzeug wählen', 'har_konum_bekleniyor': 'Standort wird ermittelt… Die Karte öffnet sich an deinem Standort.', 'har_konum_kapali': 'Standort ist auf dem Telefon aus. Schalte ihn ein, damit die Karte an deinem Standort öffnet.', 'har_ayarlar': 'Einstellungen öffnen', 'har_tekrar': 'Erneut versuchen', 'kam_yakin': 'Nahe Verfolgung', 'kam_uzak': 'Weite Verfolgung', 'kam_omuz': 'Über die Schulter', 'kam_genis': 'Weitwinkel', 'kam_tepe': 'Von oben', 'kam_sinematik': 'Kinomodus', 'kam_surucu': 'Fahrersicht', 'kam_teker': 'Radansicht', 'kam_yan': 'Seitenansicht', 'har_onizle': 'Routenvorschau (virtuelle Fahrt)', 'har_paylas': 'Ankunft teilen', 'har_paylas_metin': 'Unterwegs: {hedef} · Ankunft {saat} · noch {kalan}\n{link}', 'har_en_yakin_istasyon': 'Nächste Tankstelle', 'har_istasyon_yok': 'Keine Station in der Nähe.', 'har_yakinlastir': 'Vergrößern', 'har_uzaklastir': 'Verkleinern', 'har_imlec': 'Fahrzeugsymbol', 'har_uydu': 'Satellitenbild', 'har_hava_efekt': 'Wettereffekte (Regen, Schnee, Nebel)', 'har_gorunum': 'Kartenstil', 'har_gorunum_acik': 'Hell', 'har_gorunum_lacivert': 'Marineblau', 'har_gorunum_gercekci': 'Realistisch', 'har_gorunum_klasik': 'Klassisch', 'har_gorunum_menekse': 'Violett', 'har_grafik': 'Grafikqualität', 'har_grafik_oto': 'Auto', 'har_grafik_dusuk': 'Niedrig', 'har_grafik_orta': 'Mittel', 'har_grafik_yuksek': 'Hoch', 'imlec_arac': '3D-Auto', 'imlec_ok': 'Schwebendes 3D-Dreieck', 'imlec_suv': 'SUV', 'imlec_hatchback': 'Schrägheck', 'imlec_spor': 'Sportlimousine', 'imlec_van': 'Transporter', 'imlec_kamyonet': 'Pick-up', 'imlec_sedan2': 'Klassische Limousine', 'imlec_spor2': 'Sportcoupé', 'imlec_suv2': 'Großer SUV', 'imlec_taksi': 'Taxi', 'har_ara': 'Wohin?', 'har_basla': 'Start', 'har_durdur': 'Beenden', 'har_varis': 'Ankunft', 'har_sure': 'Dauer', 'har_mesafe': 'Strecke', 'har_rota': 'Route', 'har_kisi': 'Personen', 'har_otoyol_yok': 'Ohne Autobahn', 'har_ucretli_yok': 'Ohne Maut', 'har_varista_kalan': 'bei Ankunft', 'har_yakit_yeterli': 'Reicht', 'har_yakit_sinirda': 'Knapp', 'har_yakit_yetmez': 'Reicht nicht', 'har_menzil': 'Reichweite', 'har_anlik': 'Aktuell', 'har_uzun_bas': 'Für ein Ziel lange auf die Karte tippen', 'har_arac_yok': 'Zuerst im Tab Fahrzeuge ein Fahrzeug hinzufügen.', 'har_konum_izni': 'Standortberechtigung verweigert; für Navigation in den Einstellungen erlauben.', 'har_konum_yok': 'Standort nicht verfügbar. Warte kurz im Freien oder versuche es erneut.', 'har_motor_hata': '3D-Engine-Fehler', 'har_sesli_komut': 'Sprachbefehl', 'har_dashcam': 'Dashcam', 'har_ses': 'Sprachführung', 'har_kuzey': 'Norden oben', 'har_konumum': 'Mein Standort', 'har_tema': 'Nacht / Tag', 'har_sonra': 'dann', 'har_saat': 'Std', 'har_dakika': 'Min', 'har_litre': 'Liter', 'har_ev': 'Zuhause', 'har_yolculuk_ozeti': 'Fahrt gespeichert: {km} km, {t} {b}',
      'kam_sinema_liste': 'Kino-Kameras', 'kam_helikopter': 'Hubschrauberrunde', 'kam_drone': 'Drohne (hohe Verfolgung)', 'kam_capraz': 'Schräg von hinten', 'kam_alcak': 'Tiefe Verfolgung', 'kam_on': 'Frontansicht', 'kam_arac': 'Fahrzeug folgen', 'kam_rota': 'Route folgen', 'kam_kus': 'Vogelperspektive', 'kam_kuzey': 'Norden oben', 'kam_serbest': 'Frei', 'kam_genel': 'Routenübersicht', 'kam_2d': '2D'},
    'ru': {'har_bina_ayar': 'Здания и небо', 'bina_yukseklik': 'Высота зданий', 'bina_kose': 'Скругление углов', 'bina_opak': 'Непрозрачность', 'bina_renk': 'Цвет зданий', 'bina_renk_oto': 'По виду карты', 'bina_renk_mavi': 'Синий', 'bina_renk_turkuaz': 'Бирюзовый', 'bina_renk_mor': 'Фиолетовый', 'bina_renk_yesil': 'Зелёный', 'bina_renk_gul': 'Розовый', 'bulut_3d': '3D-облака, завеса дождя, молнии', 'ao_baslik': 'На каком автомобиле едете?', 'ao_aciklama': 'Прогноз расхода, запас хода и запись поездки зависят от выбранного автомобиля.', 'ao_elektrikli': 'электро', 'ao_eksik': 'Не заполнено', 'ao_tamamla': 'Заполнить недостающее', 'ao_basla': 'Начать на этом автомобиле', 'kay_acik': 'Запись: вкл.', 'kay_kapali': 'Запись: выкл.', 'kay_tekrar_sor': 'спрашивать каждый раз', 'kay_soru': 'Сохранить эту навигацию?', 'kay_aciklama': 'При сохранении данные GPS и погоды сохраняются для статистики и воспроизведения. Уровень топлива обновляется в любом случае.', 'kay_hatirla': 'Больше не спрашивать, запомнить выбор', 'kay_evet': 'Сохранить', 'kay_hayir': 'Не сохранять', 'har_arac_sec': 'Выбрать автомобиль', 'har_konum_bekleniyor': 'Определяем местоположение… Карта откроется там, где вы находитесь.', 'har_konum_kapali': 'Геолокация на телефоне выключена. Включите её, чтобы карта открылась на вашем месте.', 'har_ayarlar': 'Открыть настройки', 'har_tekrar': 'Повторить', 'kam_yakin': 'Близкое слежение', 'kam_uzak': 'Дальнее слежение', 'kam_omuz': 'Из-за плеча', 'kam_genis': 'Широкий угол', 'kam_tepe': 'Сверху', 'kam_sinematik': 'Кинорежим', 'kam_surucu': 'Вид водителя', 'kam_teker': 'Вид от колеса', 'kam_yan': 'Вид сбоку', 'har_onizle': 'Предпросмотр маршрута', 'har_paylas': 'Поделиться прибытием', 'har_paylas_metin': 'В пути: {hedef} · прибытие {saat} · осталось {kalan}\n{link}', 'har_en_yakin_istasyon': 'Ближайшая заправка', 'har_istasyon_yok': 'Заправка поблизости не найдена.', 'har_yakinlastir': 'Приблизить', 'har_uzaklastir': 'Отдалить', 'har_imlec': 'Маркер автомобиля', 'har_uydu': 'Спутниковый снимок', 'har_hava_efekt': 'Погодные эффекты (дождь, снег, туман)', 'har_gorunum': 'Вид карты', 'har_gorunum_acik': 'Светлый', 'har_gorunum_lacivert': 'Тёмно-синий', 'har_gorunum_gercekci': 'Реалистичный', 'har_gorunum_klasik': 'Классика', 'har_gorunum_menekse': 'Фиалка', 'har_grafik': 'Качество графики', 'har_grafik_oto': 'Авто', 'har_grafik_dusuk': 'Низкое', 'har_grafik_orta': 'Среднее', 'har_grafik_yuksek': 'Высокое', 'imlec_arac': '3D-автомобиль', 'imlec_ok': 'Парящий 3D-треугольник', 'imlec_suv': 'Внедорожник', 'imlec_hatchback': 'Хэтчбек', 'imlec_spor': 'Спортивный седан', 'imlec_van': 'Фургон', 'imlec_kamyonet': 'Пикап', 'imlec_sedan2': 'Классический седан', 'imlec_spor2': 'Спортивное купе', 'imlec_suv2': 'Большой внедорожник', 'imlec_taksi': 'Такси', 'har_ara': 'Куда?', 'har_basla': 'Старт', 'har_durdur': 'Стоп', 'har_varis': 'Прибытие', 'har_sure': 'Время', 'har_mesafe': 'Расстояние', 'har_rota': 'Маршрут', 'har_kisi': 'Человек', 'har_otoyol_yok': 'Без автомагистралей', 'har_ucretli_yok': 'Без платных', 'har_varista_kalan': 'по прибытии', 'har_yakit_yeterli': 'Хватит', 'har_yakit_sinirda': 'На грани', 'har_yakit_yetmez': 'Не хватит', 'har_menzil': 'запас хода', 'har_anlik': 'Сейчас', 'har_uzun_bas': 'Долгое нажатие на карту — цель', 'har_arac_yok': 'Сначала добавьте автомобиль во вкладке Автомобили.', 'har_konum_izni': 'Нет разрешения на геолокацию; включите в настройках.', 'har_konum_yok': 'Не удалось определить местоположение. Подождите на открытом месте или повторите.', 'har_motor_hata': 'Ошибка 3D-движка', 'har_sesli_komut': 'Голосовая команда', 'har_dashcam': 'Видеорегистратор', 'har_ses': 'Голосовые подсказки', 'har_kuzey': 'Север вверху', 'har_konumum': 'Моё местоположение', 'har_tema': 'Ночь / день', 'har_sonra': 'затем', 'har_saat': 'ч', 'har_dakika': 'мин', 'har_litre': 'литров', 'har_ev': 'Дом', 'har_yolculuk_ozeti': 'Поездка сохранена: {km} км, {t} {b}',
      'kam_sinema_liste': 'Кинокамеры', 'kam_helikopter': 'Облёт на вертолёте', 'kam_drone': 'Дрон (высокое слежение)', 'kam_capraz': 'Сзади сбоку', 'kam_alcak': 'Низкое слежение', 'kam_on': 'Вид спереди', 'kam_arac': 'Следовать за авто', 'kam_rota': 'Следовать по маршруту', 'kam_kus': 'Вид сверху', 'kam_kuzey': 'Север вверху', 'kam_serbest': 'Свободно', 'kam_genel': 'Обзор маршрута', 'kam_2d': '2D'},
    'nl': {'har_bina_ayar': 'Gebouwen en lucht', 'bina_yukseklik': 'Gebouwhoogte', 'bina_kose': 'Hoekafronding', 'bina_opak': 'Dekking', 'bina_renk': 'Gebouwkleur', 'bina_renk_oto': 'Volgt kaartstijl', 'bina_renk_mavi': 'Blauw', 'bina_renk_turkuaz': 'Turkoois', 'bina_renk_mor': 'Violet', 'bina_renk_yesil': 'Groen', 'bina_renk_gul': 'Roze', 'bulut_3d': '3D-wolken, regengordijn, bliksem', 'ao_baslik': 'Met welk voertuig rijd je?', 'ao_aciklama': 'Verbruiksschatting, bereik en ritregistratie gebruiken het gekozen voertuig.', 'ao_elektrikli': 'elektrisch', 'ao_eksik': 'Ontbreekt', 'ao_tamamla': 'Ontbrekende gegevens invullen', 'ao_basla': 'Start met dit voertuig', 'kay_acik': 'Opname: aan', 'kay_kapali': 'Opname: uit', 'kay_tekrar_sor': 'elke keer vragen', 'kay_soru': 'Deze navigatie opslaan?', 'kay_aciklama': 'Bij opslaan worden GPS- en weergegevens bewaard voor statistieken en afspelen. Het brandstofniveau wordt hoe dan ook bijgewerkt.', 'kay_hatirla': 'Niet meer vragen, keuze onthouden', 'kay_evet': 'Opslaan', 'kay_hayir': 'Niet opslaan', 'har_arac_sec': 'Voertuig kiezen', 'har_konum_bekleniyor': 'Locatie wordt bepaald… De kaart opent waar je bent.', 'har_konum_kapali': 'Locatie staat uit op deze telefoon. Zet hem aan zodat de kaart opent waar je bent.', 'har_ayarlar': 'Instellingen openen', 'har_tekrar': 'Opnieuw proberen', 'kam_yakin': 'Dichtbij volgen', 'kam_uzak': 'Ver volgen', 'kam_omuz': 'Over de schouder', 'kam_genis': 'Groothoek', 'kam_tepe': 'Van boven', 'kam_sinematik': 'Cinematisch', 'kam_surucu': 'Bestuurderszicht', 'kam_teker': 'Wielzicht', 'kam_yan': 'Zijaanzicht', 'har_onizle': 'Routevoorbeeld (virtuele rit)', 'har_paylas': 'Aankomst delen', 'har_paylas_metin': 'Onderweg: {hedef} · aankomst {saat} · nog {kalan}\n{link}', 'har_en_yakin_istasyon': 'Dichtstbijzijnde station', 'har_istasyon_yok': 'Geen station in de buurt.', 'har_yakinlastir': 'Inzoomen', 'har_uzaklastir': 'Uitzoomen', 'har_imlec': 'Voertuigmarkering', 'har_uydu': 'Satellietbeeld', 'har_hava_efekt': 'Weereffecten (regen, sneeuw, mist)', 'har_gorunum': 'Kaartstijl', 'har_gorunum_acik': 'Licht', 'har_gorunum_lacivert': 'Marineblauw', 'har_gorunum_gercekci': 'Realistisch', 'har_gorunum_klasik': 'Klassiek', 'har_gorunum_menekse': 'Violet', 'har_grafik': 'Grafische kwaliteit', 'har_grafik_oto': 'Auto', 'har_grafik_dusuk': 'Laag', 'har_grafik_orta': 'Gemiddeld', 'har_grafik_yuksek': 'Hoog', 'imlec_arac': '3D-auto', 'imlec_ok': 'Zwevende 3D-driehoek', 'imlec_suv': 'SUV', 'imlec_hatchback': 'Hatchback', 'imlec_spor': 'Sportsedan', 'imlec_van': 'Bestelbus', 'imlec_kamyonet': 'Pick-up', 'imlec_sedan2': 'Klassieke sedan', 'imlec_spor2': 'Sportcoupé', 'imlec_suv2': 'Grote SUV', 'imlec_taksi': 'Taxi', 'har_ara': 'Waarheen?', 'har_basla': 'Start', 'har_durdur': 'Stop', 'har_varis': 'Aankomst', 'har_sure': 'Tijd', 'har_mesafe': 'Afstand', 'har_rota': 'Route', 'har_kisi': 'Personen', 'har_otoyol_yok': 'Geen snelweg', 'har_ucretli_yok': 'Geen tol', 'har_varista_kalan': 'bij aankomst', 'har_yakit_yeterli': 'Genoeg', 'har_yakit_sinirda': 'Krap', 'har_yakit_yetmez': 'Niet genoeg', 'har_menzil': 'bereik', 'har_anlik': 'Nu', 'har_uzun_bas': 'Druk lang op de kaart voor een bestemming', 'har_arac_yok': 'Voeg eerst een voertuig toe in het tabblad Voertuigen.', 'har_konum_izni': 'Locatietoestemming geweigerd; sta het toe in de instellingen.', 'har_konum_yok': 'Locatie niet beschikbaar. Wacht even buiten of probeer opnieuw.', 'har_motor_hata': '3D-enginefout', 'har_sesli_komut': 'Spraakopdracht', 'har_dashcam': 'Dashcam', 'har_ses': 'Gesproken aanwijzingen', 'har_kuzey': 'Noorden boven', 'har_konumum': 'Mijn locatie', 'har_tema': 'Nacht / dag', 'har_sonra': 'daarna', 'har_saat': 'u', 'har_dakika': 'min', 'har_litre': 'liter', 'har_ev': 'Thuis', 'har_yolculuk_ozeti': 'Rit opgeslagen: {km} km, {t} {b}',
      'kam_sinema_liste': 'Filmische camera’s', 'kam_helikopter': 'Helikopterronde', 'kam_drone': 'Drone (hoog volgen)', 'kam_capraz': 'Schuin achter', 'kam_alcak': 'Laag volgen', 'kam_on': 'Vooraanzicht', 'kam_arac': 'Auto volgen', 'kam_rota': 'Route volgen', 'kam_kus': 'Vogelvlucht', 'kam_kuzey': 'Noorden boven', 'kam_serbest': 'Vrij', 'kam_genel': 'Routeoverzicht', 'kam_2d': '2D'},
  });
}

/// Harita atfı: lisans gereği (OSM ODbL) görünür kalır ama küçük "ⓘ" düğmesi; dokununca metin açılır, 4 sn sonra kapanır.
class _Atif extends StatefulWidget {
  final String metin;
  const _Atif({required this.metin});
  @override
  State<_Atif> createState() => _AtifState();
}

class _AtifState extends State<_Atif> {
  bool _acik = false;
  Timer? _t;
  @override
  void dispose() { _t?.cancel(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(left: 6, bottom: 4),
        child: GestureDetector(
          onTap: () { setState(() => _acik = !_acik); _t?.cancel(); if (_acik) _t = Timer(const Duration(seconds: 4), () { if (mounted) setState(() => _acik = false); }); },
          child: AnimatedContainer(duration: const Duration(milliseconds: 180),
            padding: EdgeInsets.symmetric(horizontal: _acik ? 8 : 4, vertical: 3),
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: .75), borderRadius: BorderRadius.circular(10)),
            child: _acik ? Text(widget.metin, style: const TextStyle(fontSize: 10, color: kLacivert)) : const Icon(Icons.info_outline, size: 14, color: kLacivert)),
        ),
      );
}
