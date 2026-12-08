import 'dart:convert';

import 'package:latlong2/latlong.dart';

/// Yolculuk koşulları: tüketim tahmini için girdiler.
class YolculukKosullari {
  final int kisi;             // sürücü dâhil
  final double yukKg;         // bagaj vb.
  final double sicaklikC;     // dış sıcaklık (ortalama)
  final double ruzgarKmh;     // ortalama rüzgâr hızı (karşı rüzgâr bileşeni için yön ayrıca)
  final double ruzgarYonDeg;  // rüzgârın geldiği yön
  final double yagisMm;       // güzergâh ortalaması mm/sa
  final double karCm;         // kar yağışı cm/sa
  final bool klima;
  const YolculukKosullari({this.kisi = 1, this.yukKg = 0, this.sicaklikC = 20, this.ruzgarKmh = 0, this.ruzgarYonDeg = 0, this.yagisMm = 0, this.karCm = 0, this.klima = true});
}

/// Rota üzerindeki bir hava noktası: tahmini varış zamanına göre meteoroloji.
class HavaNoktasi {
  final LatLng konum;
  final DateTime zaman;        // bu noktaya tahmini varış
  final double mesafeKm;       // başlangıçtan
  final double sicaklikC, yagisMm, karCm, ruzgarKmh, ruzgarYonDeg, gorusM;
  final int havaKodu;          // WMO kodu (Open-Meteo weather_code)
  final double yolSicaklikC;   // yüzey sıcaklığı yaklaşığı
  final double bulut, bulutAlcak;   // bulutluluk % (toplam, alçak) — gökyüzü motoru
  final double yagisOlasilik;   // yağış olasılığı % (Open-Meteo precipitation_probability); bilinmiyorsa -1
  final double karKalinlikCm;   // yerdeki kar kalınlığı (snow_depth)
  final double hamleKmh;        // rüzgâr hamlesi (wind_gusts_10m)
  const HavaNoktasi({required this.konum, required this.zaman, required this.mesafeKm, required this.sicaklikC, required this.yagisMm, required this.karCm, required this.ruzgarKmh, required this.ruzgarYonDeg, required this.gorusM, required this.havaKodu, required this.yolSicaklikC, this.bulut = 0, this.bulutAlcak = 0, this.yagisOlasilik = -1, this.karKalinlikCm = 0, this.hamleKmh = 0});

  /// Meteoroloji kaydı satırı (hava_kayit tablosu).
  Map<String, dynamic> kayit() => {
        'lat': konum.latitude, 'lng': konum.longitude, 'mesafe_km': mesafeKm, 'gecerli_zaman': zaman.millisecondsSinceEpoch,
        'sicaklik': sicaklikC, 'yagis': yagisMm, 'kar': karCm, 'ruzgar': ruzgarKmh, 'ruzgar_yon': ruzgarYonDeg, 'gorus': gorusM,
        'hava_kodu': havaKodu, 'yol_sicaklik': yolSicaklikC, 'bulut': bulut, 'bulut_alcak': bulutAlcak,
      };

  /// Yol durumu: kuru | islak | buzlanma | kar | sis
  String get yolDurumu {
    if (karCm > 0.1 || (sicaklikC <= 0 && yagisMm > 0)) return 'kar';
    if (yolSicaklikC <= 1 && (yagisMm > 0 || havaKodu >= 45 && havaKodu <= 48)) return 'buzlanma';
    if (karKalinlikCm >= 1) return 'kar'; // yağış yok ama yerde kar var
    if (gorusM < 1000) return 'sis';
    if (yagisMm > 0.1) return 'islak';
    return 'kuru';
  }
}

