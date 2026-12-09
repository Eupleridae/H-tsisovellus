// Kuvamoduulin puhtaat funktiot, kuvadata ja offline-tiedostolista.
// iNaturalist-vastaukset ovat keksittyjä (rakenne iNaturalist API v1:n mukaan): testit eivät hae mitään verkosta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import {
  hakuTasot, havaintoUrl, kuvaKelpaa, ehdokkaatVastauksesta, autoValinta, ruudukonKuvat, tarkkuusTeksti,
  taksonitLajeille, lapikayntiJono, tekijaAttribuutiosta, haeJson, EUROOPPA, LISENSSIT, KUVA_VALIMUISTI, KUTSUVALI_MS, vaiheNimi,
} from '../src/kuvat.js';
import { lajikortti, kuvaOsio, ruudukkoNakyma } from '../src/nakymat.js';

const lue = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { lajit } = JSON.parse(lue('data/lajit.json'));
const L = (id) => lajit.find((l) => l.id === id);

const T = { laji: { id: 10, nimi: 'Ephemera danica' }, suku: { id: 20, nimi: 'Ephemera' }, heimo: { id: 30, nimi: 'Ephemeridae' } };

const kuva = (id, extra = {}) => ({
  id, url: `https://example.org/photos/${id}/square.jpg`, license_code: 'cc-by-nc', attribution: `(c) Kuvaaja ${id}, some rights reserved (CC BY-NC)`, ...extra,
});
const havainto = (id, photos, extra = {}) => ({
  id, uri: `http://www.inaturalist.org/observations/${id}`, taxon: { name: 'Ephemera danica', rank: 'species' }, user: { login: `kayttaja${id}`, name: '' },
  observed_on: '2024-06-10', place_guess: 'Testipaikka', photos, ...extra,
});

test('hakutasot alkavat sarakkeen tasosta', () => {
  const tasot = (s, t = T) => hakuTasot(s, t).map((x) => `${x.taso}${x.paikka === EUROOPPA ? '/EU' : ''}`);
  assert.deepEqual(tasot('laji'), ['laji', 'suku/EU', 'suku', 'heimo/EU']);
  assert.deepEqual(tasot('tarkistamatta'), ['laji', 'suku/EU', 'suku', 'heimo/EU']);
  assert.deepEqual(tasot('ei kuvaa'), ['laji', 'suku/EU', 'suku', 'heimo/EU']);
  assert.deepEqual(tasot('suku'), ['suku/EU', 'suku', 'heimo/EU']);
  assert.deepEqual(tasot('heimo'), ['heimo/EU']);
  assert.deepEqual(tasot('laji', { ...T, laji: null }), ['suku/EU', 'suku', 'heimo/EU']);
  assert.deepEqual(tasot('suku', { laji: null, suku: null, heimo: T.heimo }), ['heimo/EU']);
  assert.deepEqual(hakuTasot('laji', null), []);
});

test('havaintohaun URL: tutkimustaso, lisenssit, elinvaihe', () => {
  const u = new URL(havaintoUrl({ taksoni: 10, vaihe: 'toukka' }));
  const p = u.searchParams;
  assert.equal(u.origin + u.pathname, 'https://api.inaturalist.org/v1/observations');
  assert.equal(p.get('quality_grade'), 'research');
  assert.equal(p.get('term_id'), '1');
  assert.equal(p.get('term_value_id'), '6,5');
  assert.equal(p.get('place_id'), null);
  assert.deepEqual(p.get('photo_license').split(',').sort(), ['cc-by', 'cc-by-nc', 'cc-by-nc-nd', 'cc-by-nc-sa', 'cc-by-nd', 'cc-by-sa', 'cc0']);
  assert.equal(new URL(havaintoUrl({ taksoni: 1, vaihe: 'subimago', paikka: EUROOPPA })).searchParams.get('term_value_id'), '16');
  assert.equal(new URL(havaintoUrl({ taksoni: 1, vaihe: 'subimago', paikka: EUROOPPA })).searchParams.get('place_id'), '97391');
  const ilman = new URL(havaintoUrl({ taksoni: 1, vaihe: null })).searchParams;
  assert.equal(ilman.get('without_term_id'), '1');
  assert.equal(ilman.get('term_id'), null);
});

