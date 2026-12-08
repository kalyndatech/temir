import 'dart:async';
import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:intl/intl.dart';
import 'package:latlong2/latlong.dart';

import '../harita/vektor_altlik.dart';
import '../harita/yuzen_ok.dart';
import '../hava/hava_servisi.dart';
import '../kayit/yolculuk_deposu.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'yolculuk_ozeti.dart';

/// Tek navigasyonun ayrıntısı (Serkan 30 Kas 2026): geri oynatma, hız renkli iz, durma noktaları,
/// hız / yükseklik / sıcaklık / yakıt grafikleri ve tüm özet istatistikler.
class YolculukAyrinti extends StatefulWidget {
  final Yolculuk yolculuk;
  final Arac? arac;
  const YolculukAyrinti({super.key, required this.yolculuk, this.arac});
  @override
  State<YolculukAyrinti> createState() => _YolculukAyrintiState();
}

class _YolculukAyrintiState extends State<YolculukAyrinti> {
  late Yolculuk _y = widget.yolculuk;
  List<Map<String, dynamic>> _iz = const [];
  List<Map<String, dynamic>> _hava = const [];   // Open-Meteo kayıtları (rota tahmini + yolda anlık)
  YolculukOzeti _o = const YolculukOzeti();
  bool _yukleniyor = true;

  // geri oynatma
  final _harita = MapController();
  bool _haritaHazir = false;
  Timer? _sayac;
  bool _oynuyor = false, _takip = true;
  int _carpan = 10;
  double _tMs = 0;       // başlangıçtan geçen (ms)
  double _toplamMs = 0;

  @override
  void initState() {
    super.initState();
    yolculukAyrintiMetinleri();
    _yukle();
  }

  @override
  void dispose() { _sayac?.cancel(); super.dispose(); }

  Future<void> _yukle() async {
    final id = _y.id;
    if (id == null) { setState(() => _yukleniyor = false); return; }
    HavaServisi.instance;   // hava metinleri kayıtlı olsun
    var iz = await YolculukDeposu.instance.iz(id);
    final hava = await YolculukDeposu.instance.hava(id);
    // özet henüz yoksa (yolculuk yeni bitti): arazi yüksekliğiyle şimdi çıkar
    if (_y.ozet.isEmpty && iz.length >= 2) {
      final yeni = await YolculukDeposu.instance.ozetCikar(id);
      if (yeni != null) _y = yeni;
      iz = await YolculukDeposu.instance.iz(id);
    }
    if (!mounted) return;
    setState(() {
      _iz = [for (final r in iz) if (r['lat'] != null) r];
      _hava = hava;
      _o = YolculukOzeti.hesapla(_iz, yakitBaslangic: _y.yakitBaslangic > 0 ? _y.yakitBaslangic : null);
      _toplamMs = _iz.length < 2 ? 0 : ((_iz.last['zaman'] as int) - (_iz.first['zaman'] as int)).toDouble();
      _yukleniyor = false;
    });
  }

  // ── oynatma ────────────────────────────────────────────────────────────────

  int get _t0 => _iz.isEmpty ? 0 : _iz.first['zaman'] as int;

  /// t anındaki iz indeksi (zaman ≤ t olan son nokta) ve sonraki noktaya oran.
  (int, double) _konumIdx(double tMs) {
    if (_iz.length < 2) return (0, 0);
    final hedef = _t0 + tMs;
    var lo = 0, hi = _iz.length - 1;
    while (lo < hi) { final mid = (lo + hi + 1) >> 1; if ((_iz[mid]['zaman'] as int) <= hedef) { lo = mid; } else { hi = mid - 1; } }
    if (lo >= _iz.length - 1) return (_iz.length - 1, 0);
    final ta = _iz[lo]['zaman'] as int, tb = _iz[lo + 1]['zaman'] as int;
    return (lo, tb > ta ? ((hedef - ta) / (tb - ta)).clamp(0.0, 1.0) : 0);
  }

  double _al(Map<String, dynamic> r, String k) => (r[k] as num?)?.toDouble() ?? double.nan;
  double _ara(int i, double f, String k) {
    final a = _al(_iz[i], k);
    if (i >= _iz.length - 1) return a;
    final b = _al(_iz[i + 1], k);
    if (a.isNaN) return b;
    if (b.isNaN) return a;
    return a + (b - a) * f;
  }

  LatLng _oynatmaKonumu() {
    final (i, f) = _konumIdx(_tMs);
    return LatLng(_ara(i, f, 'lat'), _ara(i, f, 'lng'));
  }

  void _oynat() {
    if (_iz.length < 2) return;
    if (_tMs >= _toplamMs) _tMs = 0;
    setState(() => _oynuyor = true);
    _sayac?.cancel();
    _sayac = Timer.periodic(const Duration(milliseconds: 50), (_) {
      if (!mounted) return;
      setState(() {
        _tMs = math.min(_toplamMs, _tMs + 50.0 * _carpan);
        if (_tMs >= _toplamMs) { _oynuyor = false; _sayac?.cancel(); }
      });
      _takipEt();
    });
  }

  void _durdur() { _sayac?.cancel(); setState(() => _oynuyor = false); }

  void _takipEt() {
    if (!_takip || !_haritaHazir || _iz.length < 2) return;
    _harita.move(_oynatmaKonumu(), math.max(_harita.camera.zoom, 14));
  }

  /// İzin i. noktadaki gidiş yönü: en az 8 m ilerideki noktaya kerteriz (cihaz yön vermediğinde de doğru).
  double _izYonu(int i) {
    if (_iz.length < 2) return 0;
    const d = Distance();
    final a = LatLng(_al(_iz[i], 'lat'), _al(_iz[i], 'lng'));
    for (var j = i + 1; j < _iz.length; j++) {
      final b = LatLng(_al(_iz[j], 'lat'), _al(_iz[j], 'lng'));
      if (d.as(LengthUnit.Meter, a, b) >= 8) return d.bearing(a, b);
    }
    for (var j = i - 1; j >= 0; j--) {
      final b = LatLng(_al(_iz[j], 'lat'), _al(_iz[j], 'lng'));
      if (d.as(LengthUnit.Meter, b, a) >= 8) return d.bearing(b, a);
    }
    return 0;
  }

  // ── yardımcılar ────────────────────────────────────────────────────────────

  String _sure(int sn) { final h = sn ~/ 3600, dk = (sn % 3600) ~/ 60, s = sn % 60; return h > 0 ? '$h sa $dk dk' : (dk > 0 ? '$dk dk $s sn' : '$s sn'); }
  String _m(double? v) => v == null ? '–' : '${v.round()} m';
  String _c(double? v) => v == null ? '–' : '${v.toStringAsFixed(1)} °C';
  String get _birim => widget.arac?.yakit.birim ?? 'L';

