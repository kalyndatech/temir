import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../tema/tema.dart';

/// 2D haritada konum simgesi: 3D görünümlü, havada süzülen üçgen ok (Serkan 30 Kas 2026).
/// Sol yüz açık, sağ yüz koyu lacivert (sırt çizgisiyle eğimli yüzey hissi), beyaz kenar; altında yumuşak gölge.
/// Ok hafifçe yükselip alçalır; gölge buna göre küçülür/büyür. [aciRad] ekrana göre yön (0 = yukarı, saat yönünde).
class YuzenOk extends StatefulWidget {
  final double aciRad;
  final bool gece;
  const YuzenOk({super.key, required this.aciRad, this.gece = false});
  @override
  State<YuzenOk> createState() => _YuzenOkState();
}

class _YuzenOkState extends State<YuzenOk> with SingleTickerProviderStateMixin {
  late final AnimationController _a = AnimationController(vsync: this, duration: const Duration(milliseconds: 1700))..repeat(reverse: true);

  @override
  void dispose() { _a.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: _a,
        builder: (_, _) => CustomPaint(painter: _OkBoyaci(aci: widget.aciRad, yukseklik: Curves.easeInOut.transform(_a.value), gece: widget.gece)),
      );
}

class _OkBoyaci extends CustomPainter {
  final double aci, yukseklik;   // yukseklik 0…1 (süzülme)
  final bool gece;
  _OkBoyaci({required this.aci, required this.yukseklik, required this.gece});

  @override
  void paint(Canvas c, Size s) {
    final merkez = Offset(s.width / 2, s.height / 2);
    final r = math.min(s.width, s.height) * 0.36;
    final kalkis = 5.0 + 4.0 * yukseklik;   // gölgeden yükseklik (px)

    // gölge: zeminde, yön bağımsız yumuşak elips; ok yükseldikçe küçülür ve soluklaşır
    final golge = Paint()
      ..color = kLacivert.withValues(alpha: gece ? 0.55 : 0.32 - 0.10 * yukseklik)
      ..maskFilter = MaskFilter.blur(BlurStyle.normal, 4 + 2 * yukseklik);
    c.drawOval(Rect.fromCenter(center: merkez.translate(0, r * 0.55), width: r * (1.75 - 0.25 * yukseklik), height: r * (0.62 - 0.08 * yukseklik)), golge);

    c.save();
    c.translate(merkez.dx, merkez.dy - kalkis);
    c.rotate(aci);
    // üçgen ok: uç (0,-1), sağ kanat, iç çentik, sol kanat
    final uc = Offset(0, -r), sag = Offset(r * 0.78, r * 0.82), centik = Offset(0, r * 0.40), sol = Offset(-r * 0.78, r * 0.82);
    final tum = Path()..moveTo(uc.dx, uc.dy)..lineTo(sag.dx, sag.dy)..lineTo(centik.dx, centik.dy)..lineTo(sol.dx, sol.dy)..close();
    // dış beyaz kenar (kalın) — haritada her zeminde seçilsin
    c.drawPath(tum, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = r * 0.22..strokeJoin = StrokeJoin.round);
    // sol yüz: ışık alan (açık)
    final solYuz = Path()..moveTo(uc.dx, uc.dy)..lineTo(centik.dx, centik.dy)..lineTo(sol.dx, sol.dy)..close();
    c.drawPath(solYuz, Paint()..shader = const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF6E83F0), Color(0xFF3346B8)]).createShader(Rect.fromLTRB(-r, -r, 0, r)));
    // sağ yüz: gölgede (koyu lacivert)
    final sagYuz = Path()..moveTo(uc.dx, uc.dy)..lineTo(sag.dx, sag.dy)..lineTo(centik.dx, centik.dy)..close();
    c.drawPath(sagYuz, Paint()..shader = const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF2A3A9E), kLacivert]).createShader(Rect.fromLTRB(0, -r, r, r)));
    // sırt çizgisi (uçtan çentiğe) ve uç parıltısı
    c.drawLine(uc, centik, Paint()..color = Colors.white.withValues(alpha: .55)..strokeWidth = 1.4);
    c.drawCircle(uc.translate(0, r * 0.18), r * 0.07, Paint()..color = Colors.white.withValues(alpha: .7));
    c.restore();
  }

  @override
  bool shouldRepaint(_OkBoyaci o) => o.aci != aci || o.yukseklik != yukseklik || o.gece != gece;
}
