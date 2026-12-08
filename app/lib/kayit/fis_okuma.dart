import '../modeller/yolculuk.dart';
import 'veritabani.dart';

/// `fis` tablosunu yalnız OKUR (yazma `lib/fis` modülünde). Fiyat ortalaması ve son fişler için.
class FisOkuma {
  FisOkuma._();
  static final instance = FisOkuma._();

  Future<List<Fis>> sonFisler(int aracId, {int adet = 10}) async {
    final r = await (await Veritabani.instance.db).query('fis', where: 'arac_id=?', whereArgs: [aracId], orderBy: 'tarih DESC', limit: adet);
    return r.map(Fis.fromMap).toList();
  }

  Future<List<Fis>> aralik(DateTime bas, DateTime son, {int? aracId}) async {
    final w = StringBuffer('tarih>=? AND tarih<=?');
    final args = <Object>[bas.millisecondsSinceEpoch, son.millisecondsSinceEpoch];
    if (aracId != null) { w.write(' AND arac_id=?'); args.add(aracId); }
    final r = await (await Veritabani.instance.db).query('fis', where: w.toString(), whereArgs: args, orderBy: 'tarih ASC');
    return r.map(Fis.fromMap).toList();
  }

  /// Son [adet] fişin birim fiyat ortalaması (₺/L ya da ₺/kWh); fiş yoksa null.
  Future<double?> ortalamaBirimFiyat(int aracId, {int adet = 5}) async {
    final l = await sonFisler(aracId, adet: adet);
    final gecerli = l.where((f) => f.birimFiyat > 0).toList();
    if (gecerli.isEmpty) return null;
    return gecerli.fold<double>(0, (t, f) => t + f.birimFiyat) / gecerli.length;
  }
}
