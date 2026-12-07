#!/usr/bin/env node
// Vesimallin ja jäämallin tarkistus Open-Meteo-datalla SYKE:n havaintoja vastaan.
//   node scripts/validoi.mjs            → raportti konsoliin ja tests/tulokset/validointi.json
// Testivirhe ilmoitetaan kohteittain. Parametrit on sovitettu FMI:n asemadatalla (Vesimalli-välilehti),
// joten virhe nykyparametreilla on "sovituskohteessa", mutta eri säädatalla. a-parametrin korjaus
// arvioidaan aina kohteella, jota ei käytetty korjauksen laskemiseen (LOSO tai, jos ryhmässä on vain
// yksi kohde, LOYO).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { dateOf, doy, iso } from '../src/dates.js';
import {
  VERTAILUKAUSI, ilmastonormaali, taydennetty, kohteenParametrit, vuodenTila, jaidenlahto, nouseeYli, laskeeAlle,
} from '../src/model.js';
import { ROOT, lue, lataaAineisto } from './aineisto.mjs';

const vm = lue('data/vesimalli.json');
const KEVAT = [6, 8, 10, 12, 14];
const SYKSY = [10, 7, 4];

const rmse = (xs) => Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / xs.length);
const ka = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
const kvantiili = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  const i = (s.length - 1) * q;
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i));
};
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

/** Havaintosarja vuoden päiväindeksille (null puuttuville). */
function havainnot(vesi, vuosi) {
  const n = doy(dateOf(vuosi, 12, 31));
  const out = new Array(n + 1).fill(null);
  for (const [d, v] of vesi) if (iso(d).startsWith(String(vuosi))) out[doy(d)] = v;
  return out;
}

/** Kynnyspäivien erot (malli − havainto, vrk); sensuroidut kynnykset ohitetaan. */
function kynnyserot(malli, hav) {
  const erot = { kevat: [], syksy: [] };
  const ekaHav = hav.findIndex((v) => v != null);
  const vikaHav = hav.length - 1 - [...hav].reverse().findIndex((v) => v != null);
  for (const T of KEVAT) {
    if (ekaHav < 0 || hav[ekaHav] >= T) continue; // havainnot alkavat liian myöhään
    const h = nouseeYli(hav, T);
    const m = nouseeYli(malli, T);
    if (h != null && m != null) erot.kevat.push(m - h);
  }
  for (const T of SYKSY) {
    if (vikaHav < 0 || hav[vikaHav] > T) continue; // havainnot loppuvat ennen kynnystä
    const h = laskeeAlle(hav, T);
    const m = laskeeAlle(malli, T);
    if (h != null && m != null) erot.syksy.push(m - h);
  }
  return erot;
}

function ajaKohde(k, ta, vesiHav, parMuutos = {}) {
  const par0 = kohteenParametrit(k, vm);
  const par = { ...par0, vesi: { ...par0.vesi, ...parMuutos } };
  const vuodet = [];
  for (const y of k.vuodet) {
    const t = vuodenTila(ta, y, par);
    const hav = havainnot(vesiHav, y);
    const res = [];
    let ennenJaata = 0;
    for (let i = 1; i < hav.length; i++) {
      if (hav[i] == null) continue;
      if (t.vesi[i] == null) ennenJaata++;
      else res.push(t.vesi[i] - hav[i]);
    }
    vuodet.push({ vuosi: y, res, ennenJaata, kynnys: kynnyserot(t.vesi, hav), jaidenlahto: t.jaidenlahto == null ? null : iso(t.jaidenlahto) });
  }
  return { par, vuodet };
}

function yhteenveto(ajo) {
  const res = ajo.vuodet.flatMap((v) => v.res);
  const kev = ajo.vuodet.flatMap((v) => v.kynnys.kevat);
  const syk = ajo.vuodet.flatMap((v) => v.kynnys.syksy);
  const abs = (xs) => xs.map(Math.abs);
  return {
    n: res.length,
    rmse: res.length ? r2(rmse(res)) : null,
    harha: res.length ? r2(ka(res)) : null,
    ennenMallinJaidenlahtoa: ajo.vuodet.reduce((a, v) => a + v.ennenJaata, 0),
    kynnysKevat: kev.length ? `${r2(kvantiili(abs(kev), 0.5))} / ${r2(kvantiili(abs(kev), 0.8))}` : null,
    kynnysSyksy: syk.length ? `${r2(kvantiili(abs(syk), 0.5))} / ${r2(kvantiili(abs(syk), 0.8))}` : null,
    vuosittain: ajo.vuodet.map((v) => ({ vuosi: v.vuosi, n: v.res.length, rmse: v.res.length ? r2(rmse(v.res)) : null, harha: v.res.length ? r2(ka(v.res)) : null, jaidenlahtoMalli: v.jaidenlahto })),
  };
}

