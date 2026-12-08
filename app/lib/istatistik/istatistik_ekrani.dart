import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../arac/arac_deposu.dart';
import '../kayit/fis_okuma.dart';
import '../kayit/yolculuk_deposu.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import '../yakit/tuketim_modeli.dart';
import 'yolculuk_ayrinti.dart';
import 'yolculuk_ozeti.dart';

const _kAcikMavi = Color(0xFF8FA2FF);
const _kOrtaMavi = Color(0xFF4F6BDB);

enum _Donem { hafta, ay, yil, tumu }

/// İstatistik sekmesi: dönem + araç filtresi, KPI kartları, grafikler, yolculuk listesi.
class IstatistikEkrani extends StatefulWidget {
  const IstatistikEkrani({super.key});
  @override
  State<IstatistikEkrani> createState() => _IstatistikEkraniState();
}

class _IstatistikEkraniState extends State<IstatistikEkrani> {
  _Donem _donem = _Donem.ay;
  int? _aracId; // null = tümü
  Map<int, Arac> _araclar = const {};
  List<Yolculuk> _yolculuklar = const [];   // tümü (sanal sürüş dâhil; listede işaretli)
  List<Yolculuk> get _gercek => _yolculuklar.where((y) => !y.simulasyon).toList();   // toplamlar yalnız gerçek sürüşten
  List<Fis> _fisler = const [];
  List<Map<String, dynamic>> _iz = const [];
  bool _yukleniyor = true;

  @override
  void initState() { super.initState(); _metinleriKaydet(); yolculukAyrintiMetinleri(); _yukle(); }

  (DateTime, DateTime) get _aralik {
    final simdi = DateTime.now();
    final son = DateTime(simdi.year, simdi.month, simdi.day, 23, 59, 59);
    return switch (_donem) {
      _Donem.hafta => (son.subtract(const Duration(days: 6)).copyWith(hour: 0, minute: 0, second: 0), son),
      _Donem.ay => (DateTime(simdi.year, simdi.month - 1, simdi.day), son),
      _Donem.yil => (DateTime(simdi.year - 1, simdi.month, simdi.day), son),
      _Donem.tumu => (DateTime(2000), son),
    };
  }

