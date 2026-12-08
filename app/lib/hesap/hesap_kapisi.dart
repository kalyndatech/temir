import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';
import 'package:url_launcher/url_launcher.dart';

import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'hesap_metinleri.dart';
import 'hesap_servisi.dart';
import 'kullanici_ayarlari.dart';
import 'nabiz_servisi.dart';
import 'senkron_servisi.dart';

/// HESAP KAPISI — Temir'de giriş İSTEĞE BAĞLI (Serkan 7 Ara 2026: herkes girişsiz indirip kullanabilsin).
/// Oturum yoksa uygulama doğrudan açılır; giriş Hesabım'daki "Giriş yap" ile (GirisKapisi sayfa olarak açılır).
/// iOS: Apple ile giriş + Google; Android: Google; en altta küçük "e-posta ile giriş" (6 haneli kod; mağaza inceleme hesabı).
/// Kayıtlı oturum varsa kapı hiç görünmez.
class HesapKapisi extends StatefulWidget {
  final Widget child;
  const HesapKapisi({super.key, required this.child});
  @override
  State<HesapKapisi> createState() => _HesapKapisiState();
}

class _HesapKapisiState extends State<HesapKapisi> with WidgetsBindingObserver {
  final _h = HesapServisi.instance;
  bool _arkaBasladi = false;
  bool _acilisBitti = false;

  @override
  void initState() {
    super.initState();
    hesapMetinleriniYukle();
    WidgetsBinding.instance.addObserver(this);
    unawaited(KullaniciAyarlari.instance.yukle());
    unawaited(_kayitliDil());
    unawaited(_h.baslat());
    Future.delayed(kAcilisSuresi, () { if (mounted) setState(() => _acilisBitti = true); });
  }

  /// Hesabım'da seçilen dil (shared_preferences 'dil') uygulama açılışında geri yüklenir.
  Future<void> _kayitliDil() async {
    final d = (await SharedPreferences.getInstance()).getString('dil');
    if (d != null && kDiller.containsKey(d)) uygulamaDili.value = d;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _h.girisli) unawaited(SenkronServisi.instance.gonder());
  }

  void _girisSonrasi() {
    if (_arkaBasladi) return;
    _arkaBasladi = true;
    NabizServisi.instance.baslat();
    unawaited(SenkronServisi.instance.gonder());
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<bool>(
        valueListenable: _h.hazir,
        builder: (_, hazir, _) => ValueListenableBuilder<Hesap?>(
          valueListenable: _h.hesap,
          builder: (_, hesap, _) {
            if (!_acilisBitti) return const _Acilis();
            if (hesap != null && _h.girisli) {
              WidgetsBinding.instance.addPostFrameCallback((_) => _girisSonrasi());
              return widget.child;
            }
            _arkaBasladi = false;
            return widget.child;
          },
        ),
      );
}

/// Animasyonlu açılış ekranı: sistem açılışındaki ikon (gece laciverti zemin) büyüyüp yerine oturur, altından uygulama adı
/// süzülerek gelir. Her açılışta ~1,7 sn; hesap servisi bu sürede arka planda hazırlanır (açılışı uzatmaz).
const kAcilisSuresi = Duration(milliseconds: 1700);

class _Acilis extends StatefulWidget {
  const _Acilis();
  @override
  State<_Acilis> createState() => _AcilisState();
}

