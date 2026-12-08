import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Kullanıcı tercihleri: varsayılan yakıt fiyatı (₺/L, ₺/kWh), birimler, dashcam depolama sınırı.
/// Diğer modüller `KullaniciAyarlari.instance.yakitFiyatL.value` gibi okur/dinler.
class KullaniciAyarlari {
  KullaniciAyarlari._();
  static final instance = KullaniciAyarlari._();

  final yakitFiyatL = ValueNotifier<double>(48.0);     // ₺/L — piyasa; kullanıcı düzenler
  final yakitFiyatKwh = ValueNotifier<double>(9.0);    // ₺/kWh
  /// 'metrik' (km, L) | 'imperial' (mil, galon)
  final birim = ValueNotifier<String>('metrik');
  /// Dash cam toplam depolama sınırı (GB)
  final dashcamSinirGb = ValueNotifier<double>(4.0);

  bool _yuklendi = false;
  Future<void> yukle() async {
    if (_yuklendi) return;
    _yuklendi = true;
    final p = await SharedPreferences.getInstance();
    yakitFiyatL.value = p.getDouble('yakit_fiyat_l') ?? yakitFiyatL.value;
    yakitFiyatKwh.value = p.getDouble('yakit_fiyat_kwh') ?? yakitFiyatKwh.value;
    birim.value = p.getString('birim') ?? birim.value;
    dashcamSinirGb.value = p.getDouble('dashcam_sinir_gb') ?? dashcamSinirGb.value;
  }

  Future<void> yakitFiyatLKaydet(double v) async { yakitFiyatL.value = v; (await SharedPreferences.getInstance()).setDouble('yakit_fiyat_l', v); }
  Future<void> yakitFiyatKwhKaydet(double v) async { yakitFiyatKwh.value = v; (await SharedPreferences.getInstance()).setDouble('yakit_fiyat_kwh', v); }
  Future<void> birimKaydet(String v) async { birim.value = v; (await SharedPreferences.getInstance()).setString('birim', v); }
  Future<void> dashcamSinirKaydet(double gb) async { dashcamSinirGb.value = gb; (await SharedPreferences.getInstance()).setDouble('dashcam_sinir_gb', gb); }

  /// Kullanıcı diline göre fiyat: elektrikte kWh, diğerinde L.
  double fiyat(bool elektrik) => elektrik ? yakitFiyatKwh.value : yakitFiyatL.value;
}
