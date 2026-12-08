// Ajetaan vain, kun tests/fixtures/testiaineisto.json on olemassa (haetaan selaimessa tests/testisivu.html).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onAineisto, lataaAineisto } from '../scripts/aineisto.mjs';

const skip = onAineisto() ? false : 'testiaineisto puuttuu (tests/testisivu.html)';

const A0 = onAineisto() ? lataaAineisto() : null;
const viitePuuttuu = A0 && !A0.ilma.has('jyvaskyla');

test('testiaineisto: arvojen määrät ja päivämäärävälit', { skip }, () => {
  const A = A0;
  for (const t of A.tarkistus) {
    if (t.kohde === 'jyvaskyla' && viitePuuttuu) continue; // oma testinsä alla
    assert.ok(t.ilmaVrk > 0, `${t.kohde}: ilma puuttuu`);
    assert.ok(t.ilmaPuuttuu < 30, `${t.kohde}: ${t.ilmaPuuttuu} päivää puuttuu`);
  }
  const vesi = A.tarkistus.filter((t) => t.vesiVuosittain);
  assert.ok(vesi.length >= 9, 'SYKE-vesikohteita puuttuu');
  for (const t of vesi) assert.ok(Object.values(t.vesiVuosittain).every((n) => n > 50), `${t.kohde}: vähän vesihavaintoja`);
});

test('E-Suomen viitepaikka (Jyväskylä) on aineistossa', { skip, todo: viitePuuttuu ? 'Jyväskylän haku epäonnistui 8.12.2026: hae testisivulla ?vain=jyvaskyla' : false }, () => {
  assert.ok(A0.ilma.has('jyvaskyla'));
});

test('validointi ja historiatesti ajautuvat', { skip }, async () => {
  const { validoi } = await import('../scripts/validoi.mjs');
  const { historiatesti } = await import('../scripts/historiatesti.mjs');
  const v = validoi();
  assert.ok(v.vesi.every((x) => x.n > 0));
  assert.ok(v.jaa.length === 8);
  const h = historiatesti();
  assert.ok(h.rivit.length >= 7);
});
