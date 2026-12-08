import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../arac/arac_deposu.dart';
import '../hava/hava_servisi.dart';
import '../kayit/yolculuk_deposu.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../ses/sesli_yonlendirme.dart';
import '../tema/tema_servisi.dart';
import '../yakit/tuketim_modeli.dart';
import 'geo.dart';
import 'egim_servisi.dart';
import 'nokta_servisi.dart';
import '../ses/ses_uyarilari.dart';
import 'rota_servisi.dart';

/// Anlık navigasyon durumu (ekran ve köprü için).
class NavDurum {
  final LatLng? konum;
  final double hizKmh, yonDeg, dogrulukM, irtifaM;
  final Manevra? sonraki;          // ekrandaki büyük manevra kartı
  final Manevra? ikinci;           // "sonra ←" küçük kart
  final int sonrakiIdx;
  final double sonrakiKalanM;      // sonraki manevraya kalan
  final Kivrim? kivrim;            // yaklaşan kıvrım (küçük ok), 150 m içinde
  final double kivrimKalanM;
  final double kalanM;             // hedefe kalan
  final int kalanSn;
  final int? hizSiniri;
  final bool hizAsimi, rotaDisi;
  final double anlikBirim100, anlikBirimSaat, kullanilanBirim, yakitKalan, menzilKm;
  final double gidilenKm;
  final DateTime? varis;
  /// Anlık yol eğimi (%): + yokuş, − iniş; profil yoksa 0. [dik]: önümüzdeki dik bölüm, [dikKalanM] ona kalan.
  final double egimYuzde;
  final EgimBolumu? dik;
  final double dikKalanM;
  /// GPS kesik (tünel): konum ölü hesapla sürdürülüyor. [yaklasanNokta]: rota üzerindeki sıradaki uyarı noktası (kamera/okul/ışık…).
  final bool gpsKesik;
  final RotaNoktasi? yaklasanNokta;
  final double noktaKalanM;
  const NavDurum({this.konum, this.hizKmh = 0, this.yonDeg = 0, this.dogrulukM = 0, this.irtifaM = 0, this.sonraki, this.ikinci, this.sonrakiIdx = 0, this.sonrakiKalanM = 0,
      this.kivrim, this.kivrimKalanM = 0, this.kalanM = 0, this.kalanSn = 0, this.hizSiniri, this.hizAsimi = false, this.rotaDisi = false, this.anlikBirim100 = 0,
      this.anlikBirimSaat = 0, this.kullanilanBirim = 0, this.yakitKalan = 0, this.menzilKm = 0, this.gidilenKm = 0, this.varis, this.egimYuzde = 0, this.dik, this.dikKalanM = 0, this.gpsKesik = false, this.yaklasanNokta, this.noktaKalanM = 0});

  /// yeterli | sinirda | yetmez — menzil hedefe kalan mesafeyle karşılaştırılır.
  String get yakitDurumu { final k = kalanM / 1000; if (menzilKm < k) return 'yetmez'; if (menzilKm < k * 1.15 + 15) return 'sinirda'; return 'yeterli'; }

  /// KD.manevra yükü (KOPRU.md): {idx, kalanM, tur, aci, gidilecek_serit, serit_sayisi}
  Map<String, dynamic>? get kopruManevra => sonraki == null ? null : {
        'idx': sonraki!.basIdx, 'kalanM': sonrakiKalanM.round(), 'tur': sonraki!.turAdi, 'aci': sonraki!.aciDeg.round(),
        'gidilecek_serit': sonraki!.gidilecekSerit, 'serit_sayisi': sonraki!.seritSayisi,
        if (kivrim != null) 'kivrim': {'aci': kivrim!.aciDeg.round(), 'kalanM': kivrimKalanM.round()},
      };
}

/// Navigasyon olayları (ekranda bant / sesli).
class NavOlay {
  final String tur;   // yenidenRota | rotaHesaplandi | varis | hizAsimi | rotaDisi | uyari | bitti
  final String metin;
  const NavOlay(this.tur, this.metin);
}

/// GPS takibi + rota eşleme + manevra ilerlemesi + kademeli sesli yönlendirme + kıvrım uyarısı + iz kaydı + yolculuk kaydı.
class NavigasyonServisi {
  NavigasyonServisi._();
  static final instance = NavigasyonServisi._();

  final ValueNotifier<NavDurum> durum = ValueNotifier<NavDurum>(const NavDurum());
  /// Aktif rota (yeniden rotalamada değişir); null = navigasyon yok.
  final ValueNotifier<Rota?> rota = ValueNotifier<Rota?>(null);
  final _olaylar = StreamController<NavOlay>.broadcast();
  Stream<NavOlay> get olaylar => _olaylar.stream;
  final _konumlar = StreamController<Position>.broadcast();
  /// Ham GPS akışı (harita takibi için; navigasyon olmadan da akar).
  Stream<Position> get konumAkisi => _konumlar.stream;

  StreamSubscription<Position>? _gps;
  final _ses = SesliYonlendirme.instance;   // kurucuda oluşur: 'ses_*' ve bildirim metinleri ilk konumBaslat'tan önce kayıtlı olsun
  Position? _sonPoz;
  DateTime _sonTemaBildirim = DateTime.fromMillisecondsSinceEpoch(0);

