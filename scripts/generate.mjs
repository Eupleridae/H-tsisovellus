#!/usr/bin/env node
// Generoi sovelluksen datan taulukon tilannevedoksesta.
//   node scripts/generate.mjs
// Lähde: data/source/taulukko.json (Claude Docs -taulukon vedos). Tulos: data/lajit.json, data/vesimalli.json.
// Generoitua dataa ei muokata käsin: korjaukset tehdään taulukkoon, sitten vedos ja generointi uudelleen.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseSaanto, parseKalenteri, parseAlueet, parseVesityyppi, parseLuku, parseKuvat } from './parse.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(readFileSync(join(root, 'data/source/taulukko.json'), 'utf8'));

// --- Sarakkeiden tarkistus: generointi kaatuu, jos taulukon sarakkeet ovat siirtyneet
const KORTTI_SARAKKEET = {
  rivi: [0, 'Rivi'], laji: [1, 'Laji'], laukaisija: [2, '1a '], kynnys: [3, '1b '], perustelu: [4, '1c '],
  ajoitusE: [5, '2a '], ajoitusL: [6, '2b '], ajoitusF: [7, '2c '], elinvaiheet: [8, '3 '], vuorokausi: [9, '4 '],
  perhot: [10, '5 '], presentaatio: [11, '6 '], tunnistus: [12, '7 '], merkit: [13, '8 '],
  vLaukaisija: [14, '9a '], vKynnys: [15, '9b '], vAjoitus: [16, '9c '], vKaytos: [17, '9d '], lahteet: [18, '9e '],
  puuttuvat: [19, '10 '], edustaja: [20, '11a '], edustajaPerustelu: [21, '11b '], inat: [22, '11c '],
  kToukka: [23, '12a '], kKotelo: [24, '12b '], kSubimago: [25, '12c '], kAikuinen: [26, '12d '], kPoikanen: [27, '12e '],
  e1: [28, '13a '], l1: [29, '13b '], f1: [30, '13c '], e2: [31, '13d '], l2: [32, '13e '], f2: [33, '13f '],
  s1: [34, '13g '], s2: [35, '13h '], jalki: [36, '13i '], tila: [37, '13j '],
  jaljiteltava: [38, '14a '], jaljiteltavaPeruste: [39, '14b '],
};
const LISTA_SARAKKEET = {
  ryhma: [0, 'Ryhmä'], nimi: [1, 'Suomenkielinen nimi'], tieteellinen: [2, 'Tieteellinen nimi'], ehdotus: [3, 'Ehdotus'],
  vesityyppi: [4, 'Vesityyppi'], alueet: [5, 'Alueet'], kausi: [6, 'Karkea kausi'], perustelu: [7, 'Perustelu'],
  varmuus: [8, 'Varmuus'], tarkkuus: [9, 'Tarkkuus'],
};
function tarkistaOtsikot(otsikot, sarakkeet, nimi) {
  for (const [k, [i, alku]] of Object.entries(sarakkeet)) {
    if (typeof otsikot[i] !== 'string' || !otsikot[i].startsWith(alku)) {
      throw new Error(`${nimi}: sarake ${i} (${k}) odotettiin alkavan '${alku}', oli '${otsikot[i]}'`);
    }
  }
}
const rivit = (obj) => Object.entries(obj).map(([k, v]) => [Number(k), v]).sort((a, b) => a[0] - b[0]);
const kentat = (row, sarakkeet) => Object.fromEntries(Object.entries(sarakkeet).map(([k, [i]]) => [k, row[i] ?? null]));

tarkistaOtsikot(src.Lajikortit['1'], KORTTI_SARAKKEET, 'Lajikortit');
tarkistaOtsikot(src.Lajilista['1'], LISTA_SARAKKEET, 'Lajilista');

