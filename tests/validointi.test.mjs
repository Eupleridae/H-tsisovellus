// Ajetaan vain, kun tests/fixtures/testiaineisto.json on olemassa (haetaan selaimessa tests/testisivu.html).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onAineisto, lataaAineisto } from '../scripts/aineisto.mjs';

const skip = onAineisto() ? false : 'testiaineisto puuttuu (tests/testisivu.html)';

test('testiaineisto: arvojen määrät ja päivämäärävälit', { skip }, () => {
  const A = lataaAineisto();
  for (const t of A.tarkistus) {
    assert.ok(t.ilmaVrk > 0, `${t.kohde}: ilma puuttuu`);
    assert.ok(t.ilmaPuuttuu < 30, `${t.kohde}: ${t.ilmaPuuttuu} päivää puuttuu`);
  }
  const vesi = A.tarkistus.filter((t) => t.vesiVuosittain);
  assert.ok(vesi.length >= 9, 'SYKE-vesikohteita puuttuu');
  for (const t of vesi) assert.ok(Object.values(t.vesiVuosittain).every((n) => n > 50), `${t.kohde}: vähän vesihavaintoja`);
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
