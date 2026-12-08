import 'dart:math' as math;

import 'nesne_algilayici.dart';

/// Kamerada izlenen yol nesnesi: konum bizim araca göre (m), hız m/s.
class YolNesnesi {
  final int id;
  final String tur;          // araba, kamyon, otobus, motosiklet, bisiklet, yaya
  final double ileri, yanal; // ileri: önümüzde (m), yanal: sağa + (m)
  final double goreceli;     // mesafe değişimi (m/s): − yaklaşıyor, + uzaklaşıyor
  final double hiz;          // nesnenin yol boyunca hızı ≈ bizim hız + göreceli (m/s; karşı yönden gelen için negatif olabilir)
  final double? carpismaSn;  // yaklaşıyorsa çarpışmaya kalan süre
  final Tespit kutu;
  const YolNesnesi({required this.id, required this.tur, required this.ileri, required this.yanal, required this.goreceli, required this.hiz, required this.carpismaSn, required this.kutu});
  Map<String, dynamic> toMap() => {'id': id, 'tur': tur, 'ileri': _y(ileri), 'yanal': _y(yanal), 'goreceli': _y(goreceli), 'hiz': _y(hiz), 'ttc': carpismaSn == null ? null : _y(carpismaSn!)};
  static double _y(double v) => (v * 10).roundToDouble() / 10;
}

class _Iz {
  final int id;
  final int sinif;
  Tespit kutu;
  double mesafe, yanal;
  final List<(double t, double d)> gecmis = [];
  double sonGorulme;
  int gorulme = 1;
  _Iz(this.id, this.sinif, this.kutu, this.mesafe, this.yanal, this.sonGorulme);
}

/// Tespitleri karelerden kareye eşler, mesafe/yanal konum/hız çıkarır.
/// Tek kamera ile mesafe: nesnenin bilinen gerçek yüksekliği ve kameranın odak uzaklığından (iğne deliği modeli).
/// Telefon dik tutulurken yatay görüş ≈ 50°, yatay tutulurken ≈ 66° (tipik ana kamera; kalibrasyonla düzeltilebilir).
class TrafikIzleyici {
  static const _boy = {0: 1.70, 1: 1.65, 2: 1.50, 3: 1.45, 5: 3.10, 7: 3.20};   // m (bisiklet/motosiklet: sürücüyle)
  static const _en = {0: 0.55, 1: 0.65, 2: 1.80, 3: 0.80, 5: 2.55, 7: 2.50};
  static const _ad = {0: 'yaya', 1: 'bisiklet', 2: 'araba', 3: 'motosiklet', 5: 'otobus', 7: 'kamyon'};

  double dikFovDerece = 50, yatayFovDerece = 66;
  final _izler = <_Iz>[];
  int _sonId = 0;

  /// [oran]: dik görüntünün genişlik / yüksekliği (piksel); [bizimHiz] m/s; [t] saniye.
  List<YolNesnesi> guncelle(List<Tespit> tespitler, double oran, double bizimHiz, double t) {
    final fov = (oran < 1 ? dikFovDerece : yatayFovDerece) * math.pi / 180;
    final f = 0.5 / math.tan(fov / 2);          // odak uzaklığı, görüntü GENİŞLİĞİ biriminde
    final kullanildi = <_Iz>{};
    for (final d in tespitler) {
      final m = _mesafe(d, f, oran);
      if (m == null || m > 150) continue;
      final yanal = (d.cx - 0.5) / f * m;
      // eşleme: aynı sınıf, kutu örtüşmesi ya da yakın merkez
      _Iz? en; var enSkor = 0.0;
      for (final iz in _izler) {
        if (kullanildi.contains(iz) || iz.sinif != d.sinif && !(_arac(iz.sinif) && _arac(d.sinif))) continue;
        final s = _iou(iz.kutu, d) + (1 - math.min(1, (iz.kutu.cx - d.cx).abs() * 6)) * 0.2;
        if (s > enSkor) { enSkor = s; en = iz; }
      }
      if (en != null && enSkor > 0.25) {
        en.kutu = d;
        en.mesafe += (m - en.mesafe) * 0.45;      // yumuşatma
        en.yanal += (yanal - en.yanal) * 0.5;
        en.sonGorulme = t; en.gorulme++;
        en.gecmis.add((t, en.mesafe));
        en.gecmis.removeWhere((g) => t - g.$1 > 1.6);
        kullanildi.add(en);
      } else {
        final yeni = _Iz(++_sonId, d.sinif, d, m, yanal, t)..gecmis.add((t, m));
        _izler.add(yeni); kullanildi.add(yeni);
      }
    }
    _izler.removeWhere((iz) => t - iz.sonGorulme > 1.0);
    final sonuc = <YolNesnesi>[];
    for (final iz in _izler) {
      if (iz.gorulme < 2) continue;                // tek karelik yanlış tespit gösterilmez
      final g = _egim(iz.gecmis);
      final ttc = g < -0.5 ? iz.mesafe / -g : null;
      sonuc.add(YolNesnesi(id: iz.id, tur: _ad[iz.sinif] ?? 'araba', ileri: iz.mesafe, yanal: iz.yanal, goreceli: g,
          hiz: bizimHiz + g, carpismaSn: ttc, kutu: iz.kutu));
    }
    sonuc.sort((a, b) => a.ileri.compareTo(b.ileri));
    return sonuc;
  }

  void sifirla() => _izler.clear();

  static bool _arac(int s) => s == 2 || s == 5 || s == 7;

  /// Mesafe (m): yükseklikten; kutu alttan/üstten kesikse genişlikten.
  double? _mesafe(Tespit d, double f, double oran) {
    final kesik = d.y1 > 0.985 || d.y0 < 0.015;
    if (!kesik && d.yuk > 0.01) {
      // dikey odak (görüntü yüksekliği biriminde) = f × (genişlik / yükseklik)
      return _boy[d.sinif]! * f * oran / d.yuk;
    }
    if (d.gen > 0.01) return _en[d.sinif]! * f / d.gen;
    return null;
  }

  static double _iou(Tespit a, Tespit b) {
    final x0 = math.max(a.x0, b.x0), y0 = math.max(a.y0, b.y0), x1 = math.min(a.x1, b.x1), y1 = math.min(a.y1, b.y1);
    final k = math.max(0.0, x1 - x0) * math.max(0.0, y1 - y0);
    final u = a.gen * a.yuk + b.gen * b.yuk - k;
    return u <= 0 ? 0 : k / u;
  }

  /// En küçük kareler eğimi (m/s) — en az 0,5 sn veri.
  static double _egim(List<(double, double)> g) {
    if (g.length < 3 || g.last.$1 - g.first.$1 < 0.5) return 0;
    final n = g.length;
    double st = 0, sd = 0, stt = 0, std = 0;
    for (final (t, d) in g) { st += t; sd += d; stt += t * t; std += t * d; }
    final pay = n * std - st * sd, payda = n * stt - st * st;
    return payda.abs() < 1e-9 ? 0 : pay / payda;
  }
}
