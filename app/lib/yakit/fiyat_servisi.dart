import '../kayit/fis_okuma.dart';
import '../kayit/veritabani.dart';
import '../modeller/arac.dart';

/// Yakıt/şarj birim fiyatı: son fişlerin ortalaması varsa o; yoksa ayarlardaki fiyat; o da yoksa varsayılan.
/// Ayar anahtarı: `fiyat_<yakit>` (₺/L ya da ₺/kWh).
class FiyatServisi {
  FiyatServisi._();
  static final instance = FiyatServisi._();

  /// Varsayılan ₺ (Kasım 2026 yaklaşık pompa/AC şarj fiyatları; kullanıcı ayarlardan değiştirir).
  static double varsayilan(YakitTuru t) => switch (t) {
        YakitTuru.benzin => 56.0,
        YakitTuru.dizel => 57.0,
        YakitTuru.lpg => 29.0,
        YakitTuru.elektrik => 9.5,
        YakitTuru.hibrit => 56.0,
      };

  Future<double> ayardan(YakitTuru t) async {
    final v = await Veritabani.instance.ayarOku('fiyat_${t.name}');
    return double.tryParse(v ?? '') ?? varsayilan(t);
  }

  Future<void> ayarla(YakitTuru t, double fiyat) => Veritabani.instance.ayarYaz('fiyat_${t.name}', fiyat.toString());

  /// Araç için geçerli birim fiyat (fiş ortalaması öncelikli).
  Future<double> birimFiyat(Arac a) async {
    if (a.id != null) {
      final f = await FisOkuma.instance.ortalamaBirimFiyat(a.id!);
      if (f != null && f > 0) return f;
    }
    return ayardan(a.yakit);
  }
}