  static Color hizRengi(double kmh, bool gece) {
    if (kmh < 30) return kYesil;
    if (kmh < 60) return kVurgu;
    if (kmh < 90) return gece ? const Color(0xFF8FA2FF) : kLacivert;
    return kKirmizi;
  }

  /// Hız renkli iz: aynı renk aralığındaki ardışık noktalar tek çizgi.
  List<Polyline> _renkliIz(bool gece) {
    final out = <Polyline>[];
    if (_iz.length < 2) return out;
    var parca = <LatLng>[LatLng(_al(_iz[0], 'lat'), _al(_iz[0], 'lng'))];
    var renk = hizRengi(_al(_iz[0], 'hiz').isNaN ? 0 : _al(_iz[0], 'hiz'), gece);
    for (var i = 1; i < _iz.length; i++) {
      final p = LatLng(_al(_iz[i], 'lat'), _al(_iz[i], 'lng'));
      final r = hizRengi(_al(_iz[i], 'hiz').isNaN ? 0 : _al(_iz[i], 'hiz'), gece);
      parca.add(p);
      if (r != renk) { out.add(Polyline(points: parca, color: renk, strokeWidth: 5)); parca = [p]; renk = r; }
    }
    if (parca.length > 1) out.add(Polyline(points: parca, color: renk, strokeWidth: 5));
    return out;
  }

  // ── ekran ──────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    final y = _y;
    return Scaffold(
      appBar: AppBar(
        title: Text(y.hedefAd.isEmpty ? s['ist_yolculuk']! : y.hedefAd, maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [IconButton(tooltip: s['ya_sil'], icon: const Icon(Icons.delete_outline), onPressed: _sil)],
      ),
      body: _yukleniyor ? const Center(child: CircularProgressIndicator()) : ListView(padding: const EdgeInsets.all(16), children: [
        _ustBilgi(context),
        const SizedBox(height: 12),
        _haritaKart(context),
        if (_iz.length >= 2) ...[const SizedBox(height: 8), _oynatici(context), const SizedBox(height: 8), _anlik(context)],
        const SizedBox(height: 16),
        _ozetIzgara(context),
        if (_iz.length > 2) ...[
          const SizedBox(height: 16),
          _grafik(context, s['ya_g_hiz']!, 'hiz', 'km/h', kVurgu, sifirdan: true),
          _grafik(context, s['ya_g_yukseklik']!, 'yukseklik', 'm', kYesil, yedek: 'irtifa'),
          if (_iz.any((r) => r['sicaklik'] != null)) _grafik(context, s['ya_g_sicaklik']!, 'sicaklik', '°C', kKirmizi),
          _grafik(context, s['ya_g_yakit']!, 'yakit_kalan', _birim, kLacivert),
          _grafik(context, s['ya_g_tuketim']!, 'tuketim_anlik', '$_birim/100', kVurgu, sifirdan: true),
        ],
        const SizedBox(height: 8),
        _tahminGercek(context),
        if (_hava.isNotEmpty) ...[const SizedBox(height: 16), _meteoroloji(context)],
        if (_iz.isNotEmpty) ...[const SizedBox(height: 16), _gpsBolumu(context)],
      ]),
    );
  }

