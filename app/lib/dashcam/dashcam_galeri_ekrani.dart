import 'dart:io';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:share_plus/share_plus.dart';
import 'package:video_player/video_player.dart';

import '../hesap/hesap_metinleri.dart';
import '../hesap/kullanici_ayarlari.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'dashcam_metinleri.dart';
import 'dashcam_servisi.dart';

/// Dash cam kayıtları: liste (tarih, süre, boyut, kilit), oynat, paylaş, sil, kilit değiştir; depolama sınırı ayarı.
class DashcamGaleriEkrani extends StatefulWidget {
  const DashcamGaleriEkrani({super.key});
  @override
  State<DashcamGaleriEkrani> createState() => _DashcamGaleriEkraniState();
}

class _DashcamGaleriEkraniState extends State<DashcamGaleriEkrani> {
  final _d = DashcamServisi.instance;
  List<DashcamKaydi> _liste = [];
  bool _yukleniyor = true;

  @override
  void initState() {
    super.initState();
    dashcamMetinleriniYukle();
    _yukle();
  }

  Future<void> _yukle() async {
    final l = await _d.kayitlar();
    await _d.kullanilanHesapla();
    if (mounted) setState(() { _liste = l; _yukleniyor = false; });
  }

  String _boyut(int b) => b >= 1 << 30 ? '${(b / (1 << 30)).toStringAsFixed(2)} GB' : '${(b / (1 << 20)).toStringAsFixed(0)} MB';
  String _sure(int sn) => '${(sn ~/ 60).toString().padLeft(2, '0')}:${(sn % 60).toString().padLeft(2, '0')}';

  Future<void> _sil(DashcamKaydi k) async {
    final s = m(context);
    final onay = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        content: Text(s['dc_sil_onay']!),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(s['iptal']!)),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), style: FilledButton.styleFrom(minimumSize: const Size(90, 44), backgroundColor: kKirmizi), child: Text(s['sil']!)),
        ],
      ),
    );
    if (onay == true) { await _d.sil(k); await _yukle(); }
  }

  Future<void> _sinirSec() async {
    final s = m(context);
    final a = KullaniciAyarlari.instance;
    final v = await showModalBottomSheet<double>(
      context: context, showDragHandle: true,
      builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 4, 20, 8), child: Align(alignment: Alignment.centerLeft, child: Text(s['dc_sinir']!, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)))),
        RadioGroup<double>(
          groupValue: a.dashcamSinirGb.value,
          onChanged: (v) => Navigator.pop(ctx, v),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            for (final gb in [1.0, 2.0, 4.0, 8.0, 16.0, 32.0]) RadioListTile<double>(value: gb, title: Text('${gb.toStringAsFixed(0)} GB')),
          ]),
        ),
        const SizedBox(height: 8),
      ])),
    );
    if (v != null) { await a.dashcamSinirKaydet(v); if (mounted) setState(() {}); }
  }

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    final gb = KullaniciAyarlari.instance.dashcamSinirGb.value;
    return Scaffold(
      appBar: AppBar(title: Text(s['dc_galeri']!)),
      body: Column(children: [
        ValueListenableBuilder<int>(
          valueListenable: _d.kullanilanBayt,
          builder: (_, b, _) => ListTile(
            title: Text(doldur(s['dc_depolama']!, {'k': (b / (1 << 30)).toStringAsFixed(2), 's': gb.toStringAsFixed(0)})),
            subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const SizedBox(height: 6),
              ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: (b / (gb * (1 << 30))).clamp(0.0, 1.0), minHeight: 6, color: kVurgu, backgroundColor: context.kart)),
              const SizedBox(height: 4),
              Text(s['dc_sinir_alt']!, style: TextStyle(color: kGriYazi, fontSize: 12)),
            ]),
            trailing: const Icon(Icons.tune),
            onTap: _sinirSec,
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: _yukleniyor
              ? const Center(child: CircularProgressIndicator())
              : _liste.isEmpty
                  ? Center(child: Text(s['dc_bos']!, style: TextStyle(color: kGriYazi)))
                  : ListView.separated(
                      itemCount: _liste.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (_, i) {
                        final k = _liste[i];
                        return ListTile(
                          leading: Icon(k.kilitli ? Icons.lock : Icons.videocam_outlined, color: k.kilitli ? kSari : null),
                          title: Text(DateFormat('dd.MM.yyyy HH:mm').format(k.baslangic)),
                          subtitle: Text('${_sure(k.sureSn)} · ${_boyut(k.boyutBayt)}${k.yolculukId != null ? ' · #${k.yolculukId}' : ''}'),
                          trailing: PopupMenuButton<String>(
                            onSelected: (v) async {
                              switch (v) {
                                case 'oynat': await Navigator.of(context).push(MaterialPageRoute(builder: (_) => _OynaticiEkrani(kayit: k)));
                                case 'paylas': await Share.shareXFiles([XFile(k.dosya)]);
                                case 'kilit': await _d.kilitDegistir(k, !k.kilitli); await _yukle();
                                case 'sil': await _sil(k);
                              }
                            },
                            itemBuilder: (_) => [
                              PopupMenuItem(value: 'oynat', child: Text(s['dc_oynat']!)),
                              PopupMenuItem(value: 'paylas', child: Text(s['dc_paylas']!)),
                              PopupMenuItem(value: 'kilit', child: Text(k.kilitli ? s['dc_kilit_kaldir']! : s['dc_kilitle']!)),
                              PopupMenuItem(value: 'sil', child: Text(s['sil']!, style: const TextStyle(color: kKirmizi))),
                            ],
                          ),
                          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => _OynaticiEkrani(kayit: k))),
                        );
                      },
                    ),
        ),
      ]),
    );
  }
}

class _OynaticiEkrani extends StatefulWidget {
  final DashcamKaydi kayit;
  const _OynaticiEkrani({required this.kayit});
  @override
  State<_OynaticiEkrani> createState() => _OynaticiEkraniState();
}

class _OynaticiEkraniState extends State<_OynaticiEkrani> {
  late final VideoPlayerController _c = VideoPlayerController.file(File(widget.kayit.dosya));
  bool _hazir = false;

  @override
  void initState() {
    super.initState();
    _c.initialize().then((_) { if (mounted) { setState(() => _hazir = true); _c.play(); } });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    return Scaffold(
      backgroundColor: kGece,
      appBar: AppBar(
        backgroundColor: kGece, foregroundColor: Colors.white,
        title: Text(DateFormat('dd.MM.yyyy HH:mm').format(widget.kayit.baslangic)),
        actions: [
          IconButton(tooltip: s['dc_paylas'], icon: const Icon(Icons.ios_share), onPressed: () => Share.shareXFiles([XFile(widget.kayit.dosya)])),
        ],
      ),
      body: Center(
        child: _hazir
            ? GestureDetector(
                onTap: () => setState(() => _c.value.isPlaying ? _c.pause() : _c.play()),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  AspectRatio(aspectRatio: _c.value.aspectRatio, child: VideoPlayer(_c)),
                  VideoProgressIndicator(_c, allowScrubbing: true, colors: const VideoProgressColors(playedColor: kVurgu, bufferedColor: Colors.white24, backgroundColor: Colors.white12)),
                ]),
              )
            : const CircularProgressIndicator(color: Colors.white70),
      ),
    );
  }
}