  // navigasyon bağlamı
  Arac? _arac;
  String _dil = 'en';
  String _hedefAd = '';
  HizSinirlari? _hiz;
  EgimProfili? _egimProfili;
  final _dikDuyuruldu = <int>{};
  List<RotaNoktasi> _noktalar = const [];
  final _noktaDuyuruldu = <int>{};
  // Simülasyon (rota önizleme / sanal sürüş) ve ölü hesap (tünel)
  Timer? _simSayac;
  bool _sim = false;
  double _simYolM = 0, _simHizKmh = 60;
  Timer? _oluSayac;
  bool _gpsKesik = false;
  DateTime _sonGercekGps = DateTime.fromMillisecondsSinceEpoch(0);
  bool get simulasyon => _sim;
  TuketimSonucu? _tahmin;
  String _havaOzeti = '';
  YolculukKosullari _kosul = const YolculukKosullari();
  int? _yolculukId;
  DateTime? _baslangic;
  LatLng? _baslangicKonum;
  double _gidilenM = 0, _azamiHiz = 0, _hizToplam = 0;
  int _hizSayac = 0;
  double _kullanilan = 0;          // L / kWh (anlık tüketim integrali)
  double _yakitBaslangic = 0;
  double _egim = 0;
  int _manevraIdx = 0;             // bulunduğumuz manevra
  final _duyuruldu = <int, Set<int>>{};  // manevra idx → duyurulan kademeler (m)
  final _kivrimDuyuruldu = <int>{};
  DateTime? _sonMola;
  int _rotaDisi25 = 0, _rotaDisi40 = 0;
  DateTime _sonRotayaDon = DateTime.fromMillisecondsSinceEpoch(0);
  DateTime _sonYenidenRota = DateTime.fromMillisecondsSinceEpoch(0);
  bool _yenidenRotaSuruyor = false;
  DateTime _sonHizUyari = DateTime.fromMillisecondsSinceEpoch(0);
  int? _sonSinir, _adaySinir; int _adaySinirSayac = 0;   // sesli söylenen son hız sınırı; yeni sınır 2, sınırın bitişi 3 ardışık ölçümde aynıysa söylenir
  bool _gpsArkaPlan = false;       // açık GPS akışı arka plan ayarıyla mı kuruldu (Android ön plan servisi bildirimi / iOS arka plan konumu)
  int _hizAsimSayac = 0;
  DateTime _sonIz = DateTime.fromMillisecondsSinceEpoch(0);
  bool _yakitUyarildi = false;
  bool _simKullanildi = false;     // bu yolculukta sanal sürüş yapıldı → araç yakıtı/km'si değişmez
  double? _sicaklik;               // anlık dış sıcaklık (Open-Meteo, 5 dk'da bir konuma göre)
  DateTime _sonSicaklik = DateTime.fromMillisecondsSinceEpoch(0);
  double _ivme = 0;
  double _oncekiHizKmh = 0;
  DateTime _sonHareket = DateTime.now();
  String _kaynak = 'gps';           // son konumun kaynağı: gps | sim (sanal sürüş) | olu (tünel, ölü hesap)
  int _eslemeBas = 0;

  bool get aktif => rota.value != null;
  Arac? get arac => _arac;
  String get dil => _dil;

  // ── konum ──────────────────────────────────────────────────────────────────

  /// İzin ister ve GPS akışını açar (1 sn / en iyi doğruluk). false = izin yok / servis kapalı.
  /// Konum sorunu (ekranda kalıcı uyarı): null = yok, 'servis' = cihazda konum kapalı, 'izin' = izin verilmedi.
  final konumSorunu = ValueNotifier<String?>(null);

  /// Navigasyon AKTİFKEN akış arka plan ayarıyla kurulur (telefon kilitli / uygulama simge durumundayken de konum, sesli yönlendirme ve iz kaydı sürer):
  /// Android'de ön plan servisi + kalıcı bildirim + uyanık tutma kilidi, iOS'ta arka plan konumu + mavi konum göstergesi.
  /// Navigasyon yokken bildirimsiz olağan akış. Açık akışın ayarı navigasyon durumuna uymuyorsa akış yeniden kurulur ([basla] ve [bitir] bunun için çağırır).
  Future<bool> konumBaslat() async {
    if (_gps != null && _gpsArkaPlan == aktif) return true;
    try {
      if (!await Geolocator.isLocationServiceEnabled()) { konumSorunu.value = 'servis'; return false; }
      var izin = await Geolocator.checkPermission();
      if (izin == LocationPermission.denied) izin = await Geolocator.requestPermission();
      if (izin == LocationPermission.denied || izin == LocationPermission.deniedForever) { konumSorunu.value = 'izin'; return false; }
    } catch (_) {
      konumSorunu.value = 'izin';
      return false;
    }
    konumSorunu.value = null;
    if (_sim) return true;   // izin beklenirken sanal sürüş başladı: gerçek akış açılmaz (bitince simulasyonDurdur yeniden çağırır)
    final arka = aktif;      // izin beklerken navigasyon başlamış/bitmiş olabilir: ayar şimdiki duruma göre
    if (_gps != null && _gpsArkaPlan == arka) return true;   // eşzamanlı ikinci çağrı akışı bu arada kurdu
    final s = metin(_dil);
    final LocationSettings ayar = switch (defaultTargetPlatform) {
      TargetPlatform.android => AndroidSettings(accuracy: LocationAccuracy.best, distanceFilter: 0, intervalDuration: const Duration(seconds: 1),
          foregroundNotificationConfig: arka ? ForegroundNotificationConfig(notificationTitle: s['nav_bildirim_baslik']!, notificationText: s['nav_bildirim_metin']!, enableWakeLock: true, setOngoing: true) : null),
      // geolocator_apple'da allowBackgroundLocationUpdates varsayılanı zaten true; navigasyon dışında bugünkü davranış aynen (gösterge yok)
      TargetPlatform.iOS => AppleSettings(accuracy: LocationAccuracy.bestForNavigation, activityType: ActivityType.automotiveNavigation, distanceFilter: 0, pauseLocationUpdatesAutomatically: false,
          allowBackgroundLocationUpdates: true, showBackgroundLocationIndicator: arka),
      _ => const LocationSettings(accuracy: LocationAccuracy.best, distanceFilter: 0),
    };
    unawaited(_gps?.cancel());
    _gpsArkaPlan = arka;
    _gps = Geolocator.getPositionStream(locationSettings: ayar).listen(_konum, onError: (_) {});
    unawaited(_ilkKonumuHizlandir());
    return true;
  }