test('vain CC-lisensoidut, näkyvät ja kiistattomat kuvat kelpaavat', () => {
  assert.ok(kuvaKelpaa(kuva(1)));
  assert.ok(kuvaKelpaa(kuva(1, { license_code: 'cc0' })));
  assert.ok(kuvaKelpaa(kuva(1, { license_code: 'CC-BY-ND' })));
  assert.ok(!kuvaKelpaa(kuva(1, { license_code: null })), 'kaikki oikeudet pidätetty');
  assert.ok(!kuvaKelpaa(kuva(1, { license_code: 'pd' })), 'ei CC-lisenssi');
  assert.ok(!kuvaKelpaa(kuva(1, { license_code: 'gfdl' })));
  assert.ok(!kuvaKelpaa(kuva(1, { hidden: true })));
  assert.ok(!kuvaKelpaa(kuva(1, { flags: [{ flag: 'copyright infringement', resolved: false }] })));
  assert.ok(kuvaKelpaa(kuva(1, { flags: [{ flag: 'copyright infringement', resolved: true }] })));
  assert.ok(!kuvaKelpaa(kuva(1, { url: 'https://www.inaturalist.org/assets/copyright-infringement-square.png' })));
  assert.equal(Object.keys(LISENSSIT).length, 7);
});

test('ehdokkaat vastauksesta: ensimmäinen kelpaava kuva, medium-koko, kuvaaja', () => {
  const json = {
    total_results: 3,
    results: [
      havainto(1, [kuva(11, { license_code: null }), kuva(12)]),
      havainto(2, [kuva(21, { license_code: 'cc0', attribution: 'no rights reserved' })], { user: { login: 'nimimerkki', name: 'Etu Suku' } }),
      havainto(3, [kuva(31, { license_code: null })]),
    ],
  };
  const e = ehdokkaatVastauksesta(json, { taso: 'suku', paikka: EUROOPPA, vaihe: 'toukka' });
  assert.equal(e.length, 2);
  assert.equal(e[0].id, 12);
  assert.equal(e[0].kuva, 'https://example.org/photos/12/medium.jpg');
  assert.equal(e[0].pieni, 'https://example.org/photos/12/small.jpg');
  assert.equal(e[0].tekija, 'Kuvaaja 12');
  assert.equal(e[0].havainto, 'https://www.inaturalist.org/observations/1');
  assert.equal(e[0].eurooppa, true);
  assert.equal(e[0].vaihe, 'toukka');
  assert.equal(e[1].tekija, 'Etu Suku');
  assert.equal(e[1].lisenssi, 'cc0');
  assert.equal(tekijaAttribuutiosta('(c) A. B. Cee, all rights reserved'), 'A. B. Cee');
  assert.equal(tekijaAttribuutiosta('no rights reserved'), null);
});

test('automaattinen valinta vaatii vähintään 3 merkittyä havaintoa tasolla', () => {
  const a = { id: 1 };
  const b = { id: 2 };
  assert.equal(autoValinta([{ total: 2, ehdokkaat: [a] }, { total: 5, ehdokkaat: [b] }]), b);
  assert.equal(autoValinta([{ total: 3, ehdokkaat: [a] }]), a);
  assert.equal(autoValinta([{ total: 2, ehdokkaat: [a] }]), null);
  assert.equal(autoValinta([]), null);
});

