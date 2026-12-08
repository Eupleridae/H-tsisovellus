import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateOf, dayNum, doy, iso } from '../src/dates.js';
import {
  jaidenlahto, terminenKevat, lamposumma, vedenLampotila, nouseeYli, laskeeAlle, keskiarvo3,
  kohteenParametrit, vuodenTila, keskimaarainenVuosi, siirraLamposummalla, lajinIkkunat, pvTavallinen,
  ilmastonormaali, sarja, taydennetty, viitepaikka,
} from '../src/model.js';
import { readFileSync } from 'node:fs';

const vm = JSON.parse(readFileSync(new URL('../data/vesimalli.json', import.meta.url)));

// Synteettinen ilmasto: sinikäyrä, kylmin 15.1., keskiarvo m, amplitudi A
const sini = (m, A, siirto = 0) => (day) => m - A * Math.cos((2 * Math.PI * (doy(day) - 15)) / 365) + siirto;

test('päivämäärät', () => {
  assert.equal(iso(dayNum('2024-02-29')), '2024-02-29');
  assert.equal(doy(dateOf(2024, 12, 31)), 366);
  assert.equal(pvTavallinen(dateOf(2024, 3, 1)), 60);
  assert.equal(pvTavallinen(dateOf(2023, 3, 1)), 60);
  assert.equal(pvTavallinen(dateOf(2024, 2, 29)), 59);
});

test('jäidenlähtö: PDD ≥ c·√FDD + d', () => {
  // 1.10.–28.2. −10 °C (151 vrk, FDD 1510), 1.3. alkaen +5 °C
  const ta = (day) => (day < dateOf(2023, 3, 1) ? -10 : 5);
  const raja = 1.25 * Math.sqrt(1510) + 70; // 118,6 → 24 päivää
  assert.ok(raja > 115 && raja < 120);
  assert.equal(iso(jaidenlahto(ta, 2023, { c: 1.25, d: 70 })), '2023-03-24');
  // Jää ei lähde, jos kevät ei lämpene
  assert.equal(jaidenlahto(() => -1, 2023, { c: 1.25, d: 70 }), null);
});

test('terminen kevät: summan minimin jälkeinen päivä', () => {
  const ta = (day) => {
    if (day < dateOf(2022, 12, 1)) return 5;
    if (day < dateOf(2023, 4, 10)) return -5;
    return 3;
  };
  assert.equal(iso(terminenKevat(ta, 2023)), '2023-04-10');
  // Ei termistä talvea → null
  assert.equal(terminenKevat(() => 2, 2023), null);
});

test('lämpösumma: plusasteet alkupäivästä', () => {
  const H = lamposumma(() => 10, 2023, dateOf(2023, 3, 1));
  assert.equal(H[doy(dateOf(2023, 2, 28))], 0);
  assert.equal(H[doy(dateOf(2023, 3, 10))], 100);
  const H2 = lamposumma((d) => (d % 2 ? -4 : 4), 2023, dateOf(2023, 1, 1));
  assert.ok(Math.abs(H2[365] - 4 * 182.5) <= 4);
  assert.equal(lamposumma(() => 1, 2023, null), null);
});

test('veden lämpötila: eksponentiaalinen lähestyminen ja Tw ≥ 0', () => {
  const p = { a: 1, b: 1, k: 0.2, s: 0, Tw0: 4 };
  const alku = dateOf(2023, 5, 1);
  const tw = vedenLampotila(() => 15, 2023, p, alku);
  const i = doy(alku);
  assert.equal(tw[i - 1], null);
  assert.equal(tw[i], 4);
  assert.ok(Math.abs(tw[i + 1] - (16 + (4 - 16) * Math.exp(-0.2))) < 1e-12);
  assert.ok(Math.abs(tw[i + 100] - 16) < 1e-6);
  const kylma = vedenLampotila(() => -20, 2023, p, alku);
  assert.ok(kylma.filter((v) => v != null).every((v) => v >= 0));
  // Kausitermi: kesäpäivänseisauksena Te = a + b·Ta + s
  const ps = { a: 0, b: 0, k: 50, s: 3, Tw0: 0 };
  const tws = vedenLampotila(() => 0, 2023, ps, dateOf(2023, 1, 1));
  assert.ok(Math.abs(tws[172] - 3) < 1e-9);
});

test('kynnyspäivät 3 vrk keskiarvolla', () => {
  const arr = [null, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1];
  assert.deepEqual(keskiarvo3([null, 1, 2, 3]), [null, 1.5, 2, 2.5]);
  assert.equal(nouseeYli(arr, 4), 4);
  assert.equal(laskeeAlle(arr, 4), 10);
  assert.equal(nouseeYli(arr, 10), null);
});

