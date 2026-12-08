#!/usr/bin/env node
// Yhdistää osittaisen testiaineiston (testisivu ?vain=…) tiedostoon tests/fixtures/testiaineisto.json.
//   node scripts/yhdista-aineisto.mjs <osittainen.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { AINEISTO } from './aineisto.mjs';

const osa = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const koko = JSON.parse(readFileSync(AINEISTO, 'utf8'));
const lisatyt = [];
for (const lahde of ['ilma', 'vesi']) {
  for (const [id, v] of Object.entries(osa[lahde] ?? {})) {
    koko[lahde][id] = v;
    lisatyt.push(`${lahde}:${id}`);
  }
}
// Poistetaan aiemmat virheet niiltä kohteilta, jotka nyt saatiin
koko.virheet = (koko.virheet ?? []).filter((e) => !(osa.ilma?.[e.kohde] && e.lahde === 'open-meteo') && !(osa.vesi?.[e.kohde] && e.lahde === 'syke'));
koko.virheet.push(...(osa.virheet ?? []));
koko.meta.taydennetty = [...(koko.meta.taydennetty ?? []), { haettu: osa.meta.haettu, kohteet: lisatyt }];
writeFileSync(AINEISTO, JSON.stringify(koko));
console.log('Lisätty:', lisatyt.join(', ') || '(ei mitään)', '| virheitä jäljellä:', koko.virheet.length);