  Widget _ustBilgi(BuildContext c) {
    final y = _y;
    final df = DateFormat.yMMMd(uygulamaDili.value).add_Hm();
    final bitis = y.bitis == null ? '' : ' – ${DateFormat.Hm(uygulamaDili.value).format(y.bitis!)}';
    final arac = y.aracAd.isNotEmpty ? y.aracAd : (widget.arac?.ad ?? '');
    return Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
      Text('${df.format(y.baslangic)}$bitis', style: TextStyle(color: c.yazi, fontWeight: FontWeight.w600)),
      if (arac.isNotEmpty) Text('· $arac', style: TextStyle(color: kGriYazi)),
      if (y.havaOzeti.isNotEmpty) Text('· ${y.havaOzeti}', style: TextStyle(color: kGriYazi)),
      if (y.simulasyon) Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2), decoration: BoxDecoration(color: kLacivert, borderRadius: BorderRadius.circular(8)),
          child: Text(m(c)['ya_simulasyon']!, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700))),
    ]);
  }

  Widget _haritaKart(BuildContext c) {
    final gece = c.gece;
    final noktalar = [for (final r in _iz) LatLng(_al(r, 'lat'), _al(r, 'lng'))];
    final sinir = noktalar.length > 1 ? LatLngBounds.fromPoints(noktalar) : null;
    final oynatma = _iz.length >= 2 ? _oynatmaKonumu() : null;
    final (i, _) = _konumIdx(_tMs);
    final yon = _izYonu(i);
    return ClipRRect(borderRadius: BorderRadius.circular(14), child: SizedBox(height: 320, child: Stack(children: [
      FlutterMap(
        mapController: _harita,
        options: MapOptions(
          initialCenter: noktalar.isEmpty ? _y.baslangicKonum : noktalar[noktalar.length ~/ 2], initialZoom: 12,
          initialCameraFit: sinir == null ? null : CameraFit.bounds(bounds: sinir, padding: const EdgeInsets.all(28)),
          interactionOptions: const InteractionOptions(flags: InteractiveFlag.all & ~InteractiveFlag.rotate),
          onMapReady: () => _haritaHazir = true,
          onPositionChanged: (_, elle) { if (elle && _takip && _oynuyor) setState(() => _takip = false); },
        ),
        children: [
          VektorAltlik.katman(gece),
          if (noktalar.length > 1) PolylineLayer(polylines: _renkliIz(gece)),
          MarkerLayer(markers: [
            if (noktalar.isNotEmpty) Marker(point: noktalar.first, width: 22, height: 22, child: _nokta(kYesil, 'A')),
            if (noktalar.length > 1) Marker(point: noktalar.last, width: 22, height: 22, child: _nokta(kKirmizi, 'B')),
            for (final d in _o.durmaIdx) if (d < noktalar.length) Marker(point: noktalar[d], width: 18, height: 18, child: _nokta(kSari, 'D', yazi: kLacivert)),
            // haritadakiyle aynı 3D yüzen ok; ucu izin gidiş yönünde
            if (oynatma != null) Marker(point: oynatma, width: 56, height: 62, rotate: true, child: YuzenOk(aciRad: yon * math.pi / 180, gece: gece)),
          ]),
        ],
      ),
      Positioned(left: 8, bottom: 8, child: _lejant(c)),
      Positioned(right: 8, top: 8, child: Material(color: c.kart, shape: const CircleBorder(), elevation: 2, child: IconButton(
        tooltip: m(c)['ya_takip'], icon: Icon(_takip ? Icons.my_location : Icons.location_searching, color: c.yazi),
        onPressed: () { setState(() => _takip = !_takip); _takipEt(); },
      ))),
    ])));
  }

  Widget _nokta(Color renk, String harf, {Color yazi = Colors.white}) => Container(
        alignment: Alignment.center,
        decoration: BoxDecoration(color: renk, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
        child: Text(harf, style: TextStyle(color: yazi, fontSize: 10, fontWeight: FontWeight.w800)),
      );

  Widget _lejant(BuildContext c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(color: c.kart.withValues(alpha: .92), borderRadius: BorderRadius.circular(8)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          for (final (h, e) in [(10.0, '<30'), (40.0, '30–60'), (70.0, '60–90'), (100.0, '90+')]) ...[
            Container(width: 14, height: 4, color: hizRengi(h, c.gece)), const SizedBox(width: 3),
            Text(e, style: TextStyle(fontSize: 10, color: c.yazi)), const SizedBox(width: 7),
          ],
          Text('km/h', style: TextStyle(fontSize: 10, color: kGriYazi)),
        ]),
      );

  Widget _oynatici(BuildContext c) {
    final s = m(c);
    final gecen = (_tMs / 1000).round(), toplam = (_toplamMs / 1000).round();
    return Card(child: Padding(padding: const EdgeInsets.fromLTRB(6, 4, 12, 4), child: Column(children: [
      Row(children: [
        IconButton(iconSize: 34, tooltip: _oynuyor ? s['ya_duraklat'] : s['ya_oynat'], icon: Icon(_oynuyor ? Icons.pause_circle : Icons.play_circle, color: c.yazi), onPressed: _oynuyor ? _durdur : _oynat),
        IconButton(tooltip: s['ya_basa'], icon: Icon(Icons.replay, color: c.yazi), onPressed: () { setState(() => _tMs = 0); _takipEt(); }),
        const Spacer(),
        for (final k in [1, 10, 30, 60]) Padding(padding: const EdgeInsets.only(left: 4), child: ChoiceChip(
          label: Text('$k×', style: TextStyle(fontSize: 12, color: _carpan == k ? Colors.white : c.yazi)), selected: _carpan == k, showCheckmark: false,
          selectedColor: kLacivert, visualDensity: VisualDensity.compact, onSelected: (_) => setState(() => _carpan = k),
        )),
      ]),
      Row(children: [
        Text(_saat(gecen), style: TextStyle(fontSize: 12, color: c.yazi, fontFeatures: const [FontFeature.tabularFigures()])),
        Expanded(child: Slider(value: _tMs.clamp(0, math.max(1, _toplamMs)), max: math.max(1, _toplamMs), activeColor: kLacivert,
            onChanged: (v) { setState(() => _tMs = v); _takipEt(); })),
        Text(_saat(toplam), style: TextStyle(fontSize: 12, color: kGriYazi, fontFeatures: const [FontFeature.tabularFigures()])),
      ]),
    ])));
  }

  String _saat(int sn) => '${(sn ~/ 3600).toString()}:${((sn % 3600) ~/ 60).toString().padLeft(2, '0')}:${(sn % 60).toString().padLeft(2, '0')}';

  /// Oynatma anındaki değerler.
  Widget _anlik(BuildContext c) {
    final s = m(c);
    final (i, f) = _konumIdx(_tMs);
    final hiz = _ara(i, f, 'hiz');
    final yuk = _ara(i, f, 'yukseklik').isNaN ? _ara(i, f, 'irtifa') : _ara(i, f, 'yukseklik');
    final sic = _ara(i, f, 'sicaklik');
    final yakit = _ara(i, f, 'yakit_kalan');
    final saat = DateTime.fromMillisecondsSinceEpoch(_t0 + _tMs.round());
    var gidilen = 0.0;
    const d = Distance();
    for (var k = 1; k <= i && k < _iz.length; k++) { gidilen += d.as(LengthUnit.Meter, LatLng(_al(_iz[k - 1], 'lat'), _al(_iz[k - 1], 'lng')), LatLng(_al(_iz[k], 'lat'), _al(_iz[k], 'lng'))); }
    final ogeler = <(String, String)>[
      (s['ya_saat']!, DateFormat.Hms(uygulamaDili.value).format(saat)),
      (s['ya_hiz']!, hiz.isNaN ? '–' : '${hiz.round()} km/h'),
      (s['ya_gidilen']!, '${(gidilen / 1000).toStringAsFixed(1)} km'),
      (s['ya_yukseklik']!, yuk.isNaN || yuk == 0 ? '–' : '${yuk.round()} m'),
      (s['ya_sicaklik']!, sic.isNaN ? '–' : '${sic.toStringAsFixed(1)} °C'),
      (s['ya_yakit']!, yakit.isNaN ? '–' : '${yakit.toStringAsFixed(1)} $_birim'),
    ];
    return Card(child: Padding(padding: const EdgeInsets.all(12), child: Wrap(spacing: 18, runSpacing: 10, children: [
      for (final o in ogeler) SizedBox(width: 92, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(o.$1, style: TextStyle(color: kGriYazi, fontSize: 11)),
        Text(o.$2, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: c.yazi, fontFeatures: const [FontFeature.tabularFigures()])),
      ])),
    ])));
  }

  Widget _ozetIzgara(BuildContext c) {
    final s = m(c);
    final o = _o;
    final y = _y;
    final km = y.mesafeKm > 0 ? y.mesafeKm : o.mesafeKm;
    final tuketim = y.gercekTuketim > 0 ? y.gercekTuketim : o.tuketim;
    final birimFiyat = y.tahminiTuketim > 0 ? y.tahminiMaliyet / y.tahminiTuketim : 0.0;
    final gruplar = <(String, List<(String, String)>)>[
      (s['ya_bolum_yol']!, [
        (s['ist_toplam_km']!, '${km.toStringAsFixed(1)} km'),
        (s['ya_toplam_sure']!, _sure(y.sureSn > 0 ? y.sureSn : o.sureSn)),
        (s['ya_hareket_sure']!, _sure(o.hareketSn)),
        (s['ya_durma']!, '${o.durmaSayisi} ${s['ya_kez']}'),
        (s['ya_durma_sure']!, _sure(o.durmaSn)),
      ]),
      (s['ya_bolum_hiz']!, [
        (s['ya_ort_hiz']!, '${o.ortHizKmh.round()} km/h'),
        (s['ya_hareket_ort']!, '${o.hareketOrtHizKmh.round()} km/h'),
        (s['ist_azami_hiz']!, '${math.max(o.azamiHizKmh, y.azamiHizKmh).round()} km/h'),
        (s['ya_sert_hizlanma']!, '${o.sertHizlanma}'),
        (s['ya_sert_fren']!, '${o.sertFren}'),
        (s['ya_hiz_asim']!, _sure(o.hizAsimSn)),
      ]),
      (s['ya_bolum_yukseklik']!, [
        (s['ya_azami_irtifa']!, _m(o.azamiIrtifaM)),
        (s['ya_min_irtifa']!, _m(o.minIrtifaM)),
        (s['ya_bas_son_irtifa']!, '${_m(o.baslangicIrtifaM)} → ${_m(o.bitisIrtifaM)}'),
        (s['ya_tirmanis']!, '↗ ${o.tirmanisM.round()} m'),
        (s['ya_inis']!, '↘ ${o.inisM.round()} m'),
        (s['ya_azami_egim']!, '%${o.azamiEgimYuzde.toStringAsFixed(1)}'),
      ]),
      (s['ya_bolum_hava']!, [
        (s['ya_sicaklik_aralik']!, o.sicaklikMin == null ? '–' : '${_c(o.sicaklikMin)} / ${_c(o.sicaklikMax)}'),
        (s['ya_sicaklik_degisim']!, o.sicaklikBas == null ? '–' : '${_c(o.sicaklikBas)} → ${_c(o.sicaklikSon)}'),
      ]),
      (s['ya_bolum_yakit']!, [
        (s['ya_toplam_tuketim']!, '${tuketim.toStringAsFixed(2)} $_birim'),
        (s['ist_ort_tuketim']!, km > 0.2 ? '${(tuketim / km * 100).toStringAsFixed(1)} $_birim/100' : '–'),
        (s['ya_yakit_bas_son']!, '${y.yakitBaslangic.toStringAsFixed(1)} → ${(y.yakitBitis > 0 ? y.yakitBitis : o.yakitSon).toStringAsFixed(1)} $_birim'),
        (s['ist_maliyet']!, birimFiyat > 0 ? '${(tuketim * birimFiyat).toStringAsFixed(0)} ₺' : '–'),
      ]),
    ];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final g in gruplar) Padding(padding: const EdgeInsets.only(bottom: 10), child: SizedBox(width: double.infinity, child: Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(g.$1, style: Theme.of(c).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(height: 10),
        Wrap(spacing: 18, runSpacing: 12, children: [
          for (final k in g.$2) SizedBox(width: 140, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(k.$1, style: TextStyle(color: kGriYazi, fontSize: 12)),
            Text(k.$2, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: c.yazi)),
          ])),
        ]),
      ]))))),
    ]);
  }

  /// Zamana göre çizgi grafik; oynatma anı dikey çizgiyle işaretli. En çok 600 nokta (seyreltilir).
  Widget _grafik(BuildContext c, String baslik, String alan, String birim, Color renk, {bool sifirdan = false, String? yedek}) {
    final adim = math.max(1, _iz.length ~/ 600);
    final spots = <FlSpot>[];
    for (var i = 0; i < _iz.length; i += adim) {
      var v = _al(_iz[i], alan);
      if ((v.isNaN || (alan == 'yukseklik' && v == 0)) && yedek != null) v = _al(_iz[i], yedek);
      if (v.isNaN || (yedek != null && v == 0)) continue;
      spots.add(FlSpot(((_iz[i]['zaman'] as int) - _t0) / 60000, v));
    }
    if (spots.length < 2) return const SizedBox.shrink();
    final enAz = spots.map((e) => e.y).reduce(math.min), enCok = spots.map((e) => e.y).reduce(math.max);
    final pay = math.max(1.0, (enCok - enAz) * 0.1);
    return Padding(padding: const EdgeInsets.only(bottom: 12), child: Card(child: Padding(padding: const EdgeInsets.fromLTRB(12, 12, 16, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('$baslik ($birim)', style: Theme.of(c).textTheme.titleSmall),
      const SizedBox(height: 10),
      SizedBox(height: 150, child: LineChart(LineChartData(
        minY: sifirdan ? 0 : enAz - pay, maxY: enCok + pay,
        lineBarsData: [LineChartBarData(spots: spots, color: renk, barWidth: 2, dotData: const FlDotData(show: false), belowBarData: BarAreaData(show: true, color: renk.withValues(alpha: .10)))],
        extraLinesData: ExtraLinesData(verticalLines: [VerticalLine(x: _tMs / 60000, color: c.yazi.withValues(alpha: .55), strokeWidth: 1.5)]),
        lineTouchData: const LineTouchData(enabled: false),
        titlesData: FlTitlesData(topTitles: const AxisTitles(), rightTitles: const AxisTitles(),
            leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 40, getTitlesWidget: (v, meta) => Text(meta.formattedValue, style: TextStyle(color: kGriYazi, fontSize: 10)))),
            bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 22, getTitlesWidget: (v, meta) => Text('${v.round()} dk', style: TextStyle(color: kGriYazi, fontSize: 10))))),
        gridData: FlGridData(drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: c.yazi.withValues(alpha: .08), strokeWidth: 1)),
        borderData: FlBorderData(show: false),
      ), duration: Duration.zero)),
    ]))));
  }

  Widget _tahminGercek(BuildContext c) {
    final s = m(c);
    final y = _y;
    final gercek = y.gercekTuketim > 0 ? y.gercekTuketim : _o.tuketim;
    if (y.tahminiTuketim <= 0 && gercek <= 0) return const SizedBox.shrink();
    return Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(s['ist_tahmin_gercek']!, style: Theme.of(c).textTheme.titleSmall),
      const SizedBox(height: 12),
      SizedBox(height: 130, child: BarChart(BarChartData(
        barGroups: [
          BarChartGroupData(x: 0, barRods: [BarChartRodData(toY: y.tahminiTuketim, color: const Color(0xFF8FA2FF), width: 36, borderRadius: BorderRadius.circular(4))]),
          BarChartGroupData(x: 1, barRods: [BarChartRodData(toY: gercek, color: kVurgu, width: 36, borderRadius: BorderRadius.circular(4))]),
        ],
        titlesData: FlTitlesData(topTitles: const AxisTitles(), rightTitles: const AxisTitles(),
            leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 36, getTitlesWidget: (v, meta) => Text(meta.formattedValue, style: TextStyle(color: kGriYazi, fontSize: 10)))),
            bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, getTitlesWidget: (v, _) => Text(v == 0 ? '${s['ist_tahmin']} ${y.tahminiTuketim.toStringAsFixed(1)} $_birim' : '${s['ist_gercek']} ${gercek.toStringAsFixed(1)} $_birim', style: TextStyle(color: kGriYazi, fontSize: 11))))),
        gridData: FlGridData(drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: c.yazi.withValues(alpha: .08), strokeWidth: 1)), borderData: FlBorderData(show: false),
      ))),
    ])));
  }

  /// Open-Meteo'dan gelen tüm meteoroloji kayıtları: özet + kayıt listesi (rota tahmini ve yolda anlık).
  Widget _meteoroloji(BuildContext c) {
    final s = m(c);
    final anlik = _hava.where((h) => h['tur'] == 'anlik').toList();
    final rota = _hava.where((h) => h['tur'] == 'rota').toList();
    final l = anlik.isNotEmpty ? anlik : rota;
    double? enAz(String k) { final v = [for (final h in l) if (h[k] != null) (h[k] as num).toDouble()]; return v.isEmpty ? null : v.reduce(math.min); }
    double? enCok(String k) { final v = [for (final h in l) if (h[k] != null) (h[k] as num).toDouble()]; return v.isEmpty ? null : v.reduce(math.max); }
    final durumlar = {for (final h in _hava) if (h['hava_kodu'] != null) s[HavaServisi.kodAnahtari((h['hava_kodu'] as num).round())] ?? ''}..remove('');
    String f(double? v, String b, [int k = 0]) => v == null ? '–' : '${v.toStringAsFixed(k)} $b';
    final ozet = <(String, String)>[
      (s['met_kayit']!, '${rota.length} ${s['met_rota']} · ${anlik.length} ${s['met_yolda']}'),
      (s['ya_sicaklik_aralik']!, '${f(enAz('sicaklik'), '°C', 1)} / ${f(enCok('sicaklik'), '°C', 1)}'),
      (s['met_yol_sicaklik']!, '${f(enAz('yol_sicaklik'), '°C', 1)} / ${f(enCok('yol_sicaklik'), '°C', 1)}'),
      (s['met_ruzgar_azami']!, f(enCok('ruzgar'), 'km/h')),
      (s['met_yagis_azami']!, f(enCok('yagis'), 'mm/sa', 1)),
      (s['met_kar_azami']!, f(enCok('kar'), 'cm/sa', 1)),
      (s['met_gorus_en_az']!, enAz('gorus') == null ? '–' : '${(enAz('gorus')! / 1000).toStringAsFixed(1)} km'),
      (s['met_bulut']!, '${f(enAz('bulut'), '%')} – ${f(enCok('bulut'), '%')}'),
    ];
    final df = DateFormat.Hm(uygulamaDili.value);
    return SizedBox(width: double.infinity, child: Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(s['met_baslik']!, style: Theme.of(c).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 10),
      Wrap(spacing: 18, runSpacing: 12, children: [
        for (final k in ozet) SizedBox(width: 140, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k.$1, style: TextStyle(color: kGriYazi, fontSize: 12)),
          Text(k.$2, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: c.yazi)),
        ])),
      ]),
      if (durumlar.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Text('${s['met_durumlar']}: ${durumlar.join(', ')}', style: TextStyle(color: c.yazi))),
      const SizedBox(height: 12),
      Text(s['met_tum_kayitlar']!, style: TextStyle(color: kGriYazi, fontSize: 12, fontWeight: FontWeight.w700)),
      const SizedBox(height: 6),
      SingleChildScrollView(scrollDirection: Axis.horizontal, child: DataTable(
        headingRowHeight: 32, dataRowMinHeight: 30, dataRowMaxHeight: 34, columnSpacing: 14, horizontalMargin: 0,
        headingTextStyle: TextStyle(color: kGriYazi, fontSize: 11, fontWeight: FontWeight.w700),
        dataTextStyle: TextStyle(color: c.yazi, fontSize: 12),
        columns: [for (final k in ['met_k_tur', 'met_k_saat', 'met_k_km', 'ya_sicaklik', 'met_k_yol', 'met_k_yagis', 'met_k_kar', 'met_k_ruzgar', 'met_k_gorus', 'met_k_bulut', 'met_k_durum']) DataColumn(label: Text(s[k]!))],
        rows: [for (final h in _hava) DataRow(cells: [
          DataCell(Text(h['tur'] == 'rota' ? s['met_rota']! : s['met_yolda']!)),
          DataCell(Text(df.format(DateTime.fromMillisecondsSinceEpoch((h['tur'] == 'rota' ? h['gecerli_zaman'] : h['zaman']) as int)))),
          DataCell(Text(h['mesafe_km'] == null || h['tur'] != 'rota' ? '–' : (h['mesafe_km'] as num).toStringAsFixed(0))),
          DataCell(Text(f((h['sicaklik'] as num?)?.toDouble(), '°', 1))),
          DataCell(Text(f((h['yol_sicaklik'] as num?)?.toDouble(), '°', 1))),
          DataCell(Text(f((h['yagis'] as num?)?.toDouble(), 'mm', 1))),
          DataCell(Text(f((h['kar'] as num?)?.toDouble(), 'cm', 1))),
          DataCell(Text('${f((h['ruzgar'] as num?)?.toDouble(), 'km/h')} ${_yonAdi((h['ruzgar_yon'] as num?)?.toDouble())}')),
          DataCell(Text(h['gorus'] == null ? '–' : '${((h['gorus'] as num) / 1000).toStringAsFixed(1)} km')),
          DataCell(Text(f((h['bulut'] as num?)?.toDouble(), '%'))),
          DataCell(Text(h['hava_kodu'] == null ? '–' : (s[HavaServisi.kodAnahtari((h['hava_kodu'] as num).round())] ?? '–'))),
        ])],
      )),
      const SizedBox(height: 6),
      Text('Open-Meteo · CC BY 4.0', style: TextStyle(fontSize: 9, color: kGriYazi)),
    ]))));
  }

  String _yonAdi(double? d) {
    if (d == null) return '';
    return '${(d % 360).round()}°';   // rüzgârın geldiği yön (derece, dilden bağımsız)
  }

  /// GPS'ten gelen veriler: nokta sayısı, kaynak, doğruluk, boşluklar, cihazın hız verip vermediği.
  Widget _gpsBolumu(BuildContext c) {
    final s = m(c);
    final dog = [for (final r in _iz) if (r['dogruluk'] != null) (r['dogruluk'] as num).toDouble()];
    final kaynak = <String, int>{};
    for (final r in _iz) { final k = (r['kaynak'] as String?) ?? 'gps'; kaynak[k] = (kaynak[k] ?? 0) + 1; }
    var bosluk = 0;
    for (var i = 1; i < _iz.length; i++) { if ((_iz[i]['zaman'] as int) - (_iz[i - 1]['zaman'] as int) > 5000) bosluk++; }
    final hamHiz = _iz.where((r) => r['hiz_ham'] != null && (r['hiz_ham'] as num) > 0).length;
    final ogeler = <(String, String)>[
      (s['gps_nokta']!, '${_iz.length}'),
      (s['gps_kaynak']!, [for (final e in kaynak.entries) '${s['gps_k_${e.key}'] ?? e.key} ${e.value}'].join(' · ')),
      (s['gps_ort_dogruluk']!, dog.isEmpty ? '–' : '± ${(dog.reduce((a, b) => a + b) / dog.length).toStringAsFixed(1)} m'),
      (s['gps_en_kotu']!, dog.isEmpty ? '–' : '± ${dog.reduce(math.max).toStringAsFixed(0)} m'),
      (s['gps_bosluk']!, '$bosluk'),
      (s['gps_cihaz_hiz']!, _iz.isEmpty ? '–' : '%${(hamHiz / _iz.length * 100).round()}'),
    ];
    return SizedBox(width: double.infinity, child: Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(s['gps_baslik']!, style: Theme.of(c).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 10),
      Wrap(spacing: 18, runSpacing: 12, children: [
        for (final k in ogeler) SizedBox(width: 140, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k.$1, style: TextStyle(color: kGriYazi, fontSize: 12)),
          Text(k.$2, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: c.yazi)),
        ])),
      ]),
    ]))));
  }

  Future<void> _sil() async {
    final s = m(context);
    final evet = await showDialog<bool>(context: context, builder: (d) => AlertDialog(
      title: Text(s['ya_sil']!), content: Text(s['ya_sil_soru']!),
      actions: [TextButton(onPressed: () => Navigator.pop(d, false), child: Text(s['ya_vazgec']!)), FilledButton(style: FilledButton.styleFrom(backgroundColor: kKirmizi, minimumSize: const Size(80, 40)), onPressed: () => Navigator.pop(d, true), child: Text(s['ya_sil']!))],
    ));
    if (evet != true || _y.id == null) return;
    await YolculukDeposu.instance.sil(_y.id!);
    if (mounted) Navigator.of(context).pop(true);
  }
}

