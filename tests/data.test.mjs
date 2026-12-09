import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSaanto, parseKalenteri } from '../scripts/parse.mjs';
import { dateOf } from '../src/dates.js';
import { kohteenParametrit, vuodenTila, keskimaarainenVuosi, lajinIkkunat, maanParametrit } from '../src/model.js';

const { lajit } = JSON.parse(readFileSync(new URL('../data/lajit.json', import.meta.url)));
const vm = JSON.parse(readFileSync(new URL('../data/vesimalli.json', import.meta.url)));

test('säännön jäsennys', () => {
  assert.deepEqual(parseSaanto('lämpösumma').kaikki.tyyppi, 'lamposumma');
  const k = parseSaanto('järvi: jäidenlähtö + 7 vrk, kesto 7 vrk | joki: vesi nousee 4 °C, kesto 14 vrk');
  assert.equal(k['järvi'].viive, 7);
  assert.equal(k.joki.kynnys, 4);
  assert.equal(k.joki.kesto, 14);
  assert.equal(parseSaanto('vesi laskee 7 °C → 3 °C').kaikki.loppuKynnys, 3);
  assert.equal(parseSaanto('vesi nousee 6,5 °C').kaikki.kynnys, 6.5);
  assert.equal(parseSaanto('terminen kevät + ? vrk').kaikki.viive, null);
  assert.throws(() => parseSaanto('lämpösumma ja kuu'));
  assert.throws(() => parseSaanto('järvi: lämpösumma'));
});

test('kalenterin jäsennys ja aluetarkistus', () => {
  const k = parseKalenteri({ 'E-Suomi': '1.6.–10.7.', Lappi: 'PUUTTUU', Finnmark: '–' }, ['E-Suomi', 'Lappi']);
  assert.deepEqual(k, { 'E-Suomi': { alku: '06-01', loppu: '07-10' }, Lappi: { puuttuu: true } });
  assert.throws(() => parseKalenteri({ 'E-Suomi': '–' }, ['E-Suomi']));
  assert.throws(() => parseKalenteri({ Lappi: '1.6.–1.7.' }, ['E-Suomi']));
  assert.throws(() => parseKalenteri({ 'E-Suomi': '31.6.–1.7.' }, ['E-Suomi']));
  assert.throws(() => parseKalenteri({ 'E-Suomi': '1.7.–1.6.' }, ['E-Suomi']));
});

test('generoitu lajidata: määrät ja rakenne', () => {
  assert.equal(lajit.length, 72);
  assert.equal(new Set(lajit.map((l) => l.id)).size, 72);
  assert.equal(lajit.filter((l) => l.ikkunat.length === 2).length, 4);
  assert.deepEqual(lajit.filter((l) => l.harkinta).map((l) => l.id), []); // Apatania mukaan 8.12.2026
  assert.ok(lajit.find((l) => l.id === 'L48'));
  // Muunnoksen tila: kaikki ratkaistu (8.12.2026)
  assert.deepEqual(lajit.filter((l) => !l.muunnos.tila.startsWith('selvä')).map((l) => l.id), []);
  for (const l of lajit) {
    assert.ok(l.alueet.length >= 1, l.id);
    assert.ok(['joki', 'järvi', 'molemmat'].includes(l.vesityyppi), l.id);
    for (const ik of l.ikkunat) {
      for (const a of Object.keys(ik.kalenteri)) assert.ok(l.alueet.includes(a), `${l.id} ${a}`);
      for (const a of l.alueet) assert.ok(ik.kalenteri[a], `${l.id}: alue ${a} puuttuu kalenterista`);
    }
  }
});

// Savutesti: jokainen laji jokaisella sopivalla kohteella laskee ilman poikkeuksia
test('kaikki lajit laskevat kaikilla kohdetyypeillä', () => {
  const ta = (day) => 3 - 14 * Math.cos((2 * Math.PI * (day - dateOf(2000, 1, 15))) / 365.25);
  const kohteet = [];
  for (const alue of ['E-Suomi', 'Lappi', 'Finnmark']) {
    kohteet.push({ alue, vesityyppi: 'pieni_jarvi' }, { alue, vesityyppi: 'iso_jarvi' }, { alue, vesityyppi: 'pieni_joki' },
      { alue, vesityyppi: 'koski', ylajarvi: 'iso_jarvi' });
  }
  let laskettu = 0;
  let puuttuu = 0;
  for (const kohde of kohteet) {
    const par = kohteenParametrit(kohde, vm);
    const ka = keskimaarainenVuosi(ta, par, { alku: 2001, loppu: 2003 });
    const nyt = vuodenTila(ta, 2023, par);
    const pm = maanParametrit(par);
    const maa = { nyt: vuodenTila(ta, 2023, pm), ka: keskimaarainenVuosi(ta, pm, { alku: 2001, loppu: 2003 }) };
    for (const l of lajit) {
      const ik = lajinIkkunat(l, kohde, nyt, ka, par, undefined, maa);
      if (!ik) continue;
      for (const i of ik) {
        if (i.puuttuu) puuttuu++;
        else {
          laskettu++;
          assert.ok(i.alku != null, `${l.id} ${kohde.alue} ${kohde.vesityyppi}`);
          if (i.loppu != null) assert.ok(i.loppu >= i.alku, `${l.id} loppu ennen alkua`);
        }
      }
    }
  }
  assert.ok(laskettu > 200, `laskettu ${laskettu}`);
  assert.ok(puuttuu > 0);
});