  Future<void> _yukle() async {
    final (bas, son) = _aralik;
    final araclar = {for (final a in await AracDeposu.instance.hepsi()) a.id!: a};
    var y = (await YolculukDeposu.instance.aralik(bas, son, aracId: _aracId)).where((x) => x.bitis != null && x.mesafeKm >= 0.2).toList();
    // özeti olmayan eski/yeni yolculuklar: şimdi çıkar (durma, irtifa, sıcaklık …)
    if (y.any((x) => x.ozet.isEmpty && x.id != null)) {
      y = [for (final x in y) x.ozet.isEmpty && x.id != null ? (await YolculukDeposu.instance.ozetCikar(x.id!)) ?? x : x];
    }
    final f = await FisOkuma.instance.aralik(bas, son, aracId: _aracId);
    final iz = await YolculukDeposu.instance.izAralik(bas, son, aracId: _aracId);
    if (!mounted) return;
    setState(() { _araclar = araclar; _yolculuklar = y; _fisler = f; _iz = iz; _yukleniyor = false; });
  }

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    // Navigasyon Geçmişi (Serkan 1 Ara): tüm kayıtlar + tüm istatistikler tek bölümde, iki sekme
    return DefaultTabController(length: 2, child: Scaffold(
      appBar: AppBar(title: Text(s['gecmis_baslik']!), bottom: TabBar(
        labelColor: context.yazi, unselectedLabelColor: kGriYazi, indicatorColor: context.gece ? const Color(0xFF8FA2FF) : kLacivert,
        tabs: [Tab(text: s['gecmis_yolculuklar']), Tab(text: s['gecmis_istatistik'])],
      )),
      body: _yukleniyor ? const Center(child: CircularProgressIndicator()) : TabBarView(children: [
        // 1) Yolculuklar: filtre + arama + gün gün liste
        RefreshIndicator(onRefresh: _yukle, child: ListView(padding: const EdgeInsets.all(16), children: [
          _filtreler(context),
          const SizedBox(height: 10),
          TextField(onChanged: (v) => setState(() => _ara = v.trim().toLowerCase()), decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: s['gecmis_ara'])),
          const SizedBox(height: 12),
          if (_liste.isEmpty) Card(child: Padding(padding: const EdgeInsets.all(20), child: Text(s['ist_veri_yok']!, style: TextStyle(color: kGriYazi))))
          else for (final g in _gunGruplari()) ...[
            Padding(padding: const EdgeInsets.fromLTRB(4, 10, 4, 6), child: Text(g.$1, style: TextStyle(fontWeight: FontWeight.w800, color: context.yazi))),
            for (final y in g.$2) _yolculukSatiri(context, y),
          ],
        ])),
        // 2) İstatistikler: KPI + rekorlar + araç / hedef / zaman dilimi dökümleri + grafikler
        RefreshIndicator(onRefresh: _yukle, child: ListView(padding: const EdgeInsets.all(16), children: [
          _filtreler(context),
          const SizedBox(height: 16),
          _kpiIzgara(context),
          const SizedBox(height: 16),
          if (_yolculuklar.isEmpty) Card(child: Padding(padding: const EdgeInsets.all(20), child: Text(s['ist_veri_yok']!, style: TextStyle(color: kGriYazi)))) else ...[
            ..._ekIstatistikler(context),
            _grafikKart(context, s['ist_gunluk_km']!, _gunlukKm(context)),
            _grafikKart(context, s['ist_tuketim_trend']!, _tuketimTrend(context)),
            if (_fisler.length >= 2) _grafikKart(context, s['ist_fis_fiyat']!, _fisFiyat(context)),
            _grafikKart(context, s['ist_hava_tuketim']!, _havaTuketim(context)),
            if (_iz.isNotEmpty) _grafikKart(context, s['ist_isi_tablosu']!, _isiTablosu(context)),
          ],
        ])),
      ]),
    ));
  }

  String _ara = '';
  List<Yolculuk> get _liste => _ara.isEmpty ? _yolculuklar : _yolculuklar.where((y) =>
      '${y.hedefAd} ${y.aracAd} ${_araclar[y.aracId]?.ad ?? ''} ${_araclar[y.aracId]?.plaka ?? ''} ${y.havaOzeti}'.toLowerCase().contains(_ara)).toList();

  /// Gün başlığı → o günün yolculukları (yeniden eskiye).
  List<(String, List<Yolculuk>)> _gunGruplari() {
    final df = DateFormat.yMMMMEEEEd(uygulamaDili.value);
    final out = <(String, List<Yolculuk>)>[];
    for (final y in _liste) {
      final g = df.format(y.baslangic);
      if (out.isEmpty || out.last.$1 != g) { out.add((g, [y])); } else { out.last.$2.add(y); }
    }
    return out;
  }

  /// Ek istatistikler: rekorlar, araç bazında, en sık hedefler, gündüz/gece ve hafta içi/sonu, 100 km başına olaylar.
  List<Widget> _ekIstatistikler(BuildContext c) {
    final s = m(c);
    final l = _gercek;
    if (l.isEmpty) return const [];
    final o = {for (final y in l) y: y.ozet.isEmpty ? null : YolculukOzeti.fromMap(y.ozet)};
    Yolculuk enBuyuk(double Function(Yolculuk) f) => l.reduce((a, b) => f(a) >= f(b) ? a : b);
    String ad(Yolculuk y) => y.hedefAd.isEmpty ? DateFormat.MMMd(uygulamaDili.value).add_Hm().format(y.baslangic) : y.hedefAd;
    final km = l.fold<double>(0, (t, y) => t + y.mesafeKm);
    final durma = o.values.fold<int>(0, (t, x) => t + (x?.durmaSayisi ?? 0));
    final fren = o.values.fold<int>(0, (t, x) => t + (x?.sertFren ?? 0));
    final hizlanma = o.values.fold<int>(0, (t, x) => t + (x?.sertHizlanma ?? 0));
    final enUzun = enBuyuk((y) => y.mesafeKm), enHizli = enBuyuk((y) => y.azamiHizKmh), enUzunSure = enBuyuk((y) => y.sureSn.toDouble());
    final enTirmanis = enBuyuk((y) => o[y]?.tirmanisM ?? 0), enYuksek = enBuyuk((y) => o[y]?.azamiIrtifaM ?? -1e9);
    final ekonomik = l.where((y) => y.mesafeKm >= 2 && _tuketim(y) > 0).toList();
    final enAzTuketim = ekonomik.isEmpty ? null : ekonomik.reduce((a, b) => _tuketim(a) / a.mesafeKm <= _tuketim(b) / b.mesafeKm ? a : b);
    final rekorlar = <(String, String)>[
      (s['gi_en_uzun']!, '${enUzun.mesafeKm.toStringAsFixed(1)} km · ${ad(enUzun)}'),
      (s['gi_en_uzun_sure']!, '${_sure(enUzunSure.sureSn)} · ${ad(enUzunSure)}'),
      (s['gi_en_hizli']!, '${enHizli.azamiHizKmh.round()} km/h · ${ad(enHizli)}'),
      (s['gi_en_tirmanis']!, '↗ ${(o[enTirmanis]?.tirmanisM ?? 0).round()} m · ${ad(enTirmanis)}'),
      if (o[enYuksek]?.azamiIrtifaM != null) (s['ya_azami_irtifa']!, '${o[enYuksek]!.azamiIrtifaM!.round()} m · ${ad(enYuksek)}'),
      if (enAzTuketim != null) (s['gi_en_ekonomik']!, '${(_tuketim(enAzTuketim) / enAzTuketim.mesafeKm * 100).toStringAsFixed(1)} /100 · ${ad(enAzTuketim)}'),
    ];
    final genel = <(String, String)>[
      (s['gi_ort_yolculuk']!, '${(km / l.length).toStringAsFixed(1)} km · ${_sure((l.fold<int>(0, (t, y) => t + y.sureSn) / l.length).round())}'),
      (s['gi_durma_100']!, km > 0 ? (durma / km * 100).toStringAsFixed(1) : '–'),
      (s['gi_fren_100']!, km > 0 ? ((fren + hizlanma) / km * 100).toStringAsFixed(1) : '–'),
      (s['gi_gunduz_gece']!, () { final g = l.where((y) => y.baslangic.hour >= 7 && y.baslangic.hour < 20).fold<double>(0, (t, y) => t + y.mesafeKm); return '${g.toStringAsFixed(0)} / ${(km - g).toStringAsFixed(0)} km'; }()),
      (s['gi_haftaici_sonu']!, () { final h = l.where((y) => y.baslangic.weekday <= 5).fold<double>(0, (t, y) => t + y.mesafeKm); return '${h.toStringAsFixed(0)} / ${(km - h).toStringAsFixed(0)} km'; }()),
      (s['gi_kayitli_nokta']!, '${_iz.length}'),
    ];
    // araç bazında
    final araclar = <int, List<Yolculuk>>{};
    for (final y in l) { araclar.putIfAbsent(y.aracId, () => []).add(y); }
    // en sık hedefler
    final hedef = <String, int>{};
    for (final y in l) { if (y.hedefAd.isNotEmpty) hedef[y.hedefAd] = (hedef[y.hedefAd] ?? 0) + 1; }
    final sikHedef = hedef.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
    Widget kart(String baslik, List<Widget> icerik) => Padding(padding: const EdgeInsets.only(bottom: 12), child: SizedBox(width: double.infinity, child: Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(baslik, style: Theme.of(c).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800)), const SizedBox(height: 10), ...icerik,
        ])))));
    Widget satir((String, String) e) => Padding(padding: const EdgeInsets.only(bottom: 8), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(flex: 4, child: Text(e.$1, style: TextStyle(color: kGriYazi, fontSize: 13))),
          Expanded(flex: 6, child: Text(e.$2, style: TextStyle(fontWeight: FontWeight.w700, color: c.yazi))),
        ]));
    return [
      kart(s['gi_rekorlar']!, [for (final e in rekorlar) satir(e)]),
      kart(s['gi_genel']!, [for (final e in genel) satir(e)]),
      kart(s['gi_arac_bazinda']!, [
        for (final e in araclar.entries) () {
          final a = _araclar[e.key];
          final k = e.value.fold<double>(0, (t, y) => t + y.mesafeKm);
          final b = e.value.fold<double>(0, (t, y) => t + _tuketim(y));
          return satir(('${a?.ad ?? e.value.first.aracAd}${(a?.plaka ?? '').isEmpty ? '' : ' · ${a!.plaka}'}',
              '${e.value.length} · ${k.toStringAsFixed(1)} km · ${b.toStringAsFixed(1)} ${a?.yakit.birim ?? ''}${k > 0 ? ' · ${(b / k * 100).toStringAsFixed(1)}/100' : ''}'));
        }(),
      ]),
      if (sikHedef.isNotEmpty) kart(s['gi_sik_hedef']!, [for (final e in sikHedef.take(5)) satir((e.key, '${e.value} ${s['ya_kez']}'))]),
    ];
  }

  Widget _filtreler(BuildContext c) {
    final s = m(c);
    return Column(children: [
      SegmentedButton<_Donem>(
        segments: [for (final d in _Donem.values) ButtonSegment(value: d, label: Text(s['ist_${d.name}']!))],
        selected: {_donem}, showSelectedIcon: false,
        onSelectionChanged: (v) { setState(() => _donem = v.first); _yukle(); },
      ),
      const SizedBox(height: 8),
      DropdownButtonFormField<int?>(
        initialValue: _aracId, decoration: InputDecoration(labelText: s['ist_arac']),
        items: [DropdownMenuItem<int?>(value: null, child: Text(s['ist_tum_araclar']!)), for (final a in _araclar.values) DropdownMenuItem<int?>(value: a.id, child: Text(a.ad))],
        onChanged: (v) { setState(() => _aracId = v); _yukle(); },
      ),
    ]);
  }

  // ── KPI ─────────────────────────────────────────────────────────────────────

  double _tuketim(Yolculuk y) => y.gercekTuketim > 0 ? y.gercekTuketim : y.tahminiTuketim;

  Widget _kpiIzgara(BuildContext c) {
    final s = m(c);
    final _liste = _gercek;
    final km = _liste.fold<double>(0, (t, y) => t + y.mesafeKm);
    final sn = _liste.fold<int>(0, (t, y) => t + y.sureSn);
    final birim = _liste.fold<double>(0, (t, y) => t + _tuketim(y));
    final fisMaliyet = _fisler.fold<double>(0, (t, f) => t + f.toplam);
    final maliyet = fisMaliyet > 0 ? fisMaliyet : _liste.fold<double>(0, (t, y) => t + y.tahminiMaliyet);
    var co2 = 0.0;
    for (final y in _liste) { final a = _araclar[y.aracId]; if (a != null) co2 += _tuketim(y) * TuketimModeli.co2KgPerBirim(a.yakit); }
    final hizli = _liste.where((y) => y.ortHizKmh > 0).toList();
    final ortHiz = hizli.isEmpty ? 0.0 : hizli.fold<double>(0, (t, y) => t + y.ortHizKmh * y.mesafeKm) / math.max(0.01, hizli.fold<double>(0, (t, y) => t + y.mesafeKm));
    final azamiHiz = _liste.fold<double>(0, (t, y) => math.max(t, y.azamiHizKmh));
    final tekBirim = _aracId != null ? _araclar[_aracId]?.yakit.birim : (_araclar.values.map((a) => a.yakit.birim).toSet().length == 1 ? _araclar.values.first.yakit.birim : null);
    final nf = NumberFormat.decimalPattern(uygulamaDili.value);
    final kpi = <(String, String)>[
      (s['ist_toplam_km']!, '${nf.format(km.round())} km'),
      (s['ist_sure']!, _sure(sn)),
      (s['ist_ort_tuketim']!, km > 0 ? '${(birim / km * 100).toStringAsFixed(1)} ${tekBirim ?? ''}/100' : '–'),
      (s['ist_maliyet']!, '${nf.format(maliyet.round())} ₺'),
      ('₺/km', km > 0 ? (maliyet / km).toStringAsFixed(2) : '–'),
      ('CO₂', '${co2.toStringAsFixed(co2 < 10 ? 1 : 0)} kg'),
      (s['ist_ort_hiz']!, '${ortHiz.round()} km/h'),
      (s['ist_azami_hiz']!, '${azamiHiz.round()} km/h'),
      ...ozetKpi(c, _liste, tekBirim),
    ];
    return GridView.count(
      crossAxisCount: MediaQuery.sizeOf(c).width > 600 ? 4 : 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), childAspectRatio: 2.1, mainAxisSpacing: 8, crossAxisSpacing: 8,
      children: [for (final k in kpi) Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
        Text(k.$1, style: TextStyle(color: kGriYazi, fontSize: 12)),
        const SizedBox(height: 4),
        FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(k.$2, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: c.yazi))),
      ])))],
    );
  }

  /// Tüm yolculukların özetlerinden toplu değerler.
  List<(String, String)> ozetKpi(BuildContext c, List<Yolculuk> l, String? birim) {
    final s = m(c);
    final o = [for (final y in l) if (y.ozet.isNotEmpty) YolculukOzeti.fromMap(y.ozet)];
    double? enYuksek, enDusuk, sMin, sMax;
    var durma = 0, durmaSn = 0, hareket = 0, fren = 0, hizlanma = 0;
    var tirmanis = 0.0, inis = 0.0, yakit = 0.0;
    for (final x in o) {
      durma += x.durmaSayisi; durmaSn += x.durmaSn; hareket += x.hareketSn; fren += x.sertFren; hizlanma += x.sertHizlanma;
      tirmanis += x.tirmanisM; inis += x.inisM;
      if (x.azamiIrtifaM != null) enYuksek = math.max(enYuksek ?? -1e9, x.azamiIrtifaM!);
      if (x.minIrtifaM != null) enDusuk = math.min(enDusuk ?? 1e9, x.minIrtifaM!);
      if (x.sicaklikMin != null) sMin = math.min(sMin ?? 1e9, x.sicaklikMin!);
      if (x.sicaklikMax != null) sMax = math.max(sMax ?? -1e9, x.sicaklikMax!);
    }
    for (final y in l) { yakit += _tuketim(y); }
    return [
      (s['ist_yolculuk_sayisi']!, '${l.length}'),
      (s['ya_toplam_tuketim']!, '${yakit.toStringAsFixed(1)} ${birim ?? ''}'),
      (s['ya_hareket_sure']!, _sure(hareket)),
      (s['ya_durma']!, '$durma · ${_sure(durmaSn)}'),
      (s['ya_tirmanis']!, '↗ ${tirmanis.round()} m'),
      (s['ya_inis']!, '↘ ${inis.round()} m'),
      (s['ya_azami_irtifa']!, enYuksek == null ? '–' : '${enYuksek.round()} m'),
      (s['ya_min_irtifa']!, enDusuk == null ? '–' : '${enDusuk.round()} m'),
      (s['ya_sicaklik_aralik']!, sMin == null ? '–' : '${sMin.round()}° / ${sMax!.round()}°'),
      (s['ist_sert']!, '$hizlanma / $fren'),
    ];
  }

  String _sure(int sn) { final h = sn ~/ 3600, dk = (sn % 3600) ~/ 60; return h > 0 ? '$h sa $dk dk' : '$dk dk'; }

  Widget _grafikKart(BuildContext c, String baslik, Widget grafik) => Padding(padding: const EdgeInsets.only(bottom: 12), child: Card(child: Padding(padding: const EdgeInsets.fromLTRB(12, 12, 16, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(baslik, style: Theme.of(c).textTheme.titleSmall), const SizedBox(height: 12), SizedBox(height: 180, child: grafik),
      ]))));

  FlTitlesData _basliklar(BuildContext c, {required Widget Function(double) alt, bool sol = true}) => FlTitlesData(
        topTitles: const AxisTitles(), rightTitles: const AxisTitles(),
        bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 24, getTitlesWidget: (v, _) => Padding(padding: const EdgeInsets.only(top: 4), child: alt(v)))),
        leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: sol, reservedSize: 36, getTitlesWidget: (v, meta) => Text(meta.formattedValue, style: TextStyle(color: kGriYazi, fontSize: 10)))),
      );
  FlGridData _izgara(BuildContext c) => FlGridData(drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: c.yazi.withValues(alpha: .08), strokeWidth: 1));
  TextStyle get _eksenStil => TextStyle(color: kGriYazi, fontSize: 10);

  // ── grafikler ───────────────────────────────────────────────────────────────

  Widget _gunlukKm(BuildContext c) {
    final (bas, son) = _aralik;
    final gunSayisi = _donem == _Donem.tumu ? 30 : math.min(90, son.difference(bas).inDays + 1);
    final ilk = son.subtract(Duration(days: gunSayisi - 1)).copyWith(hour: 0, minute: 0, second: 0);
    final toplam = List<double>.filled(gunSayisi, 0);
    for (final y in _gercek) { final i = y.baslangic.difference(ilk).inDays; if (i >= 0 && i < gunSayisi) toplam[i] += y.mesafeKm; }
    final df = gunSayisi > 14 ? DateFormat.Md(uygulamaDili.value) : DateFormat.E(uygulamaDili.value);
    final adim = math.max(1, gunSayisi ~/ 7);
    return BarChart(BarChartData(
      barGroups: [for (var i = 0; i < gunSayisi; i++) BarChartGroupData(x: i, barRods: [BarChartRodData(toY: toplam[i], color: kVurgu, width: math.max(3, 180 / gunSayisi), borderRadius: BorderRadius.circular(2))])],
      titlesData: _basliklar(c, alt: (v) => v.toInt() % adim == 0 ? Text(df.format(ilk.add(Duration(days: v.toInt()))), style: _eksenStil) : const SizedBox()),
      gridData: _izgara(c), borderData: FlBorderData(show: false), barTouchData: BarTouchData(enabled: true),
    ));
  }

  Widget _tuketimTrend(BuildContext c) {
    final l = _gercek.where((y) => y.mesafeKm >= 2 && _tuketim(y) > 0).toList().reversed.toList();
    if (l.length < 2) return Center(child: Text(m(c)['ist_az_veri']!, style: TextStyle(color: kGriZi)));
    final spots = [for (var i = 0; i < l.length; i++) FlSpot(i.toDouble(), _tuketim(l[i]) / l[i].mesafeKm * 100)];
    final tahmin = [for (var i = 0; i < l.length; i++) if (l[i].tahminiTuketim > 0) FlSpot(i.toDouble(), l[i].tahminiTuketim / l[i].mesafeKm * 100)];
    final df = DateFormat.Md(uygulamaDili.value);
    return LineChart(LineChartData(
      lineBarsData: [
        LineChartBarData(spots: spots, isCurved: true, color: kVurgu, barWidth: 3, dotData: const FlDotData(show: false), belowBarData: BarAreaData(show: true, color: kVurgu.withValues(alpha: .12))),
        if (tahmin.length >= 2) LineChartBarData(spots: tahmin, isCurved: true, color: _kAcikMavi, barWidth: 2, dashArray: [6, 4], dotData: const FlDotData(show: false)),
      ],
      titlesData: _basliklar(c, alt: (v) { final i = v.toInt(); return i >= 0 && i < l.length && i % math.max(1, l.length ~/ 5) == 0 ? Text(df.format(l[i].baslangic), style: _eksenStil) : const SizedBox(); }),
      gridData: _izgara(c), borderData: FlBorderData(show: false), minY: 0,
    ));
  }

  Widget _fisFiyat(BuildContext c) {
    final l = _fisler.where((f) => f.birimFiyat > 0).toList();
    final spots = [for (var i = 0; i < l.length; i++) FlSpot(i.toDouble(), l[i].birimFiyat)];
    final df = DateFormat.Md(uygulamaDili.value);
    final minY = l.map((f) => f.birimFiyat).reduce(math.min), maxY = l.map((f) => f.birimFiyat).reduce(math.max);
    return LineChart(LineChartData(
      lineBarsData: [LineChartBarData(spots: spots, color: kYesil, barWidth: 3, dotData: const FlDotData(show: true))],
      titlesData: _basliklar(c, alt: (v) { final i = v.toInt(); return i >= 0 && i < l.length && i % math.max(1, l.length ~/ 5) == 0 ? Text(df.format(l[i].tarih), style: _eksenStil) : const SizedBox(); }),
      gridData: _izgara(c), borderData: FlBorderData(show: false), minY: (minY * 0.95).floorToDouble(), maxY: (maxY * 1.05).ceilToDouble(),
    ));
  }

  /// Hava özetinden kaba sınıf: kuru | yagisli | kar (5 dilde anahtar kelimeyle).
  static String _havaSinifi(String ozet) {
    final o = ozet.toLowerCase();
    if (RegExp(r'kar|snow|schnee|снег|sneeuw').hasMatch(o)) return 'kar';
    if (RegExp(r'yağmur|sağanak|çisel|rain|shower|drizzle|regen|schauer|niesel|дожд|ливень|морось|bui|motregen|ijzel|fırtına|thunder|gewitter|гроза|onweer').hasMatch(o)) return 'yagisli';
    return 'kuru';
  }

  Widget _havaTuketim(BuildContext c) {
    final s = m(c);
    final gruplar = {'kuru': <Yolculuk>[], 'yagisli': <Yolculuk>[], 'kar': <Yolculuk>[]};
    for (final y in _gercek) { if (y.mesafeKm >= 2 && _tuketim(y) > 0) gruplar[_havaSinifi(y.havaOzeti)]!.add(y); }
    final anahtarlar = gruplar.keys.toList();
    double ort(List<Yolculuk> l) => l.isEmpty ? 0 : l.fold<double>(0, (t, y) => t + _tuketim(y)) / l.fold<double>(0, (t, y) => t + y.mesafeKm) * 100;
    final renkler = [kYesil, kVurgu, _kOrtaMavi];
    return BarChart(BarChartData(
      barGroups: [for (var i = 0; i < anahtarlar.length; i++) BarChartGroupData(x: i, barRods: [BarChartRodData(toY: ort(gruplar[anahtarlar[i]]!), color: renkler[i], width: 28, borderRadius: BorderRadius.circular(4))])],
      titlesData: _basliklar(c, alt: (v) { final i = v.toInt(); return i >= 0 && i < anahtarlar.length ? Text('${s['ist_hava_${anahtarlar[i]}']} (${gruplar[anahtarlar[i]]!.length})', style: _eksenStil) : const SizedBox(); }),
      gridData: _izgara(c), borderData: FlBorderData(show: false),
    ));
  }

  /// Saat × gün ısı tablosu: iz noktası sayısı (sürüş yoğunluğu).
  Widget _isiTablosu(BuildContext c) {
    final sayim = List.generate(7, (_) => List<int>.filled(24, 0));
    var azami = 1;
    for (final n in _iz) {
      final t = DateTime.fromMillisecondsSinceEpoch(n['zaman'] as int);
      final v = ++sayim[t.weekday - 1][t.hour];
      if (v > azami) azami = v;
    }
    final gunler = DateFormat.E(uygulamaDili.value);
    final pazartesi = DateTime(2024, 1, 1); // Pazartesi
    return Column(children: [
      for (var g = 0; g < 7; g++) Expanded(child: Row(children: [
        SizedBox(width: 28, child: Text(gunler.format(pazartesi.add(Duration(days: g))), style: _eksenStil)),
        for (var h = 0; h < 24; h++) Expanded(child: Container(margin: const EdgeInsets.all(1), decoration: BoxDecoration(
          color: sayim[g][h] == 0 ? c.yazi.withValues(alpha: .05) : kVurgu.withValues(alpha: 0.2 + 0.8 * math.sqrt(sayim[g][h] / azami)),
          borderRadius: BorderRadius.circular(2),
        ))),
      ])),
      Row(children: [const SizedBox(width: 28), for (final h in [0, 6, 12, 18]) Expanded(flex: 6, child: Text('${h.toString().padLeft(2, '0')}:00', style: _eksenStil))]),
    ]);
  }

  Widget _yolculukSatiri(BuildContext c, Yolculuk y) {
    final a = _araclar[y.aracId];
    final df = DateFormat.MMMd(uygulamaDili.value).add_Hm();
    final birim = a?.yakit.birim ?? '';
    return Card(margin: const EdgeInsets.only(bottom: 8), child: ListTile(
      title: Text(y.hedefAd.isEmpty ? m(c)['ist_yolculuk']! : y.hedefAd, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text('${df.format(y.baslangic)} · ${y.mesafeKm.toStringAsFixed(1)} km · ${_sure(y.sureSn)}'
          '${y.ozet.isEmpty ? '' : ' · ${m(c)['ya_durma']} ${YolculukOzeti.fromMap(y.ozet).durmaSayisi}'}'
          '${y.havaOzeti.isEmpty ? '' : ' · ${y.havaOzeti}'}${y.simulasyon ? ' · ${m(c)['ya_simulasyon']}' : ''}'),
      trailing: Text('${_tuketim(y).toStringAsFixed(1)} $birim', style: TextStyle(fontWeight: FontWeight.w700, color: c.yazi)),
      onTap: () async { await Navigator.of(c).push(MaterialPageRoute(builder: (_) => YolculukAyrinti(yolculuk: y, arac: a))); _yukle(); },
    ));
  }
}

