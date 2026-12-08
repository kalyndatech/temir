import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:latlong2/latlong.dart';

import '../fis/fis_ekle_ekrani.dart';
import '../harita/yer_arama.dart';
import '../kayit/fis_okuma.dart';
import '../kayit/veritabani.dart';
import '../modeller/arac.dart';
import '../modeller/yolculuk.dart';
import '../ortak/metinler.dart';
import '../tema/tema.dart';
import '../yakit/fiyat_servisi.dart';
import '../yakit/tuketim_modeli.dart';
import 'arac_deposu.dart';

/// Araçlar sekmesi: liste + aktif araç kartı (yakıt kaydırıcı, menzil, fişler). İlk kurulumda sihirbaz.
class AracEkrani extends StatefulWidget {
  const AracEkrani({super.key});
  @override
  State<AracEkrani> createState() => _AracEkraniState();
}

class _AracEkraniState extends State<AracEkrani> {
  List<Arac> _araclar = const [];
  List<Fis> _fisler = const [];
  double? _fisOrt;
  double _fiyat = 0;
  bool _yukleniyor = true;
  bool _kaydiriyor = false;
  double _kaydirici = 0;

  @override
  void initState() {
    super.initState();
    _metinleriKaydet();
    AracDeposu.instance.aktif.addListener(_yenile);
    _yenile();
  }

  @override
  void dispose() { AracDeposu.instance.aktif.removeListener(_yenile); super.dispose(); }

