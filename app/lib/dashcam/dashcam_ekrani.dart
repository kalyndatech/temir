import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../algila/trafik_katmani.dart';
import '../hesap/hesap_metinleri.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'dashcam_galeri_ekrani.dart';
import 'dashcam_metinleri.dart';
import 'dashcam_servisi.dart';

/// Dash cam ekranı: tam ekran önizleme, kayıt başlat/durdur, Kilitle, Kayıtlar. Ekran açıkken wakelock.
/// Harita ekranı bunu push eder. Kayıt sürerken geri dönülürse kayıt sürer (servis tutar); durdurulmuşsa kamera kapanır.
/// Navigasyonla yan yana küçük görüntü için `DashcamKucukOnizleme` (harita ekranı isterse yerleştirir).
class DashcamEkrani extends StatefulWidget {
  const DashcamEkrani({super.key});
  @override
  State<DashcamEkrani> createState() => _DashcamEkraniState();
}

class _DashcamEkraniState extends State<DashcamEkrani> with WidgetsBindingObserver {
  final _d = DashcamServisi.instance;
  bool _hazirlaniyor = true;
  int _sonOtoKilit = 0;

  @override
  void initState() {
    super.initState();
    dashcamMetinleriniYukle();
    hesapMetinleriniYukle();
    WidgetsBinding.instance.addObserver(this);
    WakelockPlus.enable();
    _sonOtoKilit = _d.otoKilit.value;
    _d.otoKilit.addListener(_otoKilitUyarisi);
    _d.hazirla().whenComplete(() { if (mounted) setState(() => _hazirlaniyor = false); });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _d.otoKilit.removeListener(_otoKilitUyarisi);
    WakelockPlus.disable();
    _d.kapat(); // kayıt sürüyorsa kapatmaz
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Arka plana gidince kamera işletim sistemi tarafından durdurulur; kaydı düzgün kapat.
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive) {
      if (_d.kayitta.value) _d.kayitDurdur();
    } else if (state == AppLifecycleState.resumed) {
      _d.hazirla().whenComplete(() { if (mounted) setState(() {}); });
    }
  }

  void _otoKilitUyarisi() {
    if (_d.otoKilit.value == _sonOtoKilit || !mounted) return;
    _sonOtoKilit = _d.otoKilit.value;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m(context)['dc_oto_kilit']!)));
  }

  String _sure(int sn) => '${(sn ~/ 60).toString().padLeft(2, '0')}:${(sn % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    final k = _d.kamera;
    return Scaffold(
      backgroundColor: kGece,
      appBar: AppBar(
        backgroundColor: kGece, foregroundColor: Colors.white,
        title: Text(s['dc_baslik']!),
        actions: [
          ValueListenableBuilder<bool>(
            valueListenable: _d.algilama,
            builder: (_, acik, _) => IconButton(
              tooltip: s['dc_algila'],
              icon: Icon(acik ? Icons.directions_car_filled : Icons.directions_car_outlined, color: acik ? Colors.white : Colors.white54),
              onPressed: () => _d.algilamaAyarla(!acik),
            ),
          ),
          IconButton(
            tooltip: s['dc_galeri'],
            icon: const Icon(Icons.video_library_outlined),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const DashcamGaleriEkrani())),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(children: [
          Expanded(
            child: Center(
              child: _hazirlaniyor
                  ? const CircularProgressIndicator(color: Colors.white70)
                  : k == null || !k.value.isInitialized
                      ? Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(_d.hata == 'kamera_yok' ? s['dc_kamera_yok']! : s['dc_izin_yok']!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70, fontSize: 15)),
                        )
                      : Stack(fit: StackFit.expand, children: [
                          // önizleme dik (telefon dik tutulur); tanınan nesnelerin kutuları aynı alana çizilir
                          Center(child: AspectRatio(aspectRatio: 1 / k.value.aspectRatio, child: Stack(fit: StackFit.expand, children: [CameraPreview(k), const TrafikKatmani()]))),
                          Positioned(top: 12, left: 12, right: 12, child: _DurumSeridi(servis: _d, sureBicim: _sure)),
                        ]),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
            child: ValueListenableBuilder<bool>(
              valueListenable: _d.kayitta,
              builder: (_, kayitta, _) => Row(children: [
                Expanded(
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: kayitta ? kKirmizi : kVurgu),
                    onPressed: k == null ? null : () async { kayitta ? await _d.kayitDurdur() : await _d.kayitBaslat(); if (mounted) setState(() {}); },
                    icon: Icon(kayitta ? Icons.stop : Icons.fiber_manual_record),
                    label: Text(kayitta ? s['dc_kayit_dur']! : s['dc_kayit_basla']!),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ValueListenableBuilder<bool>(
                    valueListenable: _d.mevcutKilitli,
                    builder: (_, kilitli, _) => OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: BorderSide(color: kilitli ? kSari : Colors.white38)),
                      onPressed: !kayitta || kilitli ? null : () async {
                        final mesajci = ScaffoldMessenger.of(context);
                        await _d.kilitle();
                        mesajci.showSnackBar(SnackBar(content: Text(s['dc_kilitlendi']!)));
                      },
                      icon: Icon(kilitli ? Icons.lock : Icons.lock_open),
                      label: Text(kilitli ? s['dc_kilitli']! : s['dc_kilitle']!),
                    ),
                  ),
                ),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

class _DurumSeridi extends StatelessWidget {
  final DashcamServisi servis;
  final String Function(int) sureBicim;
  const _DurumSeridi({required this.servis, required this.sureBicim});

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(color: kGece.withValues(alpha: .65), borderRadius: BorderRadius.circular(10)),
      child: Row(children: [
        ValueListenableBuilder<bool>(
          valueListenable: servis.kayitta,
          builder: (_, kayitta, _) => Row(children: [
            Container(width: 10, height: 10, decoration: BoxDecoration(color: kayitta ? kKirmizi : kGriYazi, shape: BoxShape.circle)),
            const SizedBox(width: 8),
            Text(kayitta ? s['dc_kayitta']! : s['dc_hazir']!, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13, letterSpacing: 1)),
          ]),
        ),
        const SizedBox(width: 14),
        ValueListenableBuilder<int>(
          valueListenable: servis.parcaSure,
          builder: (_, sn, _) => ValueListenableBuilder<int>(
            valueListenable: servis.parcaNo,
            builder: (_, n, _) => Text(n == 0 ? '' : doldur(s['dc_parca']!, {'n': '$n', 's': sureBicim(sn)}), style: const TextStyle(color: Colors.white70, fontSize: 13)),
          ),
        ),
        const Spacer(),
        ValueListenableBuilder<double>(
          valueListenable: servis.hizKmh,
          builder: (_, v, _) => Text(doldur(s['dc_hiz']!, {'v': v.round().toString()}), style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700)),
        ),
      ]),
    );
  }
}

/// Navigasyon ekranında köşeye yerleştirilebilen küçük canlı görüntü (kayıt sürüyorsa). Dokununca DashcamEkrani açılır.
class DashcamKucukOnizleme extends StatelessWidget {
  final double genislik;
  const DashcamKucukOnizleme({super.key, this.genislik = 120});
  @override
  Widget build(BuildContext context) {
    final d = DashcamServisi.instance;
    return ValueListenableBuilder<bool>(
      valueListenable: d.kayitta,
      builder: (_, kayitta, _) {
        final k = d.kamera;
        if (!kayitta || k == null || !k.value.isInitialized) return const SizedBox.shrink();
        return GestureDetector(
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const DashcamEkrani())),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: SizedBox(
              width: genislik, height: genislik / k.value.aspectRatio,
              child: Stack(fit: StackFit.expand, children: [
                CameraPreview(k),
                Positioned(top: 6, left: 6, child: Container(width: 8, height: 8, decoration: const BoxDecoration(color: kKirmizi, shape: BoxShape.circle))),
              ]),
            ),
          ),
        );
      },
    );
  }
}
