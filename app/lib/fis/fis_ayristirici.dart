/// Türkçe akaryakıt / şarj fişi ayrıştırıcısı. Saf Dart (Flutter bağımlılığı yok) — birim testlenir.
///
/// Girdi: OCR ham metni (satırlar \n ile). Çıktı: istasyon, yakıt adı, miktar (L ya da kWh), birim fiyat,
/// toplam, tarih ve güven puanı. Üç sayısal alandan ikisi varsa üçüncüsü türetilir; miktar×birim≈toplam ise güven yüksek.
class FisAyristirmaSonucu {
  String istasyon;
  String yakitAdi;
  double? miktar;        // L ya da kWh
  double? birimFiyat;    // ₺/L ya da ₺/kWh
  double? toplam;        // ₺
  DateTime? tarih;
  bool elektrik;         // kWh fişi mi
  /// 0..1 — 0.9 tutarlı üçlü, 0.6 türetilmiş, 0.3 tek alan
  double guven;
  final List<String> notlar;
  FisAyristirmaSonucu({this.istasyon = '', this.yakitAdi = '', this.miktar, this.birimFiyat, this.toplam, this.tarih, this.elektrik = false, this.guven = 0, List<String>? notlar}) : notlar = notlar ?? [];

  @override
  String toString() => 'Fis($istasyon | $yakitAdi | ${miktar?.toStringAsFixed(2)} × ${birimFiyat?.toStringAsFixed(2)} = ${toplam?.toStringAsFixed(2)} | $tarih | güven $guven)';
}

const _markalar = [
  'OPET', 'SHELL', 'BP', 'TOTAL', 'TOTALENERGIES', 'PETROL OFİSİ', 'PETROL OFISI', 'PO ', 'AYTEMİZ', 'AYTEMIZ', 'LUKOIL', 'ALPET',
  'KADOOİL', 'KADOOIL', 'TP ', 'TÜRKİYE PETROLLERİ', 'MOİL', 'MOIL', 'SUNPET', 'GO ', 'TERMOPET', 'MİLAN', 'ZES', 'EŞARJ', 'ESARJ',
  'TRUGO', 'VOLTRUN', 'SHARZ', 'ASTOR', 'BEEFULL', 'ONCHARGE', 'TOGG',
];

/// "1.234,56" → 1234.56 · "45,90" → 45.9 · "45.90" → 45.9 · "1234" → 1234
double? sayiCoz(String s) {
  var t = s.replaceAll(RegExp(r'[^\d.,]'), '');
  if (t.isEmpty) return null;
  if (t.contains(',') && t.contains('.')) {
    // Son ayraç ondalık
    final sonVirgul = t.lastIndexOf(','), sonNokta = t.lastIndexOf('.');
    if (sonVirgul > sonNokta) {
      t = t.replaceAll('.', '').replaceAll(',', '.');
    } else {
      t = t.replaceAll(',', '');
    }
  } else if (t.contains(',')) {
    t = t.replaceAll(',', '.');
  } else if (t.contains('.')) {
    // Tek nokta, ardından tam 3 hane → binlik ayracı sayılır (örn. 1.250)
    final p = t.split('.');
    if (p.length == 2 && p[1].length == 3) t = p.join();
  }
  return double.tryParse(t);
}

/// Satırdaki tutarları (en az 2 ondalıklı) bulur: "*1.234,56", "45,90 TL", "₺ 2.450,00"
final _tutarRx = RegExp(r'(\d{1,3}(?:[.\s]\d{3})*[.,]\d{2})(?!\d)');
final _litreRx = RegExp(r'(?<![A-ZÇĞİÖŞÜa-zçğıöşü\d])(\d{1,4}[.,]\d{2,3})\s*(?:L|LT|LİTRE|LITRE|Lt|lt)(?![A-Za-zÇĞİÖŞÜçğıöşü])');
final _kwhRx = RegExp(r'(\d{1,4}[.,]\d{1,3})\s*(?:KWH|kWh|kwh|KWh)');
final _birimFiyatRx = RegExp(r'(\d{1,3}[.,]\d{2,3})\s*(?:TL|₺)\s*/\s*(?:L|LT|KWH|kWh)', caseSensitive: false);
final _tarihRx = RegExp(r'(\d{2})[./-](\d{2})[./-](\d{4})');
final _saatRx = RegExp(r'(?<!\d)(\d{2}):(\d{2})(?::\d{2})?(?!\d)');
final _yakitRx = RegExp(
  r'KUR[ŞS]UNSUZ\s*9[57]|K\.?\s?SUZ\s*9[57]|V[-\s]?POWER|OPTİMUM|ULTRA\s*FORCE|MOTOR[İI]N|D[İI]ZEL|DIESEL|EURO\s*D[İI]ZEL|LPG|OTOGAZ|BENZ[İI]N|[ŞS]ARJ|KWH|DC\s*[ŞS]ARJ|AC\s*[ŞS]ARJ',
  caseSensitive: false,
);
final _toplamRx = RegExp(r'GENEL\s*TOPLAM|TOPLAM|TUTAR|ÖDENECEK|ODENECEK|TOP\.', caseSensitive: false);
final _toplamDegilRx = RegExp(r'KDV|MATRAH|ARA\s*TOPLAM|NAK[İI]T|PARA\s*ÜSTÜ|KRED[İI]|İNDİRİM|INDIRIM|PUAN|L[İI]TRE\s*TOPLAM|M[İI]KTAR', caseSensitive: false);
final _atlaRx = RegExp(r'^(F[İI][ŞS]|TAR[İI]H|SAAT|NO|VKN|VD|TEL|TCKN|MERS[İI]S|ADRES|\d)', caseSensitive: false);

