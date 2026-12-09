import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayNum, dateOf } from '../src/dates.js';
import { laskeTilanne } from '../src/tilanne.js';
import { nytNakyma, aikajanaNakyma, lajikortti, kohteetNakyma, esc, suhde, laukaisijaLyhyt } from '../src/nakymat.js';
import { sarjaMapiksi, mapSarjaksi, yhdistaSarjat, koostaIlma, lueKoordinaatit, arvaaAlue, tanaan } from '../src/saa.js';
import { lataaAineisto } from '../scripts/aineisto.mjs';

const lue = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const vm = lue('data/vesimalli.json');
const { lajit } = lue('data/lajit.json');
const viite = lue('data/viite.json');
const A = lataaAineisto();

test('säädata: sarjojen muunnos ja yhdistäminen', () => {
  const a = { alku: '2024-05-01', arvot: [1, null, 3] };
  const m = sarjaMapiksi(a);
  assert.equal(m.size, 2);
  assert.deepEqual(mapSarjaksi(m), a);
  const b = { alku: '2024-05-02', arvot: [2, null, 4] };
  assert.deepEqual(yhdistaSarjat(a, b), { alku: '2024-05-01', arvot: [1, 2, 3, 4] });
  // null ei korvaa olemassa olevaa arvoa
  assert.deepEqual(yhdistaSarjat(a, { alku: '2024-05-01', arvot: [null] }), a);
});

test('säädata: arkisto ensin, ennuste vain puuttuville päiville', () => {
  const t = {
    arkisto: { alku: '2024-05-01', arvot: [1, 2, 3, null] },
    ennuste: { alku: '2024-05-03', arvot: [30, 40, 50, 60] },
  };
  const k = koostaIlma(t);
  assert.equal(k.ilma.get(dayNum('2024-05-03')), 3);
  assert.equal(k.ilma.get(dayNum('2024-05-04')), 40);
  assert.equal(k.ilma.get(dayNum('2024-05-06')), 60);
  assert.equal(k.havaittuAsti, dayNum('2024-05-03'));
  assert.equal(k.ennusteAsti, dayNum('2024-05-06'));
  assert.equal(koostaIlma({ arkisto: t.arkisto, ennuste: null }).ennusteAsti, null);
});

test('kohteen lisäys: koordinaatit ja alueen arvaus', () => {
  assert.deepEqual(lueKoordinaatit('61.5, 23.8'), { lat: 61.5, lon: 23.8 });
  assert.deepEqual(lueKoordinaatit('61,5 23,8'), { lat: 61.5, lon: 23.8 });
  assert.deepEqual(lueKoordinaatit('69.7;27.0'), { lat: 69.7, lon: 27 });
  assert.equal(lueKoordinaatit('Siuro'), null);
  assert.equal(lueKoordinaatit('99, 23'), null);
  assert.equal(arvaaAlue({ maa: 'NO', tarkenne: 'Karasjok, Finnmark' }), 'Finnmark');
  assert.equal(arvaaAlue({ maa: 'FI', tarkenne: 'Inari, Lappi, Suomi' }), 'Lappi');
  assert.equal(arvaaAlue({ maa: 'FI', tarkenne: 'Nokia, Pirkanmaa, Suomi' }), 'E-Suomi');
  assert.equal(arvaaAlue({ maa: null, lat: 68.9, lon: 20.8 }), 'Lappi');
  assert.equal(tanaan(new Date(2026, 11, 9, 0, 16)), dateOf(2026, 12, 9));
});

