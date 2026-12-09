// Havaintoloki (vaihe 4): merkinnät, mallin arvot, lajin tunnistus, luonnon merkit lokista, CSV, varmuuskopio ja näkymät.
// Selaimen tallennus ja kuvankäsittely testataan selaimessa (README: Havaintoloki).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayNum, iso } from '../src/dates.js';
import { laskeTilanne, merkitTeksti } from '../src/tilanne.js';
import {
  lueLuku, merkinnanLaji, lajiMerkintaan, kohdeMerkintaan, tilannekuva, tarkistaMerkinta, lajinHavainnot, samanaikaisetMerkit,
  etaisyysKm, lokiCsv, tarkistaVarmuuskopio, tuontiSuunnitelma, omaKuvaValinnaksi, suodataLoki, VARMUUSKOPIO, SAMANAIKAISET,
} from '../src/loki.js';
import { lokiNakyma, lomakeNakyma, lomakkeenTila, kuvaKatselu, varmuuskopioOsio, vaiheValinta } from '../src/lokinakymat.js';
import { lajikortti, kuvaKortti, ruudukkoNakyma, mallinArvot } from '../src/nakymat.js';
import { tarkkuusTeksti } from '../src/kuvat.js';
import { lataaAineisto } from '../scripts/aineisto.mjs';

const lue = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const vm = lue('data/vesimalli.json');
const { lajit, meta } = lue('data/lajit.json');
const viite = lue('data/viite.json');
const A = lataaAineisto();
const L = (id) => lajit.find((l) => l.id === id);

const SIURO = { id: 'k1', nimi: 'Siuronkoski', alue: 'E-Suomi', vesityyppi: 'koski', ylajarvi: 'iso_jarvi', lat: 61.51, lon: 23.62 };
const NOKIA = { id: 'k2', nimi: 'Nokianvirta', alue: 'E-Suomi', vesityyppi: 'koski', ylajarvi: 'iso_jarvi', lat: 61.47, lon: 23.5 };
const OULU = { id: 'k3', nimi: 'Oulujoki', alue: 'E-Suomi', vesityyppi: 'koski', ylajarvi: 'iso_jarvi', lat: 65.0, lon: 25.5 };

let n = 0;
const merkinta = (o = {}) => ({
  id: `h${++n}`, luotu: `2025-06-10T12:00:0${n % 10}Z`, muokattu: `2025-06-10T12:00:0${n % 10}Z`, paiva: '2025-06-10',
  kohde: kohdeMerkintaan(SIURO), teksti: '', laji: null, vaihe: null, vesiMitattu: null, kuvat: [], malli: null, ...o,
});

test('luku tekstistä: desimaalipilkku, tyhjä ja virheellinen', () => {
  assert.equal(lueLuku('12,5'), 12.5);
  assert.equal(lueLuku(' 8.25 '), 8.25);
  assert.equal(lueLuku('-0,5'), -0.5);
  assert.equal(lueLuku(''), null);
  assert.equal(lueLuku(null), null);
  assert.ok(Number.isNaN(lueLuku('12 astetta')));
});

test('merkinnän laji löytyy, vaikka lajilistan rivejä siirrettäisiin', () => {
  const danica = L('L2');
  const m = merkinta({ laji: lajiMerkintaan(danica) });
  assert.equal(merkinnanLaji(m, lajit), danica);
  // Rivit siirtyvät: sama tunniste on nyt eri lajilla, ja E. danica on rivillä 99
  const siirretyt = lajit.map((l) => (l.id === 'L2' ? { ...l, id: 'L99' } : l.id === 'L3' ? { ...l, id: 'L2' } : l));
  assert.equal(merkinnanLaji(m, siirretyt).id, 'L99');
  // Saman tieteellisen nimen rivit (surviaiset) erotetaan nimellä
  const surviaiset = lajit.filter((l) => l.tieteellinen === 'Chironomidae');
  assert.ok(surviaiset.length > 1);
  for (const s of surviaiset) assert.equal(merkinnanLaji(merkinta({ laji: lajiMerkintaan(s) }), lajit), s);
  // Poistettu laji
  assert.equal(merkinnanLaji(merkinta({ laji: { id: 'L999', nimi: 'Poistettu', tieteellinen: 'Ei olemassa' } }), lajit), null);
  assert.equal(merkinnanLaji(merkinta(), lajit), null);
});