FisAyristirmaSonucu fisAyristir(String ham) {
  final r = FisAyristirmaSonucu();
  final satirlar = ham.split(RegExp(r'\r?\n')).map((s) => s.trim()).where((s) => s.isNotEmpty).toList();
  if (satirlar.isEmpty) return r;
  final buyuk = satirlar.map(_buyut).toList();

  // ── İstasyon: ilk 6 satırda bilinen marka; yoksa ilk anlamlı satır
  for (var i = 0; i < satirlar.length && i < 6 && r.istasyon.isEmpty; i++) {
    for (final mk in _markalar) {
      if (('${buyuk[i]} ').contains(mk)) { r.istasyon = satirlar[i]; break; }
    }
  }
  if (r.istasyon.isEmpty) {
    for (var i = 0; i < satirlar.length && i < 4; i++) {
      final s = satirlar[i];
      if (s.length >= 3 && RegExp(r'[A-Za-zÇĞİÖŞÜçğıöşü]{3}').hasMatch(s) && !_atlaRx.hasMatch(s)) { r.istasyon = s; break; }
    }
  }

  // ── Yakıt adı
  for (var i = 0; i < satirlar.length; i++) {
    final e = _yakitRx.firstMatch(satirlar[i]);
    if (e != null) {
      r.yakitAdi = _yakitAdiNormalle(e.group(0)!);
      break;
    }
  }
  r.elektrik = _kwhRx.hasMatch(ham) || RegExp(r'[ŞS]ARJ', caseSensitive: false).hasMatch(r.yakitAdi);

  // ── Miktar (L ya da kWh)
  if (r.elektrik) {
    final e = _kwhRx.firstMatch(ham);
    if (e != null) r.miktar = sayiCoz(e.group(1)!);
  } else {
    for (final s in satirlar) {
      final e = _litreRx.firstMatch(s);
      if (e != null) {
        final v = sayiCoz(e.group(1)!);
        if (v != null && v > 0.5 && v < 1000) { r.miktar = v; break; }
      }
    }
  }

  // ── Birim fiyat: "TL/L" kalıbı, yoksa "BİRİM FİYAT" satırı/sonrası
  final bf = _birimFiyatRx.firstMatch(ham);
  if (bf != null) {
    r.birimFiyat = sayiCoz(bf.group(1)!);
  } else {
    for (var i = 0; i < satirlar.length; i++) {
      if (RegExp(r'B[İI]R[İI]M\s*F[İI]YAT|B\.?\s*F[İI]YAT|FİYAT/L|FIYAT', caseSensitive: false).hasMatch(satirlar[i]) && !RegExp(r'TOPLAM', caseSensitive: false).hasMatch(satirlar[i])) {
        final v = _satirdaTutar(satirlar[i]) ?? (i + 1 < satirlar.length ? _satirdaTutar(satirlar[i + 1]) : null);
        if (v != null && v > 1 && v < 500) { r.birimFiyat = v; break; }
      }
    }
  }

  // ── Toplam: GENEL TOPLAM > TOPLAM > TUTAR; KDV/matrah/nakit satırlarını atla; tutar satırda yoksa sonraki satır
  double? genel, toplam, tutar;
  for (var i = 0; i < satirlar.length; i++) {
    final s = satirlar[i];
    if (!_toplamRx.hasMatch(s) || _toplamDegilRx.hasMatch(s)) continue;
    final v = _satirdaTutar(s) ?? (i + 1 < satirlar.length && !_toplamDegilRx.hasMatch(satirlar[i + 1]) ? _satirdaTutar(satirlar[i + 1]) : null);
    if (v == null || v <= 0) continue;
    final b = buyuk[i];
    if (b.contains('GENEL')) {
      genel ??= v;
    } else if (b.contains('TOPLAM') || b.contains('ÖDENECEK') || b.contains('ODENECEK')) {
      toplam = v; // birden fazla TOPLAM varsa sonuncu (fiş dibi)
    } else {
      tutar ??= v;
    }
  }
  r.toplam = genel ?? toplam ?? tutar;

  // ── Tarih + saat
  final t = _tarihRx.firstMatch(ham);
  if (t != null) {
    final g = int.parse(t.group(1)!), a = int.parse(t.group(2)!), y = int.parse(t.group(3)!);
    var sa = 12, dk = 0;
    final s = _saatRx.firstMatch(ham.substring(t.end));
    if (s != null) { sa = int.parse(s.group(1)!); dk = int.parse(s.group(2)!); }
    if (a >= 1 && a <= 12 && g >= 1 && g <= 31 && y >= 2000 && y <= 2100 && sa < 24 && dk < 60) r.tarih = DateTime(y, a, g, sa, dk);
  }

  _tutarliKil(r);
  return r;
}