  Future<void> _yenile() async {
    final l = await AracDeposu.instance.hepsi();
    final a = AracDeposu.instance.aktif.value ?? (l.isEmpty ? null : l.first);
    if (a != null && AracDeposu.instance.aktif.value == null) AracDeposu.instance.aktif.value = a;
    List<Fis> f = const [];
    double? ort;
    double fiyat = 0;
    if (a?.id != null) {
      f = await FisOkuma.instance.sonFisler(a!.id!, adet: 8);
      ort = await FisOkuma.instance.ortalamaBirimFiyat(a.id!);
      fiyat = await FiyatServisi.instance.birimFiyat(a);
    }
    if (!mounted) return;
    setState(() { _araclar = l; _fisler = f; _fisOrt = ort; _fiyat = fiyat; _yukleniyor = false; if (!_kaydiriyor && a != null) _kaydirici = a.kalanEnerjiBirim; });
  }

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    if (_yukleniyor) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (_araclar.isEmpty) return _Sihirbaz(onBitti: _yenile);
    final a = AracDeposu.instance.aktif.value ?? _araclar.first;
    return Scaffold(
      appBar: AppBar(title: Text(s['sekme_arac']!), actions: [
        IconButton(tooltip: s['arac_ayarlar'], icon: const Icon(Icons.tune), onPressed: () => _ayarlar(context)),
        IconButton(tooltip: s['arac_ekle'], icon: const Icon(Icons.add), onPressed: () => _duzenle(context, null)),
      ]),
      body: RefreshIndicator(
        onRefresh: _yenile,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          _aktifKart(context, a),
          const SizedBox(height: 12),
          _menzilKart(context, a),
          const SizedBox(height: 12),
          _fisKart(context, a),
          const SizedBox(height: 20),
          Text(s['arac_liste']!, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          for (final x in _araclar) _aracSatiri(context, x, x.id == a.id),
        ]),
      ),
    );
  }

  Widget _aktifKart(BuildContext c, Arac a) {
    final s = m(c);
    final birim = a.yakit.birim;
    final doluluk = a.doluluk;
    final renk = doluluk < 0.12 ? kKirmizi : doluluk < 0.25 ? kSari : kYesil;
    return Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(a.ad, style: Theme.of(c).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
          Text('${a.marka} ${a.model} ${a.yil}${a.plaka == null || a.plaka!.isEmpty ? '' : ' · ${a.plaka}'}', style: TextStyle(color: kGriYazi)),
        ])),
        IconButton(icon: const Icon(Icons.edit_outlined), onPressed: () => _duzenle(c, a)),
      ]),
      const SizedBox(height: 12),
      Row(children: [
        Text(s[a.yakit == YakitTuru.elektrik ? 'arac_sarj' : 'arac_yakit']!, style: Theme.of(c).textTheme.labelLarge),
        const Spacer(),
        Text(a.yakit == YakitTuru.elektrik ? '${(_kaydirici / (a.bataryaKwh == 0 ? 1 : a.bataryaKwh) * 100).round()} % · ${_kaydirici.toStringAsFixed(1)} kWh' : '${_kaydirici.toStringAsFixed(1)} $birim / ${a.kapasiteBirim.toStringAsFixed(0)} $birim',
            style: TextStyle(fontWeight: FontWeight.w700, color: c.yazi)),
      ]),
      SliderTheme(
        data: SliderThemeData(activeTrackColor: renk, thumbColor: renk, inactiveTrackColor: c.yazi.withValues(alpha: .12), trackHeight: 8),
        child: Slider(
          value: _kaydirici.clamp(0, a.kapasiteBirim <= 0 ? 1 : a.kapasiteBirim), max: a.kapasiteBirim <= 0 ? 1 : a.kapasiteBirim,
          onChangeStart: (_) => _kaydiriyor = true,
          onChanged: (v) => setState(() => _kaydirici = v),
          onChangeEnd: (v) async {
            _kaydiriyor = false;
            if (a.id == null) return;
            if (a.yakit == YakitTuru.elektrik) {
              await AracDeposu.instance.durumGuncelle(a.id!, bataryaYuzde: a.bataryaKwh == 0 ? 0 : v / a.bataryaKwh * 100);
            } else if (a.yakit == YakitTuru.hibrit) {
              // hibrit kaydırıcı toplam birimi gösterir: önce depo, kalan batarya
              final depo = v.clamp(0.0, a.depoKapasite);
              final kalanL = v - depo;
              await AracDeposu.instance.durumGuncelle(a.id!, yakitSeviye: depo, bataryaYuzde: a.bataryaKwh == 0 ? 0 : (kalanL * a.yakit.kwhPerBirim / a.bataryaKwh * 100).clamp(0, 100));
            } else {
              await AracDeposu.instance.durumGuncelle(a.id!, yakitSeviye: v);
            }
          },
        ),
      ),
      Row(children: [
        _kucukBilgi(c, s['arac_km_sayac']!, '${NumberFormat.decimalPattern(uygulamaDili.value).format(a.kmSayac)} km'),
        _kucukBilgi(c, s['arac_tuketim']!, '${a.tuketimEtkin.toStringAsFixed(1)} $birim/100'),
        _kucukBilgi(c, s['arac_yakit_turu']!, s['yakit_${a.yakit.name}']!),
      ]),
    ])));
  }

  Widget _kucukBilgi(BuildContext c, String etiket, String deger) => Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(etiket, style: TextStyle(color: kGriYazi, fontSize: 12)), Text(deger, style: TextStyle(fontWeight: FontWeight.w600, color: c.yazi)),
      ]));

  Widget _menzilKart(BuildContext c, Arac a) {
    final s = m(c);
    final menzil = TuketimModeli.menzilKm(a, a.tuketimEtkin);
    final maliyet100 = a.tuketimEtkin * _fiyat;
    return Card(child: Padding(padding: const EdgeInsets.all(16), child: Row(children: [
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s['arac_menzil']!, style: TextStyle(color: kGriYazi)),
        Text('${menzil.round()} km', style: Theme.of(c).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, color: menzil < 50 ? kKirmizi : c.yazi)),
      ])),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s['arac_maliyet_100']!, style: TextStyle(color: kGriYazi)),
        Text('${maliyet100.toStringAsFixed(0)} ₺', style: Theme.of(c).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
        Text('${_fiyat.toStringAsFixed(2)} ₺/${a.yakit.birim}${_fisOrt != null ? ' · ${s['arac_fis_ort']}' : ''}', style: TextStyle(color: kGriYazi, fontSize: 12)),
      ])),
    ])));
  }

  Widget _fisKart(BuildContext c, Arac a) {
    final s = m(c);
    final df = DateFormat.yMMMd(uygulamaDili.value);
    return Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Expanded(child: Text(s['arac_son_fisler']!, style: Theme.of(c).textTheme.titleMedium)),
        FilledButton.icon(
          style: FilledButton.styleFrom(minimumSize: const Size(0, 40), padding: const EdgeInsets.symmetric(horizontal: 14)),
          icon: const Icon(Icons.receipt_long, size: 18), label: Text(s['arac_fis_ekle']!),
          onPressed: () async { await Navigator.of(c).push(MaterialPageRoute(builder: (_) => FisEkleEkrani(arac: a))); _yenile(); },
        ),
      ]),
      if (_fisler.isEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(s['arac_fis_yok']!, style: TextStyle(color: kGriYazi))),
      for (final f in _fisler) ListTile(
        contentPadding: EdgeInsets.zero, dense: true,
        title: Text('${f.miktar.toStringAsFixed(1)} ${a.yakit.birim} · ${f.toplam.toStringAsFixed(0)} ₺'),
        subtitle: Text('${df.format(f.tarih)}${f.istasyon.isEmpty ? '' : ' · ${f.istasyon}'}'),
        trailing: Text('${f.birimFiyat.toStringAsFixed(2)} ₺/${a.yakit.birim}', style: TextStyle(color: c.yazi, fontWeight: FontWeight.w600)),
      ),
    ])));
  }

  Widget _aracSatiri(BuildContext c, Arac x, bool aktif) => Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: ListTile(
          leading: Icon(x.yakit == YakitTuru.elektrik ? Icons.electric_car : Icons.directions_car, color: aktif ? kVurgu : kGriYazi),
          title: Text(x.ad, style: TextStyle(fontWeight: aktif ? FontWeight.w700 : FontWeight.w500)),
          subtitle: Text('${x.marka} ${x.model} · ${m(c)['yakit_${x.yakit.name}']}'),
          trailing: aktif ? Icon(Icons.check_circle, color: kYesil) : TextButton(onPressed: () => AracDeposu.instance.aktifYap(x.id!), child: Text(m(c)['arac_sec']!)),
          onTap: () => _duzenle(c, x),
        ),
      );

  Future<void> _duzenle(BuildContext c, Arac? a) async {
    await Navigator.of(c).push(MaterialPageRoute(builder: (_) => AracFormu(arac: a)));
    _yenile();
  }

  Future<void> _ayarlar(BuildContext c) async {
    await showModalBottomSheet(context: c, isScrollControlled: true, showDragHandle: true, builder: (_) => const _AyarlarSayfasi());
    _yenile();
  }
}