export function validoi() {
  const A = lataaAineisto();
  const ta = new Map();
  for (const k of A.kohteet) {
    if (!A.ilma.has(k.id)) continue;
    const s = A.ilma.get(k.id);
    ta.set(k.id, taydennetty(s, ilmastonormaali(s, VERTAILUKAUSI)));
  }
  // 1. Vesimalli nykyparametreilla
  const vesiKohteet = A.kohteet.filter((k) => k.sykeVesi && ta.has(k.id) && A.vesi.get(k.id)?.size);
  const ajot = new Map(vesiKohteet.map((k) => [k.id, ajaKohde(k, ta.get(k.id), A.vesi.get(k.id))]));
  const vesi = vesiKohteet.map((k) => ({ kohde: k.id, nimi: k.nimi, parametririvi: ajot.get(k.id).par.vesi.lahdeRivi, ...yhteenveto(ajot.get(k.id)) }));

  // 2. a-parametrin korjaus: ryhmänä Vesimalli-välilehden parametririvi (koski ei kuulu ryhmään)
  const ryhmat = new Map();
  for (const k of vesiKohteet) {
    if (k.vesityyppi === 'koski') continue;
    const rivi = ajot.get(k.id).par.vesi.lahdeRivi;
    if (!ryhmat.has(rivi)) ryhmat.set(rivi, []);
    ryhmat.get(rivi).push(k);
  }
  const korjaus = [];
  for (const [rivi, ks] of ryhmat) {
    const harhat = ks.map((k) => ({ k, res: ajot.get(k.id).vuodet.flatMap((v) => v.res) }));
    const kaikki = harhat.flatMap((h) => h.res);
    const ehdotus = kaikki.length ? -ka(kaikki) : 0;
    const testit = [];
    for (const { k } of harhat) {
      let da;
      let tapa;
      if (ks.length > 1) {
        const muut = harhat.filter((h) => h.k.id !== k.id).flatMap((h) => h.res);
        da = -ka(muut);
        tapa = 'LOSO';
      } else {
        // LOYO: jokainen vuosi korjauksella, joka on laskettu muista vuosista
        tapa = 'LOYO';
        da = null;
      }
      if (tapa === 'LOSO') {
        const uusi = yhteenveto(ajaKohde(k, ta.get(k.id), A.vesi.get(k.id), { a: ajot.get(k.id).par.vesi.a + da }));
        testit.push({ kohde: k.id, tapa, da: r2(da), rmseEnnen: yhteenveto(ajot.get(k.id)).rmse, rmseJalkeen: uusi.rmse, harhaJalkeen: uusi.harha });
      } else {
        const v = ajot.get(k.id).vuodet;
        const res = [];
        for (const vv of v) {
          const muut = v.filter((x) => x.vuosi !== vv.vuosi).flatMap((x) => x.res);
          if (!muut.length) continue;
          const d = -ka(muut);
          const yksi = ajaKohde({ ...k, vuodet: [vv.vuosi] }, ta.get(k.id), A.vesi.get(k.id), { a: ajot.get(k.id).par.vesi.a + d });
          res.push(...yksi.vuodet[0].res);
        }
        testit.push({ kohde: k.id, tapa, da: null, rmseEnnen: yhteenveto(ajot.get(k.id)).rmse, rmseJalkeen: res.length ? r2(rmse(res)) : null, harhaJalkeen: res.length ? r2(ka(res)) : null });
      }
    }
    korjaus.push({ parametririvi: rivi, kohteet: ks.map((k) => k.id), aNyt: ajot.get(ks[0].id).par.vesi.a, ehdotettuMuutos: r2(ehdotus), testit });
  }

  // 3. Jäidenlähtö: malli − havainto (vrk, + = malli myöhässä)
  const havaitut = new Map(vm.jaidenlahtoHavainnot.map((h) => [h.jarvi, h.havainnot]));
  const jaa = [];
  for (const k of A.kohteet.filter((x) => x.jaaHavainto && ta.has(x.id))) {
    const par = kohteenParametrit(k, vm);
    const hav = havaitut.get(k.jaaHavainto);
    if (!hav) throw new Error(`Jäähavainnot puuttuvat: ${k.jaaHavainto}`);
    const erot = {};
    for (const y of [2021, 2022, 2023, 2024]) {
      const m = jaidenlahto(ta.get(k.id), y, par.jaa);
      erot[y] = m == null ? null : m - dateOf(...hav[y].split('-').map(Number));
    }
    const xs = Object.values(erot).filter((x) => x != null);
    jaa.push({ kohde: k.id, tyyppi: `${k.vesityyppi} ${k.alue}`, erot, mae: r2(ka(xs.map(Math.abs))), suurin: Math.max(...xs.map(Math.abs)) });
  }

  return { meta: A.meta, aineistonVirheet: A.virheet, tarkistus: A.tarkistus, vesi, korjaus, jaa };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = validoi();
  mkdirSync(join(ROOT, 'tests/tulokset'), { recursive: true });
  writeFileSync(join(ROOT, 'tests/tulokset/validointi.json'), JSON.stringify(r, null, 1) + '\n');
  console.log('Aineisto:', r.meta?.haettu, 'virheitä', r.aineistonVirheet.length);
  console.table(r.tarkistus.map((t) => ({ kohde: t.kohde, ilmaVrk: t.ilmaVrk, puuttuu: t.ilmaPuuttuu, vesi: JSON.stringify(t.vesiVuosittain ?? '') })));
  console.log('\nVesimalli Open-Meteo-datalla (°C; kynnyspäivä |ero| mediaani / 80 %, vrk)');
  console.table(r.vesi.map(({ vuosittain, ...x }) => x));
  console.log('\na-parametrin korjaus');
  for (const k of r.korjaus) {
    console.log(`rivi ${k.parametririvi}: a=${k.aNyt}, ehdotettu muutos ${k.ehdotettuMuutos}`);
    console.table(k.testit);
  }
  console.log('\nJäidenlähtö (malli − havainto, vrk)');
  console.table(r.jaa.map((j) => ({ kohde: j.kohde, tyyppi: j.tyyppi, ...j.erot, mae: j.mae, suurin: j.suurin })));
}
