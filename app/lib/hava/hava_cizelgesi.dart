import 'dart:math' as math;

import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'hava_canli.dart';
import 'hava_servisi.dart';

/// Rota boyunca hava çizelgesi (Serkan 6 Ara 2026): yatay eksen = yol (başlangıç → varış). Üstte her noktaya tahmini varış
/// saati, ortada yol durumu şeridi (kuru / ıslak / kar / buz / sis) ve yağış sütunları, altta sıcaklık çizgisi ve hava adı.
/// [gidilenKm] verilirse araç konumu işaretlenir.
class HavaCizelgesi extends StatelessWidget {
  const HavaCizelgesi({super.key, required this.noktalar, required this.dil, this.gidilenKm, this.varis, this.ayrintili = false, this.onGit, this.baslikEk});
  /// Ayrıntı sayfasında bir olaya dokununca (haritada o noktaya gitmek için).
  final void Function(HavaNoktasi)? onGit;
  /// Başlık satırında "Varış" yerine gösterilecek ek (rota panelinde kalkış saati düğmesi).
  final Widget? baslikEk;
  final bool ayrintili;   // true: altında yol üzerindeki tüm hava olaylarının listesi (ayrıntı sayfası)
  final List<HavaNoktasi> noktalar;
  final String dil;
  final double? gidilenKm;
  final DateTime? varis;

  static Color durumRengi(String d) => switch (d) { 'kar' => const Color(0xFF8FB7E8), 'buzlanma' => kKirmizi, 'sis' => kGriYazi, 'islak' => kVurgu, _ => kYesil };

