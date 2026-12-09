#!/usr/bin/env node
// Historiatesti: Siikakoski 1983 (Bagge 1995, taulukko 5). Ennustetut ikkunat vs havaitut, poikkeama päivinä.
//   node scripts/historiatesti.mjs   → raportti konsoliin ja tests/tulokset/historiatesti.json
// Huom: L8 (Baetis) ja L45 (Brachycentrus) E-Suomen kalenteri-ikkunat on muunnettu tästä samasta
// aineistosta, joten niiden vertailu ei ole riippumaton.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { dayNum, iso } from '../src/dates.js';
import { VERTAILUKAUSI, ilmastonormaali, taydennetty, kohteenParametrit, vuodenTila, keskimaarainenVuosi, lajinIkkunat, viitepaikka, maanParametrit } from '../src/model.js';
import { ROOT, lue, lataaAineisto } from './aineisto.mjs';

const EI_RIIPPUMATON = new Set(['L8', 'L45']);

/** Havaittu jakso: ensimmäinen ja viimeinen pyyntijakso, jossa saalista. Kahden ikkunan lajilla jako minimiin. */
function havaitut(jaksot, sarjat, ikkunoita) {
  const summa = jaksot.map((_, i) => sarjat.reduce((a, s) => a + (s[i] ?? 0), 0));
  const osat = [];
  if (ikkunoita === 2) {
    const huiput = summa.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    const h1 = huiput[0][1];
    const h2 = huiput.find(([, i]) => Math.abs(i - h1) >= 2)?.[1];
    const [a, b] = [Math.min(h1, h2), Math.max(h1, h2)];
    let min = a + 1;
    for (let i = a + 1; i < b; i++) if (summa[i] < summa[min]) min = i;
    osat.push([0, min], [min + 1, jaksot.length - 1]);
  } else osat.push([0, jaksot.length - 1]);
  return osat.map(([i0, i1]) => {
    const idx = [];
    for (let i = i0; i <= i1; i++) if (summa[i] > 0) idx.push(i);
    const eka = idx[0];
    const vika = idx[idx.length - 1];
    return {
      jaksot: `${jaksot[i0][0]}…${jaksot[i1][1]}`,
      alkuValilla: jaksot[eka],
      loppuValilla: jaksot[vika],
      alkuSensuroitu: eka === 0, // saalista jo ensimmäisessä jaksossa: alku voi olla ennen 24.5.
      loppuSensuroitu: vika === jaksot.length - 1,
      saalis: idx.reduce((a, i) => a + summa[i], 0),
    };
  });
}

/** Poikkeama päivinä: 0, jos ennuste osuu havaittuun jaksoon; muuten etäisyys lähimpään rajaan (+ = myöhässä). */
function poikkeama(ennuste, [a, b]) {
  if (ennuste == null) return null;
  const e = dayNum(ennuste);
  if (e < dayNum(a)) return e - dayNum(a);
  if (e > dayNum(b)) return e - dayNum(b);
  return 0;
}

export function historiatesti() {
  const A = lataaAineisto();
  const obs = lue('tests/fixtures/siikakoski1983.json');
  const { lajit } = lue('data/lajit.json');
  const vm = lue('data/vesimalli.json');
  const kohde = A.kohteet.find((k) => k.id === 'siikakoski');
  const s = A.ilma.get('siikakoski');
  if (!s) throw new Error('Siikakosken ilmasarja puuttuu');
  const ta = taydennetty(s, ilmastonormaali(s, VERTAILUKAUSI));
  const par = kohteenParametrit(kohde, vm);
  // E-Suomen keskimääräinen vuosi viitepaikan (Jyväskylä) säästä kohteen parametreilla (päätös 8.12.2026)
  // Jos viitepaikan sarja puuttuu aineistosta, ajetaan alustavasti kohteen omalla keskimääräisellä vuodella ja merkitään se.
  const viite = viitepaikka(kohde.alue);
  const sv = A.ilma.get(viite.id);
  const viitteena = sv ? viite.nimi : `${kohde.nimi} (alustava: ${viite.nimi}n sarja puuttuu)`;
  const taViite = sv ? taydennetty(sv, ilmastonormaali(sv, VERTAILUKAUSI)) : ta;
  const ka = keskimaarainenVuosi(taViite, par);
  const nyt = vuodenTila(ta, 1983, par);
  const pm = maanParametrit(par);
  const maa = { nyt: vuodenTila(ta, 1983, pm), ka: keskimaarainenVuosi(taViite, pm) };
  const tapahtumat = {
    jaidenlahto1983: nyt.jaidenlahto == null ? null : iso(nyt.jaidenlahto),
    jaidenlahtoKeskim: ka.jaidenlahto,
    lamposumma1983_30_6: Math.round(nyt.lamposumma[181]),
    lamposummaKeskim_30_6: Math.round(ka.lamposumma[181]),
  };
  const ryhmat = new Map();
  for (const l of obs.lajit) {
    if (!ryhmat.has(l.lajiId)) ryhmat.set(l.lajiId, []);
    ryhmat.get(l.lajiId).push(l);
  }
  const rivit = [];
  for (const [id, ls] of ryhmat) {
    const laji = lajit.find((x) => x.id === id);
    if (!laji) throw new Error(`Lajia ${id} ei ole datassa`);
    const sarjat = ls.flatMap((l) => Object.values(l.saaliit));
    const ikkunat = lajinIkkunat(laji, kohde, nyt, ka, par, undefined, maa);
    const hav = havaitut(obs.jaksot, sarjat, ikkunat.length);
    ikkunat.forEach((ik, i) => {
      const h = hav[i];
      const alku = ik.alku == null ? null : iso(ik.alku);
      const loppu = ik.loppu == null ? null : iso(ik.loppu);
      rivit.push({
        laji: `${id} ${laji.tieteellinen}${ikkunat.length > 1 ? ` (ikkuna ${ik.n})` : ''}`,
        saanto: ik.saanto,
        kalenteri: JSON.stringify(laji.ikkunat[i].kalenteri['E-Suomi']),
        ennuste: `${alku} – ${loppu}`,
        havaittu: `${h.alkuValilla.join('…')} – ${h.loppuValilla.join('…')}`,
        alkuPoikkeama: poikkeama(alku, h.alkuValilla) ?? ik.puuttuu,
        alkuSensuroitu: h.alkuSensuroitu,
        loppuPoikkeama: poikkeama(loppu, h.loppuValilla),
        loppuSensuroitu: h.loppuSensuroitu,
        riippumaton: !EI_RIIPPUMATON.has(id),
        merkinnat: ik.merkinnat.join('; '),
      });
    });
  }
  return { kohde: kohde.nimi, viitepaikka: viitteena, tapahtumat, rivit };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = historiatesti();
  mkdirSync(join(ROOT, 'tests/tulokset'), { recursive: true });
  writeFileSync(join(ROOT, 'tests/tulokset/historiatesti.json'), JSON.stringify(r, null, 1) + '\n');
  console.log(r.kohde, '| keskimääräinen vuosi:', r.viitepaikka, r.tapahtumat);
  console.table(r.rivit.map(({ kalenteri, merkinnat, ...x }) => x));
}
