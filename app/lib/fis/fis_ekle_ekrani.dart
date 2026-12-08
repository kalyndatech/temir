import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:latlong2/latlong.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../arac/arac_deposu.dart';
import '../hesap/hesap_metinleri.dart';
import '../hesap/kullanici_ayarlari.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import 'fis_ayristirici.dart';
import 'ocr_koprusu.dart';
import 'fis_metinleri.dart';
import 'fis_servisi.dart';

/// Fiş ekle: kamera/galeri → cihaz üstü OCR (ML Kit Latin) → düzenlenebilir form → kaydet.
/// Kaydetme aracın yakıt seviyesini ve öğrenilen tüketimini günceller (FisServisi).
/// Dönüş: kaydedildiyse `FisKayitSonucu`, aksi hâlde null.
class FisEkleEkrani extends StatefulWidget {
  final Arac arac;
  const FisEkleEkrani({super.key, required this.arac});
  @override
  State<FisEkleEkrani> createState() => _FisEkleEkraniState();
}

class _FisEkleEkraniState extends State<FisEkleEkrani> {
  late Arac _arac = widget.arac;
  List<Arac> _araclar = [];
  final _istasyon = TextEditingController(), _yakit = TextEditingController(), _miktar = TextEditingController(),
      _birim = TextEditingController(), _toplam = TextEditingController(), _km = TextEditingController();
  DateTime _tarih = DateTime.now();
  bool _tamDepo = true;
  String _fotoYolu = '', _ham = '';
  LatLng? _konum;
  bool _konumAraniyor = false, _okunuyor = false, _kaydediliyor = false;
  double? _guven;
  final _picker = ImagePicker();

  @override
  void initState() {
    super.initState();
    fisMetinleriniYukle();
    hesapMetinleriniYukle();
    _km.text = _arac.kmSayac > 0 ? '${_arac.kmSayac}' : '';
    _birim.text = KullaniciAyarlari.instance.fiyat(_arac.yakit == YakitTuru.elektrik).toStringAsFixed(2);
    unawaited(AracDeposu.instance.hepsi().then((l) { if (mounted) setState(() => _araclar = l); }));
    unawaited(_konumAl());
  }

  @override
  void dispose() {
    for (final c in [_istasyon, _yakit, _miktar, _birim, _toplam, _km]) { c.dispose(); }
    super.dispose();
  }