  @override
  Widget build(BuildContext context) {
    if (noktalar.length < 2) return const SizedBox.shrink();
    canliHavaMetinleri();
    final s = metin(dil);
    final c = Theme.of(context).brightness == Brightness.dark;
    final yazi = c ? Colors.white : kLacivert;
    final durumlar = <String>{for (final n in noktalar) n.yolDurumu};
    final olaylar = ayrintili ? hadiseler(noktalar, dil) : const <(HavaNoktasi, String)>[];
    final saat = DateFormat.Hm(dil);
    final govde = Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Expanded(child: Text(s['hava_yolda']!, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: yazi))),
        if (!ayrintili) Padding(padding: const EdgeInsets.only(right: 10), child: Text('${s['hava_cz_ayrinti']} ›', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: kVurgu))),
        if (baslikEk != null) baslikEk! else if (varis != null) Text('${s['hava_cz_varis']} ${DateFormat.Hm(dil).format(varis!)}', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: yazi)),
      ]),
      const SizedBox(height: 4),
      SizedBox(height: 113, width: double.infinity, child: CustomPaint(painter: _Cizim(noktalar, dil, gidilenKm, yazi, s))),
      Wrap(spacing: 10, children: [
        for (final d in const ['kuru', 'islak', 'kar', 'buzlanma', 'sis']) if (durumlar.contains(d)) Row(mainAxisSize: MainAxisSize.min, children: [
          Container(width: 10, height: 10, decoration: BoxDecoration(color: durumRengi(d), borderRadius: BorderRadius.circular(2))),
          const SizedBox(width: 4),
          Text(s['hava_cz_$d']!, style: TextStyle(fontSize: 11, color: yazi)),
        ]),
      ]),
      if (ayrintili) ...[
        const SizedBox(height: 12),
        Text(s['hava_cl_ozet']!, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: yazi)),
        const SizedBox(height: 4),
        _ozet(s, yazi),
        const SizedBox(height: 12),
        Text(s['hava_cz_hadise']!, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: yazi)),
        const SizedBox(height: 4),
        if (olaylar.isEmpty) Text(s['hava_cz_yok']!, style: TextStyle(color: yazi)),
        if (olaylar.isNotEmpty && onGit != null) Text('${s['hava_cl_haritada']} ›', style: TextStyle(fontSize: 11.5, color: kVurgu, fontWeight: FontWeight.w700)),
        for (final o in olaylar) InkWell(onTap: onGit == null ? null : () { Navigator.pop(context); onGit!(o.$1); }, child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(width: 6, height: 34, decoration: BoxDecoration(color: durumRengi(o.$1.yolDurumu == 'kuru' ? 'sis' : o.$1.yolDurumu), borderRadius: BorderRadius.circular(3))),
          const SizedBox(width: 8),
          SizedBox(width: 92, child: Text('${saat.format(o.$1.zaman)}\n${o.$1.mesafeKm.round()}. km', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: yazi, height: 1.25))),
          Expanded(child: Text(o.$2, style: TextStyle(fontSize: 13, color: yazi, height: 1.25))),
          if (onGit != null) Icon(Icons.chevron_right, size: 18, color: kGriYazi),
        ]))),
        // Serkan 7 Ara: "tüm rotadaki tüm meteorolojik hadiseler" — olay olsun olmasın her hava noktası
        const SizedBox(height: 14),
        Text(s['hava_cz_tum']!, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: yazi)),
        const SizedBox(height: 4),
        for (final n in noktalar) InkWell(onTap: onGit == null ? null : () { Navigator.pop(context); onGit!(n); }, child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(width: 6, height: 34, decoration: BoxDecoration(color: durumRengi(n.yolDurumu), borderRadius: BorderRadius.circular(3))),
          const SizedBox(width: 8),
          SizedBox(width: 92, child: Text('${saat.format(n.zaman)}\n${n.mesafeKm.round()}. km', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: yazi, height: 1.25))),
          Expanded(child: Text(noktaMetni(n, s), style: TextStyle(fontSize: 13, color: yazi, height: 1.25))),
          if (onGit != null) Icon(Icons.chevron_right, size: 18, color: kGriYazi),
        ]))),
      ],
    ]);
    if (ayrintili) return govde;
    return InkWell(onTap: () => ayrintiAc(context, noktalar: noktalar, dil: dil, gidilenKm: gidilenKm, varis: varis, onGit: onGit), child: govde);
  }

  /// Ayrıntı sayfası: çizelge + yol özeti + yol üzerindeki hava olayları (dokununca haritada oraya gider).
  static void ayrintiAc(BuildContext context, {required List<HavaNoktasi> noktalar, required String dil, double? gidilenKm, DateTime? varis, void Function(HavaNoktasi)? onGit}) {
    showModalBottomSheet<void>(context: context, showDragHandle: true, isScrollControlled: true, builder: (_) => SafeArea(child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
        child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16), child: HavaCizelgesi(noktalar: noktalar, dil: dil, gidilenKm: gidilenKm, varis: varis, ayrintili: true, onGit: onGit)))));
  }

  /// Yol özeti kutuları: sıcaklık aralığı, en şiddetli yağış ve olasılık, en kuvvetli rüzgâr, en düşük görüş, yerdeki en çok kar.
  Widget _ozet(Map<String, String> s, Color yazi) {
    double enB(double Function(HavaNoktasi) f) => noktalar.map(f).reduce(math.max);
    double enK(double Function(HavaNoktasi) f) => noktalar.map(f).reduce(math.min);
    final yagis = enB((n) => n.yagisMm), kar = enB((n) => n.karCm), ol = enB((n) => n.yagisOlasilik), ruzgar = enB((n) => n.ruzgarKmh), hamle = enB((n) => n.hamleKmh), gorus = enK((n) => n.gorusM), yerde = enB((n) => n.karKalinlikCm);
    Widget kutu(String ad, String deger) => Container(width: 158, padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7), decoration: BoxDecoration(border: Border.all(color: kGriYazi.withValues(alpha: .35)), borderRadius: BorderRadius.circular(10)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(ad, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: kGriYazi)), Text(deger, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: yazi))]));
    return Wrap(spacing: 8, runSpacing: 8, children: [
      kutu(s['hava_cl_sicaklik']!, '${enK((n) => n.sicaklikC).round()}° … ${enB((n) => n.sicaklikC).round()}°'),
      kutu(s['hava_cl_en_yagis']!, '${yagis.toStringAsFixed(1)} mm/h${ol >= 0 ? ' · %${ol.round()}' : ''}'),
      if (kar > 0.05) kutu(s['hava_cz_kar']!, '${kar.toStringAsFixed(1)} cm/h'),
      kutu(s['hava_cl_en_ruzgar']!, '${ruzgar.round()} km/h${hamle > ruzgar + 10 ? ' · ${s['hava_cz_hamle']} ${hamle.round()}' : ''}'),
      kutu(s['hava_cl_en_gorus']!, gorus >= 10000 ? '10+ km' : gorus >= 1000 ? '${(gorus / 1000).toStringAsFixed(1)} km' : '${gorus.round()} m'),
      if (yerde >= 1) kutu(s['hava_cl_en_kar']!, '${yerde.round()} cm'),
      kutu(s['hava_cl_risk']!, s['hava_cl_risk_${riskDuzeyi(havaRiski(noktalar))}']!),
    ]);
  }

  /// Bir hava noktasının tam özeti: hava adı, sıcaklık, yağış (miktar ve olasılık), yerdeki kar, rüzgâr/hamle, görüş, yol durumu.
  static String noktaMetni(HavaNoktasi n, Map<String, String> s) {
    final p = <String>['${s[HavaServisi.kodAnahtari(n.havaKodu)] ?? ''} ${n.sicaklikC.round()}°C'];
    final mm = n.karCm > 0.05 ? '${n.karCm.toStringAsFixed(1)} cm/h' : '${n.yagisMm.toStringAsFixed(1)} mm/h';
    p.add('${s['hava_cz_yagis']} $mm${n.yagisOlasilik >= 0 ? ' · %${n.yagisOlasilik.round()}' : ''}');
    if (n.karKalinlikCm >= 1) p.add('${s['hava_cz_kar']} ${s['hava_cz_yerde']} ${n.karKalinlikCm.round()} cm');
    p.add('${s['hava_ruzgar']} ${n.ruzgarKmh.round()} km/h${n.hamleKmh > n.ruzgarKmh + 10 ? ', ${s['hava_cz_hamle']} ${n.hamleKmh.round()}' : ''}');
    p.add('${s['hava_cz_gorus']} ${n.gorusM >= 10000 ? '10+ km' : n.gorusM >= 1000 ? '${(n.gorusM / 1000).toStringAsFixed(1)} km' : '${n.gorusM.round()} m'}');
    p.add(s['hava_cz_${n.yolDurumu}'] ?? '');
    return p.where((e) => e.trim().isNotEmpty).join(' · ');
  }

  /// Yol üzerindeki hava olayları (nokta, açıklama): yağmur/kar şiddeti ve olasılığı, yerdeki kar, buzlanma, sis (görüş),
  /// kuvvetli rüzgâr/hamle, fırtına. Olaysız noktalar listelenmez.
  static List<(HavaNoktasi, String)> hadiseler(List<HavaNoktasi> l, String dil) {
    final s = metin(dil);
    final out = <(HavaNoktasi, String)>[];
    for (final n in l) {
      final p = <String>[];
      final ol = n.yagisOlasilik >= 0 ? ' · %${n.yagisOlasilik.round()}' : '';
      if (n.karCm > 0.05) { p.add('${s[HavaServisi.kodAnahtari(n.havaKodu >= 71 ? n.havaKodu : 73)]} ${n.karCm.toStringAsFixed(1)} cm/h$ol'); }
      else if (n.yagisMm > 0.05) { p.add('${s[HavaServisi.kodAnahtari(n.havaKodu >= 51 ? n.havaKodu : 61)]} ${n.yagisMm.toStringAsFixed(1)} mm/h$ol'); }
      else if (n.yagisOlasilik >= 40) { p.add('${s['hava_cz_olasilik']} %${n.yagisOlasilik.round()}'); }
      if (n.karKalinlikCm >= 1) p.add('${s['hava_cz_kar']} ${s['hava_cz_yerde']} ${n.karKalinlikCm.round()} cm');
      if (n.yolDurumu == 'buzlanma') p.add(s['hava_uyari_buzlanma']!);
      if (n.gorusM < 1000) p.add('${s['hava_sis']}, ${s['hava_cz_gorus']} ${n.gorusM.round()} m');
      if (n.havaKodu >= 95) p.add(s['hava_firtina']!);
      if (n.ruzgarKmh >= 40 || n.hamleKmh >= 60) p.add('${s['hava_uyari_ruzgar']} ${n.ruzgarKmh.round()} km/h${n.hamleKmh > n.ruzgarKmh + 10 ? ', ${s['hava_cz_hamle']} ${n.hamleKmh.round()}' : ''}');
      if (p.isNotEmpty) out.add((n, '${p.join(' · ')} · ${n.sicaklikC.round()}°C'));
    }
    return out;
  }
}

