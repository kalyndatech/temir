import 'dart:isolate';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:tflite_flutter/tflite_flutter.dart';

/// Tek tespit: kutu DİK görüntüye göre normalize (0..1; x sağa, y aşağı).
class Tespit {
  final int sinif;          // COCO: 0 yaya, 1 bisiklet, 2 araba, 3 motosiklet, 5 otobüs, 7 kamyon
  final double skor, x0, y0, x1, y1;
  const Tespit(this.sinif, this.skor, this.x0, this.y0, this.x1, this.y1);
  double get cx => (x0 + x1) / 2;
  double get gen => x1 - x0;
  double get yuk => y1 - y0;
}

/// Kameradan yol nesnesi tanıma (Serkan 2 Ara 2026: "kamerayı açınca yolda gördüğü araç vs. mesafe, konum gerçek konum,
/// bize göre hız ve mesafe simülatörde"). Model: EfficientDet-Lite0 (COCO, int8, Google MediaPipe, Apache 2.0),
/// assets/model/efficientdet_lite0.tflite. Tamamen telefonda çalışır; görüntü hiçbir yere gönderilmez.
class NesneAlgilayici {
  static const yolSiniflari = {0, 1, 2, 3, 5, 7};
  static const _boyut = 320;
  Interpreter? _y;
  IsolateInterpreter? _iy;
  bool _mesgul = false, _floatGirdi = false;
  List<int>? _cikisSira;   // [kutu, sinif, skor, adet] tensör sıraları (ilk çalıştırmada şekilden bulunur)

  bool get hazir => _iy != null;

  Future<void> yukle() async {
    if (_y != null) return;
    final y = await Interpreter.fromAsset('assets/model/efficientdet_lite0.tflite', options: InterpreterOptions()..threads = 2);
    _floatGirdi = y.getInputTensor(0).type == TensorType.float32;
    _y = y;
    _iy = await IsolateInterpreter.create(address: y.address);
  }

  void kapat() { _iy?.close(); _y?.close(); _iy = null; _y = null; }

  /// Kareyi işler; önceki kare bitmeden gelen kareler atlanır (null döner).
  /// [donme]: kamera sensör yönü (derece, saat yönü) — dik görüntü için uygulanır.
  Future<List<Tespit>?> algila(CameraImage k, int donme, {double esik = 0.42}) async {
    final iy = _iy, y = _y;
    if (_mesgul || iy == null || y == null) return null;
    _mesgul = true;
    try {
      final ham = _KareHam.from(k);
      final fl = _floatGirdi;
      final girdi = await Isolate.run(() => _hazirla(ham, donme, fl));
      final outs = y.getOutputTensors();
      _cikisSira ??= _siraBul(outs.map((t) => t.shape).toList());
      final s = _cikisSira!;
      final n = outs[s[0]].shape[1];
      final kutu = List.generate(1, (_) => List.generate(n, (_) => List<double>.filled(4, 0)));
      final sinif = List.generate(1, (_) => List<double>.filled(n, 0));
      final skor = List.generate(1, (_) => List<double>.filled(n, 0));
      final adet = List<double>.filled(1, 0);
      final cikis = <int, Object>{s[0]: kutu, s[1]: sinif, s[2]: skor, s[3]: adet};
      // düz bayt dizisi doğrudan tensöre kopyalanır (iç içe liste kurulmaz)
      await iy.runForMultipleInputs([girdi is Float32List ? girdi.buffer.asUint8List() : girdi as Uint8List], cikis);
      // sınıf/skor ayrımı: sınıf tensörü tam sayılardan oluşur; değilse yer değiştir
      var sn = sinif[0], sk = skor[0];
      bool tamSayi(List<double> l) => l.take(8).every((v) => v == v.roundToDouble());
      if (!tamSayi(sn) && tamSayi(sk)) { final g = sn; sn = sk; sk = g; }
      final sonuc = <Tespit>[];
      final m = adet[0].round().clamp(0, n);
      for (var i = 0; i < m; i++) {
        final c = sn[i].round();
        if (sk[i] < esik || !yolSiniflari.contains(c)) continue;
        final b = kutu[0][i];   // [ymin, xmin, ymax, xmax]
        sonuc.add(Tespit(c, sk[i], b[1].clamp(0.0, 1.0), b[0].clamp(0.0, 1.0), b[3].clamp(0.0, 1.0), b[2].clamp(0.0, 1.0)));
      }
      return sonuc;
    } catch (e) {
      debugPrint('algila: $e');
      return null;
    } finally {
      _mesgul = false;
    }
  }