test('mallin arvot merkintään: lämpösumma, vesi ja tapahtumat merkinnän päivälle', () => {
  const k = A.kohteet.find((x) => x.id === 'nasijarvi_kyronlahti');
  const saa = { havaittuAsti: dayNum('2024-12-31'), ennusteAsti: null };
  const laske = (p) => laskeTilanne({ kohde: k, ilma: A.ilma.get(k.id), vm, lajit, viite, paiva: dayNum(p), saa });
  const t = laske('2024-06-15');
  const a = tilannekuva(t, { taulukko: meta.revisio });
  assert.equal(a.lamposumma, Math.round(t.lamposumma.arvo * 10) / 10);
  assert.equal(a.lamposummaAlku, iso(t.nyt.jaidenlahto), 'järvellä lämpösumma jäidenlähdöstä');
  assert.equal(a.jaidenlahto, iso(t.nyt.jaidenlahto));
  assert.equal(a.vesi, Math.round(t.vesi.arvo * 10) / 10);
  assert.ok(a.lamposummaMaa > a.lamposumma, 'maahyönteisten summa 1.3. alkaen on suurempi');
  assert.equal(a.saa, 'arkisto');
  assert.equal(a.taulukko, meta.revisio);
  // Ennen jäidenlähtöä: ei vettä, ei lämpösummaa, jäidenlähtöä ei tallenneta ennusteena
  const b = tilannekuva(laske('2024-04-02'));
  assert.equal(b.vesi, null);
  assert.equal(b.lamposumma, null);
  assert.equal(b.jaidenlahto, null);
  assert.ok(b.lamposummaMaa >= 0);
  // Joki: lämpösumma 1.3. alkaen, ei erillistä maan summaa
  const j = A.kohteet.find((x) => x.id === 'oulankajoki');
  const tj = laskeTilanne({ kohde: j, ilma: A.ilma.get(j.id), vm, lajit, viite, paiva: dayNum('2024-06-15'), saa });
  const c = tilannekuva(tj);
  assert.equal(c.lamposummaAlku, '2024-03-01');
  assert.equal(c.lamposummaMaa, null);
  assert.equal(c.jaidenlahto, null);
  // Sään lähde
  assert.equal(tilannekuva({ ...t, saa: { havaittuAsti: dayNum('2024-06-10'), ennusteAsti: dayNum('2024-06-25') } }).saa, 'ennuste');
  assert.equal(tilannekuva({ ...t, saa: { havaittuAsti: dayNum('2024-06-10'), ennusteAsti: null } }).saa, 'keskimääräinen');
});

test('merkinnän tarkistus', () => {
  const tanaan = dayNum('2025-06-20');
  const ok = (m) => tarkistaMerkinta(m, { tanaan, kohteet: [SIURO], lajit });
  assert.deepEqual(ok(merkinta({ teksti: 'rentukka kukkii' })), []);
  assert.deepEqual(ok(merkinta({ laji: lajiMerkintaan(L('L2')), vaihe: 'subimago', vesiMitattu: 14.5 })), []);
  assert.deepEqual(ok(merkinta({ kuvat: ['kuva1'] })), []);
  assert.match(ok(merkinta()).join(), /Kirjoita havainto/);
  assert.match(ok(merkinta({ teksti: 'x', paiva: '2025-06-21' })).join(), /tulevaisuudessa/);
  assert.match(ok(merkinta({ teksti: 'x', paiva: '1990-06-21' })).join(), /1991/);
  assert.match(ok(merkinta({ teksti: 'x', paiva: '2025-02-30' })).join(), /virheellinen/);
  assert.match(ok(merkinta({ teksti: 'x', vesiMitattu: NaN })).join(), /ei ole luku/);
  assert.match(ok(merkinta({ teksti: 'x', vesiMitattu: 40 })).join(), /-1…35/);
  assert.match(ok(merkinta({ teksti: 'x', vaihe: 'subimago' })).join(), /tarvitsee lajin/);
  assert.match(ok(merkinta({ laji: lajiMerkintaan(L('L2')), vaihe: 'kotelo' })).join(), /elinvaihetta/);
  assert.match(ok(merkinta({ teksti: 'x', kohde: kohdeMerkintaan(NOKIA) })).join(), /Kohdetta ei ole/);
});

