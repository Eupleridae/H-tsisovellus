import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dateOf, dayNum, iso } from '../src/dates.js';
import { VERTAILUKAUSI, ilmastonormaali, taydennetty, kohteenParametrit, vuodenTila, lajinIkkunat } from '../src/model.js';
import { ikkunanTila, laskeTilanne, jaottele, aikajanaVali, merkitTeksti, nimiOsat, viiteVuosi } from '../src/tilanne.js';
import { laskeViite } from '../scripts/viite.mjs';
import { lataaAineisto } from '../scripts/aineisto.mjs';

const lue = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const vm = lue('data/vesimalli.json');
const { lajit } = lue('data/lajit.json');
const viite = lue('data/viite.json');
const A = lataaAineisto();
const kohde = (id) => A.kohteet.find((k) => k.id === id);

test('ikkunan tila päivän mukaan', () => {
  const ik = { alku: dayNum('2024-06-01'), loppu: dayNum('2024-06-30') };
  const t = (d) => ikkunanTila(ik, dayNum(d));
  assert.equal(t('2024-05-10'), 'tuleva');
  assert.equal(t('2024-05-18'), 'alkamassa'); // 14 vrk ennen
  assert.equal(t('2024-05-17'), 'tuleva');
  assert.equal(t('2024-06-01'), 'kaynnissa');
  assert.equal(t('2024-06-30'), 'kaynnissa');
  assert.equal(t('2024-07-14'), 'paattynyt'); // 14 vrk jälkeen
  assert.equal(t('2024-07-15'), 'mennyt');
  assert.equal(ikkunanTila({ alku: null, puuttuu: 'kynnys puuttuu' }, 0), 'puute');
  assert.equal(ikkunanTila({ alku: dayNum('2024-05-01'), loppu: null }, dayNum('2024-09-01')), 'kaynnissa');
  const kk = { alku: dayNum('2024-05-01'), loppu: null, kokoKausi: true };
  assert.equal(ikkunanTila(kk, dayNum('2024-04-01')), 'ennenKautta');
  assert.equal(ikkunanTila(kk, dayNum('2024-08-01')), 'kokoKausi');
});

test('viite.json vastaa laskentaa testiaineistosta (generoitu data ajan tasalla)', () => {
  const uusi = laskeViite();
  for (const [alue, a] of Object.entries(uusi.alueet)) {
    for (const [k, m] of Object.entries(a.muunnelmat)) {
      const v = viite.alueet[alue].muunnelmat[k];
      assert.deepEqual(v.jaidenlahto, m.jaidenlahto, `${alue} ${k}`);
      assert.deepEqual(v.terminenKevat, m.terminenKevat);
      assert.equal(v.lamposumma.length, 367);
      v.lamposumma.forEach((x, i) => assert.ok(Math.abs(x - m.lamposumma[i]) < 0.006, `${k} pv ${i}`));
    }
  }
});

test('E-Suomi: tilanne käyttää Jyväskylän viitevuotta ja tuottaa samat ikkunat kuin malli suoraan', () => {
  const k = kohde('siikakoski');
  const ilma = A.ilma.get('siikakoski');
  const paiva = dayNum('1983-06-20');
  const t = laskeTilanne({ kohde: k, ilma, vm, lajit, viite, paiva, saa: { havaittuAsti: dayNum('2020-12-31') } });
  assert.equal(t.viitepaikka.nimi, 'Jyväskylä');
  assert.equal(t.vuosi, 1983);
  // Sama laskenta suoraan mallilla
  const par = kohteenParametrit(k, vm);
  const ta = taydennetty(ilma, ilmastonormaali(ilma, VERTAILUKAUSI));
  const nyt = vuodenTila(ta, 1983, par);
  const ka = viiteVuosi(viite, 'E-Suomi', par);
  for (const id of ['L8', 'L45', 'L42', 'L24']) {
    const laji = lajit.find((l) => l.id === id);
    const odotettu = lajinIkkunat(laji, k, nyt, ka, par).map((ik) => [ik.alku, ik.loppu]);
    const rivi = t.rivit.find((r) => r.laji.id === id);
    assert.deepEqual(rivi.ikkunat.map((ik) => [ik.alku, ik.loppu]), odotettu, id);
  }
  // Koski on joki: järvilajit eivät ole mukana, ja jokaisella rivillä on vähintään yksi ikkuna
  assert.ok(t.rivit.every((r) => r.laji.vesityyppi !== 'järvi'));
  assert.ok(t.rivit.every((r) => r.ikkunat.length >= 1));
  assert.ok(t.vesi.arvo > 0 && t.vesi.arvo < 25);
  assert.equal(t.jaidenlahto.varmuus, 'kohtalainen');
});

