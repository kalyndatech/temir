/// Araç tanımı. Yakıt türü: benzin, dizel, lpg, elektrik, hibrit (yakıt + batarya).
enum YakitTuru { benzin, dizel, lpg, elektrik, hibrit }

extension YakitTuruX on YakitTuru {
  bool get elektrikli => this == YakitTuru.elektrik || this == YakitTuru.hibrit;
  bool get fosil => this != YakitTuru.elektrik;
  /// Birim: litre ya da kWh
  String get birim => this == YakitTuru.elektrik ? 'kWh' : 'L';
  /// WLTP/varsayılan tüketim: L/100km ya da kWh/100km
  double get varsayilanTuketim => switch (this) {
        YakitTuru.benzin => 7.0,
        YakitTuru.dizel => 5.5,
        YakitTuru.lpg => 9.0,
        YakitTuru.elektrik => 17.0,
        YakitTuru.hibrit => 4.5,
      };
  /// Yakıtın enerji yoğunluğu kWh/L (ısı hesabı için); elektrikte 1.
  double get kwhPerBirim => switch (this) {
        YakitTuru.benzin => 8.9,
        YakitTuru.dizel => 10.0,
        YakitTuru.lpg => 6.6,
        YakitTuru.elektrik => 1.0,
        YakitTuru.hibrit => 8.9,
      };
}

class Arac {
  final int? id;
  final String ad;            // "Beyaz Passat"
  final String marka, model;
  final int yil;
  final YakitTuru yakit;
  final double depoKapasite;  // L (fosil) — elektrikte 0
  final double bataryaKwh;    // kWh (elektrik/hibrit) — fosilde 0
  final double tuketim100;    // kullanıcı/öğrenilen ortalama: L/100km ya da kWh/100km
  final double bosAgirlikKg;
  final double cekimKatsayisi; // Cd*A yaklaşığı (m²), varsayılan 0.70
  final double regenOrani;    // elektrikte geri kazanım 0..0.3
  /// Anlık durum
  final double yakitSeviye;   // L
  final double bataryaYuzde;  // %
  final int kmSayac;          // km
  final bool varsayilan;
  final String? plaka;

  const Arac({
    this.id, required this.ad, this.marka = '', this.model = '', this.yil = 2020, required this.yakit,
    this.depoKapasite = 50, this.bataryaKwh = 0, double? tuketim100, this.bosAgirlikKg = 1400,
    this.cekimKatsayisi = 0.70, this.regenOrani = 0.15, this.yakitSeviye = 25, this.bataryaYuzde = 80,
    this.kmSayac = 0, this.varsayilan = false, this.plaka,
  }) : tuketim100 = tuketim100 ?? 0;

  double get tuketimEtkin => tuketim100 > 0 ? tuketim100 : yakit.varsayilanTuketim;

  /// Kalan enerji, kullanılan birimde (L ya da kWh). Hibritte yakıt + batarya kWh'yi litreye çevirir.
  double get kalanEnerjiBirim => switch (yakit) {
        YakitTuru.elektrik => bataryaKwh * bataryaYuzde / 100,
        YakitTuru.hibrit => yakitSeviye + (bataryaKwh * bataryaYuzde / 100) / yakit.kwhPerBirim,
        _ => yakitSeviye,
      };

  /// Toplam kapasite aynı birimde.
  double get kapasiteBirim => switch (yakit) {
        YakitTuru.elektrik => bataryaKwh,
        YakitTuru.hibrit => depoKapasite + bataryaKwh / yakit.kwhPerBirim,
        _ => depoKapasite,
      };

  double get doluluk => kapasiteBirim <= 0 ? 0 : (kalanEnerjiBirim / kapasiteBirim).clamp(0, 1);

  Arac copyWith({
    int? id, String? ad, String? marka, String? model, int? yil, YakitTuru? yakit, double? depoKapasite, double? bataryaKwh,
    double? tuketim100, double? bosAgirlikKg, double? cekimKatsayisi, double? regenOrani, double? yakitSeviye,
    double? bataryaYuzde, int? kmSayac, bool? varsayilan, String? plaka,
  }) => Arac(
        id: id ?? this.id, ad: ad ?? this.ad, marka: marka ?? this.marka, model: model ?? this.model, yil: yil ?? this.yil,
        yakit: yakit ?? this.yakit, depoKapasite: depoKapasite ?? this.depoKapasite, bataryaKwh: bataryaKwh ?? this.bataryaKwh,
        tuketim100: tuketim100 ?? this.tuketim100, bosAgirlikKg: bosAgirlikKg ?? this.bosAgirlikKg,
        cekimKatsayisi: cekimKatsayisi ?? this.cekimKatsayisi, regenOrani: regenOrani ?? this.regenOrani,
        yakitSeviye: yakitSeviye ?? this.yakitSeviye, bataryaYuzde: bataryaYuzde ?? this.bataryaYuzde,
        kmSayac: kmSayac ?? this.kmSayac, varsayilan: varsayilan ?? this.varsayilan, plaka: plaka ?? this.plaka,
      );

  Map<String, dynamic> toMap() => {
        'id': id, 'ad': ad, 'marka': marka, 'model': model, 'yil': yil, 'yakit': yakit.name, 'depo_kapasite': depoKapasite,
        'batarya_kwh': bataryaKwh, 'tuketim100': tuketim100, 'bos_agirlik_kg': bosAgirlikKg, 'cekim_katsayisi': cekimKatsayisi,
        'regen_orani': regenOrani, 'yakit_seviye': yakitSeviye, 'batarya_yuzde': bataryaYuzde, 'km_sayac': kmSayac,
        'varsayilan': varsayilan ? 1 : 0, 'plaka': plaka,
      };

  factory Arac.fromMap(Map<String, dynamic> m) => Arac(
        id: m['id'] as int?, ad: m['ad'] as String, marka: (m['marka'] as String?) ?? '', model: (m['model'] as String?) ?? '',
        yil: (m['yil'] as int?) ?? 2020, yakit: YakitTuru.values.byName(m['yakit'] as String),
        depoKapasite: (m['depo_kapasite'] as num?)?.toDouble() ?? 50, bataryaKwh: (m['batarya_kwh'] as num?)?.toDouble() ?? 0,
        tuketim100: (m['tuketim100'] as num?)?.toDouble() ?? 0, bosAgirlikKg: (m['bos_agirlik_kg'] as num?)?.toDouble() ?? 1400,
        cekimKatsayisi: (m['cekim_katsayisi'] as num?)?.toDouble() ?? 0.70, regenOrani: (m['regen_orani'] as num?)?.toDouble() ?? 0.15,
        yakitSeviye: (m['yakit_seviye'] as num?)?.toDouble() ?? 0, bataryaYuzde: (m['batarya_yuzde'] as num?)?.toDouble() ?? 0,
        kmSayac: (m['km_sayac'] as int?) ?? 0, varsayilan: m['varsayilan'] == 1, plaka: m['plaka'] as String?,
      );
}
