import 'package:flutter_test/flutter_test.dart';
import 'package:kalynda_drive/ortak/metinler.dart';
import 'package:kalynda_drive/ses/sesli_yonlendirme.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();   // FlutterTts kurucusu kanal dinleyicisi kaydeder
  group('seslendirmeMetni tr', () {
    String tr(String s) => seslendirmeMetni('tr', s);
    test('mesafe ve birim', () {
      expect(tr('1.2 km'), 'bir virgül iki kilometre');
      expect(tr('3,2 kilometre boyunca düz devam edin.'), 'üç virgül iki kilometre boyunca düz devam edin.');
      expect(tr('200 m'), 'iki yüz metre');
      expect(tr('200 metre sonra sağa dönün.'), 'iki yüz metre sonra sağa dönün.');
      expect(tr('1.250 m'), 'bin iki yüz elli metre');
      expect(tr('Hız 90 km/sa'), 'Hız saatte doksan kilometre');
      expect(tr('Rüzgâr 12 m/s'), 'Rüzgâr saniyede on iki metre');
      expect(tr('45 dk, 30 sn, 2 sa'), 'kırk beş dakika, otuz saniye, iki saat');
      expect(tr('1,05 L'), 'bir virgül sıfır beş litre');
    });
    test('yol kodu', () {
      expect(tr('D400 üzerinde devam edin.'), 'D dört yüz üzerinde devam edin.');
      expect(tr('D-400 / E90'), 'D dört yüz, E doksan');
      expect(tr("O-5'e girin"), "O beş'e girin");
    });
    test('yüzde ve derece', () {
      expect(tr('%48'), 'yüzde kırk sekiz');
      expect(tr('Nem 48%.'), 'Nem yüzde kırk sekiz.');
      expect(tr('-4°'), 'eksi dört derece');
      expect(tr('Sıcaklık −4 °C.'), 'Sıcaklık eksi dört derece.');
      expect(tr('21,5°C'), 'yirmi bir virgül beş derece');
    });
    test('kısaltmalar', () {
      expect(tr('Atatürk Cd. yönünde sağa dönün.'), 'Atatürk Caddesi yönünde sağa dönün.');
      expect(tr('Gül Sk.'), 'Gül Sokak.');
      expect(tr('Atatürk Blv. üzerinde'), 'Atatürk Bulvarı üzerinde');
      expect(tr('Cumhuriyet Mah. 1234. Sk. No: 5'), 'Cumhuriyet Mahallesi bin iki yüz otuz dördüncü Sokak numara beş');
      expect(tr('Dr. Sadık Ahmet Cad. Sağ şeridi kullanın.'), 'Doktor Sadık Ahmet Caddesi. Sağ şeridi kullanın.');
      expect(tr('Şht. Yzb. Ali Cd'), 'Şehit Yüzbaşı Ali Caddesi');
    });
    test('sıra sayısı, saat, aralık', () {
      expect(tr('2. çıkıştan çıkın'), 'ikinci çıkıştan çıkın');
      expect(tr('Hız sınırı 50. Okul bölgesi, yavaşlayın.'), 'Hız sınırı elli. Okul bölgesi, yavaşlayın.');
      // hız sınırı düşüş / yükseliş anonsu: eksiz kalıp (50/70/90/110/120'de ünlü uyumu sorunu çıkmaz)
      String sinir(String k, int n) => tr(metin('tr')[k]!.replaceAll('{n}', '$n'));
      expect(sinir('ses_sinir_dustu', 50), 'Hız sınırı düştü, elli.');
      expect(sinir('ses_sinir_dustu', 70), 'Hız sınırı düştü, yetmiş.');
      expect(sinir('ses_sinir_yukseldi', 90), 'Hız sınırı yükseldi, doksan.');
      expect(sinir('ses_sinir_yukseldi', 110), 'Hız sınırı yükseldi, yüz on.');
      expect(sinir('ses_sinir_yukseldi', 120), 'Hız sınırı yükseldi, yüz yirmi.');
      expect(tr(metin('tr')['ses_sinir_bitti']!), 'Hız sınırı bölgesi bitti.');
      expect(tr('Varış 14:30'), 'Varış on dört otuz');
      expect(tr('Saat 09:05'), 'Saat dokuz sıfır beş');
      expect(tr('5-10 dk'), 'beş ile on dakika');
      expect(tr('Sağdaki 2 şeritten birini kullanın.'), 'Sağdaki iki şeritten birini kullanın.');
    });
    test('sayılar', () {
      expect(tr('0'), 'sıfır');
      expect(tr('1000'), 'bin');
      expect(tr('2026'), 'iki bin yirmi altı');
      expect(tr('110'), 'yüz on');
      expect(tr('1234567'), 'bir milyon iki yüz otuz dört bin beş yüz altmış yedi');
    });
  });

  group('seslendirmeMetni en', () {
    String en(String s) => seslendirmeMetni('en', s);
    test('birim ve sayı', () {
      expect(en('1.2 km'), 'one point two kilometers');
      expect(en('1 km'), 'one kilometer');
      expect(en('In 200 meters, turn right.'), 'In two hundred meters, turn right.');
      expect(en('200 m'), 'two hundred meters');
      expect(en('65 mph'), 'sixty-five miles per hour');
      expect(en('90 km/h'), 'ninety kilometers per hour');
      expect(en('48%'), 'forty-eight percent');
      expect(en('-4°C'), 'minus four degrees');
      expect(en('1,250 ft'), 'one thousand two hundred fifty feet');
    });
    test('kısaltma ve yol kodu', () {
      expect(en('Turn right onto Main St.'), 'Turn right onto Main Street.');
      expect(en('Turn left onto St. John Rd'), 'Turn left onto Saint John Road');
      expect(en('5th Ave'), 'fifth Avenue');
      expect(en('Sunset Blvd, then Park Dr.'), 'Sunset Boulevard, then Park Drive.');
      expect(en('Take the 2nd exit onto I-95'), 'Take the second exit onto I ninety-five');
      expect(en('D400'), 'D four hundred');
      expect(en('Arrival 14:30'), 'Arrival fourteen thirty');
    });
  });

  group('seslendirmeMetni de ru nl', () {
    test('de', () {
      expect(seslendirmeMetni('de', '1.2 km'), '1,2 Kilometer');
      expect(seslendirmeMetni('de', 'In 200 m rechts auf Hauptstr. abbiegen'), 'In 200 Meter rechts auf Hauptstraße abbiegen');
      expect(seslendirmeMetni('de', '-4°C, 48%'), 'minus 4 Grad, 48 Prozent');
      expect(seslendirmeMetni('de', '90 km/h'), '90 Kilometer pro Stunde');
    });
    test('ru', () {
      expect(seslendirmeMetni('ru', '1 км'), '1 километр');
      expect(seslendirmeMetni('ru', '3 км'), '3 километра');
      expect(seslendirmeMetni('ru', '12 km'), '12 километров');
      expect(seslendirmeMetni('ru', '1.5 км'), '1,5 километра');
      expect(seslendirmeMetni('ru', '200 м'), '200 метров');
      expect(seslendirmeMetni('ru', '-4°'), 'минус 4 градуса');
      expect(seslendirmeMetni('ru', '48%'), '48 процентов');
      expect(seslendirmeMetni('ru', 'ул. Ленина'), 'улица Ленина');
    });
    test('nl', () {
      expect(seslendirmeMetni('nl', '1.2 km'), '1,2 kilometer');
      expect(seslendirmeMetni('nl', '200 m'), '200 meter');
      expect(seslendirmeMetni('nl', '-4°'), 'min 4 graden');
      expect(seslendirmeMetni('nl', '100 km/u'), '100 kilometer per uur');
    });
  });

  group('dogalManevra tr (Valhalla kalıpları)', () {
    String d(String s) => dogalManevra('tr', s);
    test('dönüşler', () {
      expect(d('Sağa dönün.'), 'Sağa dönün.');
      expect(d('Atatürk Caddesi yönüne sağa dönün.'), 'Atatürk Caddesi yönünde sağa dönün.');
      expect(d('Sola doğru keskin bir dönüş yapın.'), 'Sola keskin dönün.');
      expect(d('D400 yönüne sağa yönelin.'), 'D400 yönünde hafif sağa dönün.');
      expect(d('Atatürk Caddesi yönüne sola doğru U dönüşü yapın.'), 'Atatürk Caddesi yönünde U dönüşü yapın.');
      expect(d('Antalya işaretine doğru sola dönün.'), 'Antalya yönünde sola dönün.');
      expect(d('1234. Sokak yönüne sola dönün.'), '1234. Sokak yönünde sola dönün.');
    });
    test('döner kavşak', () {
      expect(d('Döner kavşağa girin ve İkinci çıkıştan çıkın.'), 'Döner kavşakta ikinci çıkıştan çıkın.');
      expect(d('Döner kavşağa girin ve Üçüncü çıkıştan Antalya işaretine doğru çıkın.'), 'Döner kavşakta üçüncü çıkıştan Antalya yönüne çıkın.');
      expect(d('Döner kavşağa girin.'), 'Döner kavşağa girin.');
      expect(d('İnönü Caddesi yönüne döner kavşaktan çıkın.'), 'Döner kavşaktan İnönü Caddesi yönüne çıkın.');
    });
    test('bağlantı yolu, çıkış, yol ayrımı', () {
      expect(d('Kumluca işaretine doğru sağdaki rampayı kullanın.'), 'Kumluca yönünde sağdaki bağlantı yoluna girin.');
      expect(d('Rampayı kullanmak için sağa dönün.'), 'Sağa dönüp bağlantı yoluna girin.');
      expect(d('D400 rampasını kullanmak için sola dönün.'), 'Sola dönüp D400 bağlantı yoluna girin.');
      expect(d('Sağdaki Antalya işaretine doğru çıkın.'), 'Sağdan Antalya yönüne çıkın.');
      expect(d('sağdaki 12 çıkışından Antalya işaretine doğru çıkın.'), 'Sağdaki 12 çıkışından Antalya yönüne çıkın.');
      expect(d('Çatalın solda kalın.'), 'Yol ayrımında soldan devam edin.');
      expect(d('Antalya işaretine doğru sağda kalın.'), 'Antalya yönünde sağdan devam edin.');
      expect(d('D400 üzerinde kalmak için solda kalın.'), 'D400 üzerinde kalmak için soldan devam edin.');
    });
    test('bozuk kalıplar, çoklu ipucu, varış', () {
      expect(d('Decam edin.'), 'Devam edin.');
      expect(d('Yola katıl.'), 'Yola katılın.');
      expect(d('D400 üzerinde 2kilometre boyunca devam edin.'), 'D400 üzerinde 2 kilometre boyunca devam edin.');
      expect(d('Sağa dönün. Sonra Sola dönün.'), 'Sağa dönün. Ardından sola dönün.');
      expect(d('Sağa dönün. Sonra, 200 metre sonunda, sola dönün.'), 'Sağa dönün. Ardından 200 metre sonra sola dönün.');
      expect(d('Hedefinize vardınız.'), 'Hedefinize ulaştınız.');
      expect(d('Atatürk Caddesi üzerinde doğu yönüne ilerleyin.'), 'Atatürk Caddesi üzerinde doğu yönünde ilerleyin.');
    });
    test('diğer diller değişmez', () {
      expect(dogalManevra('en', ' Turn right onto  Main Street. '), 'Turn right onto Main Street.');
      expect(dogalManevra('de', 'Rechts abbiegen.'), 'Rechts abbiegen.');
    });
  });

  group('cümle kurucular', () {
    final ses = SesliYonlendirme.instance;
    test('cumleIci', () {
      expect(cumleIci('tr', 'Sağa dönün.'), 'sağa dönün.');
      expect(cumleIci('tr', 'İkinci çıkıştan çıkın.'), 'İkinci çıkıştan çıkın.');
      expect(cumleIci('tr', 'Atatürk Caddesi yönünde sağa dönün.'), 'Atatürk Caddesi yönünde sağa dönün.');
      expect(cumleIci('tr', 'Kumluca yönünde sağa dönün.'), 'Kumluca yönünde sağa dönün.');
      expect(cumleIci('tr', 'D400 üzerinde devam edin.'), 'D400 üzerinde devam edin.');
      expect(cumleIci('tr', 'U dönüşü yapın.'), 'U dönüşü yapın.');
      expect(cumleIci('tr', 'Hedefinize ulaştınız.'), 'hedefinize ulaştınız.');
      expect(cumleIci('en', 'Turn right.'), 'turn right.');
      expect(cumleIci('en', 'I-95 north'), 'I-95 north');
    });
    test('mesafeli ve şimdi (tr)', () {
      expect(ses.mesafeli('tr', 200, 'Sağa dönün.'), '200 metre sonra sağa dönün.');
      expect(ses.mesafeli('tr', 1000, 'Döner kavşakta ikinci çıkıştan çıkın'), 'Bir kilometre sonra döner kavşakta ikinci çıkıştan çıkın.');
      expect(ses.mesafeli('tr', 1500, 'Sola dönün.'), '1,5 kilometre sonra sola dönün.');
      expect(ses.simdi('tr', 'Sağa dönün.'), 'Şimdi sağa dönün.');
      expect(seslendirmeMetni('tr', ses.mesafeli('tr', 200, 'Sağa dönün.')), 'iki yüz metre sonra sağa dönün.');
    });
    test('mesafeli diğer diller', () {
      expect(ses.mesafeli('en', 500, 'Turn right onto Main Street.'), 'In 500 meters, turn right onto Main Street.');
      expect(ses.mesafeli('en', 1000, 'Turn left.'), 'In one kilometer, turn left.');
      expect(ses.mesafeli('de', 1000, 'Rechts abbiegen.'), 'In einem Kilometer rechts abbiegen.');
      expect(ses.mesafeli('ru', 1000, 'Поверните направо.'), 'Через один километр поверните направо.');
      expect(ses.mesafeli('nl', 200, 'Sla rechtsaf.'), 'Over 200 meter sla rechtsaf.');
    });
    test('sonraHemen ve ekle', () {
      expect(ses.sonraHemen('tr', '200 metre sonra sağa dönün.', 'Sola dönün.'), '200 metre sonra sağa dönün, ardından hemen sola dönün.');
      expect(ses.sonraHemen('en', 'In 200 meters, turn right.', 'Turn left.'), 'In 200 meters, turn right, then immediately turn left.');
      expect(ses.ekle('500 metre sonra sağa dönün', 'Sağ şeridi kullanın.'), '500 metre sonra sağa dönün. Sağ şeridi kullanın.');
      expect(ses.ekle('500 metre sonra sağa dönün.', null), '500 metre sonra sağa dönün.');
    });
    test('mesafeMetni ve donusTamam', () {
      expect(ses.mesafeMetni('tr', 3200), '3,2 kilometre');
      expect(ses.mesafeMetni('tr', 840), '850 metre');
      expect(ses.mesafeMetni('en', 1000), '1 kilometer');
      expect(ses.mesafeMetni('en', 3200), '3.2 kilometers');
      expect(ses.mesafeMetni('ru', 3000), '3 километра');
      expect(ses.mesafeMetni('ru', 12000), '12 километров');
      expect(ses.mesafeMetni('ru', 1500), '1,5 километра');
      expect(ses.mesafeMetni('ru', 450), '450 метров');
      expect(ses.donusTamam('tr', 3000), '3 kilometre boyunca düz devam edin.');
      expect(seslendirmeMetni('tr', ses.donusTamam('tr', 1200)), 'bir virgül iki kilometre boyunca düz devam edin.');
    });
    test('her ses anahtarı 5 dilde var', () {
      // eksik anahtar İngilizceye düşer → beş dilde beş ayrı metin beklenir
      for (final k in ['ses_sonra_1km', 'ses_sonra_m', 'ses_sonra_km', 'ses_simdi', 'ses_sonra_hemen', 'ses_donus_tamam', 'ses_kamera', 'ses_sinir', 'ses_gps_yok',
        'ses_dik_yokus', 'ses_dik_inis', 'ses_varis', 'ses_yakit_az', 'ses_hiz_asimi', 'ses_sinir_yeni', 'ses_sinir_dustu', 'ses_sinir_yukseldi', 'ses_sinir_bitti',
        'nav_bildirim_baslik', 'nav_bildirim_metin']) {
        final hepsi = {for (final d in ['tr', 'en', 'de', 'ru', 'nl']) metin(d)[k]};
        expect(hepsi.length, 5, reason: k);
      }
    });
  });

  group('enIyiSes', () {
    test('iOS: premium > enhanced > default; Siri/Eloquence/şaka sesleri hariç', () {
      final sesler = [
        {'name': 'Yelda', 'locale': 'tr-TR', 'quality': 'default', 'identifier': 'com.apple.voice.compact.tr-TR.Yelda'},
        {'name': 'Yelda', 'locale': 'tr-TR', 'quality': 'enhanced', 'identifier': 'com.apple.voice.enhanced.tr-TR.Yelda'},
        {'name': 'Cem', 'locale': 'tr-TR', 'quality': 'premium', 'identifier': 'com.apple.voice.premium.tr-TR.Cem'},
        {'name': 'Siri', 'locale': 'tr-TR', 'quality': 'premium', 'identifier': 'com.apple.ttsbundle.siri_Yelda_tr-TR_premium'},
        {'name': 'Samantha', 'locale': 'en-US', 'quality': 'default', 'identifier': 'com.apple.voice.compact.en-US.Samantha'},
        {'name': 'Eddy', 'locale': 'en-US', 'quality': 'premium', 'identifier': 'com.apple.eloquence.en-US.Eddy'},
        {'name': 'Bad News', 'locale': 'en-US', 'quality': 'enhanced', 'identifier': 'com.apple.speech.synthesis.voice.BadNews'},
        {'name': 'Daniel', 'locale': 'en-GB', 'quality': 'enhanced', 'identifier': 'com.apple.voice.enhanced.en-GB.Daniel'},
      ];
      expect(enIyiSes(sesler, 'tr', ios: true)!['identifier'], 'com.apple.voice.premium.tr-TR.Cem');
      expect(enIyiSes(sesler.sublist(0, 2), 'tr', ios: true)!['identifier'], 'com.apple.voice.enhanced.tr-TR.Yelda');
      expect(enIyiSes(sesler, 'en', ios: true)!['name'], 'Daniel');           // kaliteli en-GB, sıradan en-US'ten iyidir
      expect(enIyiSes(sesler.sublist(0, 7), 'en', ios: true)!['name'], 'Samantha');
      expect(enIyiSes(sesler, 'de', ios: true), isNull);
    });
    test('Android: çevrimdışı ve kurulu, en yüksek kalite, -local öncelikli', () {
      final sesler = [
        {'name': 'tr-tr-x-ama-network', 'locale': 'tr-TR', 'quality': 'very high', 'network_required': '1', 'features': ''},
        {'name': 'tr-TR-language', 'locale': 'tr-TR', 'quality': 'high', 'network_required': '0', 'features': ''},
        {'name': 'tr-tr-x-efu-local', 'locale': 'tr-TR', 'quality': 'high', 'network_required': '0', 'features': 'notInstalled'},
        {'name': 'tr-tr-x-tmc-local', 'locale': 'tr-TR', 'quality': 'high', 'network_required': '0', 'features': ''},
        {'name': 'tr-tr-x-ama-local', 'locale': 'tr-TR', 'quality': 'high', 'network_required': '0', 'features': 'networkTimeoutMs\tnetworkRetriesCount'},
        {'name': 'en-us-x-sfg-local', 'locale': 'en-US', 'quality': 'high', 'network_required': '0', 'features': ''},
        {'name': 'en-gb-x-rjs-local', 'locale': 'en-GB', 'quality': 'high', 'network_required': '0', 'features': ''},
      ];
      expect(enIyiSes(sesler, 'tr', ios: false)!['name'], 'tr-tr-x-ama-local');
      expect(enIyiSes(sesler, 'en', ios: false)!['name'], 'en-us-x-sfg-local');
      expect(enIyiSes([sesler[0], sesler[2]], 'tr', ios: false), isNull);
      expect(enIyiSes(sesler, 'nl', ios: false), isNull);
    });
  });

  test('konusmaHizi: Türkçe biraz yavaş, olağan hız 0.5 çevresinde', () {
    for (final a in [true, false]) {
      for (final d in ['tr', 'en', 'de', 'ru', 'nl']) { expect(konusmaHizi(d, android: a), inInclusiveRange(0.44, 0.5)); }
      expect(konusmaHizi('tr', android: a), lessThan(konusmaHizi('en', android: a)));
    }
  });
}
