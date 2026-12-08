// Stil: OpenFreeMap "liberty" (ücretsiz, anahtar yok) + Google Maps'e yakın gündüz / lacivert gece paleti.
// Tek stil kullanılır; tema değişince yalnız boyalar değişir (setStyle gerekmez, anında). Siyah/kahverengi/pastel yok.
// 3D binalar (fill-extrusion), arazi (AWS Terrarium raster-dem, ücretsiz), gölgeleme (hillshade), gökyüzü, dil.
export const STIL_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const ARAZI_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

// Palet: [gündüz, gece] — gece lacivert tonları (siyah yok)
const P = {
  zemin:       ['#F2F1EC', '#0B1030'],
  konut:       ['#ECEBE5', '#0F1640'],
  park:        ['#C8E6C9', '#11283A'],
  orman:       ['#B9DDB6', '#10243A'],
  cim:         ['#CFE8CB', '#11283A'],
  saha:        ['#D7E9CF', '#12293D'],
  mezarlik:    ['#CFE0C9', '#11283A'],
  hastane:     ['#F3E7E5', '#141B48'],
  okul:        ['#EFEAD6', '#131A46'],
  kum:         ['#EFE9D2', '#161E48'],
  buz:         ['#E8F0F5', '#243460'],
  sulak:       ['#CFE3DB', '#11283A'],
  su:          ['#A9D3F5', '#0E1A4A'],
  suEtiket:    ['#3B6EA8', '#7FA6DD'],
  havaalani:   ['#E6E4DE', '#141B48'],
  pist:        ['#D9D7D1', '#2A3360'],
  bina:        ['#E3E0D8', '#182049'],
  bina3d:      ['#DCD8CF', '#1C2552'],
  binaKenar:   ['#CFCAC0', '#243060'],
  otoyol:      ['#F4C542', '#5A66A0'],
  otoyolKenar: ['#DFA92C', '#1F2750'],
  anayol:      ['#FCE38A', '#5A66A0'],
  anayolKenar: ['#E4C96A', '#1F2750'],
  ikincil:     ['#FFFFFF', '#3A4470'],
  ikincilKenar:['#D6D4CF', '#1F2750'],
  sokak:       ['#FFFFFF', '#3A4470'],
  sokakKenar:  ['#DAD8D2', '#1F2750'],
  servis:      ['#FFFFFF', '#343E6A'],
  patika:      ['#FFFFFF', '#343E6A'],
  patikaKenar: ['#D6D4CF', '#1F2750'],
  rayli:       ['#BFBDB8', '#2A3360'],
  tunel:       ['#F0EEE8', '#222B5A'],
  sinir:       ['#B5B5B5', '#3A4470'],
  yazi:        ['#4A4A4A', '#D6DCF5'],
  yaziHale:    ['#FFFFFF', '#0B1030'],
  yolYazi:     ['#5A5A5A', '#C3CBE8'],
  poiYazi:     ['#4F5A7A', '#D6DCF5'],
  golge:       ['#9A9589', '#050818'],
  isik:        ['#FFFFFF', '#26306A'],
  gok:         ['#8FBCE6', '#0B1030'],
  ufuk:        ['#DCE9F5', '#141B4A'],
  sis:         ['#E9EEF4', '#101742'],
};
export const palet = (ad, gece) => P[ad][gece ? 1 : 0];