// --- Lajit
const lista = new Map(rivit(src.Lajilista).filter(([n]) => n > 1).map(([n, r]) => [n, kentat(r, LISTA_SARAKKEET)]));
const lajit = [];
const virheet = [];
for (const [n, row] of rivit(src.Lajikortit)) {
  if (n === 1) continue;
  const k = kentat(row, KORTTI_SARAKKEET);
  const l = lista.get(k.rivi);
  if (!l) throw new Error(`Lajikortit rivi ${n}: lajilistan riviä ${k.rivi} ei ole`);
  try {
    const alueet = parseAlueet(l.alueet);
    const vesityyppi = parseVesityyppi(l.vesityyppi);
    const ikkunat = [];
    const kal1 = { 'E-Suomi': k.e1, Lappi: k.l1, Finnmark: k.f1 };
    const kal2 = { 'E-Suomi': k.e2, Lappi: k.l2, Finnmark: k.f2 };
    ikkunat.push({ n: 1, saanto: parseSaanto(k.s1), kalenteri: parseKalenteri(kal1, alueet) });
    if (k.s2) ikkunat.push({ n: 2, saanto: parseSaanto(k.s2), kalenteri: parseKalenteri(kal2, alueet) });
    // Jaettu sääntö (järvi | joki) vain riveille, joiden vesityyppi on Molemmat
    for (const ik of ikkunat) {
      if (!ik.saanto.kaikki && vesityyppi !== 'molemmat') throw new Error('järvi/joki-sääntö, vaikka vesityyppi ei ole Molemmat');
    }
    lajit.push({
      id: `L${k.rivi}`,
      rivi: k.rivi,
      korttiRivi: n,
      ryhma: l.ryhma,
      nimi: l.nimi,
      tieteellinen: l.tieteellinen,
      tarkkuus: l.tarkkuus,
      harkinta: l.ehdotus === 'Harkinta',
      vesityyppi,
      alueet,
      laukaisija: k.laukaisija,
      kynnysTeksti: k.kynnys,
      varmuus: { laukaisija: k.vLaukaisija, kynnys: k.vKynnys, ajoitus: k.vAjoitus, kayttaytyminen: k.vKaytos },
      ikkunat,
      muunnos: { jalki: k.jalki, tila: k.tila },
      kortti: {
        perustelu: k.perustelu,
        ajoitus: { 'E-Suomi': k.ajoitusE, Lappi: k.ajoitusL, Finnmark: k.ajoitusF },
        elinvaiheet: k.elinvaiheet, vuorokausi: k.vuorokausi, perhot: k.perhot, presentaatio: k.presentaatio,
        tunnistus: k.tunnistus, merkit: k.merkit, lahteet: k.lahteet, puuttuvat: k.puuttuvat,
      },
      kuvat: parseKuvat({
        edustaja: k.edustaja, perustelu: k.edustajaPerustelu, inat: k.inat,
        saatavuus: { toukka: k.kToukka, kotelo: k.kKotelo, subimago: k.kSubimago, aikuinen: k.kAikuinen, poikanen: k.kPoikanen },
        jaljiteltava: k.jaljiteltava, peruste: k.jaljiteltavaPeruste,
      }),
    });
  } catch (e) {
    virheet.push(`Lajikortit rivi ${n} (lajilista ${k.rivi}, ${k.laji}): ${e.message}`);
  }
}
if (virheet.length) {
  console.error(virheet.join('\n'));
  process.exit(1);
}

// --- Vesimalli
const V = src.Vesimalli;
const alueKoodi = (a) => ({ 'E-Suomi': 'E-Suomi', 'Lappi ja Finnmark': 'pohjoinen', 'Kaikki alueet': 'kaikki' })[a];
const tyyppiKoodi = (t) => {
  if (t.startsWith('Pieni tai matala järvi') || t === 'Pieni järvi') return 'pieni_jarvi';
  if (t === 'Iso järvi') return 'iso_jarvi';
  if (t.startsWith('Järvien välinen koski')) return 'koski';
  if (t === 'Pieni joki tai puro') return 'pieni_joki';
  throw new Error(`Tuntematon vesityyppi Vesimalli-välilehdellä: ${t}`);
};
if (V['8'][2] !== 'a (°C)' || V['8'][7] !== 'Tw0 (°C)') throw new Error('Vesimalli: parametriotsikot siirtyneet');
if (V['17'][2] !== 'c' || V['17'][3] !== 'd (°C·vrk)') throw new Error('Vesimalli: jäämallin otsikot siirtyneet');
const vesi = [];
for (let r = 9; r <= 14; r++) {
  const x = V[String(r)];
  const rivi = { alue: alueKoodi(x[0]), tyyppi: tyyppiKoodi(x[1]), epavarmuus: x[14], varmuus: x[15], testivirhe: x[10], testitapa: x[11], lahdeRivi: r };
  if (rivi.tyyppi !== 'koski') Object.assign(rivi, { a: parseLuku(x[2]), b: parseLuku(x[3]), k: parseLuku(x[4]), s: parseLuku(x[6]), Tw0: parseLuku(x[7]) });
  vesi.push(rivi);
}
const jaa = [];
for (let r = 18; r <= 20; r++) {
  const x = V[String(r)];
  jaa.push({ alue: alueKoodi(x[0]), tyyppi: tyyppiKoodi(x[1]), c: parseLuku(x[2]), d: parseLuku(x[3]), epavarmuus: x[9], varmuus: x[10], lahdeRivi: r });
}
const jaidenlahtoHavainnot = [];
for (let r = 31; r <= 38; r++) {
  const x = V[String(r)];
  const havainnot = {};
  for (let i = 0; i < 4; i++) havainnot[2021 + i] = x[2 + 2 * i];
  jaidenlahtoHavainnot.push({ jarvi: x[0], tyyppi: x[1], havainnot });
}
const testikohteet = [];
for (let r = 42; r <= 54; r++) {
  const x = V[String(r)];
  testikohteet.push({ kohde: x[0], kaytto: x[1], sykePaikka: String(x[2]), fmiAsema: x[3], pintaAla: x[4], keskisyvyys: x[5], vuodet: x[6] });
}

const meta = { lahde: src['lähde'], revisio: src.revisio, luettu: src.luettu };
writeFileSync(join(root, 'data/lajit.json'), JSON.stringify({ meta, lajit }, null, 1) + '\n');
writeFileSync(join(root, 'data/vesimalli.json'), JSON.stringify({ meta, vesi, jaa, jaidenlahtoHavainnot, testikohteet }, null, 1) + '\n');
console.log(`lajit.json: ${lajit.length} lajia (${lajit.filter((l) => l.ikkunat.length === 2).length} kahden ikkunan); vesimalli.json: ${vesi.length} vesiriviä, ${jaa.length} jäänriviä`);