test('ruudukko: kuusi merkittyä ja kolme merkitsemätöntä kerrallaan, ei samaa havaintoa kahdesti', () => {
  const e = (n, alku, vaihe) => Array.from({ length: n }, (_, i) => ({ id: alku + i, havaintoId: alku + i, vaihe }));
  const haku = { tasot: [{ ehdokkaat: e(8, 1, 'toukka') }, { ehdokkaat: [{ id: 99, havaintoId: 1, vaihe: 'toukka' }, ...e(2, 50, 'toukka')] }], merkitsemattomat: { ehdokkaat: e(5, 100, null) } };
  const s1 = ruudukonKuvat(haku, 1);
  assert.equal(s1.kuvat.length, 9);
  assert.equal(s1.kuvat.filter((k) => k.vaihe).length, 6);
  assert.ok(s1.lisaa);
  const s2 = ruudukonKuvat(haku, 2);
  assert.equal(s2.kuvat.length, 15); // 10 merkittyä (havainto 1 vain kerran) + 5 merkitsemätöntä
  assert.equal(new Set(s2.kuvat.map((k) => k.havaintoId)).size, 15);
  assert.ok(!s2.lisaa);
  const vainMerkitsemattomia = ruudukonKuvat({ tasot: [], merkitsemattomat: { ehdokkaat: e(12, 1, null) } });
  assert.equal(vainMerkitsemattomia.kuvat.length, 9);
  assert.deepEqual(ruudukonKuvat(null), { kuvat: [], lisaa: false });
});

test('kuvateksti kertoo, onko kuva lajista, suvusta vai heimosta', () => {
  assert.equal(tarkkuusTeksti({ taso: 'laji', taksoni: 'Ephemera danica' }, T), 'Lajin kuva: Ephemera danica');
  assert.equal(tarkkuusTeksti({ taso: 'suku', eurooppa: true, taksoni: 'Ephemera vulgata' }, T), 'Suvun kuva: Ephemera (Eurooppa) – kuvassa Ephemera vulgata');
  assert.equal(tarkkuusTeksti({ taso: 'suku', eurooppa: false, taksoni: 'Ephemera' }, T), 'Suvun kuva: Ephemera');
  assert.equal(tarkkuusTeksti({ taso: 'heimo', eurooppa: true, taksoni: 'Hexagenia limbata' }, T), 'Heimon kuva: Ephemeridae (Eurooppa) – kuvassa Hexagenia limbata');
  assert.equal(vaiheNimi('toukka', 'Päivänkorennot'), 'Nymfi (toukka)');
  assert.equal(vaiheNimi('toukka', 'Vesiperhoset'), 'Toukka');
  assert.equal(vaiheNimi('aikuinen', 'Päivänkorennot'), 'Aikuinen (spinner)');
});

test('taksonit: laji, suku ja heimo esivanhemmista; puuttuva tunniste suvun nimellä', () => {
  const lajit2 = [
    { id: 'A', kuvat: { inaturalist: 10, edustaja: 'Ephemera danica' } },
    { id: 'B', kuvat: { inaturalist: null, edustaja: 'Ephemerella aurivillii' } },
    { id: 'C', kuvat: { inaturalist: 30, edustaja: 'Chironomidae (heimo)' } },
    { id: 'D', kuvat: { inaturalist: 999, edustaja: 'Puuttuva laji' } },
  ];
  const tiedot = new Map([
    [10, { id: 10, name: 'Ephemera danica', rank: 'species', ancestors: [{ id: 30, name: 'Ephemeridae', rank: 'family' }, { id: 20, name: 'Ephemera', rank: 'genus' }] }],
    [40, { id: 40, name: 'Ephemerella', rank: 'genus', ancestors: [{ id: 41, name: 'Ephemerellidae', rank: 'family' }] }],
    [30, { id: 30, name: 'Chironomidae', rank: 'family', ancestors: [] }],
  ]);
  const { taksonit, virheet } = taksonitLajeille(lajit2, tiedot, new Map([['Ephemerella', 40]]));
  assert.deepEqual(taksonit.A, { laji: { id: 10, nimi: 'Ephemera danica' }, suku: { id: 20, nimi: 'Ephemera' }, heimo: { id: 30, nimi: 'Ephemeridae' } });
  assert.deepEqual(taksonit.B, { laji: null, suku: { id: 40, nimi: 'Ephemerella' }, heimo: { id: 41, nimi: 'Ephemerellidae' } });
  assert.deepEqual(taksonit.C, { laji: null, suku: null, heimo: { id: 30, nimi: 'Chironomidae' } });
  assert.equal(taksonit.D, null);
  assert.equal(virheet.length, 1);
});