test('kohteen parametrit vesityypeittäin ja alueittain', () => {
  for (const alue of ['E-Suomi', 'Lappi', 'Finnmark']) {
    for (const vesityyppi of ['pieni_jarvi', 'iso_jarvi', 'pieni_joki']) {
      const p = kohteenParametrit({ alue, vesityyppi }, vm);
      assert.ok(Number.isFinite(p.vesi.a) && Number.isFinite(p.vesi.k), `${alue} ${vesityyppi}`);
    }
    for (const ylajarvi of ['pieni_jarvi', 'iso_jarvi']) {
      const p = kohteenParametrit({ alue, vesityyppi: 'koski', ylajarvi }, vm);
      assert.equal(p.laji, 'joki');
      assert.ok(p.jaa && p.lamposummaJaidenlahdosta);
    }
  }
  const pohj = kohteenParametrit({ alue: 'Lappi', vesityyppi: 'iso_jarvi' }, vm);
  assert.equal(pohj.vesi.a, 2.348);
  assert.equal(pohj.jaa.d, 185);
  const pieniPohj = kohteenParametrit({ alue: 'Finnmark', vesityyppi: 'pieni_jarvi' }, vm);
  assert.equal(pieniPohj.jaa.c, 1.25); // pienten järvien jäämalli kaikille alueille
  const puro = kohteenParametrit({ alue: 'E-Suomi', vesityyppi: 'pieni_joki' }, vm);
  assert.equal(puro.jaa, null);
  assert.equal(puro.lamposummaJaidenlahdosta, false);
  assert.throws(() => kohteenParametrit({ alue: 'E-Suomi', vesityyppi: 'koski' }, vm));
});

test('lämpösummasiirto: keskimääräinen vuosi kuvautuu itseensä, lämmin vuosi aikaistaa', () => {
  const ta = sini(4, 14);
  const par = kohteenParametrit({ alue: 'E-Suomi', vesityyppi: 'pieni_joki' }, vm);
  const ka = keskimaarainenVuosi(ta, par, { alku: 2001, loppu: 2005 });
  const nyt = vuodenTila(ta, 2023, par);
  const p = dateOf(2023, 6, 15);
  assert.ok(Math.abs(siirraLamposummalla(p, nyt, ka) - p) <= 1);
  const lammin = vuodenTila(sini(4, 14, 2), 2023, par);
  const s = siirraLamposummalla(p, lammin, ka) - p;
  assert.ok(s < -5 && s > -30, `siirto ${s}`);
  const kylma = vuodenTila(sini(4, 14, -2), 2023, par);
  assert.ok(siirraLamposummalla(p, kylma, ka) - p > 5);
});

test('järvellä lämpösumma ja vesi alkavat jäidenlähdöstä', () => {
  const ta = sini(4, 14);
  const par = kohteenParametrit({ alue: 'E-Suomi', vesityyppi: 'pieni_jarvi' }, vm);
  const t = vuodenTila(ta, 2023, par);
  assert.ok(t.jaidenlahto > dateOf(2023, 3, 15) && t.jaidenlahto < dateOf(2023, 6, 1), iso(t.jaidenlahto));
  assert.equal(t.lamposummaAlku, t.jaidenlahto);
  assert.equal(t.vesi[doy(t.jaidenlahto) - 1], null);
  assert.equal(t.vesi[doy(t.jaidenlahto)], par.vesi.Tw0);
  const huippu = Math.max(...t.vesi.filter((v) => v != null));
  assert.ok(huippu > 15 && huippu < 25, `huippu ${huippu}`);
});

const laji = (saanto, kal = { 'E-Suomi': { alku: '06-01', loppu: '06-30' } }, extra = {}) => ({
  id: 'T', alueet: ['E-Suomi'], vesityyppi: 'molemmat',
  ikkunat: [{ n: 1, saanto: saanto.kaikki || saanto['järvi'] ? saanto : { kaikki: saanto }, kalenteri: kal }],
  ...extra,
});
const S = (tyyppi, x = {}) => ({ tyyppi, viive: null, kesto: null, kynnys: null, loppuKynnys: null, teksti: tyyppi, ...x });

