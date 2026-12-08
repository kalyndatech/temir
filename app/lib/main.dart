import 'ses/ses_uyarilari.dart';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'arac/arac_deposu.dart';
import 'arac/arac_ekrani.dart';
import 'harita/harita_ekrani.dart';
import 'harita/vektor_altlik.dart';
import 'hesap/hesap_kapisi.dart';
import 'hesap/hesap_ekrani.dart';
import 'hesap/hesap_servisi.dart' show kKapiAtla;
import 'istatistik/istatistik_ekrani.dart';
import 'ortak/metinler.dart';
import 'tema/tema.dart';
import 'tema/tema_servisi.dart';
import 'kayit/yolculuk_deposu.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp, DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
  await TemaServisi.instance.baslat();
  VektorAltlik.onYukle();
  await SesUyarilari.yukle();
  if (kKapiAtla) await AracDeposu.instance.ornekEkle();
  unawaited(YolculukDeposu.instance.yarimKalanlariKapat());   // uygulama yolculuk sürerken kapandıysa kaydı tamamla
  runApp(const KalyndaDriveApp());
}

class KalyndaDriveApp extends StatelessWidget {
  const KalyndaDriveApp({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<ThemeMode>(
        valueListenable: temaKipi,
        builder: (_, kip, _) => ValueListenableBuilder<String>(
          valueListenable: uygulamaDili,
          builder: (_, dil, _) => MaterialApp(
            title: 'Temir',
            debugShowCheckedModeBanner: false,
            theme: gunduzTema(),
            darkTheme: geceTema(),
            themeMode: kip,
            locale: Locale(dil),
            supportedLocales: kDiller.keys.map(Locale.new),
            localizationsDelegates: const [GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
            home: const HesapKapisi(child: AnaIskelet()),
          ),
        ),
      );
}

/// Alt gezinme: Harita (navigasyon) · Araçlar · İstatistik · Hesap.
class AnaIskelet extends StatefulWidget {
  const AnaIskelet({super.key});
  @override
  State<AnaIskelet> createState() => _AnaIskeletState();
}

class _AnaIskeletState extends State<AnaIskelet> {
  int _sekme = 0;
  // Açılış hızı: yalnız açılan sekme kurulur (Araçlar/Geçmiş/Hesap ilk dokunuşta); pil: harita sekmesi görünmüyorken 3D motor durur.
  final Set<int> _acilan = {0};
  @override
  Widget build(BuildContext context) {
    final s = m(context);
    return Scaffold(
      body: IndexedStack(index: _sekme, children: [const HaritaEkrani(), _acilan.contains(1) ? const AracEkrani() : const SizedBox.shrink(), _acilan.contains(2) ? const IstatistikEkrani() : const SizedBox.shrink(), _acilan.contains(3) ? const HesapEkrani() : const SizedBox.shrink()]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _sekme,
        onDestinationSelected: (i) { setState(() { _sekme = i; _acilan.add(i); }); haritaSekmesiAcik.value = i == 0; },
        destinations: [
          NavigationDestination(icon: const Icon(Icons.navigation_outlined), selectedIcon: const Icon(Icons.navigation), label: s['sekme_harita']!),
          NavigationDestination(icon: const Icon(Icons.directions_car_outlined), selectedIcon: const Icon(Icons.directions_car), label: s['sekme_arac']!),
          NavigationDestination(icon: const Icon(Icons.history), selectedIcon: const Icon(Icons.history), label: s['sekme_gecmis']!),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: s['sekme_hesap']!),
        ],
      ),
    );
  }
}