/// Araç ekle/düzenle formu.
class AracFormu extends StatefulWidget {
  final Arac? arac;
  final bool sihirbaz;
  const AracFormu({super.key, this.arac, this.sihirbaz = false});
  @override
  State<AracFormu> createState() => _AracFormuState();
}

class _AracFormuState extends State<AracFormu> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _ad = TextEditingController(text: widget.arac?.ad ?? '');
  late final TextEditingController _marka = TextEditingController(text: widget.arac?.marka ?? '');
  late final TextEditingController _model = TextEditingController(text: widget.arac?.model ?? '');
  late final TextEditingController _yil = TextEditingController(text: '${widget.arac?.yil ?? DateTime.now().year}');
  late final TextEditingController _plaka = TextEditingController(text: widget.arac?.plaka ?? '');
  late final TextEditingController _depo = TextEditingController(text: _s(widget.arac?.depoKapasite ?? 50));
  late final TextEditingController _batarya = TextEditingController(text: _s(widget.arac?.bataryaKwh ?? 0));
  late final TextEditingController _tuketim = TextEditingController(text: widget.arac == null || widget.arac!.tuketim100 == 0 ? '' : _s(widget.arac!.tuketim100));
  late final TextEditingController _agirlik = TextEditingController(text: _s(widget.arac?.bosAgirlikKg ?? 1400));
  late final TextEditingController _cda = TextEditingController(text: _s(widget.arac?.cekimKatsayisi ?? 0.70));
  late YakitTuru _yakit = widget.arac?.yakit ?? YakitTuru.benzin;
  bool _kaydediyor = false;

  static String _s(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toString();
  double _d(TextEditingController c, double vars) => double.tryParse(c.text.replaceAll(',', '.')) ?? vars;

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    final yeni = widget.arac == null;
    return Scaffold(
      appBar: AppBar(title: Text(widget.sihirbaz ? s['arac_sihirbaz_baslik']! : yeni ? s['arac_ekle']! : s['arac_duzenle']!), actions: [
        if (!yeni) IconButton(icon: const Icon(Icons.delete_outline), onPressed: _sil),
      ]),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (widget.sihirbaz) Padding(padding: const EdgeInsets.only(bottom: 16), child: Text(s['arac_sihirbaz_aciklama']!, style: TextStyle(color: kGriYazi))),
          TextFormField(controller: _ad, decoration: InputDecoration(labelText: s['arac_ad']), validator: (v) => (v == null || v.trim().isEmpty) ? s['arac_zorunlu'] : null),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(child: TextFormField(controller: _marka, decoration: InputDecoration(labelText: s['arac_marka']))),
            const SizedBox(width: 12),
            Expanded(child: TextFormField(controller: _model, decoration: InputDecoration(labelText: s['arac_model']))),
          ]),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(child: TextFormField(controller: _yil, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: s['arac_yil']))),
            const SizedBox(width: 12),
            Expanded(child: TextFormField(controller: _plaka, textCapitalization: TextCapitalization.characters, decoration: InputDecoration(labelText: s['arac_plaka']))),
          ]),
          const SizedBox(height: 12),
          DropdownButtonFormField<YakitTuru>(
            initialValue: _yakit, decoration: InputDecoration(labelText: s['arac_yakit_turu']),
            items: [for (final t in YakitTuru.values) DropdownMenuItem(value: t, child: Text(s['yakit_${t.name}']!))],
            onChanged: (v) => setState(() { _yakit = v ?? _yakit; if (_tuketim.text.isEmpty) {} }),
          ),
          const SizedBox(height: 12),
          Row(children: [
            if (_yakit.fosil) Expanded(child: TextFormField(controller: _depo, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: s['arac_depo'], suffixText: 'L'))),
            if (_yakit.fosil && _yakit.elektrikli) const SizedBox(width: 12),
            if (_yakit.elektrikli) Expanded(child: TextFormField(controller: _batarya, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: s['arac_batarya'], suffixText: 'kWh'))),
          ]),
          const SizedBox(height: 12),
          TextFormField(controller: _tuketim, keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(labelText: s['arac_tuketim'], suffixText: '${_yakit.birim}/100 km', helperText: '${s['arac_bos_ise']} ${_yakit.varsayilanTuketim}')),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(child: TextFormField(controller: _agirlik, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: s['arac_agirlik'], suffixText: 'kg'))),
            const SizedBox(width: 12),
            Expanded(child: TextFormField(controller: _cda, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: 'Cd·A', suffixText: 'm²'))),
          ]),
          const SizedBox(height: 24),
          FilledButton(onPressed: _kaydediyor ? null : _kaydet, child: Text(s['kaydet']!)),
        ]),
      ),
    );
  }

  Future<void> _kaydet() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _kaydediyor = true);
    final eski = widget.arac;
    final a = Arac(
      id: eski?.id, ad: _ad.text.trim(), marka: _marka.text.trim(), model: _model.text.trim(), yil: int.tryParse(_yil.text) ?? DateTime.now().year, yakit: _yakit,
      depoKapasite: _yakit.fosil ? _d(_depo, 50) : 0, bataryaKwh: _yakit.elektrikli ? _d(_batarya, 0) : 0,
      tuketim100: _tuketim.text.trim().isEmpty ? 0 : _d(_tuketim, 0), bosAgirlikKg: _d(_agirlik, 1400), cekimKatsayisi: _d(_cda, 0.7),
      regenOrani: eski?.regenOrani ?? 0.15,
      yakitSeviye: eski?.yakitSeviye ?? (_yakit.fosil ? _d(_depo, 50) / 2 : 0), bataryaYuzde: eski?.bataryaYuzde ?? (_yakit.elektrikli ? 80 : 0),
      kmSayac: eski?.kmSayac ?? 0, varsayilan: eski?.varsayilan ?? false, plaka: _plaka.text.trim().isEmpty ? null : _plaka.text.trim().toUpperCase(),
    );
    await AracDeposu.instance.kaydet(a);
    if (mounted) Navigator.of(context).pop(true);
  }

  Future<void> _sil() async {
    final s = m(context);
    final ok = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: Text(s['sil']!), content: Text(s['arac_sil_onay']!),
      actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: Text(s['iptal']!)), TextButton(onPressed: () => Navigator.pop(c, true), child: Text(s['sil']!, style: TextStyle(color: kKirmizi)))],
    ));
    if (ok == true && widget.arac?.id != null) {
      await AracDeposu.instance.sil(widget.arac!.id!);
      if (mounted) Navigator.of(context).pop(true);
    }
  }
}