test('lajin omat havainnot ja samaan aikaan kirjatut luonnon merkit', () => {
  const danica = L('L2');
  const h1 = merkinta({ paiva: '2025-06-10', laji: lajiMerkintaan(danica), teksti: 'hätsi' });
  const h2 = merkinta({ paiva: '2024-06-14', laji: lajiMerkintaan(danica), kohde: kohdeMerkintaan(NOKIA) });
  const muu = merkinta({ paiva: '2025-06-10', laji: lajiMerkintaan(L('L21')) });
  const lahella = merkinta({ paiva: '2025-06-05', teksti: 'rentukka kukkii', kohde: kohdeMerkintaan(NOKIA) });
  const myohaan = merkinta({ paiva: '2025-06-18', teksti: 'tuomi kukkii' });
  const kaukana = merkinta({ paiva: '2025-06-10', teksti: 'pihlaja kukkii', kohde: kohdeMerkintaan(OULU) });
  const tyhja = merkinta({ paiva: '2025-06-10', teksti: '  ', kuvat: ['k'] });
  const vuotta = merkinta({ paiva: '2024-06-20', teksti: 'koivu lehdessä' });
  const loki = [h1, h2, muu, lahella, myohaan, kaukana, tyhja, vuotta];
  assert.deepEqual(lajinHavainnot(loki, danica, lajit).map((m) => m.id), [h1.id, h2.id]);
  assert.ok(etaisyysKm(SIURO, NOKIA) < SAMANAIKAISET.km);
  assert.ok(etaisyysKm(SIURO, OULU) > 300);
  assert.deepEqual(samanaikaisetMerkit(loki, danica, lajit).map((m) => m.id), [lahella.id, vuotta.id]);
  assert.deepEqual(samanaikaisetMerkit(loki, L('L3'), lajit), []);
  assert.deepEqual(suodataLoki(loki, 'k2').map((m) => m.id), [lahella.id, h2.id]);
});

test('CSV: puolipiste, desimaalipilkku, lainausmerkit ja päivän mukainen järjestys', () => {
  const a = merkinta({ paiva: '2025-06-10', teksti: 'hätsi; "runsas"\nilta', laji: lajiMerkintaan(L('L2')), vaihe: 'subimago', vesiMitattu: 13.8, malli: { lamposumma: 410.4, lamposummaAlku: '2025-05-02', lamposummaMaa: 530.1, vesi: 14.2, jaidenlahto: '2025-05-02', terminenKevat: '2025-04-01', saa: 'arkisto', taulukko: 109 }, kuvat: ['x', 'y'] });
  const b = merkinta({ paiva: '2025-05-01', teksti: 'rentukka kukkii' });
  const csv = lokiCsv([a, b], lajit);
  assert.ok(csv.startsWith('﻿Päivä;Kohde;'));
  const rivit = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(rivit.length, 3, 'otsikko ja kaksi merkintää (rivinvaihto lainausmerkeissä)');
  assert.ok(rivit[1].startsWith('2025-05-01;Siuronkoski;E-Suomi;Järvien välinen koski tai laskujoki;61,51;23,62;'));
  assert.ok(rivit[2].includes(';Vaaleasuursurviainen;Ephemera danica;Subimago (dun);"hätsi; ""runsas""\nilta";13,8;14,2;410,4;2025-05-02;530,1;2025-05-02;2025-04-01;arkisto;2;109;'));
  const sarakkeita = rivit[0].split(';').length;
  assert.equal(rivit[1].split(';').length, sarakkeita);
});

