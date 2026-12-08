import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../ortak/metinler.dart';
import '../tema/tema.dart';
import '../tema/tema_servisi.dart';
import 'hesap_kapisi.dart';
import 'hesap_metinleri.dart';
import 'hesap_servisi.dart';
import 'kullanici_ayarlari.dart';
import 'senkron_servisi.dart';

/// Harita verisi atfı (lisans gereği uygulamada görünür olmalı; haritanın üstünde değil burada durur).
const kHaritaAtif = '© OpenStreetMap · OpenFreeMap · GHSL © EU JRC (CC BY 4.0) · Microsoft Global ML Building Footprints (ODbL) · Esri, Maxar, Earthstar Geographics · Open-Meteo (CC BY 4.0) · RainViewer';

/// Hesabım: ad, e-posta, plan, bulut yedek, dil, tema, yakıt fiyatı, birimler, eşitleme, yasal, hesap silme, çıkış.
class HesapEkrani extends StatefulWidget {
  const HesapEkrani({super.key});
  @override
  State<HesapEkrani> createState() => _HesapEkraniState();
}

class _HesapEkraniState extends State<HesapEkrani> {
  final _h = HesapServisi.instance;
  final _a = KullaniciAyarlari.instance;
  bool _mesgul = false;

  @override
  void initState() {
    super.initState();
    hesapMetinleriniYukle();
    SenkronServisi.instance.bekleyenSayisi();
  }

  Future<void> _dilSec(String d) async {
    uygulamaDili.value = d;
    (await SharedPreferences.getInstance()).setString('dil', d);
    if (_h.girisli) {
      try { await _h.profilKaydet({'dil': d}); } catch (_) {}
    }
  }