/// İlk kurulum sihirbazı: araç yokken karşılama + form.
class _Sihirbaz extends StatelessWidget {
  final VoidCallback onBitti;
  const _Sihirbaz({required this.onBitti});
  @override
  Widget build(BuildContext context) {
    final s = m(context);
    return Scaffold(body: SafeArea(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(s['arac_sihirbaz_baslik']!, style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 12),
      Text(s['arac_sihirbaz_aciklama']!, style: TextStyle(color: kGriYazi, fontSize: 16)),
      const SizedBox(height: 32),
      FilledButton(onPressed: () async { await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AracFormu(sihirbaz: true))); onBitti(); }, child: Text(s['arac_ekle']!)),
    ]))));
  }
}

/// Ayarlar: yakıt fiyatları (₺/birim) ve ev adresi.
class _AyarlarSayfasi extends StatefulWidget {
  const _AyarlarSayfasi();
  @override
  State<_AyarlarSayfasi> createState() => _AyarlarSayfasiState();
}

class _AyarlarSayfasiState extends State<_AyarlarSayfasi> {
  final _fiyatlar = <YakitTuru, TextEditingController>{};
  final _ev = TextEditingController();
  String? _evAd;
  List<YerSonucu> _evSonuc = const [];
  bool _yuklendi = false;