test('muotoilu', () => {
  assert.equal(esc('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  assert.equal(suhde(10, 10), 'tänään');
  assert.equal(suhde(10, 15), '5 vrk päästä');
  assert.equal(suhde(10, 7), '3 vrk sitten');
  assert.equal(laukaisijaLyhyt({ tyyppi: 'vesiNousee', kynnys: 8 }), 'kun vesi ≥ 8 °C');
  assert.equal(laukaisijaLyhyt({ tyyppi: 'jaidenlahto', viive: 7 }), 'jäidenlähtö + 7 vrk');
});

test('näkymät piirtyvät kaikilla testikohteilla eri vuodenaikoina', () => {
  const saa = { lahde: 'testiaineisto', havaittuAsti: dayNum('2024-12-31'), ennusteAsti: null };
  for (const k of A.kohteet.filter((x) => x.vesityyppi)) {
    const y = k.id === 'siikakoski' ? 1983 : 2024;
    for (const p of [`${y}-04-20`, `${y}-06-15`, `${y}-09-01`, `${y}-12-01`]) {
      const t = laskeTilanne({ kohde: { ...k, nimi: k.nimi }, ilma: A.ilma.get(k.id), vm, lajit, viite, paiva: dayNum(p), saa });
      const nyt = nytNakyma(t, saa);
      const aj = aikajanaNakyma(t, 'kaikki', dayNum(p));
      assert.ok(nyt.includes('tilakortti'), `${k.id} ${p}`);
      assert.ok(!/undefined|NaN/.test(nyt), `${k.id} ${p}: ${nyt.match(/.{40}(undefined|NaN).{40}/)?.[0]}`);
      assert.ok(!/undefined|NaN/.test(aj), `${k.id} ${p} aikajana`);
      // Jokainen kohteen laji on aikajanalla ja avaa kortin
      for (const r of t.rivit) assert.ok(aj.includes(`data-laji="${r.laji.id}"`), `${k.id} ${r.laji.id}`);
    }
  }
});

test('lajikortti piirtyy jokaiselle lajille, myös ilman kohdetta', () => {
  const k = A.kohteet.find((x) => x.id === 'nasijarvi_kyronlahti');
  const t = laskeTilanne({ kohde: k, ilma: A.ilma.get(k.id), vm, lajit, viite, paiva: dayNum('2024-06-15') });
  for (const l of lajit) {
    const h = lajikortti(l, t);
    assert.ok(!/undefined|NaN/.test(h), `${l.id}: ${h.match(/.{40}(undefined|NaN).{40}/)?.[0]}`);
    assert.ok(!/<script/i.test(h));
    assert.ok(lajikortti(l, null).includes('Varmuus, lähteet ja puutteet'));
  }
  // Lähdelinkit vain http(s)-osoitteisiin
  const h = lajikortti(lajit.find((l) => l.id === 'L2'), t);
  for (const m of h.matchAll(/href="([^"]+)"/g)) assert.match(m[1], /^https?:\/\//);
});

test('aikajanan ryhmäsuodatin', () => {
  const k = A.kohteet.find((x) => x.id === 'oulankajoki');
  const t = laskeTilanne({ kohde: k, ilma: A.ilma.get(k.id), vm, lajit, viite, paiva: dayNum('2024-06-15') });
  const aj = aikajanaNakyma(t, 'Koskikorennot');
  const idt = [...aj.matchAll(/class="aj-nimi" data-laji="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(idt.length > 0);
  for (const id of idt) assert.equal(lajit.find((l) => l.id === id).ryhma, 'Koskikorennot');
});

test('kohteet-näkymä', () => {
  const h = kohteetNakyma({ kohteet: [{ id: 'k1', nimi: '<Koski>', vesityyppi: 'koski', ylajarvi: 'iso_jarvi', alue: 'E-Suomi' }], valittu: 'k1' });
  assert.ok(h.includes('&lt;Koski&gt;'));
  assert.ok(h.includes('iso järvi yllä'));
  const lomake = kohteetNakyma({ kohteet: [], uusi: { nimi: 'Siuronkoski', lat: 61.5, lon: 23.6, alue: 'E-Suomi', tarkenne: 'Nokia' } });
  assert.ok(lomake.includes('data-lomake="kohde"'));
});

test('kartta: Web Mercator -muunnos ja takaisin', async () => {
  const { maailmaksi, koordinaateiksi, TIILI } = await import('../src/kartta.js');
  for (const [lat, lon, z] of [[61.5, 23.8, 10], [70.07, 27.0, 14], [-33.9, 151.2, 3], [0, 0, 0]]) {
    const p = maailmaksi(lat, lon, z);
    const q = koordinaateiksi(p.x, p.y, z);
    assert.ok(Math.abs(q.lat - lat) < 1e-9 && Math.abs(q.lon - lon) < 1e-9, `${lat},${lon}`);
  }
  // Nollapiste on maailman keskellä; pituuspiiri kiertää ympäri
  assert.deepEqual(maailmaksi(0, 0, 1), { x: TIILI, y: TIILI });
  assert.ok(Math.abs(koordinaateiksi(-10, TIILI, 1).lon - (180 - (10 / (2 * TIILI)) * 360)) < 1e-9);
});

test('alueen arvaus ei sekoita Lapinlahtea Lappiin', () => {
  assert.equal(arvaaAlue({ maa: 'FI', tarkenne: 'Lapinlahti, Pohjois-Savo, Suomi' }), 'E-Suomi');
  assert.equal(arvaaAlue({ maa: 'FI', tarkenne: 'Enontekiö, Lapin maakunta, Suomi' }), 'Lappi');
});