test('kuvadata: elinvaiheet, jäljiteltävä vaihe ensin ja saatavuus', () => {
  const sallitut = ['laji', 'suku', 'heimo', 'ei kuvaa', 'tarkistamatta'];
  let avoimet = 0;
  for (const l of lajit) {
    const kv = l.kuvat;
    assert.ok(kv.vaiheet.length >= 1, l.id);
    for (const v of kv.vaiheet) assert.ok(sallitut.includes(v.saatavuus), `${l.id} ${v.vaihe}`);
    if (kv.jaljiteltava) assert.equal(kv.vaiheet[0].vaihe, kv.jaljiteltava, l.id);
    else avoimet += 1;
    if (kv.inaturalist == null) assert.ok(!kv.vaiheet.some((v) => v.saatavuus === 'laji'), l.id);
    assert.ok(kv.jaljiteltavaPeruste, l.id);
  }
  assert.equal(avoimet, 0); // kahdeksan tulkinnanvaraista päätettiin 9.12.2026
  assert.equal(L('L21').kuvat.vaiheet[0].vaihe, 'aikuinen');
  assert.equal(L('L40').kuvat.vaiheet[0].vaihe, 'kotelo');
  assert.equal(L('L40').kuvat.vaiheet[0].saatavuus, 'ei kuvaa');
  assert.deepEqual(L('L4').kuvat.vaiheet.map((v) => v.vaihe), ['subimago', 'toukka', 'aikuinen']);
  assert.equal(L('L45').kuvat.jaljiteltava, 'kotelo');
});

test('subimagojen saatavuus (sarake 12c) vastaa iNaturalist-tarkistusta 9.12.2026', () => {
  const { tulokset } = JSON.parse(lue('tests/tulokset/kuvasaatavuus.json'));
  assert.equal(tulokset.length, 14);
  for (const t of tulokset) {
    const v = L(`L${t.lajilistanRivi}`).kuvat.vaiheet.find((x) => x.vaihe === 'subimago');
    assert.equal(v.saatavuus, t.tulos, t.laji);
  }
  assert.ok(!lajit.some((l) => l.kuvat.vaiheet.some((v) => v.saatavuus === 'tarkistamatta')));
});

test('läpikäynnin jono ohittaa lukitut ja ei kuvaa -vaiheet', () => {
  const valinnat = new Map([['L2:subimago', { lukittu: true }], ['L2:toukka', { lukittu: false }]]);
  const jono = lapikayntiJono([L('L2'), L('L40')], valinnat);
  assert.deepEqual(jono.map((x) => `${x.lajiId}:${x.vaihe}`), ['L2:toukka', 'L2:aikuinen', 'L40:toukka', 'L40:aikuinen']);
});

test('iNaturalist-kutsut jonossa vähintään sekunnin välein', async () => {
  const ajat = [];
  const f = async () => {
    ajat.push(Date.now());
    return { ok: true, status: 200, json: async () => ({}) };
  };
  await Promise.all([haeJson('a', { fetchFn: f }), haeJson('b', { fetchFn: f })]);
  assert.equal(ajat.length, 2);
  assert.ok(ajat[1] - ajat[0] >= KUTSUVALI_MS - 5, `${ajat[1] - ajat[0]} ms`);
  await assert.rejects(haeJson('c', { fetchFn: async () => ({ ok: false, status: 500 }) }), /HTTP 500/);
});