test('jaottelu: jokainen ikkuna on enintään yhdessä osiossa ja osiot vastaavat tiloja', () => {
  const k = kohde('nasijarvi_kyronlahti');
  const t = laskeTilanne({ kohde: k, ilma: A.ilma.get(k.id), vm, lajit, viite, paiva: dayNum('2024-06-15') });
  const j = jaottele(t);
  const kaikki = t.rivit.flatMap((r) => r.ikkunat);
  const jaetut = Object.values(j).flat();
  assert.ok(jaetut.length <= kaikki.length);
  for (const { ik } of j.kaynnissa) assert.ok(ik.alku <= t.paiva && (ik.loppu == null || ik.loppu >= t.paiva));
  for (const { ik } of j.alkamassa) assert.ok(ik.alku > t.paiva && ik.alku - t.paiva <= 14);
  for (const { ik } of j.paattynyt) assert.ok(ik.loppu < t.paiva && t.paiva - ik.loppu <= 14);
  assert.ok(j.kaynnissa.length > 0, 'kesäkuun puolivälissä jotain on käynnissä');
  // Järvi: jokilajit eivät ole mukana
  assert.ok(t.rivit.every((r) => r.laji.vesityyppi !== 'joki'));
  // Lajit, joiden ikkunaa ei voida laskea, ovat puute-osiossa syyn kanssa
  for (const { ik } of j.puute) assert.ok(ik.puuttuu);
  // Aikajana kattaa kaikki ikkunat
  const v = aikajanaVali(t);
  for (const ik of kaikki) {
    if (ik.alku != null) assert.ok(ik.alku >= v.alku);
    if (ik.loppu != null) assert.ok(ik.loppu <= v.loppu);
  }
});

test('Lappi: keskimääräinen vuosi kohteen omasta säästä, vain Lapin lajit', () => {
  const k = kohde('kilpisjarvi');
  const t = laskeTilanne({ kohde: k, ilma: A.ilma.get(k.id), vm, lajit, viite, paiva: dayNum('2024-07-10') });
  assert.equal(t.viitepaikka, null);
  assert.ok(t.rivit.every((r) => r.laji.alueet.includes('Lappi')));
  assert.equal(t.vesi.varmuus, 'heikko');
  assert.ok(t.jaidenlahto.paiva > dateOf(2024, 5, 15));
});

test('lämpösumman edistyminen: lämmin kevät on keskimääräistä edellä', () => {
  const k = kohde('nasijarvi_kyronlahti');
  const ilma = A.ilma.get(k.id);
  const paiva = dayNum('2024-06-15');
  const t = laskeTilanne({ kohde: k, ilma, vm, lajit, viite, paiva });
  // Lämmitetään kevät 2024 kolmella asteella: edistymisen pitää kasvaa
  const lammin = new Map(ilma);
  for (let d = dateOf(2024, 3, 1); d <= paiva; d++) lammin.set(d, ilma.get(d) + 3);
  const t2 = laskeTilanne({ kohde: k, ilma: lammin, vm, lajit, viite, paiva });
  assert.ok(Number.isInteger(t.lamposumma.edella));
  assert.ok(t2.lamposumma.edella > t.lamposumma.edella + 5, `${t.lamposumma.edella} → ${t2.lamposumma.edella}`);
  // Talvella edistymistä ei lasketa
  const tt = laskeTilanne({ kohde: k, ilma, vm, lajit, viite, paiva: dayNum('2024-12-01') });
  assert.equal(tt.lamposumma.edella, null);
});

test('maahyönteiset: lämpösumma 1.3. alkaen myös järvellä (päätös 9.12.2026)', () => {
  const k = kohde('nasijarvi_kyronlahti');
  const ilma = A.ilma.get(k.id);
  const paiva = dayNum('2024-06-15');
  const t = laskeTilanne({ kohde: k, ilma, vm, lajit, viite, paiva });
  const l73 = t.rivit.find((r) => r.laji.id === 'L73').ikkunat[0];
  // Sama ikkuna kuin samalla säällä joella, jossa lämpösumma alkaa 1.3. (Jyväskylän joki-viitevuosi)
  const joki = laskeTilanne({ kohde: { ...k, vesityyppi: 'pieni_joki' }, ilma, vm, lajit, viite, paiva });
  const l73j = joki.rivit.find((r) => r.laji.id === 'L73').ikkunat[0];
  assert.deepEqual([l73.alku, l73.loppu], [l73j.alku, l73j.loppu]);
  assert.ok(l73.merkinnat.includes('lämpösumma 1.3. alkaen (maalla elävä)'));
  // Vesihyönteinen samalla kalenteri-ikkunalla (L52, toukokuusta) pysyy jäidenlähtöön sidottuna
  const l52 = t.rivit.find((r) => r.laji.id === 'L52').ikkunat[0];
  assert.ok(l52.alku - t.nyt.jaidenlahto <= 2);
  assert.notEqual(l73.alku, l52.alku);
  // Ilman maa-tilaa malli kieltäytyy laskemasta maaryhmää järvellä
  assert.throws(() => lajinIkkunat(lajit.find((l) => l.id === 'L73'), k, t.nyt, t.ka, t.par), /maa/);
});

test('nimet ja luonnon merkit', () => {
  assert.deepEqual(nimiOsat('Kuore (kutuvaellus ja rantakutu)'), { paa: 'Kuore', tarkennus: 'kutuvaellus ja rantakutu' });
  assert.deepEqual(nimiOsat('Purokatka'), { paa: 'Purokatka', tarkennus: '' });
  const l2 = lajit.find((l) => l.id === 'L2');
  assert.equal(merkitTeksti(l2), '');
  const l82 = lajit.find((l) => l.id === 'L82');
  assert.equal(merkitTeksti(l82), 'Jäidenlähtö järvellä; kuoremassat rantavedessä.');
  for (const l of lajit) assert.ok(!/täydennetään havaintolokista/i.test(merkitTeksti(l)), `${l.id}: ${merkitTeksti(l)}`);
});

test('iso-muoto apufunktio pysyy ennallaan', () => {
  assert.equal(iso(dateOf(2024, 6, 15)), '2024-06-15');
});
