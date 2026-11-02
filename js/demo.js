// Beispieldaten – zum Ausprobieren, jederzeit löschbar
export function demoState(byCode) {
  const now = Date.now();
  const ap = (c) => { const a = byCode.get(c); return { code: c, label: a.city, name: a.name, lat: a.lat, lon: a.lon }; };
  const places = [
    ['Reykjavík', 'Island', 'IS', 64.1466, -21.9426, '2019-08', 'Mitternachtssonne, Wind, und das beste Hot-Dog-Häuschen der Welt.'],
    ['New York', 'USA', 'US', 40.7128, -74.006, '2021-12', 'Schnee im Central Park und Bagels um sieben Uhr morgens.'],
    ['Kyoto', 'Japan', 'JP', 35.0116, 135.7681, '2023-04', 'Kirschblüte am Philosophenweg.'],
    ['Kapstadt', 'Südafrika', 'ZA', -33.9249, 18.4241, '2024-02', 'Tafelberg im Morgennebel, Pinguine am Boulders Beach.'],
    ['Lissabon', 'Portugal', 'PT', 38.7223, -9.1393, '2024-05', 'Tram 28, Pastéis de Nata und Sonnenuntergang am Miradouro.'],
    ['Mallorca', 'Spanien', 'ES', 39.5696, 2.6502, '2025-07', 'Buchten im Norden, Serra de Tramuntana mit dem Rad.'],
  ].map(([name, country, cc, lat, lon, date, note], i) => ({ id: `demo-p${i}`, name, country, cc, lat, lon, date, note, photos: [], demo: true, updatedAt: now }));

  const items = [
    { type: 'flight', date: '2027-03-12', time: '07:15', endTime: '09:20', from: ap('FRA'), to: ap('LIS'), airline: 'Lufthansa', number: 'LH 1166', seat: '14A', terminal: '1', baggage: '23 kg', booking: 'X7K2LM' },
    { type: 'hotel', date: '2027-03-12', time: '15:00', endDate: '2027-03-16', endTime: '11:00', title: 'Casa Alfama', place: { label: 'Alfama, Lissabon', lat: 38.7114, lon: -9.1301 }, booking: '48213' },
    { type: 'activity', date: '2027-03-14', time: '09:30', title: 'Tagesausflug Sintra', place: { label: 'Sintra', lat: 38.798, lon: -9.3817 }, notes: 'Zug ab Rossio, Pena-Palast vorher online buchen.' },
    { type: 'train', date: '2027-03-16', time: '11:39', endTime: '14:28', from: { label: 'Lissabon Santa Apolónia', lat: 38.7137, lon: -9.1225 }, to: { label: 'Porto Campanhã', lat: 41.1486, lon: -8.5856 }, number: 'Alfa Pendular 133', seat: 'Wagen 3 · 41', booking: 'CP-99120' },
    { type: 'hotel', date: '2027-03-16', time: '15:00', endDate: '2027-03-19', endTime: '11:00', title: 'Ribeira Loft', place: { label: 'Ribeira, Porto', lat: 41.1406, lon: -8.6139 }, booking: '77810' },
    { type: 'flight', date: '2027-03-19', time: '18:05', endTime: '21:55', from: ap('OPO'), to: ap('FRA'), airline: 'TAP', number: 'TP 576', seat: '9C', booking: 'X7K2LM' },
  ].map((it, i) => ({ id: `demo-i${i}`, docs: [], updatedAt: now, ...it }));

  return {
    places,
    trips: [{ id: 'demo-t1', title: 'Lissabon & Porto', start: '2027-03-12', end: '2027-03-19', items, demo: true, updatedAt: now }],
  };
}