test('varmuuskopion tarkistus', () => {
  const hyva = { ...VARMUUSKOPIO, luotu: '2025-06-20T10:00:00Z', loki: [merkinta({ teksti: 'x' })], kohteet: [SIURO], kuvat: [{ id: 'kuva1', data: 'data:image/jpeg;base64,/9j/4AAQ' }], kuvavalinnat: [] };
  assert.deepEqual(tarkistaVarmuuskopio(hyva).virheet, []);
  assert.equal(tarkistaVarmuuskopio(hyva).kopio.loki.length, 1);
  assert.deepEqual(tarkistaVarmuuskopio({ ...VARMUUSKOPIO }).kopio.loki, [], 'puuttuvat listat täydennetään');
  assert.match(tarkistaVarmuuskopio({ foo: 1 }).virheet[0], /ei ole Hätsisovelluksen/);
  assert.match(tarkistaVarmuuskopio(null).virheet[0], /ei ole Hätsisovelluksen/);
  assert.match(tarkistaVarmuuskopio({ ...hyva, versio: 99 }).virheet[0], /uudemmalla/);
  assert.match(tarkistaVarmuuskopio({ ...hyva, loki: [{ id: 'x' }] }).virheet[0], /Merkintä 1/);
  assert.match(tarkistaVarmuuskopio({ ...hyva, kuvat: [{ id: 'k', data: 'http://x' }] }).virheet[0], /Kuva 1/);
  assert.match(tarkistaVarmuuskopio({ ...hyva, kohteet: [{ id: 'k', nimi: 'x', lat: 1, lon: 2, vesityyppi: 'meri' }] }).virheet[0], /Kohde 1/);
  assert.equal(tarkistaVarmuuskopio({ ...hyva, loki: 'x' }).kopio, null);
  const monta = tarkistaVarmuuskopio({ ...hyva, loki: Array.from({ length: 8 }, () => ({})) }).virheet;
  assert.equal(monta.length, 6);
  assert.match(monta[5], /3 muuta/);
});

test('tuonti yhdistää: uusi lisätään, uudempi voittaa, mitään ei poisteta', () => {
  const vanha = merkinta({ id: 'a', muokattu: '2025-06-01T00:00:00Z', teksti: 'vanha', kuvat: ['ka'] });
  const sama = merkinta({ id: 'b', muokattu: '2025-06-05T00:00:00Z', teksti: 'laitteella uudempi' });
  const laite = {
    loki: [vanha, sama],
    kohteet: [SIURO],
    kuvaIdt: new Set(['ka']),
    valinnat: new Map([['L2:subimago', { id: 'L2:subimago', lukittu: true, aika: '2025-06-01T00:00:00Z', kuva: { id: 1 } }]]),
  };
  const kopio = {
    loki: [
      { ...vanha, muokattu: '2025-06-03T00:00:00Z', teksti: 'päivitetty', kuvat: ['ka', 'kb'] },
      { ...sama, muokattu: '2025-06-02T00:00:00Z', teksti: 'varmuuskopiossa vanhempi', kuvat: ['kc'] },
      merkinta({ id: 'c', teksti: 'uusi', kuvat: ['kd'] }),
    ],
    kohteet: [SIURO, NOKIA],
    kuvat: ['ka', 'kb', 'kc', 'kd'].map((id) => ({ id, data: 'data:image/jpeg;base64,AA' })),
    kuvavalinnat: [
      { id: 'L2:subimago', lukittu: true, aika: '2025-06-10T00:00:00Z', kuva: { id: 2 } },
      { id: 'L2:toukka', lukittu: false, aika: '2025-06-10T00:00:00Z', kuva: { id: 3 } },
      { id: 'L3:aikuinen', lukittu: true, aika: '2025-06-10T00:00:00Z', kuva: { oma: true, omaId: 'puuttuu' } },
      { id: 'L4:aikuinen', lukittu: true, aika: '2025-06-10T00:00:00Z', kuva: { oma: true, omaId: 'kd' } },
    ],
  };
  const s = tuontiSuunnitelma(laite, kopio);
  assert.deepEqual(s.lokiUudet.map((m) => m.id), ['c']);
  assert.deepEqual(s.lokiPaivittyvat.map((m) => m.teksti), ['päivitetty']);
  assert.equal(s.lokiEnnallaan, 1);
  assert.deepEqual(s.kohteet.map((k) => k.id), ['k2']);
  assert.deepEqual(s.kuvat.map((k) => k.id), ['kb', 'kd'], 'vain tuotavien merkintöjen puuttuvat kuvat');
  assert.deepEqual(s.valinnat.map((v) => v.id), ['L2:subimago', 'L4:aikuinen']);
  // Laitteen valinta uudempi → ei korvata
  laite.valinnat.set('L2:subimago', { id: 'L2:subimago', lukittu: true, aika: '2025-07-01T00:00:00Z' });
  assert.deepEqual(tuontiSuunnitelma(laite, kopio).valinnat.map((v) => v.id), ['L4:aikuinen']);
  // Sama varmuuskopio toiseen kertaan: kaikki on jo laitteella
  const laite2 = { loki: [...kopio.loki], kohteet: kopio.kohteet, kuvaIdt: new Set(kopio.kuvat.map((k) => k.id)), valinnat: new Map(kopio.kuvavalinnat.map((v) => [v.id, v])) };
  const t = tuontiSuunnitelma(laite2, kopio);
  assert.equal(t.lokiUudet.length + t.lokiPaivittyvat.length + t.kohteet.length + t.kuvat.length + t.valinnat.length, 0);
});