test('lajikortti: kuvat, kuvaaja, lisenssi ja linkki; puuttuva kuva näkyy', () => {
  const l = L('L2');
  const k = { id: 5, kuva: 'https://example.org/photos/5/medium.jpg', pieni: 'https://example.org/photos/5/small.jpg', lisenssi: 'cc-by-nc', tekija: 'Kuvaaja <5>', havainto: 'https://www.inaturalist.org/observations/5', havaintoId: 5, taksoni: 'Ephemera danica', taso: 'laji', vaihe: 'toukka' };
  const valinnat = new Map([['L2:toukka', { kuva: k, lukittu: true }], ['L2:subimago', { kuva: null, syy: 'alleKynnyksen' }]]);
  const h = lajikortti(l, null, { valinnat, taksonit: T, tila: { verkossa: true, laitteella: new Set() } });
  assert.ok(!/undefined|NaN/.test(h));
  assert.ok(h.includes('data-kuva="https://example.org/photos/5/medium.jpg"'));
  assert.ok(h.includes('Kuvaaja &lt;5&gt;'), 'kuvaajan nimi escapoitu');
  assert.ok(h.includes('href="https://creativecommons.org/licenses/by-nc/4.0/"'));
  assert.ok(h.includes('href="https://www.inaturalist.org/observations/5"'));
  assert.ok(h.includes('oma valinta'));
  assert.ok(h.includes('ei vielä laitteella'));
  const i = h.indexOf('Subimago (dun)');
  assert.ok(i > 0 && i < h.indexOf('Nymfi (toukka)'), 'jäljiteltävä vaihe ensin');
  assert.ok(h.includes('jäljiteltävä vaihe'));
  assert.ok(h.includes('Ei kuvaa'));
  // Jokainen laji piirtyy ilman valintoja, verkossa ja ilman verkkoa
  for (const x of lajit) {
    for (const verkossa of [true, false]) {
      const o = kuvaOsio(x, { tila: { verkossa } });
      assert.ok(!/undefined|NaN/.test(o), x.id);
      assert.equal((o.match(/<figure/g) ?? []).length, x.kuvat.vaiheet.length, x.id);
    }
  }
  assert.ok(kuvaOsio(L('L40'), {}).includes('nipun edustajasta Limnephilus rhombicus'));
  const avoin = { ...L('L4'), kuvat: { ...L('L4').kuvat, jaljiteltava: null } };
  assert.ok(kuvaOsio(avoin, {}).includes('Jäljiteltävää vaihetta ei ole vielä määritetty'));
  const r = ruudukkoNakyma(l, 'toukka', { haku: { tasot: [{ ehdokkaat: [k] }] }, valinta: { lukittu: true, kuva: k }, taksonit: T });
  assert.ok(r.includes('class="rk-kuva valittu"'));
  assert.ok(r.includes('Palauta automaattinen valinta'));
  assert.ok(!r.includes('medium.jpg'), 'ruudukossa pienet kuvat');
});

test('offline: service worker tallentaa kaikki sovelluksen tiedostot', () => {
  const sw = lue('sw.js');
  const lista = [...sw.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]);
  for (const t of lista.filter((x) => x !== './')) assert.ok(existsSync(new URL(`../${t}`, import.meta.url)), `${t} puuttuu`);
  for (const f of readdirSync(new URL('../src', import.meta.url))) assert.ok(lista.includes(`src/${f}`), `src/${f} ei ole service workerin listassa`);
  for (const f of readdirSync(new URL('../data', import.meta.url)).filter((x) => x.endsWith('.json'))) assert.ok(lista.includes(`data/${f}`), `data/${f}`);
  assert.ok(sw.includes(`const KUVAT = '${KUVA_VALIMUISTI}'`), 'kuvavälimuistin nimi sama kuin src/kuvat.js');
  const m = JSON.parse(lue('manifest.webmanifest'));
  for (const i of m.icons) assert.ok(lista.includes(i.src), i.src);
  assert.ok(lue('index.html').includes('rel="manifest"'));
});