test('lajin ikkunat säännöittäin', () => {
  const ta = sini(4, 14);
  const kohde = { alue: 'E-Suomi', vesityyppi: 'pieni_jarvi' };
  const par = kohteenParametrit(kohde, vm);
  const ka = keskimaarainenVuosi(ta, par, { alku: 2001, loppu: 2005 });
  const nyt = vuodenTila(ta, 2023, par);
  const yksi = (l) => lajinIkkunat(l, kohde, nyt, ka, par)[0];

  const kiintea = yksi(laji(S('kiintea')));
  assert.equal(iso(kiintea.alku), '2023-06-01');
  assert.equal(iso(kiintea.loppu), '2023-06-30');

  const jl = yksi(laji(S('jaidenlahto', { viive: 7, kesto: 7 })));
  assert.equal(jl.alku, nyt.jaidenlahto + 7);
  assert.equal(jl.loppu, nyt.jaidenlahto + 14);

  const jlKal = yksi(laji(S('jaidenlahto', { viive: 0 })));
  assert.equal(jlKal.loppu - jlKal.alku, 29);
  assert.ok(jlKal.merkinnat.includes('kesto arvio: kalenteri-ikkunan pituus'));

  const vesi = yksi(laji(S('vesiNousee', { kynnys: 8 })));
  assert.ok(nyt.vesi[doy(vesi.alku)] > 6 && nyt.vesi[doy(vesi.alku)] < 10);

  const muikku = yksi(laji(S('vesiLaskee', { kynnys: 7, loppuKynnys: 3 }), {}));
  assert.ok(muikku.alku > dateOf(2023, 8, 15) && muikku.loppu > muikku.alku, `${iso(muikku.alku)}–${iso(muikku.loppu)}`);

  // Puuttuva kynnys tai viive → puute (päätökset 8.12.2026); vaihtoehdot toimivat yhä
  assert.equal(yksi(laji(S('vesiNousee'))).puuttuu, 'kynnys puuttuu');
  const eiKynnystaKal = lajinIkkunat(laji(S('vesiNousee')), kohde, nyt, ka, par, { puuttuvaKynnys: 'kalenteri' })[0];
  assert.equal(iso(eiKynnystaKal.alku), '2023-06-01');
  assert.ok(eiKynnystaKal.merkinnat[0].startsWith('kynnys puuttuu'));
  assert.equal(yksi(laji(S('terminenKevat'))).puuttuu, 'viive puuttuu');
  const tk = lajinIkkunat(laji(S('terminenKevat')), kohde, nyt, ka, par, { puuttuvaViive: 'johda' })[0];
  assert.ok(Math.abs(tk.alku - dateOf(2023, 6, 1)) <= 1); // keskimääräinen vuosi → ei siirtoa
  assert.ok(tk.merkinnat.includes('viive johdettu kalenteri-ikkunasta'));
  const tkViive = yksi(laji(S('terminenKevat', { viive: 10, kesto: 5 })));
  assert.equal(tkViive.alku, nyt.terminenKevat + 10);

  const puuttuu = yksi(laji(S('lamposumma'), { 'E-Suomi': { puuttuu: true } }));
  assert.equal(puuttuu.puuttuu, 'ajoitus puuttuu alueelta');

  const koko = yksi(laji(S('kokoKausi'), { 'E-Suomi': { kokoKausi: true } }));
  assert.equal(koko.alku, nyt.jaidenlahto);
  assert.equal(koko.loppu, null);

  // Jaettu sääntö: järvi vs joki
  const jaettu = laji({ 'järvi': S('jaidenlahto', { viive: 21, kesto: 21 }), joki: S('lamposumma') });
  assert.equal(yksi(jaettu).alku, nyt.jaidenlahto + 21);

  // Alue tai vesityyppi ei täsmää → null
  assert.equal(lajinIkkunat(laji(S('kiintea'), undefined, { alueet: ['Lappi'] }), kohde, nyt, ka, par), null);
  assert.equal(lajinIkkunat(laji(S('kiintea'), undefined, { vesityyppi: 'joki' }), kohde, nyt, ka, par), null);
});

test('viitepaikka: kohdetta lämpimämpi viite siirtää E-Suomen ikkunaa', () => {
  assert.equal(viitepaikka('E-Suomi').nimi, 'Jyväskylä');
  assert.equal(viitepaikka('Lappi'), null);
  const kohde = { alue: 'E-Suomi', vesityyppi: 'pieni_joki' };
  const par = kohteenParametrit(kohde, vm);
  const viite = sini(3, 14); // viitepaikan ilmasto
  const kaViite = keskimaarainenVuosi(viite, par, { alku: 2001, loppu: 2005 });
  const lj = laji(S('lamposumma'));
  // Kohde 2 °C viitettä lämpimämpi joka vuosi: tavallisenakin vuonna ikkuna on aiemmin kuin kalenterissa
  const lammin = lajinIkkunat(lj, kohde, vuodenTila(sini(3, 14, 2), 2023, par), kaViite, par)[0];
  assert.ok(lammin.alku < dateOf(2023, 6, 1) - 5, iso(lammin.alku));
  // Kohde = viite → kalenteri-ikkuna
  const sama = lajinIkkunat(lj, kohde, vuodenTila(viite, 2023, par), kaViite, par)[0];
  assert.ok(Math.abs(sama.alku - dateOf(2023, 6, 1)) <= 1);
});

test('ilmastonormaali ja täydennys', () => {
  const obj = {};
  for (let d = dateOf(2001, 1, 1); d <= dateOf(2004, 12, 31); d++) obj[iso(d)] = sini(4, 14)(d);
  const s = sarja(obj);
  const n = ilmastonormaali(s, { alku: 2001, loppu: 2004 });
  assert.ok(Math.abs(n(dateOf(2030, 7, 15)) - sini(4, 14)(dateOf(2030, 7, 15))) < 0.3);
  const t = taydennetty(new Map([[dateOf(2030, 7, 15), 99]]), n);
  assert.equal(t(dateOf(2030, 7, 15)), 99);
  assert.ok(Math.abs(t(dateOf(2030, 7, 16)) - n(dateOf(2030, 7, 16))) < 1e-12);
});