class _Cizim extends CustomPainter {
  _Cizim(this.n, this.dil, this.gidilenKm, this.yazi, this.s);
  final List<HavaNoktasi> n;
  final String dil;
  final double? gidilenKm;
  final Color yazi;
  final Map<String, String> s;

  void _yaz(Canvas cv, String t, double x, double y, {double boy = 10, Color? renk, FontWeight kalin = FontWeight.w600, double enCok = 80, double w = 0}) {
    final tp = TextPainter(text: TextSpan(text: t, style: TextStyle(fontSize: boy, color: renk ?? yazi, fontWeight: kalin)), textDirection: ui.TextDirection.ltr, maxLines: 1, ellipsis: '…')..layout(maxWidth: enCok);
    tp.paint(cv, Offset((x - tp.width / 2).clamp(0, math.max(0, w - tp.width)), y));
  }

  @override
  void paint(Canvas cv, Size z) {
    final w = z.width, top = n.last.mesafeKm <= 0 ? 1.0 : n.last.mesafeKm;
    double x(double km) => km / top * w;
    const ySaat = 0.0, yOlasilik = 14.0, yYagisUst = 28.0, ySerit = 49.0, seritH = 10.0, ySicak0 = 64.0, sicakH = 22.0, yAd = 100.0;
    // yol durumu şeridi: iki nokta arası, orta noktada renk değişir
    for (var i = 0; i < n.length; i++) {
      final x0 = i == 0 ? 0.0 : x((n[i - 1].mesafeKm + n[i].mesafeKm) / 2), x1 = i == n.length - 1 ? w : x((n[i].mesafeKm + n[i + 1].mesafeKm) / 2);
      cv.drawRect(Rect.fromLTRB(x0, ySerit, x1 + 0.5, ySerit + seritH), Paint()..color = HavaCizelgesi.durumRengi(n[i].yolDurumu));
      // yağış sütunu (mm/sa; kar cm/sa ×4): en çok 8 mm = tam boy
      final mm = math.max(n[i].yagisMm, n[i].karCm * 4);
      if (mm > 0.05) {
        final h = (mm / 8).clamp(0.08, 1.0) * (ySerit - yYagisUst - 2);
        cv.drawRRect(RRect.fromRectAndRadius(Rect.fromLTRB(x0 + 2, ySerit - 1 - h, x1 - 2, ySerit - 1), const Radius.circular(2)), Paint()..color = (n[i].karCm > 0.1 ? const Color(0xFF8FB7E8) : kVurgu).withValues(alpha: 0.85));
      }
    }
    // sıcaklık çizgisi
    var enAz = n.map((e) => e.sicaklikC).reduce(math.min), enCok = n.map((e) => e.sicaklikC).reduce(math.max);
    if (enCok - enAz < 4) { final o = (enCok + enAz) / 2; enAz = o - 2; enCok = o + 2; }
    double ty(double t) => ySicak0 + sicakH - (t - enAz) / (enCok - enAz) * sicakH;
    final yol = Path();
    for (var i = 0; i < n.length; i++) { final px = x(n[i].mesafeKm), py = ty(n[i].sicaklikC); if (i == 0) { yol.moveTo(px, py); } else { yol.lineTo(px, py); } }
    cv.drawPath(yol, Paint()..color = yazi..style = PaintingStyle.stroke..strokeWidth = 2..strokeJoin = StrokeJoin.round);
    // etiketler: en çok ~5 nokta (baş, son ve aradakiler)
    final adet = math.min(n.length, math.max(2, (w / 74).floor()));
    final secili = <int>{for (var k = 0; k < adet; k++) (k * (n.length - 1) / (adet - 1)).round()};
    final saat = DateFormat.Hm(dil);
    for (final i in secili) {
      final px = x(n[i].mesafeKm);
      _yaz(cv, saat.format(n[i].zaman), px, ySaat, boy: 11, kalin: FontWeight.w800, w: w);
      if (n[i].yagisOlasilik >= 0) _yaz(cv, '%${n[i].yagisOlasilik.round()}', px, yOlasilik, boy: 10, kalin: FontWeight.w800, renk: n[i].yagisOlasilik >= 40 ? kVurgu : kGriYazi, w: w);
      cv.drawCircle(Offset(px, ty(n[i].sicaklikC)), 3, Paint()..color = yazi);
      _yaz(cv, '${n[i].sicaklikC.round()}°', px, ySicak0 + sicakH + 1, boy: 11, kalin: FontWeight.w800, w: w);
      _yaz(cv, s[HavaServisi.kodAnahtari(n[i].havaKodu)] ?? '', px, yAd, boy: 10, renk: kGriYazi, enCok: 72, w: w);
    }
    // araç konumu
    final g = gidilenKm;
    if (g != null) {
      final px = x(g.clamp(0, top));
      cv.drawRect(Rect.fromLTRB(0, ySerit, px, ySerit + seritH), Paint()..color = Colors.white.withValues(alpha: 0.55));
      cv.drawLine(Offset(px, yYagisUst), Offset(px, ySicak0 + sicakH), Paint()..color = yazi..strokeWidth = 2);
      cv.drawPath(Path()..moveTo(px - 6, ySerit - 8)..lineTo(px + 6, ySerit - 8)..lineTo(px, ySerit)..close(), Paint()..color = yazi);
    }
  }

  @override
  bool shouldRepaint(covariant _Cizim o) => o.n != n || o.gidilenKm != gidilenKm || o.yazi != yazi;
}
