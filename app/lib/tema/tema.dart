import 'package:flutter/material.dart';

/// Kalynda renk kuralları: siyah ve kahverengi yok, turuncu yazı yok, pastel zemin yok, süs ikonu yok.
/// Lacivert #19256F ana renk; gece zemini #0B1030.
const kLacivert = Color(0xFF19256F);
const kGece = Color(0xFF0B1030);
const kGeceKart = Color(0xFF141B4A);
const kGunduzZemin = Color(0xFFFFFFFF);
const kGunduzKart = Color(0xFFF2F4FA);
const kVurgu = Color(0xFF2F80ED);     // yol/rota mavisi
const kYesil = Color(0xFF1E9E5A);     // yakıt yeterli
const kSari = Color(0xFFE0B400);      // uyarı (zemin ve çizgi için, yazı için değil)
const kKirmizi = Color(0xFFD9342B);   // kritik
const kGriYazi = Color(0xFF6B739A);

/// Gece / gündüz: kullanıcı seçimi (sistem, gündüz, gece) + gün batımına göre otomatik.
final temaKipi = ValueNotifier<ThemeMode>(ThemeMode.system);

ThemeData gunduzTema() => _tema(Brightness.light, kGunduzZemin, kGunduzKart, kLacivert);
ThemeData geceTema() => _tema(Brightness.dark, kGece, kGeceKart, Colors.white);

ThemeData _tema(Brightness b, Color zemin, Color kart, Color yazi) {
  final sema = ColorScheme.fromSeed(seedColor: kLacivert, brightness: b, surface: zemin, primary: b == Brightness.dark ? const Color(0xFF8FA2FF) : kLacivert);
  return ThemeData(
    useMaterial3: true,
    brightness: b,
    colorScheme: sema,
    scaffoldBackgroundColor: zemin,
    cardTheme: CardThemeData(color: kart, elevation: 0, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), margin: EdgeInsets.zero),
    appBarTheme: AppBarTheme(backgroundColor: zemin, foregroundColor: yazi, elevation: 0, centerTitle: false, titleTextStyle: TextStyle(color: yazi, fontSize: 20, fontWeight: FontWeight.w700)),
    textTheme: Typography.material2021(platform: TargetPlatform.iOS).englishLike.apply(bodyColor: yazi, displayColor: yazi),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: kLacivert, foregroundColor: Colors.white, minimumSize: const Size.fromHeight(50), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(foregroundColor: yazi, minimumSize: const Size.fromHeight(50), side: BorderSide(color: yazi.withValues(alpha: .3)), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)))),
    inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: kart, border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none)),
    navigationBarTheme: NavigationBarThemeData(backgroundColor: kart, indicatorColor: kLacivert.withValues(alpha: b == Brightness.dark ? .6 : .15), labelTextStyle: WidgetStatePropertyAll(TextStyle(color: yazi, fontSize: 12, fontWeight: FontWeight.w600))),
    dividerColor: yazi.withValues(alpha: .1),
  );
}

extension TemaX on BuildContext {
  bool get gece => Theme.of(this).brightness == Brightness.dark;
  Color get kart => gece ? kGeceKart : kGunduzKart;
  Color get yazi => gece ? Colors.white : kLacivert;
}