// ignore: non_constant_identifier_names
Color get kGriZi => kGriYazi;

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'gecmis_baslik': 'Navigasyon Geçmişi', 'gecmis_yolculuklar': 'Yolculuklar', 'gecmis_istatistik': 'İstatistikler', 'gecmis_ara': 'Hedef, araç, plaka ara', 'gi_rekorlar': 'Rekorlar', 'gi_en_uzun': 'En uzun yolculuk', 'gi_en_uzun_sure': 'En uzun süre', 'gi_en_hizli': 'En yüksek hız', 'gi_en_tirmanis': 'En çok tırmanış', 'gi_en_ekonomik': 'En ekonomik', 'gi_genel': 'Sürüş alışkanlıkları', 'gi_ort_yolculuk': 'Ortalama yolculuk', 'gi_durma_100': 'Durma / 100 km', 'gi_fren_100': 'Sert hızlanma + fren / 100 km', 'gi_gunduz_gece': 'Gündüz / gece', 'gi_haftaici_sonu': 'Hafta içi / hafta sonu', 'gi_kayitli_nokta': 'Kayıtlı GPS noktası', 'gi_arac_bazinda': 'Araç bazında', 'gi_sik_hedef': 'En sık gidilen yerler', 'ist_yolculuk_sayisi': 'Yolculuk', 'ist_sert': 'Sert hızlanma / fren', 'ist_hafta': 'Hafta', 'ist_ay': 'Ay', 'ist_yil': 'Yıl', 'ist_tumu': 'Tümü', 'ist_arac': 'Araç', 'ist_tum_araclar': 'Tüm araçlar', 'ist_toplam_km': 'Toplam yol', 'ist_sure': 'Süre', 'ist_ort_tuketim': 'Ort. tüketim', 'ist_maliyet': 'Yakıt maliyeti', 'ist_ort_hiz': 'Ort. hız', 'ist_azami_hiz': 'Azami hız', 'ist_veri_yok': 'Bu dönemde kayıtlı yolculuk yok. Navigasyonla sürdüğünde istatistikler burada birikir.', 'ist_az_veri': 'Trend için en az iki yolculuk gerekir.', 'ist_gunluk_km': 'Günlük km', 'ist_tuketim_trend': 'Tüketim trendi (çizgi: gerçek, kesik: tahmin)', 'ist_fis_fiyat': 'Fiş birim fiyatı', 'ist_hava_tuketim': 'Hava koşuluna göre tüketim (/100 km)', 'ist_isi_tablosu': 'Sürüş yoğunluğu: gün × saat', 'ist_hava_kuru': 'Kuru', 'ist_hava_yagisli': 'Yağışlı', 'ist_hava_kar': 'Kar', 'ist_yolculuklar': 'Yolculuklar', 'ist_yolculuk': 'Yolculuk', 'ist_hava': 'Hava', 'ist_tahmin_gercek': 'Tahmin ve gerçek tüketim', 'ist_tahmin': 'Tahmin', 'ist_gercek': 'Gerçek', 'ist_hiz_grafigi': 'Hız grafiği'},
    'en': {'gecmis_baslik': 'Navigation History', 'gecmis_yolculuklar': 'Trips', 'gecmis_istatistik': 'Statistics', 'gecmis_ara': 'Search destination, vehicle, plate', 'gi_rekorlar': 'Records', 'gi_en_uzun': 'Longest trip', 'gi_en_uzun_sure': 'Longest time', 'gi_en_hizli': 'Top speed', 'gi_en_tirmanis': 'Most climbing', 'gi_en_ekonomik': 'Most economical', 'gi_genel': 'Driving habits', 'gi_ort_yolculuk': 'Average trip', 'gi_durma_100': 'Stops / 100 km', 'gi_fren_100': 'Harsh accel. + braking / 100 km', 'gi_gunduz_gece': 'Day / night', 'gi_haftaici_sonu': 'Weekday / weekend', 'gi_kayitli_nokta': 'GPS points recorded', 'gi_arac_bazinda': 'By vehicle', 'gi_sik_hedef': 'Most visited places', 'ist_yolculuk_sayisi': 'Trips', 'ist_sert': 'Harsh accel. / braking', 'ist_hafta': 'Week', 'ist_ay': 'Month', 'ist_yil': 'Year', 'ist_tumu': 'All', 'ist_arac': 'Vehicle', 'ist_tum_araclar': 'All vehicles', 'ist_toplam_km': 'Distance', 'ist_sure': 'Time', 'ist_ort_tuketim': 'Avg. consumption', 'ist_maliyet': 'Fuel cost', 'ist_ort_hiz': 'Avg. speed', 'ist_azami_hiz': 'Max speed', 'ist_veri_yok': 'No trips in this period. Statistics build up here as you drive with navigation.', 'ist_az_veri': 'At least two trips are needed for a trend.', 'ist_gunluk_km': 'Daily km', 'ist_tuketim_trend': 'Consumption trend (solid: actual, dashed: estimate)', 'ist_fis_fiyat': 'Receipt unit price', 'ist_hava_tuketim': 'Consumption by weather (/100 km)', 'ist_isi_tablosu': 'Driving intensity: day × hour', 'ist_hava_kuru': 'Dry', 'ist_hava_yagisli': 'Rain', 'ist_hava_kar': 'Snow', 'ist_yolculuklar': 'Trips', 'ist_yolculuk': 'Trip', 'ist_hava': 'Weather', 'ist_tahmin_gercek': 'Estimated vs actual consumption', 'ist_tahmin': 'Estimate', 'ist_gercek': 'Actual', 'ist_hiz_grafigi': 'Speed chart'},
    'de': {'gecmis_baslik': 'Navigationsverlauf', 'gecmis_yolculuklar': 'Fahrten', 'gecmis_istatistik': 'Statistik', 'gecmis_ara': 'Ziel, Fahrzeug, Kennzeichen suchen', 'gi_rekorlar': 'Rekorde', 'gi_en_uzun': 'Längste Fahrt', 'gi_en_uzun_sure': 'Längste Dauer', 'gi_en_hizli': 'Höchsttempo', 'gi_en_tirmanis': 'Meiste Steigung', 'gi_en_ekonomik': 'Sparsamste', 'gi_genel': 'Fahrgewohnheiten', 'gi_ort_yolculuk': 'Ø Fahrt', 'gi_durma_100': 'Stopps / 100 km', 'gi_fren_100': 'Starkes Beschl. + Bremsen / 100 km', 'gi_gunduz_gece': 'Tag / Nacht', 'gi_haftaici_sonu': 'Werktag / Wochenende', 'gi_kayitli_nokta': 'Gespeicherte GPS-Punkte', 'gi_arac_bazinda': 'Nach Fahrzeug', 'gi_sik_hedef': 'Häufigste Ziele', 'ist_yolculuk_sayisi': 'Fahrten', 'ist_sert': 'Starkes Beschl. / Bremsen', 'ist_hafta': 'Woche', 'ist_ay': 'Monat', 'ist_yil': 'Jahr', 'ist_tumu': 'Alle', 'ist_arac': 'Fahrzeug', 'ist_tum_araclar': 'Alle Fahrzeuge', 'ist_toplam_km': 'Strecke', 'ist_sure': 'Zeit', 'ist_ort_tuketim': 'Ø Verbrauch', 'ist_maliyet': 'Kraftstoffkosten', 'ist_ort_hiz': 'Ø Geschwindigkeit', 'ist_azami_hiz': 'Höchstgeschw.', 'ist_veri_yok': 'Keine Fahrten in diesem Zeitraum. Statistiken entstehen hier, wenn du mit Navigation fährst.', 'ist_az_veri': 'Für einen Trend sind mindestens zwei Fahrten nötig.', 'ist_gunluk_km': 'Tägliche km', 'ist_tuketim_trend': 'Verbrauchstrend (durchgezogen: real, gestrichelt: Schätzung)', 'ist_fis_fiyat': 'Belegpreis pro Einheit', 'ist_hava_tuketim': 'Verbrauch nach Wetter (/100 km)', 'ist_isi_tablosu': 'Fahrintensität: Tag × Stunde', 'ist_hava_kuru': 'Trocken', 'ist_hava_yagisli': 'Regen', 'ist_hava_kar': 'Schnee', 'ist_yolculuklar': 'Fahrten', 'ist_yolculuk': 'Fahrt', 'ist_hava': 'Wetter', 'ist_tahmin_gercek': 'Geschätzter vs. realer Verbrauch', 'ist_tahmin': 'Schätzung', 'ist_gercek': 'Real', 'ist_hiz_grafigi': 'Geschwindigkeitsdiagramm'},
    'ru': {'gecmis_baslik': 'История навигации', 'gecmis_yolculuklar': 'Поездки', 'gecmis_istatistik': 'Статистика', 'gecmis_ara': 'Поиск: место, авто, номер', 'gi_rekorlar': 'Рекорды', 'gi_en_uzun': 'Самая длинная поездка', 'gi_en_uzun_sure': 'Самая долгая', 'gi_en_hizli': 'Макс. скорость', 'gi_en_tirmanis': 'Больше всего подъёма', 'gi_en_ekonomik': 'Самая экономичная', 'gi_genel': 'Стиль вождения', 'gi_ort_yolculuk': 'Средняя поездка', 'gi_durma_100': 'Остановки / 100 км', 'gi_fren_100': 'Резкие разгоны + торможения / 100 км', 'gi_gunduz_gece': 'День / ночь', 'gi_haftaici_sonu': 'Будни / выходные', 'gi_kayitli_nokta': 'Записано точек GPS', 'gi_arac_bazinda': 'По автомобилям', 'gi_sik_hedef': 'Частые места', 'ist_yolculuk_sayisi': 'Поездки', 'ist_sert': 'Резкий разгон / торм.', 'ist_hafta': 'Неделя', 'ist_ay': 'Месяц', 'ist_yil': 'Год', 'ist_tumu': 'Все', 'ist_arac': 'Автомобиль', 'ist_tum_araclar': 'Все автомобили', 'ist_toplam_km': 'Пробег', 'ist_sure': 'Время', 'ist_ort_tuketim': 'Средний расход', 'ist_maliyet': 'Расходы на топливо', 'ist_ort_hiz': 'Средняя скорость', 'ist_azami_hiz': 'Макс. скорость', 'ist_veri_yok': 'Нет поездок за этот период. Статистика накапливается при езде с навигацией.', 'ist_az_veri': 'Для тренда нужно минимум две поездки.', 'ist_gunluk_km': 'Км в день', 'ist_tuketim_trend': 'Тренд расхода (сплошная: факт, пунктир: прогноз)', 'ist_fis_fiyat': 'Цена за единицу по чекам', 'ist_hava_tuketim': 'Расход по погоде (/100 км)', 'ist_isi_tablosu': 'Интенсивность: день × час', 'ist_hava_kuru': 'Сухо', 'ist_hava_yagisli': 'Дождь', 'ist_hava_kar': 'Снег', 'ist_yolculuklar': 'Поездки', 'ist_yolculuk': 'Поездка', 'ist_hava': 'Погода', 'ist_tahmin_gercek': 'Прогноз и фактический расход', 'ist_tahmin': 'Прогноз', 'ist_gercek': 'Факт', 'ist_hiz_grafigi': 'График скорости'},
    'nl': {'gecmis_baslik': 'Navigatiegeschiedenis', 'gecmis_yolculuklar': 'Ritten', 'gecmis_istatistik': 'Statistieken', 'gecmis_ara': 'Zoek bestemming, voertuig, kenteken', 'gi_rekorlar': 'Records', 'gi_en_uzun': 'Langste rit', 'gi_en_uzun_sure': 'Langste duur', 'gi_en_hizli': 'Topsnelheid', 'gi_en_tirmanis': 'Meeste klimmen', 'gi_en_ekonomik': 'Zuinigste', 'gi_genel': 'Rijgewoonten', 'gi_ort_yolculuk': 'Gem. rit', 'gi_durma_100': 'Stops / 100 km', 'gi_fren_100': 'Hard optrekken + remmen / 100 km', 'gi_gunduz_gece': 'Dag / nacht', 'gi_haftaici_sonu': 'Werkdag / weekend', 'gi_kayitli_nokta': 'Opgeslagen GPS-punten', 'gi_arac_bazinda': 'Per voertuig', 'gi_sik_hedef': 'Meest bezochte plekken', 'ist_yolculuk_sayisi': 'Ritten', 'ist_sert': 'Hard optrekken / remmen', 'ist_hafta': 'Week', 'ist_ay': 'Maand', 'ist_yil': 'Jaar', 'ist_tumu': 'Alles', 'ist_arac': 'Voertuig', 'ist_tum_araclar': 'Alle voertuigen', 'ist_toplam_km': 'Afstand', 'ist_sure': 'Tijd', 'ist_ort_tuketim': 'Gem. verbruik', 'ist_maliyet': 'Brandstofkosten', 'ist_ort_hiz': 'Gem. snelheid', 'ist_azami_hiz': 'Max. snelheid', 'ist_veri_yok': 'Geen ritten in deze periode. Statistieken verschijnen hier als je met navigatie rijdt.', 'ist_az_veri': 'Voor een trend zijn minstens twee ritten nodig.', 'ist_gunluk_km': 'Km per dag', 'ist_tuketim_trend': 'Verbruikstrend (lijn: echt, streepjes: schatting)', 'ist_fis_fiyat': 'Bonprijs per eenheid', 'ist_hava_tuketim': 'Verbruik per weertype (/100 km)', 'ist_isi_tablosu': 'Rij-intensiteit: dag × uur', 'ist_hava_kuru': 'Droog', 'ist_hava_yagisli': 'Regen', 'ist_hava_kar': 'Sneeuw', 'ist_yolculuklar': 'Ritten', 'ist_yolculuk': 'Rit', 'ist_hava': 'Weer', 'ist_tahmin_gercek': 'Geschat vs. echt verbruik', 'ist_tahmin': 'Schatting', 'ist_gercek': 'Echt', 'ist_hiz_grafigi': 'Snelheidsgrafiek'},
  });
}