test('oma kuva lajikortin kuvana', () => {
  const m = merkinta({ id: 'h-oma', laji: lajiMerkintaan(L('L2')), vaihe: 'subimago', kuvat: ['kuva1'] });
  const kuva = omaKuvaValinnaksi(m, 'kuva1', 'subimago');
  assert.equal(kuva.kuva, 'oma:kuva1');
  assert.equal(kuva.pieni, 'oma:kuva1:pieni');
  assert.equal(tarkkuusTeksti(kuva, null), 'Oma kuva');
  const v = { id: 'L2:subimago', kuva, lukittu: true };
  const h = kuvaKortti(L('L2'), { vaihe: 'subimago' }, { valinta: v, tila: { laitteella: new Set(), verkossa: false } });
  assert.ok(h.includes('data-kuva="oma:kuva1"'));
  assert.ok(h.includes('Kuvattu 10.6.2025 · Siuronkoski'));
  assert.ok(h.includes('data-loki="h-oma"'));
  assert.ok(!h.includes('ei vielä laitteella'));
  assert.ok(!h.includes('iNaturalistissa'));
  assert.ok(!/undefined|NaN/.test(h));
  const r = ruudukkoNakyma(L('L2'), 'subimago', { haku: null, valinta: v, omat: [{ kuva, vaihe: 'subimago' }] });
  assert.ok(r.includes('Omat kuvat'));
  assert.ok(r.includes('data-oma-valitse="0"'));
  assert.ok(r.includes('class="rk-kuva valittu"'));
  assert.ok(!/undefined|NaN/.test(r));
});

test('lajikortti: omat havainnot ja luonnon merkit lokista', () => {
  const danica = L('L2');
  const omat = Array.from({ length: 5 }, (_, i) => merkinta({ paiva: `2025-06-1${i}`, laji: lajiMerkintaan(danica), vaihe: 'subimago', teksti: `hätsi ${i}`, vesiMitattu: 13.5, malli: { lamposumma: 400 + i, vesi: 14.25 } }));
  const merkki = merkinta({ paiva: '2025-06-12', teksti: 'rentukka <kukkii>' });
  const h = lajikortti(danica, null, {}, { havainnot: omat, merkit: [merkki], rajat: SAMANAIKAISET, kirjaa: true });
  assert.ok(h.includes('Omat havainnot'));
  assert.ok(h.includes('Kaikki 5 havaintoa'));
  assert.ok(h.includes('lämpösumma 400\u00a0°Cvrk · vesi arvio 14,3\u00a0°C · mitattu 13,5\u00a0°C'));
  assert.ok(h.includes('data-toiminto="kirjaa-laji"'));
  assert.ok(h.includes('Omasta lokista'));
  assert.ok(h.includes('rentukka &lt;kukkii&gt;'));
  assert.ok(!/undefined|NaN/.test(h));
  const ilmanMerkkeja = lajit.find((l) => !merkitTeksti(l));
  const tyhja = lajikortti(ilmanMerkkeja, null, {}, { havainnot: [], merkit: [], rajat: SAMANAIKAISET, kirjaa: false });
  assert.ok(tyhja.includes('Ei omia havaintoja'));
  assert.ok(!tyhja.includes('kirjaa-laji'), 'testitilassa ei kirjausnappia');
  assert.ok(tyhja.includes('Kirjaa lajin havainto ja samaan aikaan'));
  // Maahyönteiset: lämpösumma 1.3. alkaen, jos tallennettu
  const maa = lajit.find((l) => l.ryhma === 'Maahyönteiset');
  assert.match(mallinArvot(merkinta({ malli: { lamposumma: 300, lamposummaMaa: 450.4, vesi: 12 } }), maa), /lämpösumma 450\u00a0°Cvrk \(1\.3\. alkaen\)/);
  assert.match(mallinArvot(merkinta({ malli: { lamposumma: null, vesi: null, jaidenlahto: null } })), /jäässä/);
  assert.equal(mallinArvot(merkinta({ vesiMitattu: 4 })), 'mallin arvot puuttuvat · mitattu 4,0\u00a0°C');
});

