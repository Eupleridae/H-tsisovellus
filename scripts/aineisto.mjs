// Testiaineiston (tests/fixtures/testiaineisto.json) lataus ja tarkistus.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { dayNum, iso } from '../src/dates.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const AINEISTO = join(ROOT, 'tests/fixtures/testiaineisto.json');

export const lue = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
export const onAineisto = () => existsSync(AINEISTO);

/**
 * Lataa aineiston ja tarkistaa arvojen määrän ja päivämäärävälit kohteittain.
 * @returns {kohteet, ilma: Map(id → Map(päivä → °C)), vesi: Map(id → Map(päivä → °C)), tarkistus: [...]}
 */
export function lataaAineisto() {
  const raw = JSON.parse(readFileSync(AINEISTO, 'utf8'));
  const konf = lue('tests/fixtures/kohteet.json');
  const tarkistus = [];
  const ilma = new Map();
  const vesi = new Map();
  for (const k of konf.kohteet) {
    const jakso = k.ilmaJakso ?? konf.ilmaJakso;
    const a = raw.ilma?.[k.id];
    if (!a) {
      tarkistus.push({ kohde: k.id, ilma: 'puuttuu' });
      continue;
    }
    const alku = dayNum(a.alku);
    const odotettu = dayNum(jakso.loppu) - dayNum(jakso.alku) + 1;
    if (a.alku !== jakso.alku || a.loppu !== jakso.loppu || a.arvot.length !== odotettu) {
      throw new Error(`${k.id}: ilmajakso ${a.alku}–${a.loppu} (${a.arvot.length} arvoa), odotettiin ${jakso.alku}–${jakso.loppu} (${odotettu})`);
    }
    const m = new Map();
    let puuttuu = 0;
    a.arvot.forEach((v, i) => {
      if (typeof v === 'number' && Number.isFinite(v)) m.set(alku + i, v);
      else puuttuu++;
    });
    ilma.set(k.id, m);
    const rivi = { kohde: k.id, ilmaVrk: a.arvot.length, ilmaPuuttuu: puuttuu, jakso: `${a.alku}–${a.loppu}`, gridLat: a.lat, gridLon: a.lon, korkeus: a.korkeus };
    if (k.sykeVesi) {
      const w = raw.vesi?.[k.id]?.arvot ?? {};
      const vm = new Map(Object.entries(w).filter(([, v]) => Number.isFinite(v)).map(([d, v]) => [dayNum(d), v]));
      vesi.set(k.id, vm);
      const vuodet = {};
      for (const d of vm.keys()) {
        const y = iso(d).slice(0, 4);
        vuodet[y] = (vuodet[y] ?? 0) + 1;
      }
      rivi.vesiVuosittain = vuodet;
      const days = [...vm.keys()].sort((x, y) => x - y);
      if (days.length) rivi.vesiJakso = `${iso(days[0])}–${iso(days[days.length - 1])}`;
    }
    tarkistus.push(rivi);
  }
  return { meta: raw.meta, virheet: raw.virheet ?? [], kohteet: konf.kohteet, ilma, vesi, tarkistus };
}
