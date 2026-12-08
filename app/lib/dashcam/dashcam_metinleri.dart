import '../ortak/metinler.dart';

final bool _yuklendi = (() {
  metinEkle({
    'tr': {
      'dc_baslik': 'Dash cam', 'dc_kayit_basla': 'Kaydı başlat', 'dc_kayit_dur': 'Kaydı durdur', 'dc_kilitle': 'Kilitle', 'dc_kilitli': 'Kilitli',
      'dc_kilit_kaldir': 'Kilidi kaldır', 'dc_galeri': 'Kayıtlar', 'dc_kamera_yok': 'Arka kamera bulunamadı.', 'dc_izin_yok': 'Kamera ve mikrofon izni gerekli.',
      'dc_parca': 'Parça {n} · {s}', 'dc_depolama': 'Depolama: {k} / {s} GB', 'dc_oto_kilit': 'Ani yavaşlama algılandı; kayıt kilitlendi.',
      'dc_kilitlendi': 'Bu kayıt kilitlendi; otomatik silinmez.', 'dc_sil_onay': 'Bu kayıt silinsin mi?', 'dc_bos': 'Henüz kayıt yok.',
      'dc_paylas': 'Paylaş', 'dc_oynat': 'Oynat', 'dc_sinir': 'Depolama sınırı', 'dc_sinir_alt': 'Aşılınca en eski kilitsiz kayıt silinir',
      'dc_hiz': '{v} km/sa', 'dc_kayitta': 'KAYITTA', 'dc_hazir': 'Hazır', 'dc_algila': 'Kameradan araç algılama', 'dc_tur_araba': 'Araba', 'dc_tur_kamyon': 'Kamyon', 'dc_tur_otobus': 'Otobüs', 'dc_tur_motosiklet': 'Motosiklet', 'dc_tur_bisiklet': 'Bisiklet', 'dc_tur_yaya': 'Yaya',
    },
    'en': {
      'dc_baslik': 'Dash cam', 'dc_kayit_basla': 'Start recording', 'dc_kayit_dur': 'Stop recording', 'dc_kilitle': 'Lock', 'dc_kilitli': 'Locked',
      'dc_kilit_kaldir': 'Unlock', 'dc_galeri': 'Recordings', 'dc_kamera_yok': 'No rear camera found.', 'dc_izin_yok': 'Camera and microphone permission required.',
      'dc_parca': 'Clip {n} · {s}', 'dc_depolama': 'Storage: {k} / {s} GB', 'dc_oto_kilit': 'Hard braking detected; clip locked.',
      'dc_kilitlendi': 'This clip is locked; it will not be deleted automatically.', 'dc_sil_onay': 'Delete this clip?', 'dc_bos': 'No recordings yet.',
      'dc_paylas': 'Share', 'dc_oynat': 'Play', 'dc_sinir': 'Storage limit', 'dc_sinir_alt': 'When exceeded, the oldest unlocked clip is deleted',
      'dc_hiz': '{v} km/h', 'dc_kayitta': 'RECORDING', 'dc_hazir': 'Ready', 'dc_algila': 'Detect vehicles from camera', 'dc_tur_araba': 'Car', 'dc_tur_kamyon': 'Truck', 'dc_tur_otobus': 'Bus', 'dc_tur_motosiklet': 'Motorcycle', 'dc_tur_bisiklet': 'Bicycle', 'dc_tur_yaya': 'Pedestrian',
    },
    'de': {
      'dc_baslik': 'Dashcam', 'dc_kayit_basla': 'Aufnahme starten', 'dc_kayit_dur': 'Aufnahme stoppen', 'dc_kilitle': 'Sperren', 'dc_kilitli': 'Gesperrt',
      'dc_kilit_kaldir': 'Entsperren', 'dc_galeri': 'Aufnahmen', 'dc_kamera_yok': 'Keine Rückkamera gefunden.', 'dc_izin_yok': 'Kamera- und Mikrofonberechtigung erforderlich.',
      'dc_parca': 'Clip {n} · {s}', 'dc_depolama': 'Speicher: {k} / {s} GB', 'dc_oto_kilit': 'Starkes Bremsen erkannt; Clip gesperrt.',
      'dc_kilitlendi': 'Dieser Clip ist gesperrt und wird nicht automatisch gelöscht.', 'dc_sil_onay': 'Diesen Clip löschen?', 'dc_bos': 'Noch keine Aufnahmen.',
      'dc_paylas': 'Teilen', 'dc_oynat': 'Abspielen', 'dc_sinir': 'Speicherlimit', 'dc_sinir_alt': 'Bei Überschreitung wird der älteste ungesperrte Clip gelöscht',
      'dc_hiz': '{v} km/h', 'dc_kayitta': 'AUFNAHME', 'dc_hazir': 'Bereit', 'dc_algila': 'Fahrzeuge per Kamera erkennen', 'dc_tur_araba': 'Auto', 'dc_tur_kamyon': 'Lkw', 'dc_tur_otobus': 'Bus', 'dc_tur_motosiklet': 'Motorrad', 'dc_tur_bisiklet': 'Fahrrad', 'dc_tur_yaya': 'Fußgänger',
    },
    'ru': {
      'dc_baslik': 'Видеорегистратор', 'dc_kayit_basla': 'Начать запись', 'dc_kayit_dur': 'Остановить запись', 'dc_kilitle': 'Защитить', 'dc_kilitli': 'Защищено',
      'dc_kilit_kaldir': 'Снять защиту', 'dc_galeri': 'Записи', 'dc_kamera_yok': 'Задняя камера не найдена.', 'dc_izin_yok': 'Нужен доступ к камере и микрофону.',
      'dc_parca': 'Клип {n} · {s}', 'dc_depolama': 'Хранилище: {k} / {s} ГБ', 'dc_oto_kilit': 'Резкое торможение; клип защищён.',
      'dc_kilitlendi': 'Клип защищён и не будет удалён автоматически.', 'dc_sil_onay': 'Удалить этот клип?', 'dc_bos': 'Записей пока нет.',
      'dc_paylas': 'Поделиться', 'dc_oynat': 'Воспроизвести', 'dc_sinir': 'Лимит хранилища', 'dc_sinir_alt': 'При превышении удаляется самый старый незащищённый клип',
      'dc_hiz': '{v} км/ч', 'dc_kayitta': 'ЗАПИСЬ', 'dc_hazir': 'Готово', 'dc_algila': 'Распознавать машины камерой', 'dc_tur_araba': 'Автомобиль', 'dc_tur_kamyon': 'Грузовик', 'dc_tur_otobus': 'Автобус', 'dc_tur_motosiklet': 'Мотоцикл', 'dc_tur_bisiklet': 'Велосипед', 'dc_tur_yaya': 'Пешеход',
    },
    'nl': {
      'dc_baslik': 'Dashcam', 'dc_kayit_basla': 'Opname starten', 'dc_kayit_dur': 'Opname stoppen', 'dc_kilitle': 'Vergrendelen', 'dc_kilitli': 'Vergrendeld',
      'dc_kilit_kaldir': 'Ontgrendelen', 'dc_galeri': 'Opnamen', 'dc_kamera_yok': 'Geen achtercamera gevonden.', 'dc_izin_yok': 'Camera- en microfoontoestemming vereist.',
      'dc_parca': 'Clip {n} · {s}', 'dc_depolama': 'Opslag: {k} / {s} GB', 'dc_oto_kilit': 'Hard remmen gedetecteerd; clip vergrendeld.',
      'dc_kilitlendi': 'Deze clip is vergrendeld en wordt niet automatisch verwijderd.', 'dc_sil_onay': 'Deze clip verwijderen?', 'dc_bos': 'Nog geen opnamen.',
      'dc_paylas': 'Delen', 'dc_oynat': 'Afspelen', 'dc_sinir': 'Opslaglimiet', 'dc_sinir_alt': 'Bij overschrijding wordt de oudste niet-vergrendelde clip verwijderd',
      'dc_hiz': '{v} km/u', 'dc_kayitta': 'OPNAME', 'dc_hazir': 'Gereed', 'dc_algila': 'Voertuigen herkennen via camera', 'dc_tur_araba': 'Auto', 'dc_tur_kamyon': 'Vrachtwagen', 'dc_tur_otobus': 'Bus', 'dc_tur_motosiklet': 'Motor', 'dc_tur_bisiklet': 'Fiets', 'dc_tur_yaya': 'Voetganger',
    },
  });
  return true;
})();

void dashcamMetinleriniYukle() {
  if (!_yuklendi) return;
}
