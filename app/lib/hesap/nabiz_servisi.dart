import 'dart:async';

import 'package:flutter/widgets.dart';

import 'hesap_servisi.dart';

/// Canlı kullanım nabzı: uygulama önde ve giriş varsa 60 sn'de bir POST /api/nabiz.
/// Kalynda Yönetim "şu an kullanan" sayısını bundan okur. Konum GÖNDERİLMEZ (yalnız platform/sürüm/ekran).
class NabizServisi with WidgetsBindingObserver {
  NabizServisi._();
  static final instance = NabizServisi._();

  Timer? _sayac;
  bool _basladi = false;
  /// Hangi ekranda (harita/arac/istatistik/hesap/dashcam) — isteğe bağlı.
  String ekran = '';

  void baslat() {
    if (_basladi) return;
    _basladi = true;
    WidgetsBinding.instance.addObserver(this);
    _calistir();
  }

  void durdur() {
    _sayac?.cancel();
    _sayac = null;
    if (_basladi) WidgetsBinding.instance.removeObserver(this);
    _basladi = false;
  }

  void _calistir() {
    _sayac?.cancel();
    _gonder();
    _sayac = Timer.periodic(const Duration(seconds: 60), (_) => _gonder());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _calistir();
    } else if (state == AppLifecycleState.paused || state == AppLifecycleState.detached) {
      _sayac?.cancel();
      _sayac = null;
    }
  }

  Future<void> _gonder() async {
    final h = HesapServisi.instance;
    if (!h.girisli) return;
    try {
      await h.istek('POST', '/api/nabiz', govde: {...h.cihazBilgisi, 'ekran': ekran}, zaman: const Duration(seconds: 10));
    } catch (_) {
      // Nabız kaçırmak sorun değil
    }
  }
}