  Future<void> _sayiDuzenle(String baslik, double eski, Future<void> Function(double) kaydet) async {
    final s = m(context);
    final c = TextEditingController(text: eski.toStringAsFixed(2));
    final v = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(baslik),
        content: TextField(controller: c, autofocus: true, keyboardType: const TextInputType.numberWithOptions(decimal: true)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(s['iptal']!)),
          FilledButton(onPressed: () => Navigator.pop(ctx, double.tryParse(c.text.replaceAll(',', '.'))), style: FilledButton.styleFrom(minimumSize: const Size(90, 44)), child: Text(s['kaydet']!)),
        ],
      ),
    );
    if (v != null && v > 0) await kaydet(v);
  }

  Future<void> _secimListesi(String baslik, Map<String, String> secenekler, String secili, Future<void> Function(String) kaydet) async {
    final v = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 4, 20, 8), child: Align(alignment: Alignment.centerLeft, child: Text(baslik, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)))),
          RadioGroup<String>(
            groupValue: secili,
            onChanged: (v) => Navigator.pop(ctx, v),
            child: Column(mainAxisSize: MainAxisSize.min, children: [for (final e in secenekler.entries) RadioListTile<String>(value: e.key, title: Text(e.value))]),
          ),
          const SizedBox(height: 8),
        ]),
      ),
    );
    if (v != null) { await kaydet(v); if (mounted) setState(() {}); }
  }

  Future<bool> _onay(String metin, {bool tehlikeli = false}) async {
    final s = m(context);
    return await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            content: Text(metin),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(s['iptal']!)),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                style: FilledButton.styleFrom(minimumSize: const Size(90, 44), backgroundColor: tehlikeli ? kKirmizi : null),
                child: Text(s['tamam']!),
              ),
            ],
          ),
        ) ??
        false;
  }

  Future<void> _calistir(Future<void> Function() f) async {
    setState(() => _mesgul = true);
    try {
      await f();
    } catch (e) {
      if (!mounted) return;
      final s = m(context);
      final kod = e is HesapHatasi ? e.kod : '';
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(kod == 'baglanti_yok' || kod == 'zaman_asimi' ? s['hs_baglanti']! : s['hata']!)));
    } finally {
      if (mounted) setState(() => _mesgul = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    final gri = TextStyle(color: kGriYazi, fontSize: 13);
    return Scaffold(
      appBar: AppBar(title: Text(s['hs_baslik']!)),
      body: ValueListenableBuilder<Hesap?>(
        valueListenable: _h.hesap,
        builder: (_, hesap, _) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            // ── Uygulama adı (ikon + ad + sürüm)
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 6, 4, 16),
              child: Row(children: [
                ClipRRect(borderRadius: BorderRadius.circular(14), child: Image.asset('assets/marka/ikon.png', width: 60, height: 60, filterQuality: FilterQuality.high)),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Temir', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
                    const SizedBox(height: 2),
                    Text(_h.uygulamaSurumu, style: gri),
                  ]),
                ),
              ]),
            ),
            // ── Kimlik
            Card(
              child: Column(children: [
                ListTile(title: Text(s['hs_ad']!), subtitle: Text(hesap?.ad?.isNotEmpty == true ? hesap!.ad! : '—')),
                const Divider(height: 1),
                ListTile(title: Text(s['hs_eposta']!), subtitle: Text(hesap?.eposta ?? (hesap?.epostaGizli == true ? 'Apple (gizli)' : s['hs_giris_yok']!))),
                const Divider(height: 1),
                ListTile(
                  title: Text(s['hs_plan']!),
                  subtitle: Text(hesap?.plan == 'premium' ? s['hs_plan_premium']! : s['hs_plan_ucretsiz']!),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text(s['hs_bulut']!), subtitle: Text(s['hs_bulut_alt']!, style: gri),
                  value: hesap?.bulutYedek ?? true,
                  onChanged: _mesgul || hesap == null ? null : (v) => _calistir(() => _h.profilKaydet({'bulut_yedek': v})),
                ),
                const Divider(height: 1),
                ValueListenableBuilder<int>(
                  valueListenable: SenkronServisi.instance.bekleyen,
                  builder: (_, n, _) => ListTile(
                    title: Text(s['hs_senkron']!),
                    subtitle: Text(n == 0 ? s['hs_senkron_tamam']! : doldur(s['hs_senkron_bekleyen']!, {'n': '$n'}), style: gri),
                    trailing: _mesgul ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.sync),
                    onTap: _mesgul ? null : () => _calistir(() async { await SenkronServisi.instance.gonder(); }),
                  ),
                ),
              ]),
            ),
            const SizedBox(height: 14),
            // ── Tercihler
            Card(
              child: Column(children: [
                ValueListenableBuilder<String>(
                  valueListenable: uygulamaDili,
                  builder: (_, dil, _) => ListTile(
                    title: Text(s['hs_dil']!), subtitle: Text(kDiller[dil] ?? dil, style: gri), trailing: const Icon(Icons.chevron_right),
                    onTap: () => _secimListesi(s['hs_dil']!, kDiller, dil, _dilSec),
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  title: Text(s['hs_tema']!),
                  subtitle: Text(s['hs_tema_${TemaServisi.instance.secim}'] ?? TemaServisi.instance.secim, style: gri),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _secimListesi(s['hs_tema']!, {for (final k in ['sistem', 'gunduz', 'gece', 'otomatik']) k: s['hs_tema_$k']!}, TemaServisi.instance.secim, TemaServisi.instance.sec),
                ),
                const Divider(height: 1),
                ValueListenableBuilder<double>(
                  valueListenable: _a.yakitFiyatL,
                  builder: (_, v, _) => ListTile(
                    title: Text(s['hs_yakit']!), subtitle: Text(s['hs_yakit_l']!, style: gri),
                    trailing: Text('₺${v.toStringAsFixed(2)}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    onTap: () => _sayiDuzenle(s['hs_yakit_l']!, v, _a.yakitFiyatLKaydet),
                  ),
                ),
                const Divider(height: 1),
                ValueListenableBuilder<double>(
                  valueListenable: _a.yakitFiyatKwh,
                  builder: (_, v, _) => ListTile(
                    title: Text(s['hs_yakit']!), subtitle: Text(s['hs_yakit_kwh']!, style: gri),
                    trailing: Text('₺${v.toStringAsFixed(2)}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    onTap: () => _sayiDuzenle(s['hs_yakit_kwh']!, v, _a.yakitFiyatKwhKaydet),
                  ),
                ),
                const Divider(height: 1),
                ValueListenableBuilder<String>(
                  valueListenable: _a.birim,
                  builder: (_, b, _) => ListTile(
                    title: Text(s['hs_birim']!), subtitle: Text(s['hs_birim_$b']!, style: gri), trailing: const Icon(Icons.chevron_right),
                    onTap: () => _secimListesi(s['hs_birim']!, {'metrik': s['hs_birim_metrik']!, 'imperial': s['hs_birim_imperial']!}, b, _a.birimKaydet),
                  ),
                ),
              ]),
            ),
            const SizedBox(height: 14),
            // ── Yasal
            Card(
              child: Column(children: [
                ListTile(title: Text(s['gk_gizlilik']!), trailing: const Icon(Icons.open_in_new, size: 18), onTap: () => launchUrl(Uri.parse(kGizlilikUrl), mode: LaunchMode.externalApplication)),
                const Divider(height: 1),
                ListTile(title: Text(s['gk_kosullar']!), trailing: const Icon(Icons.open_in_new, size: 18), onTap: () => launchUrl(Uri.parse(kKosullarUrl), mode: LaunchMode.externalApplication)),
                const Divider(height: 1),
                ListTile(title: Text(s['hs_surum']!), trailing: Text(_h.uygulamaSurumu, style: gri)),
                const Divider(height: 1),
                ListTile(title: Text(s['hs_harita_veri']!), subtitle: Text(kHaritaAtif, style: gri)),
              ]),
            ),
            const SizedBox(height: 14),
            // ── Giriş (isteğe bağlı) / çıkış / silme
            if ((hesap == null || !_h.girisli) && !_h.sunucuVar) ...[
            ] else if (hesap == null || !_h.girisli) ...[
              FilledButton(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const GirisKapisi())),
                child: Text(s['gk_giris']!),
              ),
              const SizedBox(height: 6),
              Text(s['hs_giris_alt']!, textAlign: TextAlign.center, style: gri),
            ] else ...[
              OutlinedButton(
              onPressed: _mesgul ? null : () async { if (await _onay(s['hs_cikis_onay']!)) await _calistir(_h.cikis); },
              child: Text(s['hs_cikis']!),
            ),
            const SizedBox(height: 10),
            TextButton(
              onPressed: _mesgul ? null : () async { if (await _onay(s['hs_hesap_sil_onay']!, tehlikeli: true)) await _calistir(_h.hesabiSil); },
              child: Text(s['hs_hesap_sil']!, style: const TextStyle(color: kKirmizi)),
            ),
            Text(s['hs_hesap_sil_alt']!, textAlign: TextAlign.center, style: gri),
            ],
          ],
        ),
      ),
    );
  }
}