test('lokin näkymät piirtyvät', () => {
  const loki = [
    merkinta({ paiva: '2025-06-10', teksti: '<b>hätsi</b>', laji: lajiMerkintaan(L('L2')), vaihe: 'subimago', kuvat: ['kuva1'], malli: { lamposumma: 410, vesi: 14 } }),
    merkinta({ paiva: '2024-05-01', teksti: 'rentukka kukkii', kohde: kohdeMerkintaan(NOKIA) }),
    merkinta({ paiva: '2024-05-02', laji: { id: 'L999', nimi: 'Poistettu laji', tieteellinen: 'X' } }),
  ];
  const h = lokiNakyma({ loki, lajit, kohde: SIURO, suodatin: 'kaikki', varmuus: '<section id="varmuuskopio"></section>' });
  assert.ok(h.indexOf('2025') < h.indexOf('2024'), 'uusin vuosi ensin');
  assert.ok(h.includes('&lt;b&gt;hätsi&lt;/b&gt;'));
  assert.ok(h.includes('data-oma-kuva="kuva1"'));
  assert.ok(h.includes('data-kuva="oma:kuva1:pieni"'));
  assert.ok(h.includes('Poistettu laji (ei enää lajilistassa)'));
  assert.ok(h.includes('data-laji="L2"'));
  assert.ok(h.includes('id="varmuuskopio"'));
  assert.ok(!/undefined|NaN/.test(h));
  assert.ok(lokiNakyma({ loki, lajit, kohde: SIURO, suodatin: 'k1' }).includes('Siuronkoski'));
  assert.ok(!lokiNakyma({ loki, lajit, kohde: SIURO, suodatin: 'k1' }).includes('rentukka'));
  assert.ok(lokiNakyma({ loki: [], lajit, kohde: SIURO }).includes('Ei vielä havaintoja'));

  const lomake = {
    id: null, alkuperainen: null, luonnos: { paiva: '2025-06-10', kohdeId: 'k1', teksti: 'a"b', lajiId: 'L2', vaihe: 'subimago', vesiTeksti: '12,5' },
    kuvat: [{ id: 'uusi1' }, { id: 'vanha1' }], uudet: new Map([['uusi1', { osoite: 'blob:x' }]]), malli: { lamposumma: 410, lamposummaAlku: '2025-05-02', lamposummaMaa: 520, vesi: 14.2, jaidenlahto: '2025-05-02', terminenKevat: null, saa: 'ennuste' },
    laskee: false, tilaVirhe: '', virhe: '', kasittelee: 1,
  };
  const f = lomakeNakyma({ lomake, kohteet: [SIURO, NOKIA], lajit, nyt: [L('L2')], tanaan: dayNum('2025-06-20') });
  assert.ok(f.includes('value="a&quot;b"') || f.includes('a&quot;b</textarea>'));
  assert.ok(f.includes('max="2025-06-20"'));
  assert.ok(f.includes('src="blob:x"'), 'uuden kuvan esikatselu');
  assert.ok(f.includes('data-kuva="oma:vanha1:pieni"'));
  assert.ok(f.includes('Käsitellään 1 kuva'));
  assert.ok(f.includes('Käynnissä tai alkamassa kohteella'));
  assert.ok(f.includes('<option value="subimago" selected>'));
  assert.ok(f.includes('jäidenlähdöstä 2.5.2025'));
  assert.ok(!f.includes('Poista</button>'), 'uudella merkinnällä ei poistoa');
  assert.ok(!/undefined|NaN/.test(f));
  // Muokkaus: poistettu kohde ja laji pysyvät valittavina
  const alkup = merkinta({ id: 'h-x', kohde: { ...kohdeMerkintaan(OULU), id: 'poistettu' }, laji: { id: 'L999', nimi: 'Vanha laji', tieteellinen: 'X' } });
  const g = lomakeNakyma({ lomake: { ...lomake, id: 'h-x', alkuperainen: alkup, luonnos: { ...lomake.luonnos, kohdeId: 'poistettu', lajiId: '' }, uudet: new Map(), kuvat: [] }, kohteet: [SIURO], lajit, tanaan: dayNum('2025-06-20') });
  assert.ok(g.includes('Oulujoki (poistettu kohde)'));
  assert.ok(g.includes('Vanha laji (ei enää lajilistassa)'));
  assert.ok(g.includes('data-toiminto="poista-havainto"'));
  assert.ok(!/undefined|NaN/.test(g));

  assert.match(lomakkeenTila({ laskee: true }), /Lasketaan/);
  assert.match(lomakkeenTila({ virhe: 'kohteen säätietoja ei ole' }), /tallentuu ilman niitä/);
  assert.match(lomakkeenTila({ malli: { lamposumma: null, vesi: null, jaidenlahto: null }, kohde: SIURO }), /jäässä/);
  assert.match(lomakkeenTila({ malli: { lamposumma: 120, lamposummaAlku: '2025-03-01', vesi: 6, saa: 'arkisto' }, kohde: { ...SIURO, vesityyppi: 'pieni_joki' } }), /1\.3\. alkaen/);
  assert.equal(vaiheValinta(null, ''), '');

  const kv = kuvaKatselu({ kuvaId: 'kuva1', merkinta: loki[0], laji: L('L2'), valinnat: new Map([['L2:subimago', { kuva: { omaId: 'kuva1' } }]]) });
  assert.ok(kv.includes('data-aseta-vaihe="subimago" aria-pressed="true"'));
  assert.ok(kv.includes('data-aseta-vaihe="toukka" aria-pressed="false"'));
  assert.ok(!/undefined|NaN/.test(kv));
  assert.ok(kuvaKatselu({ kuvaId: 'k', merkinta: loki[1], laji: null, valinnat: new Map() }).includes('Valitse merkinnälle laji'));
});