// Katman sınıflandırması: tür + source-layer + süzgeçteki class değerleri (kimliğe bağlı değil)
function katmanRenkAdi(k) {
  const tip = k.type, kaynak = k['source-layer'] || '';
  const f = JSON.stringify(k.filter || '') + ' ' + JSON.stringify(k.layout?.['text-field'] || '');
  const icerir = (...v) => v.some(x => f.includes('"' + x + '"'));
  // tünel: yalnız ==/in brunnel tunnel ("!in" / "!=" dışlamaları tünel değildir)
  const tunelMi = /"(==|in)",(\["get","brunnel"\]|"brunnel"),"tunnel"/.test(f) || /"(==|in)",\["get","brunnel"\],\["literal",\["tunnel"/.test(f) || /^tunnel_/.test(k.id);
  const kenar = /casing/.test(k.id) || (tip === 'line' && kaynak === 'transportation' && k.paint && k.paint['line-gap-width'] != null);
  if (tip === 'background') return 'zemin';
  if (tip === 'hillshade' || tip === 'raster') return null;
  if (kaynak === 'water' || kaynak === 'waterway') return tip === 'symbol' ? 'suEtiket' : 'su';
  if (kaynak === 'water_name') return 'suEtiket';
  if (kaynak === 'park') return tip === 'symbol' ? 'yazi' : 'park';
  if (kaynak === 'landcover') {
    if (icerir('wood', 'forest')) return 'orman';
    if (icerir('ice', 'glacier')) return 'buz';
    if (icerir('wetland')) return 'sulak';
    if (icerir('sand', 'beach')) return 'kum';
    return 'cim';
  }
  if (kaynak === 'landuse') {
    if (icerir('residential', 'suburb', 'neighbourhood')) return 'konut';
    if (icerir('cemetery', 'grave_yard')) return 'mezarlik';
    if (icerir('hospital')) return 'hastane';
    if (icerir('school', 'university', 'college', 'kindergarten')) return 'okul';
    if (icerir('pitch', 'track', 'stadium', 'playground')) return 'saha';
    return 'konut';
  }
  if (kaynak === 'aeroway') return tip === 'fill' ? 'havaalani' : 'pist';
  if (kaynak === 'building') return tip === 'fill-extrusion' ? 'bina3d' : 'bina';
  if (kaynak === 'boundary') return 'sinir';
  if (kaynak === 'transportation' && (tip === 'line' || tip === 'fill')) {
    if (icerir('rail', 'transit', 'tram', 'subway')) return 'rayli';
    if (tunelMi && !kenar) return 'tunel';
    if (icerir('motorway')) return kenar ? 'otoyolKenar' : 'otoyol';
    if (icerir('trunk', 'primary')) return kenar ? 'anayolKenar' : 'anayol';
    if (icerir('secondary', 'tertiary')) return kenar ? 'ikincilKenar' : 'ikincil';
    if (icerir('path', 'pedestrian', 'footway', 'cycleway', 'steps')) return kenar ? 'patikaKenar' : 'patika';
    if (icerir('service', 'track')) return kenar ? 'sokakKenar' : 'servis';
    return kenar ? 'sokakKenar' : 'sokak';
  }
  if (tip === 'symbol') {
    if (kaynak === 'transportation_name') return 'yolYazi';
    if (kaynak === 'poi') return 'poiYazi';
    return 'yazi';
  }
  if (tip === 'fill' || tip === 'line') return 'konut';
  return null;
}

// Tüm katmanlara paleti uygula (tema değişiminde de çağrılır)
export function paletUygula(map, gece) {
  const stil = map.getStyle();
  if (!stil) return;
  for (const k of stil.layers) {
    const ad = katmanRenkAdi(k);
    if (!ad) continue;
    const r = palet(ad, gece);
    try {
      switch (k.type) {
        case 'background': map.setPaintProperty(k.id, 'background-color', r); break;
        case 'fill': map.setPaintProperty(k.id, 'fill-color', r); if (k.paint && 'fill-outline-color' in k.paint) map.setPaintProperty(k.id, 'fill-outline-color', r); if (k.paint && 'fill-pattern' in k.paint && gece) map.setPaintProperty(k.id, 'fill-opacity', 0.25); break;
        case 'line': map.setPaintProperty(k.id, 'line-color', r); break;
        case 'symbol':
          map.setPaintProperty(k.id, 'text-color', r);
          map.setPaintProperty(k.id, 'text-halo-color', palet('yaziHale', gece));
          map.setPaintProperty(k.id, 'text-halo-width', 1.2);
          if (k.paint && 'icon-halo-color' in k.paint) map.setPaintProperty(k.id, 'icon-halo-color', palet('yaziHale', gece));
          break;
        case 'fill-extrusion': map.setPaintProperty(k.id, 'fill-extrusion-color', r); break;
        default: break;
      }
    } catch (e) { /* katman boyası yoksa geç */ }
  }
  // 3D bina
  if (map.getLayer('building-3d')) {
    map.setPaintProperty('building-3d', 'fill-extrusion-color', palet('bina3d', gece));
    map.setPaintProperty('building-3d', 'fill-extrusion-height', ['coalesce', ['get', 'render_height'], 8]);
    map.setPaintProperty('building-3d', 'fill-extrusion-base', ['coalesce', ['get', 'render_min_height'], 0]);
    map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.92);
    map.setLayerZoomRange('building-3d', 14, 24);
  }
  if (map.getLayer('building')) map.setPaintProperty('building', 'fill-outline-color', palet('binaKenar', gece));
  if (map.getLayer('kd-golge')) {
    map.setPaintProperty('kd-golge', 'hillshade-shadow-color', palet('golge', gece));
    map.setPaintProperty('kd-golge', 'hillshade-highlight-color', palet('isik', gece));
    map.setPaintProperty('kd-golge', 'hillshade-accent-color', palet('golge', gece));
  }
  try {
    map.setSky({
      'sky-color': palet('gok', gece), 'horizon-color': palet('ufuk', gece), 'fog-color': palet('sis', gece),
      'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.85, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 12, 0],
    });
  } catch (e) { /* sky desteklenmiyorsa */ }
}

// Arazi + gölgeleme (style.load sonrası bir kez)
export function araziKur(map) {
  if (!map.getSource('arazi')) {
    map.addSource('arazi', { type: 'raster-dem', tiles: [ARAZI_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: '' });
  }
  if (!map.getLayer('kd-golge')) {
    const once = map.getLayer('waterway_tunnel') ? 'waterway_tunnel' : (map.getLayer('water') ? 'water' : undefined);
    map.addLayer({ id: 'kd-golge', type: 'hillshade', source: 'arazi', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-illumination-direction': 315 } }, once);
  }
  map.setTerrain({ source: 'arazi', exaggeration: 1 });
}

// Stil dönüşümü (Map/setStyle): kaynak atıfları boşaltılır (tek satır atıf kendi kontrolümüzden gelir)
export function stilDonustur(_onceki, yeni) {
  const kaynaklar = {};
  for (const [ad, k] of Object.entries(yeni.sources || {})) kaynaklar[ad] = { ...k, attribution: '' };
  return { ...yeni, sources: kaynaklar };
}

// Etiket dili: name:<dil> varsa onu, yoksa name
export function dilUygula(map, dil) {
  const stil = map.getStyle();
  if (!stil || !dil) return;
  const alan = ['coalesce', ['get', 'name:' + dil], ['get', 'name:latin'], ['get', 'name']];
  for (const k of stil.layers) {
    if (k.type !== 'symbol' || !k.layout || !k.layout['text-field']) continue;
    const tf = JSON.stringify(k.layout['text-field']);
    if (!tf.includes('name')) continue;
    try { map.setLayoutProperty(k.id, 'text-field', alan); } catch (e) { /* geç */ }
  }
}
