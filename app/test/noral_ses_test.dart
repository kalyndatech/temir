import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive_io.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/ortak/metinler.dart';
import 'package:kalynda_drive/ses/noral_ses.dart';
import 'package:kalynda_drive/ses/sesli_yonlendirme.dart';
import 'package:path/path.dart' as p;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const tr = NoralModel('tr', 'vits-piper-tr_TR-fahrettin-medium', 'CC0');

  group('model kataloğu', () {
    test('beş dilin de modeli var, adres tts-models sürümünde', () {
      for (final d in kDiller.keys) {
        final m = kNoralModeller[d];
        expect(m, isNotNull, reason: d);
        expect(m!.dil, d);
        expect(m.adres, 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${m.ad}.tar.bz2');
      }
    });
    test('ticari kullanımı kısıtlı sesler varsayılan değil', () {
      for (final m in kNoralModeller.values) {
        expect(m.ad, isNot(anyOf(contains('dfki'), contains('ryan'), contains('lessac'), contains('hfc_'), contains('ruslan'))));
        expect(m.lisans.toUpperCase(), isNot(contains('NC')));
      }
    });
    test('tempo yumuşak aralıkta', () {
      for (final m in kNoralModeller.values) { expect(m.uzunluk, inInclusiveRange(1.0, 1.1)); }
    });
  });

  group('dosya yolları', () {
    test('model dizini ve yarım arşiv yolu', () {
      expect(noralModelDizini('/k', tr), p.join('/k', 'vits-piper-tr_TR-fahrettin-medium'));
      expect(noralArsivYolu('/k', tr), p.join('/k', 'vits-piper-tr_TR-fahrettin-medium.tar.bz2.parca'));
    });

    test('eksik model yüklenmez, tam model bulunur', () {
      final kok = Directory.systemTemp.createTempSync('noral');
      addTearDown(() => kok.deleteSync(recursive: true));
      final dizin = noralModelDizini(kok.path, tr);
      expect(noralModelDosyalari(dizin), isNull);
      Directory(p.join(dizin, 'espeak-ng-data')).createSync(recursive: true);
      File(p.join(dizin, 'tokens.txt')).writeAsStringSync('_ 0\n');
      File(p.join(dizin, 'tr_TR-fahrettin-medium.onnx.json')).writeAsStringSync('{}');
      expect(noralModelDosyalari(dizin), isNull, reason: 'onnx ve phontab yok');
      File(p.join(dizin, 'espeak-ng-data', 'phontab')).writeAsBytesSync([1]);
      File(p.join(dizin, 'tr_TR-fahrettin-medium.onnx')).writeAsBytesSync(Uint8List(100));
      expect(noralModelDosyalari(dizin), isNull, reason: 'yarım (çok küçük) model');
      File(p.join(dizin, 'tr_TR-fahrettin-medium.onnx')).writeAsBytesSync(Uint8List(1024 * 1024 + 1));
      final d = noralModelDosyalari(dizin)!;
      expect(p.basename(d.model), 'tr_TR-fahrettin-medium.onnx');
      expect(p.basename(d.belirtec), 'tokens.txt');
      expect(p.basename(d.veri), 'espeak-ng-data');
    });

    test('tar.bz2 arşivi model dizini düzeninde açılır', () async {
      final kok = Directory.systemTemp.createTempSync('noral');
      addTearDown(() => kok.deleteSync(recursive: true));
      final arsiv = Archive()
        ..addFile(ArchiveFile.bytes('${tr.ad}/tokens.txt', '_ 0\n'.codeUnits))
        ..addFile(ArchiveFile.bytes('${tr.ad}/espeak-ng-data/phontab', [1, 2, 3]))
        ..addFile(ArchiveFile.bytes('${tr.ad}/tr_TR-fahrettin-medium.onnx', Uint8List(1024 * 1024 + 8)));
      final yol = noralArsivYolu(kok.path, tr);
      File(yol).writeAsBytesSync(BZip2Encoder().encodeBytes(TarEncoder().encodeBytes(arsiv)));
      await extractFileToDisk(yol, p.join(kok.path, 'ac'), verify: true);
      expect(noralModelDosyalari(p.join(kok.path, 'ac', tr.ad)), isNotNull);
    });
  });

  group('önbellek', () {
    test('anahtar kararlı; metin, model ve ses ayarına duyarlı', () {
      final a = noralOnbellekAnahtari(tr, 'Sağ şeridi kullanın.');
      expect(a, hasLength(24));
      expect(a, matches(RegExp(r'^[0-9a-f]+$')));
      expect(noralOnbellekAnahtari(tr, '  Sağ  şeridi kullanın. '), a);
      expect(noralOnbellekAnahtari(tr, 'Sol şeridi kullanın.'), isNot(a));
      expect(noralOnbellekAnahtari(const NoralModel('tr', 'vits-piper-tr_TR-fettah-medium', 'CC0'), 'Sağ şeridi kullanın.'), isNot(a));
      expect(noralOnbellekAnahtari(const NoralModel('tr', 'vits-piper-tr_TR-fahrettin-medium', 'CC0', uzunluk: 1.1), 'Sağ şeridi kullanın.'), isNot(a));
    });

    test('sınır aşılınca en eskiler silinir, sınırın yüzde yetmişine iner', () {
      final g = DateTime(2026, 12, 1);
      final d = [for (var i = 0; i < 10; i++) (yol: 'd$i', boyut: 100, zaman: g.add(Duration(hours: i)))];
      expect(noralOnbellekSilinecekler(d, 1000), isEmpty);
      expect(noralOnbellekSilinecekler(d.reversed.toList(), 800), ['d0', 'd1', 'd2', 'd3', 'd4']);
    });
  });

  group('parçalara bölme', () {
    test('cümleler ayrılır', () {
      expect(noralParcalar('Şimdi sağa dönün. Sağ şeridi kullanın.'), ['Şimdi sağa dönün.', 'Sağ şeridi kullanın.']);
      expect(noralParcalar('  Rotaya dönün.  '), ['Rotaya dönün.']);
      expect(noralParcalar(''), isEmpty);
    });
    test('sıra sayısı ve tek harfli kısaltma bölmez', () {
      expect(noralParcalar('Im Kreisverkehr die 2. Ausfahrt nehmen.'), hasLength(1));
      expect(noralParcalar('A. Menderes Bulvarı yönünde sağa dönün.'), hasLength(1));
    });
    test('uzun cümle virgülden bölünür, kısa cümle bölünmez', () {
      const kisa = 'İki yüz metre sonra sağa dönün, ardından hemen sola dönün.';
      expect(noralParcalar(kisa), [kisa]);
      const uzun = 'İki yüz metre sonra Atatürk Bulvarı yönünde döner kavşaktan üçüncü çıkıştan çıkın, ardından hemen Cumhuriyet Caddesi yönünde sola dönün.';
      final parcalar = noralParcalar(uzun);
      expect(parcalar, hasLength(2));
      expect(parcalar.first, endsWith('çıkın,'));
      expect(parcalar.join(' '), uzun);
    });
    test('çok kısa baş parça tek başına kalmaz', () {
      const c = 'Dikkat, iki yüz metre sonra Atatürk Bulvarı yönünde döner kavşaktan üçüncü çıkıştan çıkın ve yolun sağından devam edin.';
      expect(noralParcalar(c), [c]);
    });
    test('seslendirme metniyle birlikte: sayılar yazıya çevrilmiş hâliyle bölünür', () {
      final t = seslendirmeMetni('tr', '200 m sonra sağa dönün. D400 yönünde devam edin.');
      expect(noralParcalar(t), ['iki yüz metre sonra sağa dönün.', 'D dört yüz yönünde devam edin.']);
    });
  });

  test('WAV: 16 bit tek kanal başlık ve örnekler', () {
    final w = noralWav(Float32List.fromList([0, 1, -1, 2, double.nan]), 22050);
    final b = ByteData.sublistView(w);
    expect(String.fromCharCodes(w.sublist(0, 4)), 'RIFF');
    expect(String.fromCharCodes(w.sublist(8, 16)), 'WAVEfmt ');
    expect(b.getUint32(4, Endian.little), 36 + 10);
    expect(b.getUint16(22, Endian.little), 1);
    expect(b.getUint32(24, Endian.little), 22050);
    expect(b.getUint32(28, Endian.little), 44100);
    expect(b.getUint32(40, Endian.little), 10);
    expect([for (var i = 0; i < 5; i++) b.getInt16(44 + i * 2, Endian.little)], [0, 32767, -32767, 32767, 0]);
  });

  test('ses_noral_* metinleri beş dilde', () {
    final s = SesliYonlendirme.instance;
    for (final d in kDiller.keys) {
      for (final a in ['baslik', 'aciklama', 'iniyor', 'aciliyor', 'hazir', 'hata', 'sistem']) {
        expect(metin(d)['ses_noral_$a'], isNot('ses_noral_$a'), reason: '$d $a');
        if (d != 'en') expect(metin(d)['ses_noral_$a'], isNot(metin('en')['ses_noral_$a']), reason: '$d $a çevrilmemiş');
      }
      expect(metin(d)['ses_noral_iniyor'], contains('{p}'));
      expect(metin(d)['ses_noral_aciklama'], contains('{mb}'));
      expect(s.noralDurumMetni(d), metin(d)['ses_noral_sistem'], reason: 'model yokken sistem sesi');
    }
  });
}
