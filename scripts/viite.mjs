#!/usr/bin/env node
// Viitepaikan keskimääräinen vuosi valmiiksi dataan (päätös 8.12.2026, README: Viitepaikka).
//   node scripts/viite.mjs   → data/viite.json
// E-Suomen lämpösummasiirto käyttää Jyväskylän keskimääräistä vuotta (1991–2020) kohteen malliparametreilla.
// Keskimääräinen vuosi riippuu vain jäämallin parametreista (lämpösumma alkaa järvillä jäidenlähdöstä),
// joten muunnelmia on kolme: pieni järvi, iso järvi ja joki (ei jäätä). Koski käyttää yläpuolisen järven muunnelmaa.
// Lähde: tests/fixtures/testiaineisto.json (Open-Meteo, haettu testisivulla). Generoitua dataa ei muokata käsin.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERTAILUKAUSI, VIITEPAIKAT, ilmastonormaali, taydennetty, kohteenParametrit, keskimaarainenVuosi } from '../src/model.js';
import { ROOT, lue, lataaAineisto } from './aineisto.mjs';
import { viiteAvain } from '../src/tilanne.js';

const pyorista = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

export function laskeViite() {
  const A = lataaAineisto();
  const vm = lue('data/vesimalli.json');
  const out = {
    meta: {
      huom: 'Generoitu: node scripts/viite.mjs. Ei muokata käsin.',
      vertailukausi: VERTAILUKAUSI,
      ilmaLahde: A.meta.ilmaLahde,
      ilmaHaettu: A.meta.haettu,
      vesimalliRevisio: vm.meta.revisio,
    },
    alueet: {},
  };
  for (const [alue, paikka] of Object.entries(VIITEPAIKAT)) {
    const s = A.ilma.get(paikka.id);
    if (!s) throw new Error(`Viitepaikan ${paikka.id} ilmasarja puuttuu testiaineistosta`);
    const ta = taydennetty(s, ilmastonormaali(s, VERTAILUKAUSI));
    const muunnelmat = {};
    for (const vesityyppi of ['pieni_jarvi', 'iso_jarvi', 'pieni_joki']) {
      const par = kohteenParametrit({ alue, vesityyppi }, vm);
      const ka = keskimaarainenVuosi(ta, par);
      muunnelmat[viiteAvain(par)] = {
        jaidenlahto: ka.jaidenlahto,
        terminenKevat: ka.terminenKevat,
        lamposummaAlku: ka.lamposummaAlku,
        vuosia: ka.vuosia,
        lamposumma: Array.from(ka.lamposumma, (x) => pyorista(x)),
      };
    }
    out.alueet[alue] = { paikka, muunnelmat };
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const v = laskeViite();
  writeFileSync(join(ROOT, 'data/viite.json'), JSON.stringify(v) + '\n');
  for (const [alue, { paikka, muunnelmat }] of Object.entries(v.alueet)) {
    for (const [k, m] of Object.entries(muunnelmat)) {
      console.log(alue, paikka.nimi, k, 'jäidenlähtö pv', m.jaidenlahto.pv, 'terminen kevät pv', m.terminenKevat.pv, 'lämpösumma 30.6.', m.lamposumma[181]);
    }
  }
}