bool _yaKayitli = false;
void yolculukAyrintiMetinleri() {
  if (_yaKayitli) return;
  _yaKayitli = true;
  metinEkle({
    'tr': {'met_baslik': 'Meteoroloji (Open-Meteo)', 'met_kayit': 'Kayıt', 'met_rota': 'rota tahmini', 'met_yolda': 'yolda', 'met_yol_sicaklik': 'Yol yüzeyi sıcaklığı', 'met_ruzgar_azami': 'En güçlü rüzgâr', 'met_yagis_azami': 'En yoğun yağış', 'met_kar_azami': 'En yoğun kar', 'met_gorus_en_az': 'En düşük görüş', 'met_bulut': 'Bulutluluk', 'met_durumlar': 'Görülen hava durumları', 'met_tum_kayitlar': 'Tüm kayıtlar', 'met_k_tur': 'Tür', 'met_k_saat': 'Saat', 'met_k_km': 'km', 'met_k_yol': 'Yol', 'met_k_yagis': 'Yağış', 'met_k_kar': 'Kar', 'met_k_ruzgar': 'Rüzgâr', 'met_k_gorus': 'Görüş', 'met_k_bulut': 'Bulut', 'met_k_durum': 'Durum', 'gps_baslik': 'GPS verisi', 'gps_nokta': 'Kayıtlı nokta', 'gps_kaynak': 'Kaynak', 'gps_k_gps': 'GPS', 'gps_k_sim': 'sanal', 'gps_k_olu': 'tünel tahmini', 'gps_ort_dogruluk': 'Ortalama doğruluk', 'gps_en_kotu': 'En kötü doğruluk', 'gps_bosluk': 'Sinyal boşluğu (>5 sn)', 'gps_cihaz_hiz': 'Cihazın hız verdiği', 'ya_sil': 'Yolculuğu sil', 'ya_sil_soru': 'Bu yolculuk ve tüm iz noktaları silinsin mi? Geri alınamaz.', 'ya_vazgec': 'Vazgeç', 'ya_simulasyon': 'Sanal sürüş', 'ya_takip': 'Aracı takip et', 'ya_oynat': 'Oynat', 'ya_duraklat': 'Duraklat', 'ya_basa': 'Başa sar', 'ya_saat': 'Saat', 'ya_hiz': 'Hız', 'ya_gidilen': 'Gidilen', 'ya_yukseklik': 'Yükseklik', 'ya_sicaklik': 'Sıcaklık', 'ya_yakit': 'Kalan yakıt', 'ya_bolum_yol': 'Yol ve süre', 'ya_bolum_hiz': 'Hız ve sürüş', 'ya_bolum_yukseklik': 'İrtifa ve eğim', 'ya_bolum_hava': 'Sıcaklık', 'ya_bolum_yakit': 'Yakıt', 'ya_toplam_sure': 'Toplam süre', 'ya_hareket_sure': 'Hareket süresi', 'ya_durma': 'Durma', 'ya_kez': 'kez', 'ya_durma_sure': 'Durarak geçen', 'ya_ort_hiz': 'Ortalama hız', 'ya_hareket_ort': 'Hareket ortalaması', 'ya_sert_hizlanma': 'Sert hızlanma', 'ya_sert_fren': 'Sert fren', 'ya_hiz_asim': 'Hız sınırı aşımı', 'ya_azami_irtifa': 'En yüksek irtifa', 'ya_min_irtifa': 'En düşük irtifa', 'ya_bas_son_irtifa': 'Başlangıç → varış', 'ya_tirmanis': 'Toplam tırmanış', 'ya_inis': 'Toplam iniş', 'ya_azami_egim': 'En dik eğim', 'ya_sicaklik_aralik': 'En düşük / en yüksek', 'ya_sicaklik_degisim': 'Başlangıç → varış', 'ya_toplam_tuketim': 'Toplam tüketim', 'ya_yakit_bas_son': 'Depo: başlangıç → varış', 'ya_g_hiz': 'Hız değişimi', 'ya_g_yukseklik': 'Yükseklik profili', 'ya_g_sicaklik': 'Sıcaklık değişimi', 'ya_g_yakit': 'Kalan yakıt', 'ya_g_tuketim': 'Anlık tüketim'},
    'en': {'met_baslik': 'Weather (Open-Meteo)', 'met_kayit': 'Records', 'met_rota': 'route forecast', 'met_yolda': 'on the road', 'met_yol_sicaklik': 'Road surface temperature', 'met_ruzgar_azami': 'Strongest wind', 'met_yagis_azami': 'Heaviest rain', 'met_kar_azami': 'Heaviest snow', 'met_gorus_en_az': 'Lowest visibility', 'met_bulut': 'Cloud cover', 'met_durumlar': 'Weather seen', 'met_tum_kayitlar': 'All records', 'met_k_tur': 'Type', 'met_k_saat': 'Time', 'met_k_km': 'km', 'met_k_yol': 'Road', 'met_k_yagis': 'Rain', 'met_k_kar': 'Snow', 'met_k_ruzgar': 'Wind', 'met_k_gorus': 'Visibility', 'met_k_bulut': 'Cloud', 'met_k_durum': 'Condition', 'gps_baslik': 'GPS data', 'gps_nokta': 'Points recorded', 'gps_kaynak': 'Source', 'gps_k_gps': 'GPS', 'gps_k_sim': 'virtual', 'gps_k_olu': 'tunnel estimate', 'gps_ort_dogruluk': 'Average accuracy', 'gps_en_kotu': 'Worst accuracy', 'gps_bosluk': 'Signal gaps (>5 s)', 'gps_cihaz_hiz': 'Device gave speed', 'ya_sil': 'Delete trip', 'ya_sil_soru': 'Delete this trip and all its track points? This cannot be undone.', 'ya_vazgec': 'Cancel', 'ya_simulasyon': 'Virtual drive', 'ya_takip': 'Follow vehicle', 'ya_oynat': 'Play', 'ya_duraklat': 'Pause', 'ya_basa': 'Rewind', 'ya_saat': 'Time', 'ya_hiz': 'Speed', 'ya_gidilen': 'Driven', 'ya_yukseklik': 'Elevation', 'ya_sicaklik': 'Temperature', 'ya_yakit': 'Fuel left', 'ya_bolum_yol': 'Distance and time', 'ya_bolum_hiz': 'Speed and driving', 'ya_bolum_yukseklik': 'Altitude and grade', 'ya_bolum_hava': 'Temperature', 'ya_bolum_yakit': 'Fuel', 'ya_toplam_sure': 'Total time', 'ya_hareket_sure': 'Moving time', 'ya_durma': 'Stops', 'ya_kez': 'times', 'ya_durma_sure': 'Time stopped', 'ya_ort_hiz': 'Average speed', 'ya_hareket_ort': 'Moving average', 'ya_sert_hizlanma': 'Harsh acceleration', 'ya_sert_fren': 'Harsh braking', 'ya_hiz_asim': 'Over speed limit', 'ya_azami_irtifa': 'Highest altitude', 'ya_min_irtifa': 'Lowest altitude', 'ya_bas_son_irtifa': 'Start → arrival', 'ya_tirmanis': 'Total climb', 'ya_inis': 'Total descent', 'ya_azami_egim': 'Steepest grade', 'ya_sicaklik_aralik': 'Lowest / highest', 'ya_sicaklik_degisim': 'Start → arrival', 'ya_toplam_tuketim': 'Total consumption', 'ya_yakit_bas_son': 'Tank: start → arrival', 'ya_g_hiz': 'Speed changes', 'ya_g_yukseklik': 'Elevation profile', 'ya_g_sicaklik': 'Temperature changes', 'ya_g_yakit': 'Fuel left', 'ya_g_tuketim': 'Instant consumption'},
    'de': {'met_baslik': 'Wetter (Open-Meteo)', 'met_kayit': 'Einträge', 'met_rota': 'Routenprognose', 'met_yolda': 'unterwegs', 'met_yol_sicaklik': 'Fahrbahntemperatur', 'met_ruzgar_azami': 'Stärkster Wind', 'met_yagis_azami': 'Stärkster Regen', 'met_kar_azami': 'Stärkster Schnee', 'met_gorus_en_az': 'Geringste Sicht', 'met_bulut': 'Bewölkung', 'met_durumlar': 'Wetterlagen', 'met_tum_kayitlar': 'Alle Einträge', 'met_k_tur': 'Art', 'met_k_saat': 'Zeit', 'met_k_km': 'km', 'met_k_yol': 'Straße', 'met_k_yagis': 'Regen', 'met_k_kar': 'Schnee', 'met_k_ruzgar': 'Wind', 'met_k_gorus': 'Sicht', 'met_k_bulut': 'Wolken', 'met_k_durum': 'Lage', 'gps_baslik': 'GPS-Daten', 'gps_nokta': 'Gespeicherte Punkte', 'gps_kaynak': 'Quelle', 'gps_k_gps': 'GPS', 'gps_k_sim': 'virtuell', 'gps_k_olu': 'Tunnelschätzung', 'gps_ort_dogruluk': 'Ø Genauigkeit', 'gps_en_kotu': 'Schlechteste Genauigkeit', 'gps_bosluk': 'Signallücken (>5 s)', 'gps_cihaz_hiz': 'Gerät lieferte Tempo', 'ya_sil': 'Fahrt löschen', 'ya_sil_soru': 'Diese Fahrt und alle Spurpunkte löschen? Das kann nicht rückgängig gemacht werden.', 'ya_vazgec': 'Abbrechen', 'ya_simulasyon': 'Virtuelle Fahrt', 'ya_takip': 'Fahrzeug folgen', 'ya_oynat': 'Abspielen', 'ya_duraklat': 'Pause', 'ya_basa': 'Zum Anfang', 'ya_saat': 'Uhrzeit', 'ya_hiz': 'Tempo', 'ya_gidilen': 'Gefahren', 'ya_yukseklik': 'Höhe', 'ya_sicaklik': 'Temperatur', 'ya_yakit': 'Restkraftstoff', 'ya_bolum_yol': 'Strecke und Zeit', 'ya_bolum_hiz': 'Tempo und Fahrweise', 'ya_bolum_yukseklik': 'Höhe und Steigung', 'ya_bolum_hava': 'Temperatur', 'ya_bolum_yakit': 'Kraftstoff', 'ya_toplam_sure': 'Gesamtzeit', 'ya_hareket_sure': 'Fahrzeit', 'ya_durma': 'Stopps', 'ya_kez': 'mal', 'ya_durma_sure': 'Standzeit', 'ya_ort_hiz': 'Ø Tempo', 'ya_hareket_ort': 'Ø in Bewegung', 'ya_sert_hizlanma': 'Starkes Beschleunigen', 'ya_sert_fren': 'Starkes Bremsen', 'ya_hiz_asim': 'Über Tempolimit', 'ya_azami_irtifa': 'Höchster Punkt', 'ya_min_irtifa': 'Tiefster Punkt', 'ya_bas_son_irtifa': 'Start → Ziel', 'ya_tirmanis': 'Anstieg gesamt', 'ya_inis': 'Abstieg gesamt', 'ya_azami_egim': 'Steilste Steigung', 'ya_sicaklik_aralik': 'Tiefste / höchste', 'ya_sicaklik_degisim': 'Start → Ziel', 'ya_toplam_tuketim': 'Gesamtverbrauch', 'ya_yakit_bas_son': 'Tank: Start → Ziel', 'ya_g_hiz': 'Tempoverlauf', 'ya_g_yukseklik': 'Höhenprofil', 'ya_g_sicaklik': 'Temperaturverlauf', 'ya_g_yakit': 'Restkraftstoff', 'ya_g_tuketim': 'Momentanverbrauch'},
    'ru': {'met_baslik': 'Метеоданные (Open-Meteo)', 'met_kayit': 'Записи', 'met_rota': 'прогноз маршрута', 'met_yolda': 'в пути', 'met_yol_sicaklik': 'Температура дороги', 'met_ruzgar_azami': 'Сильнейший ветер', 'met_yagis_azami': 'Сильнейшие осадки', 'met_kar_azami': 'Сильнейший снег', 'met_gorus_en_az': 'Наименьшая видимость', 'met_bulut': 'Облачность', 'met_durumlar': 'Погодные условия', 'met_tum_kayitlar': 'Все записи', 'met_k_tur': 'Тип', 'met_k_saat': 'Время', 'met_k_km': 'км', 'met_k_yol': 'Дорога', 'met_k_yagis': 'Осадки', 'met_k_kar': 'Снег', 'met_k_ruzgar': 'Ветер', 'met_k_gorus': 'Видимость', 'met_k_bulut': 'Облака', 'met_k_durum': 'Условия', 'gps_baslik': 'Данные GPS', 'gps_nokta': 'Записано точек', 'gps_kaynak': 'Источник', 'gps_k_gps': 'GPS', 'gps_k_sim': 'виртуально', 'gps_k_olu': 'оценка в тоннеле', 'gps_ort_dogruluk': 'Средняя точность', 'gps_en_kotu': 'Худшая точность', 'gps_bosluk': 'Пропуски сигнала (>5 с)', 'gps_cihaz_hiz': 'Скорость от устройства', 'ya_sil': 'Удалить поездку', 'ya_sil_soru': 'Удалить эту поездку и все точки трека? Отменить нельзя.', 'ya_vazgec': 'Отмена', 'ya_simulasyon': 'Виртуальная поездка', 'ya_takip': 'Следить за авто', 'ya_oynat': 'Воспроизвести', 'ya_duraklat': 'Пауза', 'ya_basa': 'В начало', 'ya_saat': 'Время', 'ya_hiz': 'Скорость', 'ya_gidilen': 'Пройдено', 'ya_yukseklik': 'Высота', 'ya_sicaklik': 'Температура', 'ya_yakit': 'Остаток топлива', 'ya_bolum_yol': 'Путь и время', 'ya_bolum_hiz': 'Скорость и вождение', 'ya_bolum_yukseklik': 'Высота и уклон', 'ya_bolum_hava': 'Температура', 'ya_bolum_yakit': 'Топливо', 'ya_toplam_sure': 'Общее время', 'ya_hareket_sure': 'Время в движении', 'ya_durma': 'Остановки', 'ya_kez': 'раз', 'ya_durma_sure': 'Время стоянки', 'ya_ort_hiz': 'Средняя скорость', 'ya_hareket_ort': 'Средняя в движении', 'ya_sert_hizlanma': 'Резкие разгоны', 'ya_sert_fren': 'Резкие торможения', 'ya_hiz_asim': 'Превышение скорости', 'ya_azami_irtifa': 'Наибольшая высота', 'ya_min_irtifa': 'Наименьшая высота', 'ya_bas_son_irtifa': 'Старт → финиш', 'ya_tirmanis': 'Общий подъём', 'ya_inis': 'Общий спуск', 'ya_azami_egim': 'Наибольший уклон', 'ya_sicaklik_aralik': 'Мин. / макс.', 'ya_sicaklik_degisim': 'Старт → финиш', 'ya_toplam_tuketim': 'Общий расход', 'ya_yakit_bas_son': 'Бак: старт → финиш', 'ya_g_hiz': 'Изменение скорости', 'ya_g_yukseklik': 'Профиль высоты', 'ya_g_sicaklik': 'Изменение температуры', 'ya_g_yakit': 'Остаток топлива', 'ya_g_tuketim': 'Мгновенный расход'},
    'nl': {'met_baslik': 'Weer (Open-Meteo)', 'met_kayit': 'Records', 'met_rota': 'routeverwachting', 'met_yolda': 'onderweg', 'met_yol_sicaklik': 'Wegdektemperatuur', 'met_ruzgar_azami': 'Sterkste wind', 'met_yagis_azami': 'Zwaarste regen', 'met_kar_azami': 'Zwaarste sneeuw', 'met_gorus_en_az': 'Laagste zicht', 'met_bulut': 'Bewolking', 'met_durumlar': 'Gezien weer', 'met_tum_kayitlar': 'Alle records', 'met_k_tur': 'Soort', 'met_k_saat': 'Tijd', 'met_k_km': 'km', 'met_k_yol': 'Weg', 'met_k_yagis': 'Regen', 'met_k_kar': 'Sneeuw', 'met_k_ruzgar': 'Wind', 'met_k_gorus': 'Zicht', 'met_k_bulut': 'Wolken', 'met_k_durum': 'Toestand', 'gps_baslik': 'GPS-gegevens', 'gps_nokta': 'Opgeslagen punten', 'gps_kaynak': 'Bron', 'gps_k_gps': 'GPS', 'gps_k_sim': 'virtueel', 'gps_k_olu': 'tunnelschatting', 'gps_ort_dogruluk': 'Gem. nauwkeurigheid', 'gps_en_kotu': 'Slechtste nauwkeurigheid', 'gps_bosluk': 'Signaalgaten (>5 s)', 'gps_cihaz_hiz': 'Apparaat gaf snelheid', 'ya_sil': 'Rit verwijderen', 'ya_sil_soru': 'Deze rit en alle trackpunten verwijderen? Dit kan niet ongedaan worden.', 'ya_vazgec': 'Annuleren', 'ya_simulasyon': 'Virtuele rit', 'ya_takip': 'Voertuig volgen', 'ya_oynat': 'Afspelen', 'ya_duraklat': 'Pauzeren', 'ya_basa': 'Naar begin', 'ya_saat': 'Tijd', 'ya_hiz': 'Snelheid', 'ya_gidilen': 'Gereden', 'ya_yukseklik': 'Hoogte', 'ya_sicaklik': 'Temperatuur', 'ya_yakit': 'Brandstof over', 'ya_bolum_yol': 'Afstand en tijd', 'ya_bolum_hiz': 'Snelheid en rijstijl', 'ya_bolum_yukseklik': 'Hoogte en helling', 'ya_bolum_hava': 'Temperatuur', 'ya_bolum_yakit': 'Brandstof', 'ya_toplam_sure': 'Totale tijd', 'ya_hareket_sure': 'Rijtijd', 'ya_durma': 'Stops', 'ya_kez': 'keer', 'ya_durma_sure': 'Stilstand', 'ya_ort_hiz': 'Gem. snelheid', 'ya_hareket_ort': 'Gem. tijdens rijden', 'ya_sert_hizlanma': 'Hard optrekken', 'ya_sert_fren': 'Hard remmen', 'ya_hiz_asim': 'Boven limiet', 'ya_azami_irtifa': 'Hoogste punt', 'ya_min_irtifa': 'Laagste punt', 'ya_bas_son_irtifa': 'Start → aankomst', 'ya_tirmanis': 'Totale stijging', 'ya_inis': 'Totale daling', 'ya_azami_egim': 'Steilste helling', 'ya_sicaklik_aralik': 'Laagste / hoogste', 'ya_sicaklik_degisim': 'Start → aankomst', 'ya_toplam_tuketim': 'Totaal verbruik', 'ya_yakit_bas_son': 'Tank: start → aankomst', 'ya_g_hiz': 'Snelheidsverloop', 'ya_g_yukseklik': 'Hoogteprofiel', 'ya_g_sicaklik': 'Temperatuurverloop', 'ya_g_yakit': 'Brandstof over', 'ya_g_tuketim': 'Momentaan verbruik'},
  });
}