  static List<int> _siraBul(List<List<int>> sekil) {
    final kutu = sekil.indexWhere((s) => s.length == 3 && s.last == 4);
    final adet = sekil.indexWhere((s) => s.length == 1 || (s.length == 2 && s.last == 1));
    final iki = [for (var i = 0; i < sekil.length; i++) if (i != kutu && i != adet) i];
    return [kutu, iki[0], iki[1], adet];   // sınıf/skor sırası algila() içinde değerlerden doğrulanır
  }
}

/// Isolate'e gönderilecek ham kare (düzlemler kopya).
class _KareHam {
  final int w, h, bicim;   // 0 yuv420, 1 bgra8888, 2 nv21
  final List<Uint8List> d;
  final List<int> satir, piksel;
  _KareHam(this.w, this.h, this.bicim, this.d, this.satir, this.piksel);
  factory _KareHam.from(CameraImage k) => _KareHam(
        k.width, k.height,
        k.format.group == ImageFormatGroup.bgra8888 ? 1 : k.format.group == ImageFormatGroup.nv21 ? 2 : 0,
        [for (final p in k.planes) Uint8List.fromList(p.bytes)],
        [for (final p in k.planes) p.bytesPerRow],
        [for (final p in k.planes) p.bytesPerPixel ?? 1],
      );
}

/// Dik görüntüden 320×320 RGB örnekler (en yakın komşu; görüntü kareye gerilir — kutu oranları dik görüntüye göre kalır).
Object _hazirla(_KareHam k, int donme, bool fl) {
  const n = NesneAlgilayici._boyut;
  final u8 = Uint8List(n * n * 3);
  final f32 = fl ? Float32List(n * n * 3) : null;
  var o = 0;
  for (var j = 0; j < n; j++) {
    final b = (j + 0.5) / n;
    for (var i = 0; i < n; i++) {
      final a = (i + 0.5) / n;
      double x, y;
      switch (donme) {
        case 90: x = b; y = 1 - a; break;
        case 180: x = 1 - a; y = 1 - b; break;
        case 270: x = 1 - b; y = a; break;
        default: x = a; y = b;
      }
      final px = (x * k.w).floor().clamp(0, k.w - 1), py = (y * k.h).floor().clamp(0, k.h - 1);
      int r, g, bl;
      if (k.bicim == 1) {
        final p = py * k.satir[0] + px * 4;
        bl = k.d[0][p]; g = k.d[0][p + 1]; r = k.d[0][p + 2];
      } else {
        final yv = k.d[0][py * k.satir[0] + px];
        int uu, vv;
        if (k.bicim == 2) {
          final p = k.w * k.h + (py >> 1) * k.w + (px & ~1);
          vv = k.d[0][p]; uu = k.d[0][p + 1];
        } else {
          final p = (py >> 1) * k.satir[1] + (px >> 1) * k.piksel[1];
          uu = k.d[1][p]; vv = k.d[2][(py >> 1) * k.satir[2] + (px >> 1) * k.piksel[2]];
        }
        final c = yv - 16, d = uu - 128, e = vv - 128;
        r = ((298 * c + 409 * e + 128) >> 8).clamp(0, 255);
        g = ((298 * c - 100 * d - 208 * e + 128) >> 8).clamp(0, 255);
        bl = ((298 * c + 516 * d + 128) >> 8).clamp(0, 255);
      }
      if (f32 != null) { f32[o] = (r - 127.5) / 127.5; f32[o + 1] = (g - 127.5) / 127.5; f32[o + 2] = (bl - 127.5) / 127.5; }
      else { u8[o] = r; u8[o + 1] = g; u8[o + 2] = bl; }
      o += 3;
    }
  }
  return f32 ?? u8;
}