  Future<void> _konumAl() async {
    setState(() => _konumAraniyor = true);
    try {
      var izin = await Geolocator.checkPermission();
      if (izin == LocationPermission.denied) izin = await Geolocator.requestPermission();
      if (izin == LocationPermission.denied || izin == LocationPermission.deniedForever) return;
      final k = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 12)));
      if (mounted) setState(() => _konum = LatLng(k.latitude, k.longitude));
    } catch (_) {
    } finally {
      if (mounted) setState(() => _konumAraniyor = false);
    }
  }

  Future<void> _fotoSec(ImageSource kaynak) async {
    final x = await _picker.pickImage(source: kaynak, imageQuality: 88, maxWidth: 2200);
    if (x == null) return;
    // Fotoğraf kalıcı dizine (documents/fis/) kopyalanır; picker'ın geçici dosyası silinebilir.
    final dir = Directory(p.join((await getApplicationDocumentsDirectory()).path, 'fis'));
    if (!dir.existsSync()) dir.createSync(recursive: true);
    final hedef = p.join(dir.path, 'fis_${DateTime.now().millisecondsSinceEpoch}${p.extension(x.path).isEmpty ? '.jpg' : p.extension(x.path)}');
    await File(x.path).copy(hedef);
    setState(() => _fotoYolu = hedef);
    await _oku();
  }

  Future<void> _oku() async {
    if (_fotoYolu.isEmpty) return;
    setState(() { _okunuyor = true; _guven = null; });
    try {
      // Satırlar platform tarafında üstten alta sıralı gelir (fişte satır düzeni ayrıştırıcı için önemli)
      _ham = (await OcrKoprusu.tani(_fotoYolu)).join('\n');
      final r = fisAyristir(_ham);
      setState(() {
        _guven = r.guven;
        if (r.istasyon.isNotEmpty) _istasyon.text = r.istasyon;
        if (r.yakitAdi.isNotEmpty) _yakit.text = r.yakitAdi;
        if (r.miktar != null) _miktar.text = _sayi(r.miktar!, 3);
        if (r.birimFiyat != null) _birim.text = _sayi(r.birimFiyat!, 2);
        if (r.toplam != null) _toplam.text = _sayi(r.toplam!, 2);
        if (r.tarih != null) _tarih = r.tarih!;
      });
    } catch (e) {
      if (mounted) setState(() => _guven = 0);
    } finally {
      if (mounted) setState(() => _okunuyor = false);
    }
  }

  String _sayi(double v, int hane) => v.toStringAsFixed(hane).replaceAll(RegExp(r'\.?0+$'), '').replaceAll('.', ',');
  double? _coz(String s) => sayiCoz(s.trim());

  /// Alanlardan biri değişince eksik olanı diğer ikisinden türet (kullanıcı düzenlemesine saygı: yalnız boş alan dolar).
  void _tamamla() {
    final m = _coz(_miktar.text), b = _coz(_birim.text), t = _coz(_toplam.text);
    if (m != null && b != null && _toplam.text.trim().isEmpty) {
      _toplam.text = _sayi(m * b, 2);
    } else if (m != null && t != null && _birim.text.trim().isEmpty && m > 0) {
      _birim.text = _sayi(t / m, 2);
    } else if (b != null && t != null && _miktar.text.trim().isEmpty && b > 0) {
      _miktar.text = _sayi(t / b, 3);
    }
  }

  Future<void> _tarihSec() async {
    final d = await showDatePicker(context: context, initialDate: _tarih, firstDate: DateTime(2015), lastDate: DateTime.now().add(const Duration(days: 1)));
    if (d == null || !mounted) return;
    final s = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_tarih));
    setState(() => _tarih = DateTime(d.year, d.month, d.day, s?.hour ?? _tarih.hour, s?.minute ?? _tarih.minute));
  }

  Future<void> _kaydet() async {
    final s = m(context);
    final miktar = _coz(_miktar.text), birim = _coz(_birim.text), toplam = _coz(_toplam.text);
    if (miktar == null || birim == null || toplam == null || miktar <= 0 || birim <= 0 || toplam <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s['fs_gecersiz']!)));
      return;
    }
    if (_arac.id == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s['fs_arac_yok']!)));
      return;
    }
    setState(() => _kaydediliyor = true);
    try {
      final fis = Fis(
        aracId: _arac.id!, tarih: _tarih, miktar: miktar, birimFiyat: birim, toplam: toplam,
        istasyon: _istasyon.text.trim(), yakitAdi: _yakit.text.trim(), kmSayac: int.tryParse(_km.text.replaceAll(RegExp(r'\D'), '')) ?? 0,
        tamDepo: _tamDepo, fotoYolu: _fotoYolu, hamMetin: _ham, konum: _konum,
      );
      final sonuc = await FisServisi.instance.kaydet(fis, _arac);
      if (!mounted) return;
      final mesaj = sonuc.yeniTuketim == null
          ? s['fs_kaydedildi']!
          : '${s['fs_kaydedildi']!} · ${doldur(s['fs_tuketim_guncel']!, {'v': '${_sayi(sonuc.yeniTuketim!, 1)} ${_arac.yakit.birim}'})}';
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(mesaj)));
      Navigator.of(context).pop(sonuc);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${s['hata']!}: $e')));
    } finally {
      if (mounted) setState(() => _kaydediliyor = false);
    }
  }

  Widget _alan(TextEditingController c, String etiket, {TextInputType? tur, String? sonek, VoidCallback? degisti}) => TextField(
        controller: c,
        keyboardType: tur,
        decoration: InputDecoration(labelText: etiket, suffixText: sonek),
        onChanged: (_) => degisti?.call(),
      );

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    final elektrik = FisServisi.elektrikFisi(Fis(aracId: 0, tarih: _tarih, miktar: 0, birimFiyat: 0, toplam: 0, yakitAdi: _yakit.text), _arac);
    final birimAd = elektrik ? 'kWh' : 'L';
    final tarihMetni = DateFormat('dd.MM.yyyy HH:mm').format(_tarih);
    final okumaDurumu = _guven == null ? null : _guven! >= 0.85 ? (s['fs_okundu_iyi']!, kYesil) : _guven! >= 0.5 ? (s['fs_okundu_orta']!, kSari) : (s['fs_okundu_kotu']!, kKirmizi);

    return Scaffold(
      appBar: AppBar(title: Text(s['fs_baslik']!)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          // ── Fotoğraf
          if (_fotoYolu.isNotEmpty)
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Stack(alignment: Alignment.center, children: [
                Image.file(File(_fotoYolu), height: 200, width: double.infinity, fit: BoxFit.cover),
                if (_okunuyor) Container(height: 200, color: kGece.withValues(alpha: .55), child: Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                  const CircularProgressIndicator(color: Colors.white), const SizedBox(height: 10), Text(s['fs_okunuyor']!, style: const TextStyle(color: Colors.white)),
                ]))),
              ]),
            ),
          if (okumaDurumu != null && !_okunuyor)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Row(children: [
                Container(width: 10, height: 10, decoration: BoxDecoration(color: okumaDurumu.$2, shape: BoxShape.circle)),
                const SizedBox(width: 8),
                Expanded(child: Text(okumaDurumu.$1, style: const TextStyle(fontSize: 13))),
                TextButton(onPressed: _oku, child: Text(s['fs_yeniden']!)),
              ]),
            ),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: OutlinedButton.icon(onPressed: _okunuyor ? null : () => _fotoSec(ImageSource.camera), icon: const Icon(Icons.photo_camera_outlined), label: Text(s['fs_kamera']!))),
            const SizedBox(width: 10),
            Expanded(child: OutlinedButton.icon(onPressed: _okunuyor ? null : () => _fotoSec(ImageSource.gallery), icon: const Icon(Icons.photo_library_outlined), label: Text(s['fs_galeri']!))),
          ]),
          const SizedBox(height: 18),

          // ── Araç
          if (_araclar.length > 1)
            DropdownButtonFormField<int>(
              initialValue: _arac.id,
              decoration: InputDecoration(labelText: s['fs_arac']),
              items: _araclar.map((a) => DropdownMenuItem(value: a.id, child: Text(a.ad))).toList(),
              onChanged: (id) {
                final a = _araclar.firstWhere((x) => x.id == id);
                setState(() { _arac = a; if (_km.text.isEmpty && a.kmSayac > 0) _km.text = '${a.kmSayac}'; });
              },
            )
          else
            TextField(enabled: false, controller: TextEditingController(text: _arac.ad), decoration: InputDecoration(labelText: s['fs_arac'])),
          const SizedBox(height: 12),
          _alan(_istasyon, s['fs_istasyon']!),
          const SizedBox(height: 12),
          _alan(_yakit, s['fs_yakit']!, degisti: () => setState(() {})),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(child: _alan(_miktar, s['fs_miktar']!, tur: const TextInputType.numberWithOptions(decimal: true), sonek: birimAd, degisti: _tamamla)),
            const SizedBox(width: 10),
            Expanded(child: _alan(_birim, s['fs_birim_fiyat']!, tur: const TextInputType.numberWithOptions(decimal: true), sonek: '₺/$birimAd', degisti: _tamamla)),
          ]),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(child: _alan(_toplam, s['fs_toplam']!, tur: const TextInputType.numberWithOptions(decimal: true), sonek: '₺', degisti: _tamamla)),
            const SizedBox(width: 10),
            Expanded(child: _alan(_km, s['fs_km']!, tur: TextInputType.number, sonek: 'km')),
          ]),
          const SizedBox(height: 12),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(s['fs_tarih']!), subtitle: Text(tarihMetni),
            trailing: const Icon(Icons.calendar_today_outlined, size: 20), onTap: _tarihSec,
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(s['fs_tam_depo']!), subtitle: Text(s['fs_tam_depo_alt']!, style: TextStyle(color: kGriYazi, fontSize: 12)),
            value: _tamDepo, onChanged: (v) => setState(() => _tamDepo = v),
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(s['fs_konum']!),
            subtitle: Text(_konumAraniyor ? s['fs_konum_aliniyor']! : _konum == null ? s['fs_konum_yok']! : '${s['fs_konum_var']!} · ${_konum!.latitude.toStringAsFixed(4)}, ${_konum!.longitude.toStringAsFixed(4)}'),
            trailing: _konumAraniyor ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : IconButton(icon: const Icon(Icons.my_location), onPressed: _konumAl),
          ),
          if (_ham.isNotEmpty)
            ExpansionTile(tilePadding: EdgeInsets.zero, title: Text(s['fs_ham']!, style: const TextStyle(fontSize: 14)), children: [
              Align(alignment: Alignment.centerLeft, child: Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(_ham, style: TextStyle(fontSize: 12, color: kGriYazi, fontFamily: 'monospace')))),
            ]),
          const SizedBox(height: 18),
          FilledButton(
            onPressed: _kaydediliyor || _okunuyor ? null : _kaydet,
            child: _kaydediliyor ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : Text(s['kaydet']!),
          ),
        ],
      ),
    );
  }
}
