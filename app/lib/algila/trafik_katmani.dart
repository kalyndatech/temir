import 'package:flutter/material.dart';

import '../dashcam/dashcam_servisi.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'trafik_izleyici.dart';

/// Kamera önizlemesinin üstünde tanınan nesnelerin kutusu ve "Araba · 18 m · 52 km/sa" etiketi.
/// Kutu rengi: yaklaşıp 2,5 sn içinde çarpışma riski → kırmızı; diğerleri Kalynda mavisi.
class TrafikKatmani extends StatelessWidget {
  const TrafikKatmani({super.key});
  @override
  Widget build(BuildContext context) {
    final s = m(context);
    return IgnorePointer(
      child: ValueListenableBuilder<List<YolNesnesi>>(
        valueListenable: DashcamServisi.instance.trafik,
        builder: (_, liste, _) => CustomPaint(painter: _Boyaci(liste, s), size: Size.infinite),
      ),
    );
  }
}

class _Boyaci extends CustomPainter {
  final List<YolNesnesi> liste;
  final Map<String, String> s;
  _Boyaci(this.liste, this.s);

  @override
  void paint(Canvas c, Size z) {
    for (final n in liste) {
      final k = n.kutu;
      final r = Rect.fromLTRB(k.x0 * z.width, k.y0 * z.height, k.x1 * z.width, k.y1 * z.height);
      final tehlike = n.carpismaSn != null && n.carpismaSn! < 2.5;
      final renk = tehlike ? kKirmizi : kVurgu;
      c.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(6)), Paint()..color = renk..style = PaintingStyle.stroke..strokeWidth = tehlike ? 3.5 : 2.2);
      final hiz = (n.hiz * 3.6).round();
      final metin = '${s['dc_tur_${n.tur}'] ?? n.tur} · ${n.ileri.round()} m${n.tur == 'yaya' ? '' : ' · ${s['dc_hiz']!.replaceAll('{v}', '${hiz < 0 ? -hiz : hiz}')}'}';
      final tp = TextPainter(text: TextSpan(text: metin, style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700)), textDirection: TextDirection.ltr)..layout(maxWidth: 220);
      final ust = (r.top - tp.height - 6).clamp(0.0, z.height - tp.height - 4);
      final zemin = Rect.fromLTWH(r.left.clamp(0.0, z.width - tp.width - 10), ust, tp.width + 10, tp.height + 4);
      c.drawRRect(RRect.fromRectAndRadius(zemin, const Radius.circular(5)), Paint()..color = tehlike ? kKirmizi : kLacivert);
      tp.paint(c, Offset(zemin.left + 5, zemin.top + 2));
    }
  }

  @override
  bool shouldRepaint(_Boyaci o) => o.liste != liste;
}