  @override
  void initState() { super.initState(); _yukle(); }

  Future<void> _yukle() async {
    for (final t in [YakitTuru.benzin, YakitTuru.dizel, YakitTuru.lpg, YakitTuru.elektrik]) {
      _fiyatlar[t] = TextEditingController(text: (await FiyatServisi.instance.ayardan(t)).toStringAsFixed(2));
    }
    _evAd = await Veritabani.instance.ayarOku('ev_ad');
    if (mounted) setState(() => _yuklendi = true);
  }

  @override
  Widget build(BuildContext context) {
    final s = m(context);
    if (!_yuklendi) return const SizedBox(height: 200, child: Center(child: CircularProgressIndicator()));
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.viewInsetsOf(context).bottom + 16),
      child: ListView(shrinkWrap: true, children: [
        Text(s['arac_fiyatlar']!, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        for (final e in _fiyatlar.entries) Padding(padding: const EdgeInsets.only(bottom: 8), child: TextField(
          controller: e.value, keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: s['yakit_${e.key.name}'], suffixText: '₺/${e.key.birim}'),
          onSubmitted: (v) { final d = double.tryParse(v.replaceAll(',', '.')); if (d != null) FiyatServisi.instance.ayarla(e.key, d); },
        )),
        const SizedBox(height: 16),
        Text(s['arac_ev_adresi']!, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 4),
        if (_evAd != null) Text(_evAd!, style: TextStyle(color: kGriYazi)),
        TextField(controller: _ev, decoration: InputDecoration(hintText: s['arac_ev_ara'], suffixIcon: const Icon(Icons.search)), onSubmitted: (v) async {
          final l = await YerArama.instance.ara(v, dil: uygulamaDili.value);
          if (mounted) setState(() => _evSonuc = l);
        }),
        for (final y in _evSonuc) ListTile(dense: true, title: Text(y.ad), subtitle: Text(y.altBilgi, maxLines: 1, overflow: TextOverflow.ellipsis), onTap: () async {
          await Veritabani.instance.ayarYaz('ev_lat', '${y.konum.latitude}');
          await Veritabani.instance.ayarYaz('ev_lng', '${y.konum.longitude}');
          await Veritabani.instance.ayarYaz('ev_ad', y.ad);
          if (mounted) setState(() { _evAd = y.ad; _evSonuc = const []; _ev.clear(); });
        }),
        const SizedBox(height: 16),
        FilledButton(onPressed: () async {
          for (final e in _fiyatlar.entries) { final d = double.tryParse(e.value.text.replaceAll(',', '.')); if (d != null) await FiyatServisi.instance.ayarla(e.key, d); }
          if (context.mounted) Navigator.pop(context);
        }, child: Text(s['kaydet']!)),
      ]),
    );
  }
}

