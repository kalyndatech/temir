import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'tema.dart';

/// Gece/gündüz: 'sistem' | 'gunduz' | 'gece' | 'otomatik' (konuma göre gün batımı/doğumu).
class TemaServisi {
  TemaServisi._();
  static final instance = TemaServisi._();
  String secim = 'otomatik';
  double? _lat, _lng;
  Timer? _sayac;

  Future<void> baslat() async {
    final p = await SharedPreferences.getInstance();
    secim = p.getString('tema_secim') ?? 'otomatik';
    _uygula();
    _sayac = Timer.periodic(const Duration(minutes: 1), (_) => _uygula());
  }

  void durdur() { _sayac?.cancel(); _sayac = null; }

  Future<void> sec(String s) async {
    secim = s;
    (await SharedPreferences.getInstance()).setString('tema_secim', s);
    _uygula();
  }

  /// Konum servisi her güncellemede bildirir; otomatik kipte gün doğumu/batımı buna göre.
  void konum(double lat, double lng) { _lat = lat; _lng = lng; if (secim == 'otomatik') _uygula(); }

  void _uygula() {
    temaKipi.value = switch (secim) {
      'gunduz' => ThemeMode.light,
      'gece' => ThemeMode.dark,
      'sistem' => ThemeMode.system,
      _ => _gunesUstteMi() ? ThemeMode.light : ThemeMode.dark,
    };
  }

  /// Basit güneş yüksekliği (NOAA yaklaşığı). Konum yoksa saat 07–19 gündüz.
  bool _gunesUstteMi() {
    final now = DateTime.now().toUtc();
    if (_lat == null) { final h = DateTime.now().hour; return h >= 7 && h < 19; }
    final gun = now.difference(DateTime.utc(now.year, 1, 1)).inSeconds / 86400 + 1;
    final gamma = 2 * math.pi / 365 * (gun - 1 + (now.hour - 12) / 24);
    final eqt = 229.18 * (0.000075 + 0.001868 * math.cos(gamma) - 0.032077 * math.sin(gamma) - 0.014615 * math.cos(2 * gamma) - 0.040849 * math.sin(2 * gamma));
    final decl = 0.006918 - 0.399912 * math.cos(gamma) + 0.070257 * math.sin(gamma) - 0.006758 * math.cos(2 * gamma) + 0.000907 * math.sin(2 * gamma) - 0.002697 * math.cos(3 * gamma) + 0.00148 * math.sin(3 * gamma);
    final zamanOfset = eqt + 4 * _lng!;
    final gercekGunesDk = now.hour * 60 + now.minute + now.second / 60 + zamanOfset;
    final saatAcisi = (gercekGunesDk / 4 - 180) * math.pi / 180;
    final latR = _lat! * math.pi / 180;
    final cosZenit = math.sin(latR) * math.sin(decl) + math.cos(latR) * math.cos(decl) * math.cos(saatAcisi);
    final yukseklik = 90 - math.acos(cosZenit.clamp(-1, 1)) * 180 / math.pi;
    return yukseklik > -6; // sivil alacakaranlığa kadar gündüz
  }
}
