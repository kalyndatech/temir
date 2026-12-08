import '../ortak/metinler.dart';

final bool _yuklendi = (() {
  metinEkle({
    'tr': {
      'fs_baslik': 'Fiş ekle', 'fs_kamera': 'Fotoğraf çek', 'fs_galeri': 'Galeriden seç', 'fs_elle': 'Elle gir',
      'fs_okunuyor': 'Fiş okunuyor…', 'fs_okundu_iyi': 'Fiş okundu, alanlar tutarlı.', 'fs_okundu_orta': 'Fiş okundu; eksik alan türetildi, kontrol et.',
      'fs_okundu_kotu': 'Fiş tam okunamadı. Alanları elle doldur.', 'fs_istasyon': 'İstasyon', 'fs_yakit': 'Yakıt', 'fs_miktar': 'Miktar',
      'fs_birim_fiyat': 'Birim fiyat', 'fs_toplam': 'Toplam', 'fs_tarih': 'Tarih', 'fs_km': 'Km sayacı', 'fs_tam_depo': 'Depo tam dolduruldu',
      'fs_tam_depo_alt': 'Gerçek tüketim iki tam depo arasındaki km\'den hesaplanır', 'fs_arac': 'Araç', 'fs_konum': 'Konum', 'fs_konum_aliniyor': 'Konum alınıyor…',
      'fs_konum_yok': 'Konum alınamadı', 'fs_konum_var': 'Konum eklendi', 'fs_kaydedildi': 'Fiş kaydedildi', 'fs_tuketim_guncel': 'Gerçek tüketim güncellendi: {v} /100 km',
      'fs_gecersiz': 'Miktar, birim fiyat ve toplam pozitif olmalı.', 'fs_arac_yok': 'Önce bir araç ekle.', 'fs_yeniden': 'Yeniden oku', 'fs_foto_yok': 'Fotoğraf seçilmedi',
      'fs_ham': 'Ham OCR metni',
    },
    'en': {
      'fs_baslik': 'Add receipt', 'fs_kamera': 'Take photo', 'fs_galeri': 'Choose from gallery', 'fs_elle': 'Enter manually',
      'fs_okunuyor': 'Reading receipt…', 'fs_okundu_iyi': 'Receipt read; fields are consistent.', 'fs_okundu_orta': 'Receipt read; a missing field was derived, please check.',
      'fs_okundu_kotu': 'Receipt could not be read fully. Fill in the fields.', 'fs_istasyon': 'Station', 'fs_yakit': 'Fuel', 'fs_miktar': 'Quantity',
      'fs_birim_fiyat': 'Unit price', 'fs_toplam': 'Total', 'fs_tarih': 'Date', 'fs_km': 'Odometer', 'fs_tam_depo': 'Tank filled up',
      'fs_tam_depo_alt': 'Real consumption is calculated from km between two full tanks', 'fs_arac': 'Vehicle', 'fs_konum': 'Location', 'fs_konum_aliniyor': 'Getting location…',
      'fs_konum_yok': 'Location unavailable', 'fs_konum_var': 'Location added', 'fs_kaydedildi': 'Receipt saved', 'fs_tuketim_guncel': 'Real consumption updated: {v} /100 km',
      'fs_gecersiz': 'Quantity, unit price and total must be positive.', 'fs_arac_yok': 'Add a vehicle first.', 'fs_yeniden': 'Read again', 'fs_foto_yok': 'No photo selected',
      'fs_ham': 'Raw OCR text',
    },
    'de': {
      'fs_baslik': 'Beleg hinzufügen', 'fs_kamera': 'Foto aufnehmen', 'fs_galeri': 'Aus Galerie wählen', 'fs_elle': 'Manuell eingeben',
      'fs_okunuyor': 'Beleg wird gelesen…', 'fs_okundu_iyi': 'Beleg gelesen; Felder sind konsistent.', 'fs_okundu_orta': 'Beleg gelesen; ein fehlendes Feld wurde abgeleitet, bitte prüfen.',
      'fs_okundu_kotu': 'Beleg konnte nicht vollständig gelesen werden. Felder ausfüllen.', 'fs_istasyon': 'Tankstelle', 'fs_yakit': 'Kraftstoff', 'fs_miktar': 'Menge',
      'fs_birim_fiyat': 'Einzelpreis', 'fs_toplam': 'Gesamt', 'fs_tarih': 'Datum', 'fs_km': 'Kilometerstand', 'fs_tam_depo': 'Voll getankt',
      'fs_tam_depo_alt': 'Der reale Verbrauch wird aus den km zwischen zwei Volltankungen berechnet', 'fs_arac': 'Fahrzeug', 'fs_konum': 'Standort', 'fs_konum_aliniyor': 'Standort wird ermittelt…',
      'fs_konum_yok': 'Standort nicht verfügbar', 'fs_konum_var': 'Standort hinzugefügt', 'fs_kaydedildi': 'Beleg gespeichert', 'fs_tuketim_guncel': 'Realer Verbrauch aktualisiert: {v} /100 km',
      'fs_gecersiz': 'Menge, Einzelpreis und Gesamt müssen positiv sein.', 'fs_arac_yok': 'Zuerst ein Fahrzeug hinzufügen.', 'fs_yeniden': 'Erneut lesen', 'fs_foto_yok': 'Kein Foto gewählt',
      'fs_ham': 'OCR-Rohtext',
    },
    'ru': {
      'fs_baslik': 'Добавить чек', 'fs_kamera': 'Сделать фото', 'fs_galeri': 'Выбрать из галереи', 'fs_elle': 'Ввести вручную',
      'fs_okunuyor': 'Чтение чека…', 'fs_okundu_iyi': 'Чек прочитан; поля согласованы.', 'fs_okundu_orta': 'Чек прочитан; недостающее поле вычислено, проверьте.',
      'fs_okundu_kotu': 'Чек не удалось прочитать полностью. Заполните поля.', 'fs_istasyon': 'Станция', 'fs_yakit': 'Топливо', 'fs_miktar': 'Количество',
      'fs_birim_fiyat': 'Цена за единицу', 'fs_toplam': 'Итого', 'fs_tarih': 'Дата', 'fs_km': 'Пробег', 'fs_tam_depo': 'Полный бак',
      'fs_tam_depo_alt': 'Реальный расход считается по км между двумя полными баками', 'fs_arac': 'Автомобиль', 'fs_konum': 'Место', 'fs_konum_aliniyor': 'Определение места…',
      'fs_konum_yok': 'Место недоступно', 'fs_konum_var': 'Место добавлено', 'fs_kaydedildi': 'Чек сохранён', 'fs_tuketim_guncel': 'Реальный расход обновлён: {v} /100 км',
      'fs_gecersiz': 'Количество, цена и итог должны быть положительными.', 'fs_arac_yok': 'Сначала добавьте автомобиль.', 'fs_yeniden': 'Прочитать снова', 'fs_foto_yok': 'Фото не выбрано',
      'fs_ham': 'Сырой текст OCR',
    },
    'nl': {
      'fs_baslik': 'Bon toevoegen', 'fs_kamera': 'Foto maken', 'fs_galeri': 'Kies uit galerij', 'fs_elle': 'Handmatig invoeren',
      'fs_okunuyor': 'Bon wordt gelezen…', 'fs_okundu_iyi': 'Bon gelezen; velden zijn consistent.', 'fs_okundu_orta': 'Bon gelezen; een ontbrekend veld is afgeleid, controleer het.',
      'fs_okundu_kotu': 'Bon kon niet volledig worden gelezen. Vul de velden in.', 'fs_istasyon': 'Station', 'fs_yakit': 'Brandstof', 'fs_miktar': 'Hoeveelheid',
      'fs_birim_fiyat': 'Eenheidsprijs', 'fs_toplam': 'Totaal', 'fs_tarih': 'Datum', 'fs_km': 'Kilometerstand', 'fs_tam_depo': 'Tank volgetankt',
      'fs_tam_depo_alt': 'Werkelijk verbruik wordt berekend uit km tussen twee volle tanks', 'fs_arac': 'Voertuig', 'fs_konum': 'Locatie', 'fs_konum_aliniyor': 'Locatie ophalen…',
      'fs_konum_yok': 'Locatie niet beschikbaar', 'fs_konum_var': 'Locatie toegevoegd', 'fs_kaydedildi': 'Bon opgeslagen', 'fs_tuketim_guncel': 'Werkelijk verbruik bijgewerkt: {v} /100 km',
      'fs_gecersiz': 'Hoeveelheid, eenheidsprijs en totaal moeten positief zijn.', 'fs_arac_yok': 'Voeg eerst een voertuig toe.', 'fs_yeniden': 'Opnieuw lezen', 'fs_foto_yok': 'Geen foto gekozen',
      'fs_ham': 'Ruwe OCR-tekst',
    },
  });
  return true;
})();

void fisMetinleriniYukle() {
  if (!_yuklendi) return;
}