/// Bir navigasyon kaydı (başlangıç → bitiş).
class Yolculuk {
  final int? id;
  final int aracId;
  final DateTime baslangic;
  final DateTime? bitis;
  final String baslangicAd, hedefAd;
  final LatLng baslangicKonum, hedefKonum;
  final double mesafeKm;
  final int sureSn;
  final double ortHizKmh, azamiHizKmh;
  final double tahminiTuketim;   // L ya da kWh (plan)
  final double gercekTuketim;    // L ya da kWh (sayaçtan/fiş eşleşmesinden)
  final double tahminiMaliyet;   // ₺
  final double yakitBaslangic, yakitBitis; // L / kWh
  final String havaOzeti;        // "yağmur, 12°C"
  final String izDosyasi;        // GPX/JSON iz yolu
  final bool bulutta;
  final bool simulasyon;         // rota önizleme (sanal sürüş) — araç yakıtı/km'si düşülmez, toplamlara girmez
  final String aracAd;           // kayıt anındaki araç adı (araç sonradan silinse de görünür)
  final Map<String, dynamic> ozet; // YolculukOzeti.toMap() — durma, irtifa, sıcaklık, sert fren …

  const Yolculuk({this.id, required this.aracId, required this.baslangic, this.bitis, required this.baslangicAd, required this.hedefAd, required this.baslangicKonum, required this.hedefKonum, this.mesafeKm = 0, this.sureSn = 0, this.ortHizKmh = 0, this.azamiHizKmh = 0, this.tahminiTuketim = 0, this.gercekTuketim = 0, this.tahminiMaliyet = 0, this.yakitBaslangic = 0, this.yakitBitis = 0, this.havaOzeti = '', this.izDosyasi = '', this.bulutta = false, this.simulasyon = false, this.aracAd = '', this.ozet = const {}});

  Map<String, dynamic> toMap() => {
        'id': id, 'arac_id': aracId, 'baslangic': baslangic.millisecondsSinceEpoch, 'bitis': bitis?.millisecondsSinceEpoch,
        'baslangic_ad': baslangicAd, 'hedef_ad': hedefAd, 'b_lat': baslangicKonum.latitude, 'b_lng': baslangicKonum.longitude,
        'h_lat': hedefKonum.latitude, 'h_lng': hedefKonum.longitude, 'mesafe_km': mesafeKm, 'sure_sn': sureSn, 'ort_hiz': ortHizKmh,
        'azami_hiz': azamiHizKmh, 'tahmini_tuketim': tahminiTuketim, 'gercek_tuketim': gercekTuketim, 'tahmini_maliyet': tahminiMaliyet,
        'yakit_baslangic': yakitBaslangic, 'yakit_bitis': yakitBitis, 'hava_ozeti': havaOzeti, 'iz_dosyasi': izDosyasi, 'bulutta': bulutta ? 1 : 0,
        'simulasyon': simulasyon ? 1 : 0, 'arac_ad': aracAd, 'ozet': ozet.isEmpty ? null : jsonEncode(ozet),
      };

  factory Yolculuk.fromMap(Map<String, dynamic> m) => Yolculuk(
        id: m['id'] as int?, aracId: m['arac_id'] as int, baslangic: DateTime.fromMillisecondsSinceEpoch(m['baslangic'] as int),
        bitis: m['bitis'] == null ? null : DateTime.fromMillisecondsSinceEpoch(m['bitis'] as int),
        baslangicAd: (m['baslangic_ad'] as String?) ?? '', hedefAd: (m['hedef_ad'] as String?) ?? '',
        baslangicKonum: LatLng((m['b_lat'] as num).toDouble(), (m['b_lng'] as num).toDouble()),
        hedefKonum: LatLng((m['h_lat'] as num).toDouble(), (m['h_lng'] as num).toDouble()),
        mesafeKm: (m['mesafe_km'] as num?)?.toDouble() ?? 0, sureSn: (m['sure_sn'] as int?) ?? 0, ortHizKmh: (m['ort_hiz'] as num?)?.toDouble() ?? 0,
        azamiHizKmh: (m['azami_hiz'] as num?)?.toDouble() ?? 0, tahminiTuketim: (m['tahmini_tuketim'] as num?)?.toDouble() ?? 0,
        gercekTuketim: (m['gercek_tuketim'] as num?)?.toDouble() ?? 0, tahminiMaliyet: (m['tahmini_maliyet'] as num?)?.toDouble() ?? 0,
        yakitBaslangic: (m['yakit_baslangic'] as num?)?.toDouble() ?? 0, yakitBitis: (m['yakit_bitis'] as num?)?.toDouble() ?? 0,
        havaOzeti: (m['hava_ozeti'] as String?) ?? '', izDosyasi: (m['iz_dosyasi'] as String?) ?? '', bulutta: m['bulutta'] == 1,
        simulasyon: m['simulasyon'] == 1, aracAd: (m['arac_ad'] as String?) ?? '', ozet: _ozetCoz(m['ozet']),
      );