  /// Canlı akışın ilk düzeltmesi (soğuk GPS) 30+ sn sürebilir: harita beklemesin diye önce son bilinen konum,
  /// ardından tek seferlik ağ/GPS konumu akışa basılır. Canlı akış gelince bunların yerini alır.
  Future<void> _ilkKonumuHizlandir() async {
    try {
      final son = await Geolocator.getLastKnownPosition();
      if (son != null && _sonPoz == null) _konum(son);
    } catch (_) {}
    try {
      final p = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 20)));
      if (DateTime.now().difference(_sonGercekGps).inSeconds > 3) _konum(p);
    } catch (_) {}
  }

  void konumDurdur() { _gps?.cancel(); _gps = null; }

  // ── Rota önizleme / sanal sürüş (3D simülatör): GPS yerine rota boyunca sentetik konum, 1 Hz ──
  /// Hız: yolun hız sınırı varsa o (en çok [hizKmh]), manevraya 60 m kala 25 km/h. Bitince gerçek GPS'e döner.
  void simulasyonBaslat({double hizKmh = 70}) {
    final r = rota.value;
    if (r == null) return;
    _gps?.cancel(); _gps = null;
    _sim = true; _simKullanildi = true; _simHizKmh = hizKmh; _simYolM = 0;
    _simSayac?.cancel();
    _simSayac = Timer.periodic(const Duration(seconds: 1), (_) => _simAdim());
    _simAdim();
  }

  void simulasyonDurdur() {
    _simSayac?.cancel(); _simSayac = null;
    if (_sim) { _sim = false; unawaited(konumBaslat()); }
  }

  void _simAdim() {
    final r = rota.value;
    if (r == null) { simulasyonDurdur(); return; }
    final toplam = r.kumulatifM.last;
    final p0 = Geo.yoldaNokta(r.sekil, r.kumulatifM, _simYolM);
    double hiz = _simHizKmh;
    final sinir = _hiz?.sinir(p0);
    if (sinir != null && sinir > 0) hiz = math.min(hiz, sinir.toDouble());
    final sonrakiIdx = math.min(_manevraIdx + 1, r.manevralar.length - 1);
    if (r.manevralar.isNotEmpty) {
      final mY = r.kumulatifM[r.manevralar[sonrakiIdx].basIdx.clamp(0, r.sekil.length - 1)];
      if (mY - _simYolM < 60 && !r.manevralar[sonrakiIdx].varis) hiz = math.min(hiz, 25);
    }
    if (toplam - _simYolM < 40) hiz = math.min(hiz, 15);
    // gerçekçi ivme: saniyede en çok +7 / −12 km/h (tüketim modeli ani sıçramada abartır)
    final onceHiz = (_sonPoz?.speed ?? 0) * 3.6;
    hiz = hiz > onceHiz ? math.min(hiz, onceHiz + 7) : math.max(hiz, onceHiz - 12);
    _simYolM = math.min(toplam, _simYolM + hiz / 3.6);
    final p = Geo.yoldaNokta(r.sekil, r.kumulatifM, _simYolM);
    final ileri = Geo.yoldaNokta(r.sekil, r.kumulatifM, math.min(toplam, _simYolM + 15));
    _konum(Position(latitude: p.latitude, longitude: p.longitude, timestamp: DateTime.now(), accuracy: 4, altitude: 0, altitudeAccuracy: 0,
        heading: Geo.kerteriz(p, ileri), headingAccuracy: 0, speed: hiz / 3.6, speedAccuracy: 0), gercek: false);
  }

  /// Ölü hesap (tünel/GPS kaybı): 3 sn gerçek GPS gelmezse son hızla rota boyunca ilerlet; bir kez sesli bilgi.
  void _oluHesap(Timer _) {
    // Otomatik bitiş (30 Kas: Durdur'a basılmayan yolculuk saatlerce açık kaldı): hedefe ≤200 m ve 2 dk hareketsiz → varış;
    // herhangi bir yerde 30 dk hareketsiz → yolculuk kapanır (kayıt korunur)
    if (rota.value != null && !_sim) {
      final bos = DateTime.now().difference(_sonHareket).inSeconds;
      if ((durum.value.kalanM <= 200 && bos >= 120) || bos >= 1800) { unawaited(bitir(iptal: durum.value.kalanM > 200)); return; }
    }
    if (_sim) return;
    final r = rota.value; final p = _sonPoz;
    if (r == null || p == null) return;
    final gecen = DateTime.now().difference(_sonGercekGps).inMilliseconds / 1000;
    if (gecen < 3) return;
    final hizMs = math.max(math.max(0.0, p.speed), durum.value.hizKmh / 3.6);   // cihaz hız vermiyorsa son türetilen hız
    if (hizMs < 1.5 || gecen > 180) return;
    if (!_gpsKesik) { _gpsKesik = true; _soyle(metin(_dil)['ses_gps_yok']!, 1); _olaylar.add(NavOlay('uyari', metin(_dil)['ses_gps_yok']!)); }
    final es = Geo.cizgiyeEsle(LatLng(p.latitude, p.longitude), r.sekil, r.kumulatifM, basla: math.max(0, _eslemeBas - 2));
    final yolM = math.min(r.kumulatifM.last, es.yolM + hizMs * 1.0);
    final q = Geo.yoldaNokta(r.sekil, r.kumulatifM, yolM);
    final ileri = Geo.yoldaNokta(r.sekil, r.kumulatifM, math.min(r.kumulatifM.last, yolM + 15));
    _konum(Position(latitude: q.latitude, longitude: q.longitude, timestamp: DateTime.now(), accuracy: 40, altitude: p.altitude, altitudeAccuracy: 0,
        heading: Geo.kerteriz(q, ileri), headingAccuracy: 0, speed: hizMs, speedAccuracy: 0), gercek: false);
  }

  Future<LatLng?> sonKonum() async {
    if (_sonPoz != null) return LatLng(_sonPoz!.latitude, _sonPoz!.longitude);
    try {
      final p = await Geolocator.getLastKnownPosition() ?? await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high)).timeout(const Duration(seconds: 8));
      return LatLng(p.latitude, p.longitude);
    } catch (_) {
      return null;
    }
  }

  void _konum(Position p, {bool gercek = true}) {
    if (gercek) { _sonGercekGps = DateTime.now(); if (_gpsKesik) _gpsKesik = false; }
    _kaynak = gercek ? 'gps' : (_sim ? 'sim' : 'olu');
    _konumlar.add(p);
    final onceki = _sonPoz;
    _sonPoz = p;
    final simdi = DateTime.now();
    if (simdi.difference(_sonTemaBildirim).inSeconds > 60) { _sonTemaBildirim = simdi; TemaServisi.instance.konum(p.latitude, p.longitude); }
    final konum = LatLng(p.latitude, p.longitude);
    // Hız: cihaz vermiyorsa (speed < 0; simülatör ve bazı telefonlar) iki konum arası mesafe / süreden
    var hiz = math.max(0.0, p.speed) * 3.6;
    // (cihaz 0 bildirip araç belirgin yer değiştiriyorsa da: adım konum hassasiyetinden büyük ve türetilen hız > 5 km/h — GPS titremesi sayılmaz)
    if (p.speed <= 0.05 && onceki != null) {
      final dt = p.timestamp.difference(onceki.timestamp).inMilliseconds / 1000;
      final adim = Geo.mesafeM(LatLng(onceki.latitude, onceki.longitude), konum);
      final turetilen = dt >= 0.3 ? (adim / dt * 3.6).clamp(0.0, 250.0) : 0.0;
      // > 200 km/h türetilen = konum sıçraması (ışınlanma, GPS hatası): hız sayılmaz
      if (turetilen <= 200 && (p.speed < 0 || (turetilen > 5 && adim > math.max(3.0, p.accuracy)))) hiz = turetilen;
    }
    final yon = p.heading >= 0 ? p.heading : (onceki != null && hiz > 3 ? Geo.kerteriz(LatLng(onceki.latitude, onceki.longitude), konum) : durum.value.yonDeg);
    final r = rota.value;
    if (r == null || _arac == null) {
      durum.value = NavDurum(konum: konum, hizKmh: hiz, yonDeg: yon, dogrulukM: p.accuracy, irtifaM: p.altitude, yakitKalan: durum.value.yakitKalan, menzilKm: durum.value.menzilKm);
      return;
    }
    _navAdim(r, p, onceki, konum, hiz, yon, simdi);
  }

  // ── navigasyon adımı ───────────────────────────────────────────────────────

  void _navAdim(Rota r, Position p, Position? onceki, LatLng konum, double hiz, double yon, DateTime simdi) {
    final a = _arac!;
    final s = metin(_dil);
    // dinamikler
    double dt = 1, ivme = 0;
    if (onceki != null) {
      dt = ((p.timestamp.difference(onceki.timestamp).inMilliseconds) / 1000).clamp(0.2, 10.0);   // GPS boşluğu tüketimi şişirmesin
      ivme = (hiz - _oncekiHizKmh) / 3.6 / dt;
      final adimM = Geo.mesafeM(LatLng(onceki.latitude, onceki.longitude), konum);
      if (p.accuracy < 40 && hiz > 1.5) {
        _gidilenM += adimM;
        if (adimM > 5 && onceki.altitude != 0 && p.altitude != 0) _egim = _egim * 0.8 + ((p.altitude - onceki.altitude) / adimM).clamp(-0.15, 0.15) * 0.2;
      }
    }
    _oncekiHizKmh = hiz;
    if (hiz > 5) _sonHareket = simdi;
    _azamiHiz = math.max(_azamiHiz, hiz);
    if (hiz > 1) { _hizToplam += hiz; _hizSayac++; }
    final anlik = TuketimModeli.anlik(arac: a, hizKmh: hiz, ivmeMs2: ivme.clamp(-4, 4), egim: _egim, sicaklikC: _kosul.sicaklikC, kisi: _kosul.kisi, yukKg: _kosul.yukKg, klima: _kosul.klima);
    _kullanilan += anlik.birimSaat * dt / 3600;
    final yakitKalan = math.max(0.0, _yakitBaslangic - _kullanilan);
    final birim100 = _tahmin?.birim100 ?? a.tuketimEtkin;
    final menzil = birim100 > 0 ? yakitKalan / birim100 * 100 : 0.0;
    _ivme = ivme;
    if (simdi.difference(_sonSicaklik).inMinutes >= 5) { _sonSicaklik = simdi; unawaited(_sicaklikYenile(konum)); }

    // rotaya eşle: geriye 2 parça, ileriye en çok max(500 m, 15 sn yol) — rotanın tamamı taranınca araç ilerideki ters kola
    // (bölünmüş yol, U dönüşü dönüşü) atlıyor, manevralar sessizce geçiliyordu (7 Ara). Hareketliyken yön uyumu aranır.
    final esBas = math.max(0, _eslemeBas - 2);
    final ileri = r.kumulatifM[_eslemeBas.clamp(0, r.kumulatifM.length - 1)] + math.max(500.0, hiz / 3.6 * 15);
    var esSon = _eslemeBas;
    while (esSon < r.kumulatifM.length - 1 && r.kumulatifM[esSon] < ileri) { esSon++; }
    final es = Geo.cizgiyeEsle(konum, r.sekil, r.kumulatifM, basla: esBas, bitir: esSon + 1, yonDeg: hiz > 10 ? yon : null);
    final guvenilir = p.accuracy < 60;
    final sapma = es.uzaklikM;
    final rotaDisi = guvenilir && sapma > 25;
    if (guvenilir && sapma > 40) { _rotaDisi40++; } else { _rotaDisi40 = 0; }
    if (rotaDisi) { _rotaDisi25++; } else { _rotaDisi25 = 0; }
    if (!rotaDisi) _eslemeBas = es.idx;
    final yolM = rotaDisi ? r.kumulatifM[_eslemeBas] : es.yolM;
    final kalanM = math.max(0.0, r.kumulatifM.last - yolM);

    // 25 m: "rotaya dönün" (titreşim + ses), 20 sn'de bir
    if (_rotaDisi25 >= 2 && _rotaDisi40 < 3 && simdi.difference(_sonRotayaDon).inSeconds >= 20) {
      _sonRotayaDon = simdi;
      unawaited(HapticFeedback.heavyImpact());
      _soyle(s['ses_rotaya_don']!, 2);
      _olaylar.add(NavOlay('rotaDisi', s['ses_rotaya_don']!));
    }

    // manevra ilerlemesi: bulunduğumuz manevra = basIdx'i geçtiğimiz sonuncusu
    while (_manevraIdx + 1 < r.manevralar.length && r.kumulatifM[r.manevralar[_manevraIdx + 1].basIdx.clamp(0, r.sekil.length - 1)] <= yolM + 5) {
      _manevraIdx++;
    }
    final sonrakiIdx = math.min(_manevraIdx + 1, r.manevralar.length - 1);
    final sonraki = r.manevralar[sonrakiIdx];
    final ikinci = sonrakiIdx + 1 < r.manevralar.length ? r.manevralar[sonrakiIdx + 1] : null;
    final sonrakiYol = r.kumulatifM[sonraki.basIdx.clamp(0, r.sekil.length - 1)];
    final sonrakiKalan = math.max(0.0, sonrakiYol - yolM);
    if (!rotaDisi) _manevraDuyur(sonrakiIdx, sonraki, ikinci, sonrakiKalan, hiz);

    // kıvrımlar (manevra dışı >25° yön değişimi): 100 m kala sesli, 150 m içinde ekranda küçük ok
    Kivrim? kivrim; var kivrimKalan = 0.0;
    for (final k in r.kivrimlar) {
      final kalan = k.yolM - yolM;
      if (kalan < -10) continue;
      if (kalan <= 150 && (kalan < sonrakiKalan - 30)) { kivrim = k; kivrimKalan = math.max(0, kalan); }
      if (kalan <= 100 + hiz * 0.6 && kalan > 20 && !_kivrimDuyuruldu.contains(k.idx) && !rotaDisi) {
        _kivrimDuyuruldu.add(k.idx);
        // kıvrım yalnız ekranda (7 Ara sade ses)
      }
      break;
    }

    // kalan süre: ortalama planlanan hızla
    final kalanSn = r.mesafeKm > 0 ? (kalanM / 1000 / r.mesafeKm * r.sureSn).round() : 0;

    // hız sınırı
    final sinir = _hiz?.sinir(konum);
    var asim = false;
    // hız sınırı değişince (yeni sınır bölgesine girince) sınırı sesli söyle (Serkan 2 Ara 2026); 6 Ara: düşüş / yükseliş ayrı cümle, sınır bitince "bölge bitti".
    // GPS sıçraması yanlış anons üretmesin: yeni sınır 2, bitiş 3 ardışık konumda aynı kalmalı (aday-sayaç).
    final gecerli = sinir != null && sinir > 0 ? sinir : 0;   // 0 = bu konumda sınır yok / bilinmiyor
    if (gecerli != (_sonSinir ?? 0)) {
      if (_adaySinir == gecerli) { _adaySinirSayac++; } else { _adaySinir = gecerli; _adaySinirSayac = 1; }
      if (gecerli > 0 && _adaySinirSayac >= 2) {
        final onceki = _sonSinir;
        _sonSinir = gecerli; _adaySinir = null; _adaySinirSayac = 0;
        final c = s[onceki == null ? 'ses_sinir_yeni' : (gecerli < onceki ? 'ses_sinir_dustu' : 'ses_sinir_yukseldi')]!.replaceAll('{n}', '$gecerli');
        _uyar('hizSiniri', c, 1); _olaylar.add(NavOlay('hizSiniri', c));
      } else if (gecerli == 0 && _adaySinirSayac >= 3 && !rotaDisi && guvenilir && (_sonSinir ?? 999) <= 70) {
        // HizSinirlari.sinir() null'u hem "sınır kalktı" hem "veri yok" (OSM'de maxspeed etiketsiz kenar, rotadan > 80 m uzak) için döndürür; ayırt edilemez.
        // Bu yüzden "bitti" yalnız önceki sınır ≤ 70 iken (yerleşim / kısıtlı bölge çıkışı), rota üzerinde ve GPS güvenilirken söylenir.
        // Önceki sınır > 70 ise (şehirler arası yol, veri boşluğu olağan) sessiz kalınır ve _sonSinir korunur: aynı sınır geri gelince yinelenmez.
        _sonSinir = null; _adaySinir = null; _adaySinirSayac = 0;   // sıfırla: yeni sınır gelince yeniden söylensin
        final c = s['ses_sinir_bitti']!;
        _uyar('hizSiniri', c, 1); _olaylar.add(NavOlay('hizSiniri', c));
      }
    } else {
      _adaySinir = null; _adaySinirSayac = 0;   // bilinen sınıra dönüldü: aday düşer (ardışıklık bozuldu)
    }
    if (sinir != null && hiz > sinir + 5) {
      _hizAsimSayac++;
      asim = _hizAsimSayac >= 3;
      if (asim && simdi.difference(_sonHizUyari).inSeconds > 30) { _sonHizUyari = simdi; _uyar('hizAsimi', s['ses_hiz_asimi']!, 0); _olaylar.add(NavOlay('hizAsimi', s['ses_hiz_asimi']!)); }
    } else {
      _hizAsimSayac = 0;
    }

    // yakıt yetmez uyarısı (bir kez)
    if (!_yakitUyarildi && menzil < kalanM / 1000 && kalanM > 2000) {
      _yakitUyarildi = true;
      _uyar('yakit', s['ses_yakit_az']!, 1);
      _olaylar.add(NavOlay('uyari', s['ses_yakit_az']!));
    }

    // eğim: profil → anlık %; önümüzdeki dik bölüm 600 m kala bir kez sesli ("500 m sonra %10 iniş")
    final egimY = _egimProfili?.egimAt(yolM) ?? 0;
    final dik = _egimProfili?.sonrakiDik(yolM);
    final dikKalan = dik == null ? 0.0 : math.max(0.0, dik.basM - yolM);
    if (dik != null && dikKalan < 600 && dikKalan > 0 && !_dikDuyuruldu.contains(dik.basM.round())) {
      _dikDuyuruldu.add(dik.basM.round());
      final c = s[dik.egim > 0 ? 'ses_dik_yokus' : 'ses_dik_inis']!.replaceAll('{m}', '${(dikKalan / 100).round() * 100}').replaceAll('{p}', '${dik.egim.abs().round()}');
      _uyar('egim', c, 1);
      _olaylar.add(NavOlay('uyari', c));
    }

    // rota üzerindeki uyarı noktaları (R2 paketi): hız kamerası / okul 500 m kala bir kez sesli; ekranda sıradaki nokta
    RotaNoktasi? yak; double yakKalan = 0;
    for (final n in _noktalar) { if (n.yolM < yolM - 20) continue; yak = n; yakKalan = math.max(0.0, n.yolM - yolM); break; }
    // nokta uyarıları: her tür kendi mesafesinde bir kez. Sıradaki 600 m taranır (yaya geçidi öndeki ışığı gölgelemesin).
    const esik = {'isik': 250.0, 'kamera': 500.0, 'okul': 500.0, 'yaya': 120.0, 'dur': 200.0};
    for (final n in _noktalar) {
      final kalan = n.yolM - yolM;
      if (kalan < 15) continue;
      if (kalan > 600) break;
      final e = esik[n.tur];
      if (e == null || kalan > e || _noktaDuyuruldu.contains(n.yolM.round())) continue;
      _noktaDuyuruldu.add(n.yolM.round());
      final c = switch (n.tur) {
        'kamera' => s['ses_kamera']!.replaceAll('{sinir}', n.ek.isEmpty ? '' : ', ${s['ses_sinir']} ${n.ek}'),
        'okul' => s['ses_okul']!,
        'yaya' => s['ses_yaya']!,
        'dur' => s['ses_dur']!,
        _ => s['ses_isik']!,
      };
      _uyar(n.tur, c, n.tur == 'isik' || n.tur == 'yaya' ? 0 : 1);
      if (n.tur != 'yaya') _olaylar.add(NavOlay('uyari', c));
    }

    // mola hatırlatması: kesintisiz iki saatte bir
    _sonMola ??= simdi;
    if (simdi.difference(_sonMola!).inMinutes >= 120) { _sonMola = simdi; _uyar('mola', s['ses_mola']!, 1); if (SesUyarilari.acik('mola')) _olaylar.add(NavOlay('uyari', s['ses_mola']!)); }

    durum.value = NavDurum(
      gpsKesik: _gpsKesik, yaklasanNokta: yak, noktaKalanM: yakKalan,
      egimYuzde: egimY, dik: dik, dikKalanM: dikKalan,
      konum: konum, hizKmh: hiz, yonDeg: yon, dogrulukM: p.accuracy, irtifaM: p.altitude, sonraki: sonraki, ikinci: ikinci, sonrakiIdx: sonrakiIdx, sonrakiKalanM: sonrakiKalan,
      kivrim: kivrim, kivrimKalanM: kivrimKalan, kalanM: kalanM, kalanSn: kalanSn, hizSiniri: sinir, hizAsimi: asim, rotaDisi: rotaDisi,
      anlikBirim100: anlik.birim100, anlikBirimSaat: anlik.birimSaat, kullanilanBirim: _kullanilan, yakitKalan: yakitKalan, menzilKm: menzil,
      gidilenKm: _gidilenM / 1000, varis: simdi.add(Duration(seconds: kalanSn)),
    );

    // iz kaydı: GPS'ten gelen HER konum (≈1 sn; Serkan 30 Kas "gps'ten gelen tüm veriler") — konum, hız (türetilmiş + cihazın ham değeri),
    // yön, irtifa, tüm doğruluk alanları, GPS saati, kaynak; hesaplananlar: eğim, ivme, sıcaklık, hız aşımı, yakıt
    if (_yolculukId != null && simdi.difference(_sonIz).inMilliseconds >= 800) {
      _sonIz = simdi;
      unawaited(YolculukDeposu.instance.izEkle(_yolculukId!, {
        'zaman': simdi.millisecondsSinceEpoch, 'lat': p.latitude, 'lng': p.longitude, 'hiz': hiz, 'yon': yon, 'irtifa': p.altitude,
        'tuketim_anlik': anlik.birim100, 'yakit_kalan': yakitKalan, 'sicaklik': _sicaklik, 'egim': _egim * 100, 'ivme': _ivme.clamp(-9.0, 9.0), 'asim': asim ? 1 : 0,
        'dogruluk': p.accuracy, 'irtifa_dogruluk': p.altitudeAccuracy, 'hiz_ham': p.speed < 0 ? null : p.speed * 3.6, 'hiz_dogruluk': p.speedAccuracy,
        'yon_dogruluk': p.headingAccuracy, 'gps_zaman': p.timestamp.millisecondsSinceEpoch, 'kaynak': _kaynak,
      }));
    }

    // varış: hedefe < 30 m ve son manevra
    if (kalanM < 30 && sonraki.varis) {
      _soyle(s['ses_varis']!, 2);
      _olaylar.add(NavOlay('varis', s['ses_varis']!));
      unawaited(bitir());
      return;
    }

    // 40 m: yeniden rotalama (3 ardışık konum), 10 sn'de en çok bir istek
    if (_rotaDisi40 >= 3 && !_yenidenRotaSuruyor && simdi.difference(_sonYenidenRota).inSeconds >= 10) {
      // yön yalnız hareketliyken: duran araçta Android yön 0 (kuzey) bildirir → Valhalla başlangıcı ters kenara oturtup döngüyle başlıyordu
      unawaited(_yenidenRotala(konum, hiz > 10 ? yon : null));
    }
  }

  /// Sade kademeli duyuru (7 Ara, Serkan: "yol tarifi sade olsun, car cur konuşmasın"): sokak adı, şerit, "ardından hemen",
  /// dönüş sonrası onay ve kıvrım anonsu yok. 1 km (hız > 80), 500 m (hız > 40), 200 m, "şimdi". Düz devam / birleşme /
  /// kavşak çıkışı söylenmez. Cümleler sabit olduğundan hazır insan sesi klibinden (DA42 Emel sesi) çalar.
  void _manevraDuyur(int idx, Manevra m, Manevra? ikinci, double kalanM, double hiz) {
    final ses = SesliYonlendirme.instance;
    final y = ses.sadeManevra(_dil, m.tur, cikis: m.donelCikis);
    if (y == null) return;
    final set = _duyuruldu.putIfAbsent(idx, () => <int>{});
    if (hiz > 80 && kalanM <= 1050 && kalanM > 600 && !set.contains(1000)) {
      set.add(1000);
      _soyle(ses.mesafeli(_dil, 1000, y), 1);
    } else if (hiz > 40 && kalanM <= 520 && kalanM > 260 && !set.contains(500)) {
      set.add(500);
      _soyle(ses.mesafeli(_dil, 500, y), 1);
    } else if (kalanM <= 220 && kalanM > 70 && !set.contains(200)) {
      set.add(200);
      _soyle(ses.mesafeli(_dil, 200, y), 1);
    } else if (kalanM <= 55 && !set.contains(50)) {
      set.add(50);
      if (!m.varis) _soyle(ses.simdi(_dil, y), 2);
    }
  }

  void _soyle(String s, int oncelik) => unawaited(_ses.soyle(s, dil: _dil, oncelik: oncelik));
  /// Açılıp kapatılabilen uyarı türleri (SesUyarilari): kapalıysa söylenmez; ekrandaki olay kaydı etkilenmez.
  void _uyar(String tur, String s, int oncelik) { if (SesUyarilari.acik(tur)) _soyle(s, oncelik); }

  Future<void> _yenidenRotala(LatLng konum, double? yon) async {
    final eski = rota.value;
    if (eski == null) return;
    _yenidenRotaSuruyor = true;
    _sonYenidenRota = DateTime.now();
    final s = metin(_dil);
    _soyle(s['ses_rota_yeniden']!, 2);
    _olaylar.add(NavOlay('yenidenRota', s['ses_rota_yeniden']!));
    try {
      final liste = await RotaServisi.instance.hesapla(konum, eski.hedef, dil: _dil, secenekler: eski.secenekler, yonDeg: yon, alternatif: 2);
      if (rota.value == null) return; // bu arada bitirildi
      final secilen = RotaServisi.enIyiYenidenRota(liste, yonDeg: yon ?? (durum.value.hizKmh > 10 ? durum.value.yonDeg : null));
      final yeni = [secilen];
      rotaGuncelle(secilen);
      _olaylar.add(NavOlay('rotaHesaplandi', s['ses_rota_hesaplandi']!));
      unawaited(RotaServisi.instance.hizSinirlari(yeni.first, _dil).then((h) { if (h != null && rota.value == yeni.first) _hiz = h; }));
    } catch (e) {
      _olaylar.add(NavOlay('uyari', e.toString()));
    } finally {
      _yenidenRotaSuruyor = false;
    }
  }

  /// Hız sınırı katmanı sonradan gelirse (arka planda hesaplanır).
  void hizSinirlariAyarla(HizSinirlari? h) { if (h != null) _hiz = h; }

  /// Yeni rota (yeniden rotalama ya da sesli "diğer rota"); manevra sayaçları sıfırlanır.
  void rotaGuncelle(Rota yeni, {HizSinirlari? hiz, TuketimSonucu? tahmin}) {
    rota.value = yeni;
    if (hiz != null) _hiz = hiz;
    if (tahmin != null) _tahmin = tahmin;
    _manevraIdx = 0; _eslemeBas = 0; _rotaDisi25 = 0; _rotaDisi40 = 0;
    _duyuruldu.clear();
    _kivrimDuyuruldu.clear();
    _dikDuyuruldu.clear();
    _noktaDuyuruldu.clear();
    _sonMola = null;
    _noktalar = const [];
    unawaited(NoktaServisi.instance.rotaUzerindekiler(yeni).then((l) { if (rota.value == yeni) _noktalar = l; }));
    _egimProfili = null;
    unawaited(EgimServisi.instance.profil(yeni).then((p) { if (rota.value == yeni) _egimProfili = p; }));
  }

  Future<void> _sicaklikYenile(LatLng k) async {
    try {
      final h = await HavaServisi.instance.noktaHavasi(k);
      if (h == null) return;
      _sicaklik = h.sicaklikC;
      final id = _yolculukId;
      if (id != null) await YolculukDeposu.instance.havaEkle(id, 'anlik', h);   // Open-Meteo'dan gelen tüm alanlar
    } catch (_) {}
  }

  // ── yolculuk başlat / bitir ────────────────────────────────────────────────

  Future<void> basla({required Rota r, required Arac arac, required String hedefAd, required String dil, TuketimSonucu? tahmin, HizSinirlari? hiz,
      String havaOzeti = '', YolculukKosullari? kosul, bool kaydet = true, List<HavaNoktasi> rotaHavasi = const []}) async {
    _arac = arac; _dil = dil; _hedefAd = hedefAd; _tahmin = tahmin; _hiz = hiz; _havaOzeti = havaOzeti; _kosul = kosul ?? const YolculukKosullari();
    _sonSinir = null; _adaySinir = null; _adaySinirSayac = 0;
    _gidilenM = 0; _azamiHiz = 0; _hizToplam = 0; _hizSayac = 0; _kullanilan = 0; _egim = 0; _yakitUyarildi = false; _simKullanildi = false; _ivme = 0;
    _sonHareket = DateTime.now();
    _sicaklik = null; _sonSicaklik = DateTime.fromMillisecondsSinceEpoch(0); _sonIz = DateTime.fromMillisecondsSinceEpoch(0);
    _yakitBaslangic = arac.kalanEnerjiBirim;
    _baslangic = DateTime.now();
    _baslangicKonum = _sonPoz == null ? r.sekil.first : LatLng(_sonPoz!.latitude, _sonPoz!.longitude);
    rotaGuncelle(r);
    _oluSayac?.cancel();
    _oluSayac = Timer.periodic(const Duration(seconds: 1), _oluHesap);
    // İlk GPS adımı gelene kadar ekran sıfır göstermesin: rota ve araçtan başlangıç durumu
    final birim100 = tahmin?.birim100 ?? arac.tuketimEtkin;
    final d0 = durum.value;
    durum.value = NavDurum(
      konum: d0.konum, hizKmh: d0.hizKmh, yonDeg: d0.yonDeg, dogrulukM: d0.dogrulukM, irtifaM: d0.irtifaM,
      sonraki: r.manevralar.length > 1 ? r.manevralar[1] : (r.manevralar.isNotEmpty ? r.manevralar.first : null),
      ikinci: r.manevralar.length > 2 ? r.manevralar[2] : null, sonrakiIdx: r.manevralar.length > 1 ? 1 : 0,
      sonrakiKalanM: r.manevralar.length > 1 ? r.kumulatifM[r.manevralar[1].basIdx.clamp(0, r.sekil.length - 1)] : r.kumulatifM.last,
      kalanM: r.kumulatifM.last, kalanSn: r.sureSn, yakitKalan: _yakitBaslangic, menzilKm: birim100 > 0 ? _yakitBaslangic / birim100 * 100 : 0,
      varis: r.varis(_baslangic),
    );
    await konumBaslat();   // rota artık dolu → akış arka plan ayarıyla yeniden kurulur (kilitli ekranda / simge durumunda da sürer)
    _yolculukId = null;
    if (kaydet) {   // kullanıcı "kaydedilmesin" dediyse yolculuk/iz/hava kaydı yok (aracın yakıtı yine düşer)
      final y = await YolculukDeposu.instance.kaydet(Yolculuk(
        aracId: arac.id ?? 0, baslangic: _baslangic!, baslangicAd: '', hedefAd: hedefAd, baslangicKonum: _baslangicKonum!, hedefKonum: r.hedef,
        tahminiTuketim: tahmin?.toplamBirim ?? 0, tahminiMaliyet: tahmin?.maliyet ?? 0, yakitBaslangic: _yakitBaslangic, havaOzeti: havaOzeti, aracAd: arac.ad,
      ));
      _yolculukId = y.id;
      for (final h in rotaHavasi) { unawaited(YolculukDeposu.instance.havaEkle(y.id!, 'rota', h, zaman: _baslangic)); }
    }
    await SesliYonlendirme.instance.dilAyarla(dil);
    _soyle(metin(dil)['ses_nav_basladi']!, 1);
  }

  /// Bitirir: yolculuk kaydı tamamlanır, aracın yakıt seviyesi düşürülür, km sayacı artar. [iptal] = kullanıcı durdurdu (yine kaydedilir).
  Future<Yolculuk?> bitir({bool iptal = false}) async {
    _oluSayac?.cancel(); _oluSayac = null;
    final sim = _simKullanildi;
    simulasyonDurdur();
    final r = rota.value;
    final a = _arac;
    rota.value = null;
    if (_gps != null) unawaited(konumBaslat());   // navigasyon bitti: akış olağan (bildirimsiz) ayara döner, Android ön plan servisi kapanır
    if (r == null || a == null) return null;
    if (iptal) _soyle(metin(_dil)['ses_nav_bitti']!, 2);
    final simdi = DateTime.now();
    final km = _gidilenM / 1000;
    final kullanilan = km < 0.2 ? 0.0 : _kullanilan;
    final yakitBitis = math.max(0.0, _yakitBaslangic - kullanilan);
    Yolculuk? kayit;
    if (_yolculukId != null) {
      final eski = await YolculukDeposu.instance.bul(_yolculukId!);
      if (eski != null) {
        kayit = await YolculukDeposu.instance.kaydet(eski.kopya(
          bitis: simdi, hedefAd: _hedefAd, mesafeKm: km, sureSn: simdi.difference(eski.baslangic).inSeconds,
          ortHizKmh: _hizSayac > 0 ? _hizToplam / _hizSayac : 0, azamiHizKmh: _azamiHiz, gercekTuketim: kullanilan, yakitBitis: yakitBitis, simulasyon: sim,
        ));
        final id = eski.id!;
        unawaited(YolculukDeposu.instance.ozetCikar(id));   // arazi yüksekliği + durma/sıcaklık/sert fren özeti (arka planda)
      }
    }
    // aracı güncelle (sanal sürüşte araç yakıtı ve km sayacı değişmez)
    if (a.id != null && km >= 0.2 && !sim) {
      double? yakit, batarya;
      if (a.yakit == YakitTuru.elektrik) {
        batarya = a.bataryaKwh > 0 ? (yakitBitis / a.bataryaKwh * 100).clamp(0, 100) : a.bataryaYuzde;
      } else if (a.yakit == YakitTuru.hibrit) {
        // hibritte önce bataryadan düş, kalan litreden
        final bataryaL = (a.bataryaKwh * a.bataryaYuzde / 100) / a.yakit.kwhPerBirim;
        final dusen = kullanilan;
        if (dusen <= bataryaL) { batarya = ((bataryaL - dusen) * a.yakit.kwhPerBirim / math.max(0.1, a.bataryaKwh) * 100).clamp(0, 100); yakit = a.yakitSeviye; }
        else { batarya = 0; yakit = math.max(0.0, a.yakitSeviye - (dusen - bataryaL)); }
      } else {
        yakit = yakitBitis;
      }
      // öğrenilen ortalama tüketim (ağırlıklı): %80 eski, %20 bu yolculuk (≥ 5 km ise)
      double? ogrenilen;
      if (km >= 5) { final bu = kullanilan / km * 100; ogrenilen = a.tuketimEtkin * 0.8 + bu * 0.2; }
      await AracDeposu.instance.durumGuncelle(a.id!, yakitSeviye: yakit, bataryaYuzde: batarya, kmSayac: a.kmSayac + km.round(), tuketim100: ogrenilen);
    }
    _olaylar.add(NavOlay('bitti', ''));
    _yolculukId = null; _arac = null; _tahmin = null; _hiz = null;
    durum.value = NavDurum(konum: durum.value.konum, hizKmh: durum.value.hizKmh, yonDeg: durum.value.yonDeg);
    return kayit;
  }
}