class _AcilisState extends State<_Acilis> with SingleTickerProviderStateMixin {
  late final AnimationController _a = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300))..forward();
  @override
  void dispose() { _a.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final ikonO = CurvedAnimation(parent: _a, curve: const Interval(0.0, 0.55, curve: Curves.easeOutBack));
    final yazi = CurvedAnimation(parent: _a, curve: const Interval(0.35, 0.85, curve: Curves.easeOutCubic));
    final cizgi = CurvedAnimation(parent: _a, curve: const Interval(0.6, 1.0, curve: Curves.easeInOut));
    return Scaffold(
      backgroundColor: kGece,
      body: Center(
        child: AnimatedBuilder(
          animation: _a,
          builder: (_, _) => Column(mainAxisSize: MainAxisSize.min, children: [
            Transform.scale(
              scale: 0.62 + 0.38 * ikonO.value,
              child: Container(
                width: 132, height: 132,
                decoration: BoxDecoration(borderRadius: BorderRadius.circular(30), boxShadow: [BoxShadow(color: const Color(0xFF1E6BFF).withValues(alpha: 0.35 * ikonO.value.clamp(0.0, 1.0)), blurRadius: 40, spreadRadius: 2)]),
                child: Image.asset('assets/marka/ikon.png', width: 132, height: 132, filterQuality: FilterQuality.high),
              ),
            ),
            const SizedBox(height: 26),
            Opacity(
              opacity: yazi.value,
              child: Transform.translate(
                offset: Offset(0, 18 * (1 - yazi.value)),
                child: Column(children: [
                  const Text('Temir', style: TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -0.4)),
                  const SizedBox(height: 12),
                  Container(width: 64 * cizgi.value, height: 3, decoration: BoxDecoration(color: const Color(0xFF4F8BFF), borderRadius: BorderRadius.circular(2))),
                ]),
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class GirisKapisi extends StatefulWidget {
  const GirisKapisi({super.key});
  @override
  State<GirisKapisi> createState() => _GirisKapisiState();
}

enum _Adim { secim, eposta, kod }

class _GirisKapisiState extends State<GirisKapisi> {
  final _h = HesapServisi.instance;

  @override
  void initState() {
    super.initState();
    _h.hesap.addListener(_girildi);
  }

  /// Hesabım'dan sayfa olarak açıldıysa giriş olunca kendiliğinden kapanır.
  void _girildi() {
    if (_h.girisli && mounted && Navigator.of(context).canPop()) Navigator.of(context).pop();
  }

  _Adim _adim = _Adim.secim;
  bool _mesgul = false;
  String? _hata;
  final _eposta = TextEditingController(), _kod = TextEditingController();
  int _bekle = 0;
  Timer? _sayac;

  @override
  void dispose() {
    _h.hesap.removeListener(_girildi);
    _sayac?.cancel();
    _eposta.dispose();
    _kod.dispose();
    super.dispose();
  }

  String _hataMetni(Map<String, String> s, Object e) {
    final kod = e is HesapHatasi ? e.kod : '';
    return switch (kod) {
      'baglanti_yok' || 'zaman_asimi' => s['hs_baglanti']!,
      'hesap_askida' => s['hs_askida']!,
      'gecersiz_eposta' => s['gk_eposta_hatali']!,
      'gecersiz_kod' => s['gk_kod_hatali']!,
      'cok_fazla_deneme' => s['gk_bekle']!,
      _ => s['hs_giris_hata']!,
    };
  }

  Future<void> _calistir(Future<void> Function() is_) async {
    setState(() { _mesgul = true; _hata = null; });
    try {
      await is_();
    } catch (e) {
      if (mounted) setState(() => _hata = _hataMetni(m(context), e));
    } finally {
      if (mounted) setState(() => _mesgul = false);
    }
  }

  void _sayacBaslat() {
    _sayac?.cancel();
    setState(() => _bekle = 60);
    _sayac = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted || _bekle <= 1) { t.cancel(); if (mounted) setState(() => _bekle = 0); return; }
      setState(() => _bekle--);
    });
  }

  Future<void> _kodIste() async {
    final e = _eposta.text.trim();
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$').hasMatch(e)) {
      setState(() => _hata = m(context)['gk_eposta_hatali']);
      return;
    }
    await _calistir(() async {
      await _h.epostaKodIste(e, uygulamaDili.value);
      if (!mounted) return;
      setState(() => _adim = _Adim.kod);
      _sayacBaslat();
    });
  }

  Future<void> _kodlaGir() async {
    final k = _kod.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(k)) {
      setState(() => _hata = m(context)['gk_kod_hatali']);
      return;
    }
    await _calistir(() => _h.epostaIleGir(_eposta.text.trim(), k));
  }

  InputDecoration _alan(String etiket) => InputDecoration(
        labelText: etiket,
        labelStyle: const TextStyle(color: Colors.white60),
        filled: true,
        fillColor: Colors.white.withValues(alpha: .06),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white24)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white24)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white70, width: 1.5)),
      );

  Widget _dugme(String metin, VoidCallback? f) => SizedBox(
        height: 50, width: double.infinity,
        child: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: kVurgu, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
          onPressed: _mesgul ? null : f,
          child: Text(metin, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
        ),
      );

  Widget _appleDugme(Map<String, String> s) => SizedBox(
        height: 54,
        child: SignInWithAppleButton(
          text: s['gk_apple']!,
          style: SignInWithAppleButtonStyle.white,
          borderRadius: const BorderRadius.all(Radius.circular(12)),
          onPressed: _mesgul ? () {} : () => _calistir(() async { await _h.appleIleGir(); }),
        ),
      );

  Widget _googleDugme(Map<String, String> s) => SizedBox(
        height: 54, width: double.infinity,
        child: OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            backgroundColor: Colors.white, foregroundColor: kLacivert,
            side: const BorderSide(color: Color(0xFFDADCE0)),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          onPressed: _mesgul ? null : () => _calistir(() async { await _h.googleIleGir(); }),
          icon: const Text('G', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 20, color: Color(0xFF4285F4))),
          label: Text(s['gk_google']!, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
        ),
      );

  List<Widget> _secim(Map<String, String> s) {
    final dugmeler = <Widget>[
      if (Platform.isIOS && _h.appleAcik) _appleDugme(s),
      if (_h.googleAcik) _googleDugme(s),
    ];
    return [for (var i = 0; i < dugmeler.length; i++) ...[if (i > 0) const SizedBox(height: 14), dugmeler[i]]];
  }

  List<Widget> _epostaAdimi(Map<String, String> s) => [
        TextField(
          controller: _eposta, autofocus: true,
          onChanged: (_) { if (_hata != null) setState(() => _hata = null); },
          keyboardType: TextInputType.emailAddress, autocorrect: false,
          textInputAction: TextInputAction.send, onSubmitted: (_) => _kodIste(),
          autofillHints: const [AutofillHints.email],
          style: const TextStyle(color: Colors.white, fontSize: 16), decoration: _alan(s['gk_eposta_alan']!),
        ),
        const SizedBox(height: 12),
        _dugme(s['gk_kod_gonder']!, _kodIste),
        TextButton(onPressed: _mesgul ? null : () => setState(() { _adim = _Adim.secim; _hata = null; }),
            child: Text(s['gk_geri']!, style: const TextStyle(color: Colors.white70))),
      ];

  List<Widget> _kodAdimi(Map<String, String> s) => [
        Text(doldur(s['gk_kod_gonderildi']!, {'e': _eposta.text.trim()}), textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.white70, fontSize: 13, height: 1.4)),
        const SizedBox(height: 12),
        TextField(
          controller: _kod, autofocus: true,
          // 6. hane girilince giriş kendiliğinden başlar (rakam klavyesinde "tamam" yok; kısa ekranlarda düğme örtülüyor)
          onChanged: (v) {
            if (_hata != null) setState(() => _hata = null);
            if (v.trim().length == 6 && !_mesgul) _kodlaGir();
          },
          keyboardType: TextInputType.number, textInputAction: TextInputAction.done, maxLength: 6, textAlign: TextAlign.center,
          autofillHints: const [AutofillHints.oneTimeCode], onSubmitted: (_) => _kodlaGir(),
          style: const TextStyle(color: Colors.white, fontSize: 24, letterSpacing: 8, fontWeight: FontWeight.w600),
          decoration: _alan(s['gk_kod_alan']!).copyWith(counterText: ''),
        ),
        const SizedBox(height: 12),
        _dugme(s['gk_giris']!, _kodlaGir),
        TextButton(
          onPressed: _mesgul || _bekle > 0 ? null : _kodIste,
          child: Text(_bekle > 0 ? '${s['gk_tekrar']!} (${_bekle}s)' : s['gk_tekrar']!, style: const TextStyle(color: Colors.white70)),
        ),
        TextButton(onPressed: _mesgul ? null : () => setState(() { _adim = _Adim.secim; _hata = null; _kod.clear(); }),
            child: Text(s['gk_geri']!, style: const TextStyle(color: Colors.white54))),
      ];

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    return PopScope(
      canPop: true,
      child: Scaffold(
        backgroundColor: kGece,
        appBar: Navigator.of(context).canPop()
            ? AppBar(backgroundColor: kGece, foregroundColor: Colors.white, elevation: 0, leading: const CloseButton())
            : null,
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: AutofillGroup(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    // Marka: büyük tipografi, süs ikonu yok
                    Text(s['uyg_ad']!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
                    const SizedBox(height: 6),
                    Text(s['gk_baslik']!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 10),
                    Text(s['gk_neden']!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70, fontSize: 14.5, height: 1.45)),
                    const SizedBox(height: 28),
                    ...switch (_adim) { _Adim.secim => _secim(s), _Adim.eposta => _epostaAdimi(s), _Adim.kod => _kodAdimi(s) },
                    if (_mesgul) const Padding(padding: EdgeInsets.only(top: 14), child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white70)))),
                    if (_hata != null)
                      Padding(padding: const EdgeInsets.only(top: 14), child: Text(_hata!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 13.5))),
                    const SizedBox(height: 26),
                    if (_adim == _Adim.secim)
                      TextButton(
                        onPressed: _mesgul ? null : () => setState(() { _adim = _Adim.eposta; _hata = null; }),
                        child: Text(s['gk_eposta_kucuk']!, style: const TextStyle(color: Colors.white54, fontSize: 12.5)),
                      ),
                    Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      TextButton(
                        onPressed: () => launchUrl(Uri.parse(kGizlilikUrl), mode: LaunchMode.externalApplication),
                        child: Text(s['gk_gizlilik']!, style: const TextStyle(color: Colors.white54, fontSize: 12, decoration: TextDecoration.underline)),
                      ),
                      TextButton(
                        onPressed: () => launchUrl(Uri.parse(kKosullarUrl), mode: LaunchMode.externalApplication),
                        child: Text(s['gk_kosullar']!, style: const TextStyle(color: Colors.white54, fontSize: 12, decoration: TextDecoration.underline)),
                      ),
                    ]),
                  ]),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
