#!/usr/bin/env node
// Vesimallin testivirhe Open-Meteo-datalla kohteella, jota ei käytetty sovituksessa.
// Parametrit a, b, k, s sovitetaan (Nelder–Mead, RMSE) muilla saman ryhmän kohteilla (LOSO) tai, jos
// ryhmässä on yksi kohde, saman kohteen muilla vuosilla (LOYO). Tw0 pidetään taulukon arvossa.
//   node scripts/sovitus.mjs   → tests/tulokset/sovitus.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { dateOf, doy, iso } from '../src/dates.js';
import { VERTAILUKAUSI, ilmastonormaali, taydennetty, kohteenParametrit, vuodenTila, vedenLampotila } from '../src/model.js';
import { ROOT, lue, lataaAineisto } from './aineisto.mjs';

const vm = lue('data/vesimalli.json');

function neldermead(f, x0, steps, iters = 600) {
  let pts = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + steps[i] : v)))].map((x) => ({ x, f: f(x) }));
  for (let it = 0; it < iters; it++) {
    pts.sort((p, q) => p.f - q.f);
    const n = x0.length;
    const c = x0.map((_, j) => pts.slice(0, n).reduce((a, p) => a + p.x[j], 0) / n);
    const w = pts[n];
    const r = c.map((v, j) => v + (v - w.x[j]));
    const fr = f(r);
    if (fr < pts[0].f) {
      const e = c.map((v, j) => v + 2 * (v - w.x[j]));
      const fe = f(e);
      pts[n] = fe < fr ? { x: e, f: fe } : { x: r, f: fr };
    } else if (fr < pts[n - 1].f) pts[n] = { x: r, f: fr };
    else {
      const k = c.map((v, j) => v + 0.5 * (w.x[j] - v));
      const fk = f(k);
      if (fk < w.f) pts[n] = { x: k, f: fk };
      else pts = pts.map((p, i) => (i === 0 ? p : { x: p.x.map((v, j) => pts[0].x[j] + 0.5 * (v - pts[0].x[j])), f: f(p.x.map((v, j) => pts[0].x[j] + 0.5 * (v - pts[0].x[j]))) }));
    }
  }
  pts.sort((p, q) => p.f - q.f);
  return pts[0];
}

export function sovitus() {
  const A = lataaAineisto();
  const kohteet = A.kohteet.filter((k) => k.sykeVesi && k.vesityyppi !== 'koski');
  // Valmistellaan: kohteen vuodet, laskennan alku (mallin jäidenlähtö), havainnot
  const tapaukset = [];
  for (const k of kohteet) {
    const s = A.ilma.get(k.id);
    const ta = taydennetty(s, ilmastonormaali(s, VERTAILUKAUSI));
    const par = kohteenParametrit(k, vm);
    for (const y of k.vuodet) {
      const t = vuodenTila(ta, y, par);
      const alku = par.jaa ? t.jaidenlahto : dateOf(y, 1, 1);
      const hav = [];
      for (const [d, v] of A.vesi.get(k.id)) if (iso(d).startsWith(String(y))) hav.push([doy(d), v]);
      tapaukset.push({ kohde: k.id, rivi: par.vesi.lahdeRivi, vuosi: y, ta, alku, hav, Tw0: par.vesi.Tw0, nyky: par.vesi });
    }
  }
  const residuaalit = (ts, p) => ts.flatMap((t) => {
    const tw = vedenLampotila(t.ta, t.vuosi, { ...p, Tw0: t.Tw0 }, t.alku);
    return t.hav.filter(([i]) => tw[i] != null).map(([i, v]) => tw[i] - v);
  });
  const rmse = (xs) => Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / xs.length);
  const sovita = (ts, p0) => {
    const f = ([a, b, lk, s]) => rmse(residuaalit(ts, { a, b, k: Math.exp(lk), s }));
    const r = neldermead(f, [p0.a, p0.b, Math.log(p0.k), p0.s], [0.5, 0.1, 0.3, 0.5]);
    const [a, b, lk, s] = r.x;
    return { a, b, k: Math.exp(lk), s, rmse: r.f };
  };
  const r2 = (x) => Math.round(x * 100) / 100;
  const ryhmat = [...new Set(tapaukset.map((t) => t.rivi))];
  const tulos = [];
  for (const rivi of ryhmat) {
    const ts = tapaukset.filter((t) => t.rivi === rivi);
    const ks = [...new Set(ts.map((t) => t.kohde))];
    const nyky = ts[0].nyky;
    const koko = sovita(ts, nyky);
    for (const k of ks) {
      const omat = ts.filter((t) => t.kohde === k);
      let testi;
      let tapa;
      if (ks.length > 1) {
        tapa = 'LOSO';
        const p = sovita(ts.filter((t) => t.kohde !== k), nyky);
        testi = residuaalit(omat, p);
      } else {
        tapa = 'LOYO';
        testi = omat.flatMap((t) => residuaalit([t], sovita(omat.filter((x) => x !== t), nyky)));
      }
      const nykyRes = residuaalit(omat, nyky);
      tulos.push({
        parametririvi: rivi, kohde: k, tapa, n: testi.length,
        testiRmse: r2(rmse(testi)), testiHarha: r2(testi.reduce((a, x) => a + x, 0) / testi.length),
        nykyparametritRmse: r2(rmse(nykyRes)),
        sovitusKaikilla: { a: r2(koko.a), b: Math.round(koko.b * 1000) / 1000, k: Math.round(koko.k * 1000) / 1000, s: r2(koko.s), rmse: r2(koko.rmse) },
      });
    }
  }
  return tulos;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = sovitus();
  mkdirSync(join(ROOT, 'tests/tulokset'), { recursive: true });
  writeFileSync(join(ROOT, 'tests/tulokset/sovitus.json'), JSON.stringify(r, null, 1) + '\n');
  console.table(r.map(({ sovitusKaikilla, ...x }) => ({ ...x, sovitus: JSON.stringify(sovitusKaikilla) })));
}