  static Map<String, dynamic> _ozetCoz(Object? v) {
    if (v is! String || v.isEmpty) return const {};
    try { return Map<String, dynamic>.from(jsonDecode(v) as Map); } catch (_) { return const {}; }
  }

  /// Alanların bir kısmını değiştirerek kopya.
  Yolculuk kopya({DateTime? bitis, double? mesafeKm, int? sureSn, double? ortHizKmh, double? azamiHizKmh, double? gercekTuketim, double? yakitBitis, bool? simulasyon, Map<String, dynamic>? ozet, String? hedefAd}) =>
      Yolculuk.fromMap({...toMap(), if (bitis != null) 'bitis': bitis.millisecondsSinceEpoch, if (mesafeKm != null) 'mesafe_km': mesafeKm, if (sureSn != null) 'sure_sn': sureSn,
        if (ortHizKmh != null) 'ort_hiz': ortHizKmh, if (azamiHizKmh != null) 'azami_hiz': azamiHizKmh, if (gercekTuketim != null) 'gercek_tuketim': gercekTuketim,
        if (yakitBitis != null) 'yakit_bitis': yakitBitis, if (simulasyon != null) 'simulasyon': simulasyon ? 1 : 0, if (ozet != null) 'ozet': jsonEncode(ozet), if (hedefAd != null) 'hedef_ad': hedefAd});
}

/// Yakıt / şarj fişi (fotoğraftan OCR ile okunur, kullanıcı düzeltebilir).
class Fis {
  final int? id;
  final int aracId;
  final DateTime tarih;
  final double miktar;        // L ya da kWh
  final double birimFiyat;    // ₺/L ya da ₺/kWh
  final double toplam;        // ₺
  final String istasyon;
  final String yakitAdi;      // "Kurşunsuz 95", "Motorin", "AC şarj"
  final int kmSayac;
  final bool tamDepo;
  final String fotoYolu;
  final String hamMetin;      // OCR ham çıktı
  final LatLng? konum;
  const Fis({this.id, required this.aracId, required this.tarih, required this.miktar, required this.birimFiyat, required this.toplam, this.istasyon = '', this.yakitAdi = '', this.kmSayac = 0, this.tamDepo = true, this.fotoYolu = '', this.hamMetin = '', this.konum});

  Map<String, dynamic> toMap() => {
        'id': id, 'arac_id': aracId, 'tarih': tarih.millisecondsSinceEpoch, 'miktar': miktar, 'birim_fiyat': birimFiyat, 'toplam': toplam,
        'istasyon': istasyon, 'yakit_adi': yakitAdi, 'km_sayac': kmSayac, 'tam_depo': tamDepo ? 1 : 0, 'foto_yolu': fotoYolu, 'ham_metin': hamMetin,
        'lat': konum?.latitude, 'lng': konum?.longitude,
      };
  factory Fis.fromMap(Map<String, dynamic> m) => Fis(
        id: m['id'] as int?, aracId: m['arac_id'] as int, tarih: DateTime.fromMillisecondsSinceEpoch(m['tarih'] as int),
        miktar: (m['miktar'] as num).toDouble(), birimFiyat: (m['birim_fiyat'] as num).toDouble(), toplam: (m['toplam'] as num).toDouble(),
        istasyon: (m['istasyon'] as String?) ?? '', yakitAdi: (m['yakit_adi'] as String?) ?? '', kmSayac: (m['km_sayac'] as int?) ?? 0,
        tamDepo: m['tam_depo'] != 0, fotoYolu: (m['foto_yolu'] as String?) ?? '', hamMetin: (m['ham_metin'] as String?) ?? '',
        konum: m['lat'] == null ? null : LatLng((m['lat'] as num).toDouble(), (m['lng'] as num).toDouble()),
      );
}