/// Miktar × birim ≈ toplam tutarlılığı; eksik alanı türetir; güven puanını verir.
void _tutarliKil(FisAyristirmaSonucu r) {
  final m = r.miktar, b = r.birimFiyat, t = r.toplam;
  final dolu = [m, b, t].where((x) => x != null && x > 0).length;
  if (dolu == 3) {
    final hesap = m! * b!;
    final sapma = (hesap - t!).abs() / t;
    if (sapma <= 0.02) {
      r.guven = 0.9;
    } else {
      // Üçü uyumsuz: hangi ikisi daha güvenilir? Toplam ve birim fiyat OCR'de daha nettir → miktarı yeniden türet
      r.notlar.add('tutarsız: $m×$b=${hesap.toStringAsFixed(2)} ≠ $t');
      final yeniMiktar = t / b;
      if (yeniMiktar > 0.5 && yeniMiktar < 1000) r.miktar = double.parse(yeniMiktar.toStringAsFixed(3));
      r.guven = 0.5;
    }
  } else if (dolu == 2) {
    if (m == null || m <= 0) r.miktar = double.parse((t! / b!).toStringAsFixed(3));
    if (b == null || b <= 0) r.birimFiyat = double.parse((t! / m!).toStringAsFixed(2));
    if (t == null || t <= 0) r.toplam = double.parse((m! * b!).toStringAsFixed(2));
    r.notlar.add('eksik alan türetildi');
    r.guven = 0.6;
  } else if (dolu == 1) {
    r.guven = 0.3;
  } else {
    r.guven = 0;
  }
  if (r.tarih == null) r.guven = (r.guven - 0.1).clamp(0, 1);
}

double? _satirdaTutar(String s) {
  final e = _tutarRx.allMatches(s).toList();
  if (e.isEmpty) return null;
  return sayiCoz(e.last.group(1)!);
}

String _buyut(String s) => s.toUpperCase().replaceAll('İ', 'I').replaceAll('Ş', 'S').replaceAll('Ğ', 'G').replaceAll('Ü', 'U').replaceAll('Ö', 'O').replaceAll('Ç', 'C');

String _yakitAdiNormalle(String s) {
  final b = _buyut(s).replaceAll(RegExp(r'\s+'), ' ').trim();
  if (b.contains('97')) return 'Kurşunsuz 97';
  if (b.contains('95') || b.contains('BENZIN') || b.contains('V POWER') || b.contains('V-POWER') || b.contains('VPOWER')) return 'Kurşunsuz 95';
  if (b.contains('MOTORIN') || b.contains('DIZEL') || b.contains('DIESEL') || b.contains('OPTIMUM') || b.contains('ULTRA')) return 'Motorin';
  if (b.contains('LPG') || b.contains('OTOGAZ')) return 'LPG';
  if (b.contains('DC')) return 'DC şarj';
  if (b.contains('AC')) return 'AC şarj';
  if (b.contains('SARJ') || b.contains('KWH')) return 'Şarj';
  return s.trim();
}