test('varmuuskopio-osio', () => {
  const s = { lokiUudet: [1, 2], lokiPaivittyvat: [3], lokiEnnallaan: 4, kohteet: [], kuvat: [1], valinnat: [] };
  const h = varmuuskopioOsio({ maara: 7, kuvia: 3, tavua: 1.5e6, viime: { aika: '2025-06-01T10:00:00Z' }, muuttuneet: 2, pysyva: true, jaa: true, tuonti: { luotu: '2025-06-01T10:00:00Z', s } });
  assert.ok(h.includes('7 merkintää ja 3 omaa kuvaa (1,5\u00a0Mt)'));
  assert.ok(h.includes('2 merkintää lisätty tai muutettu'));
  assert.ok(h.includes('2 uutta, 1 päivittyy, 4 jo laitteella'));
  assert.ok(h.includes('data-toiminto="vahvista-tuonti"'));
  assert.ok(h.includes('data-toiminto="jaa-varmuuskopio"'));
  assert.ok(!/undefined|NaN/.test(h));
  const tyhja = varmuuskopioOsio({ maara: 0, kuvia: 0, tavua: 0, viime: null, muuttuneet: 0, tuonti: { s: { lokiUudet: [], lokiPaivittyvat: [], lokiEnnallaan: 2, kohteet: [], kuvat: [], valinnat: [] } } });
  assert.ok(tyhja.includes('Kaikki on jo laitteella'));
  assert.ok(tyhja.includes('data-toiminto="vie-csv" disabled'));
  assert.ok(!tyhja.includes('jaa-varmuuskopio'));
  assert.ok(varmuuskopioOsio({ maara: 3, kuvia: 0, tavua: 0, viime: null }).includes('Varmuuskopiota ei ole vielä viety'));
});