/// Ev konumunu okur (sesli "eve git" için).
Future<(LatLng, String)?> evKonumu() async {
  final lat = double.tryParse(await Veritabani.instance.ayarOku('ev_lat') ?? '');
  final lng = double.tryParse(await Veritabani.instance.ayarOku('ev_lng') ?? '');
  if (lat == null || lng == null) return null;
  return (LatLng(lat, lng), await Veritabani.instance.ayarOku('ev_ad') ?? '');
}

bool _kayitli = false;
void _metinleriKaydet() {
  if (_kayitli) return;
  _kayitli = true;
  metinEkle({
    'tr': {'arac_ekle': 'Araç ekle', 'arac_duzenle': 'Aracı düzenle', 'arac_liste': 'Araçlarım', 'arac_sec': 'Seç', 'arac_ad': 'Araç adı', 'arac_marka': 'Marka', 'arac_model': 'Model', 'arac_yil': 'Yıl', 'arac_plaka': 'Plaka', 'arac_yakit_turu': 'Yakıt türü', 'arac_depo': 'Depo', 'arac_batarya': 'Batarya', 'arac_tuketim': 'Ortalama tüketim', 'arac_bos_ise': 'Boşsa varsayılan:', 'arac_agirlik': 'Boş ağırlık', 'arac_zorunlu': 'Zorunlu alan', 'arac_sil_onay': 'Bu araç silinsin mi? Yolculuk ve fiş kayıtları kalır.', 'arac_yakit': 'Mevcut yakıt', 'arac_sarj': 'Mevcut şarj', 'arac_km_sayac': 'Km sayacı', 'arac_menzil': 'Tahmini menzil', 'arac_maliyet_100': '100 km maliyeti', 'arac_fis_ort': 'fiş ortalaması', 'arac_son_fisler': 'Son fişler', 'arac_fis_ekle': 'Fiş ekle', 'arac_fis_yok': 'Henüz fiş yok. Yakıt aldığında fişin fotoğrafını ekle; fiyat ortalaması ve gerçek tüketim buradan hesaplanır.', 'arac_sihirbaz_baslik': 'Aracını tanıt', 'arac_sihirbaz_aciklama': 'Menzil, yakıt maliyeti ve tüketim tahmini için aracının bilgileri gerekir. Bilmediğin alanları boş bırakabilirsin; sürüşlerinden öğrenir.', 'arac_ayarlar': 'Ayarlar', 'arac_fiyatlar': 'Yakıt fiyatları (fiş yoksa kullanılır)', 'arac_ev_adresi': 'Ev adresi ("eve git" için)', 'arac_ev_ara': 'Adres ara…',
      'yakit_benzin': 'Benzin', 'yakit_dizel': 'Dizel', 'yakit_lpg': 'LPG', 'yakit_elektrik': 'Elektrik', 'yakit_hibrit': 'Hibrit'},
    'en': {'arac_ekle': 'Add vehicle', 'arac_duzenle': 'Edit vehicle', 'arac_liste': 'My vehicles', 'arac_sec': 'Select', 'arac_ad': 'Vehicle name', 'arac_marka': 'Make', 'arac_model': 'Model', 'arac_yil': 'Year', 'arac_plaka': 'Plate', 'arac_yakit_turu': 'Fuel type', 'arac_depo': 'Tank', 'arac_batarya': 'Battery', 'arac_tuketim': 'Average consumption', 'arac_bos_ise': 'Default if empty:', 'arac_agirlik': 'Curb weight', 'arac_zorunlu': 'Required', 'arac_sil_onay': 'Delete this vehicle? Trip and receipt records are kept.', 'arac_yakit': 'Current fuel', 'arac_sarj': 'Current charge', 'arac_km_sayac': 'Odometer', 'arac_menzil': 'Estimated range', 'arac_maliyet_100': 'Cost per 100 km', 'arac_fis_ort': 'receipt average', 'arac_son_fisler': 'Recent receipts', 'arac_fis_ekle': 'Add receipt', 'arac_fis_yok': 'No receipts yet. Add a photo of the receipt when you refuel; price average and real consumption are calculated from here.', 'arac_sihirbaz_baslik': 'Tell us about your car', 'arac_sihirbaz_aciklama': 'Range, fuel cost and consumption estimates need your vehicle details. Leave unknown fields empty; the app learns from your drives.', 'arac_ayarlar': 'Settings', 'arac_fiyatlar': 'Fuel prices (used when there are no receipts)', 'arac_ev_adresi': 'Home address (for "go home")', 'arac_ev_ara': 'Search address…',
      'yakit_benzin': 'Petrol', 'yakit_dizel': 'Diesel', 'yakit_lpg': 'LPG', 'yakit_elektrik': 'Electric', 'yakit_hibrit': 'Hybrid'},
    'de': {'arac_ekle': 'Fahrzeug hinzufügen', 'arac_duzenle': 'Fahrzeug bearbeiten', 'arac_liste': 'Meine Fahrzeuge', 'arac_sec': 'Wählen', 'arac_ad': 'Fahrzeugname', 'arac_marka': 'Marke', 'arac_model': 'Modell', 'arac_yil': 'Baujahr', 'arac_plaka': 'Kennzeichen', 'arac_yakit_turu': 'Kraftstoffart', 'arac_depo': 'Tank', 'arac_batarya': 'Batterie', 'arac_tuketim': 'Durchschnittsverbrauch', 'arac_bos_ise': 'Standard, wenn leer:', 'arac_agirlik': 'Leergewicht', 'arac_zorunlu': 'Pflichtfeld', 'arac_sil_onay': 'Dieses Fahrzeug löschen? Fahrten und Belege bleiben erhalten.', 'arac_yakit': 'Aktueller Kraftstoff', 'arac_sarj': 'Aktueller Ladestand', 'arac_km_sayac': 'Kilometerstand', 'arac_menzil': 'Geschätzte Reichweite', 'arac_maliyet_100': 'Kosten pro 100 km', 'arac_fis_ort': 'Belegdurchschnitt', 'arac_son_fisler': 'Letzte Belege', 'arac_fis_ekle': 'Beleg hinzufügen', 'arac_fis_yok': 'Noch keine Belege. Fotografiere den Beleg beim Tanken; Preisdurchschnitt und realer Verbrauch werden daraus berechnet.', 'arac_sihirbaz_baslik': 'Stell dein Auto vor', 'arac_sihirbaz_aciklama': 'Für Reichweite, Kosten und Verbrauch braucht die App deine Fahrzeugdaten. Unbekannte Felder leer lassen; die App lernt aus deinen Fahrten.', 'arac_ayarlar': 'Einstellungen', 'arac_fiyatlar': 'Kraftstoffpreise (ohne Belege verwendet)', 'arac_ev_adresi': 'Heimadresse (für „nach Hause“)', 'arac_ev_ara': 'Adresse suchen…',
      'yakit_benzin': 'Benzin', 'yakit_dizel': 'Diesel', 'yakit_lpg': 'LPG', 'yakit_elektrik': 'Elektro', 'yakit_hibrit': 'Hybrid'},
    'ru': {'arac_ekle': 'Добавить автомобиль', 'arac_duzenle': 'Изменить автомобиль', 'arac_liste': 'Мои автомобили', 'arac_sec': 'Выбрать', 'arac_ad': 'Название', 'arac_marka': 'Марка', 'arac_model': 'Модель', 'arac_yil': 'Год', 'arac_plaka': 'Номер', 'arac_yakit_turu': 'Тип топлива', 'arac_depo': 'Бак', 'arac_batarya': 'Батарея', 'arac_tuketim': 'Средний расход', 'arac_bos_ise': 'По умолчанию:', 'arac_agirlik': 'Снаряжённая масса', 'arac_zorunlu': 'Обязательно', 'arac_sil_onay': 'Удалить автомобиль? Поездки и чеки сохранятся.', 'arac_yakit': 'Топливо сейчас', 'arac_sarj': 'Заряд сейчас', 'arac_km_sayac': 'Пробег', 'arac_menzil': 'Запас хода', 'arac_maliyet_100': 'Стоимость 100 км', 'arac_fis_ort': 'среднее по чекам', 'arac_son_fisler': 'Последние чеки', 'arac_fis_ekle': 'Добавить чек', 'arac_fis_yok': 'Чеков пока нет. Сфотографируйте чек на заправке; средняя цена и реальный расход считаются отсюда.', 'arac_sihirbaz_baslik': 'Расскажите о машине', 'arac_sihirbaz_aciklama': 'Для запаса хода, стоимости и расхода нужны данные автомобиля. Неизвестные поля оставьте пустыми; приложение учится на поездках.', 'arac_ayarlar': 'Настройки', 'arac_fiyatlar': 'Цены на топливо (если нет чеков)', 'arac_ev_adresi': 'Домашний адрес (для «домой»)', 'arac_ev_ara': 'Поиск адреса…',
      'yakit_benzin': 'Бензин', 'yakit_dizel': 'Дизель', 'yakit_lpg': 'Газ (LPG)', 'yakit_elektrik': 'Электро', 'yakit_hibrit': 'Гибрид'},
    'nl': {'arac_ekle': 'Voertuig toevoegen', 'arac_duzenle': 'Voertuig bewerken', 'arac_liste': 'Mijn voertuigen', 'arac_sec': 'Kies', 'arac_ad': 'Naam', 'arac_marka': 'Merk', 'arac_model': 'Model', 'arac_yil': 'Bouwjaar', 'arac_plaka': 'Kenteken', 'arac_yakit_turu': 'Brandstof', 'arac_depo': 'Tank', 'arac_batarya': 'Accu', 'arac_tuketim': 'Gemiddeld verbruik', 'arac_bos_ise': 'Standaard indien leeg:', 'arac_agirlik': 'Leeggewicht', 'arac_zorunlu': 'Verplicht', 'arac_sil_onay': 'Dit voertuig verwijderen? Ritten en bonnen blijven bewaard.', 'arac_yakit': 'Huidige brandstof', 'arac_sarj': 'Huidige lading', 'arac_km_sayac': 'Kilometerstand', 'arac_menzil': 'Geschat bereik', 'arac_maliyet_100': 'Kosten per 100 km', 'arac_fis_ort': 'bongemiddelde', 'arac_son_fisler': 'Recente bonnen', 'arac_fis_ekle': 'Bon toevoegen', 'arac_fis_yok': 'Nog geen bonnen. Maak een foto van de bon bij het tanken; prijsgemiddelde en echt verbruik worden hieruit berekend.', 'arac_sihirbaz_baslik': 'Vertel over je auto', 'arac_sihirbaz_aciklama': 'Voor bereik, kosten en verbruik zijn je voertuiggegevens nodig. Laat onbekende velden leeg; de app leert van je ritten.', 'arac_ayarlar': 'Instellingen', 'arac_fiyatlar': 'Brandstofprijzen (zonder bonnen gebruikt)', 'arac_ev_adresi': 'Thuisadres (voor "naar huis")', 'arac_ev_ara': 'Adres zoeken…',
      'yakit_benzin': 'Benzine', 'yakit_dizel': 'Diesel', 'yakit_lpg': 'LPG', 'yakit_elektrik': 'Elektrisch', 'yakit_hibrit': 'Hybride'},
  });
}
