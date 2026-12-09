// Hätsisovelluksen laskentamalli. Puhtaita funktioita: toimii selaimessa ja Nodessa.
// Kaavat ja parametrit: lajilistan Vesimalli-välilehti (data/vesimalli.json).
// Toiminnan päätökset: suunnitelma (Claude Docs). Tekniset ratkaisut: README.md.
import { dateOf, dayNum, doy, daysInYear, iso, mmdd } from './dates.js';

/**
 * Vuoden päivä tavallisen (365 vrk) vuoden mukaan: karkausvuonna 29.2. = 59 ja sen jälkeen −1.
 * Keskimääräinen vuosi tallennetaan tällä indeksillä, jotta kalenteripäivät osuvat kohdalleen.
 */
export function pvTavallinen(day) {
  const d = doy(day);
  const y = new Date(day * 86400000).getUTCFullYear();
  const karkaus = daysInYear(y) === 366;
  return karkaus && d >= 60 ? Math.max(59, d - 1) : d;
}

/** Keskimääräisen vuoden vertailukausi (päätös 7.12.2026). */
export const VERTAILUKAUSI = { alku: 1991, loppu: 2020 };

/** Lämpösumman pohjalämpötila ja jokien laskennan alku (päätös 7.12.2026). */
export const LAMPOSUMMA = { pohja: 0, jokiAlkaa: { m: 3, d: 1 } };

/**
 * Kun viive tai kynnys puuttuu taulukosta, sovellus näyttää puutteen (päätökset 8.12.2026).
 * Vaihtoehdot jätetään testattaviksi:
 *  puuttuvaViive: 'puute' | 'johda' (ikkuna siirtyy saman verran kuin terminen kevät keskimääräisestä)
 *  puuttuvaKynnys: 'puute' | 'kalenteri' (kalenteri-ikkuna siirtämättä)
 */
export const OLETUKSET = { puuttuvaViive: 'puute', puuttuvaKynnys: 'puute' };

/**
 * Alueen viitepaikka lämpösummasiirrolle (päätös 8.12.2026). E-Suomen kalenteri-ikkunat perustuvat
 * enimmäkseen Keski-Suomen lähteisiin, joten ne tulkitaan Jyväskylän keskimääräisen vuoden päiviksi:
 * keskimääräinen vuosi lasketaan viitepaikan säästä kohteen omilla malliparametreilla, ja ikkuna siirtyy
 * kohteelle sen mukaan, milloin kohteen lämpösumma saavuttaa saman arvon. Muilla alueilla
 * keskimääräinen vuosi lasketaan kohteen omasta säästä.
 */
export const VIITEPAIKAT = {
  'E-Suomi': { id: 'jyvaskyla', nimi: 'Jyväskylä', lat: 62.2425, lon: 25.7472 },
};
export const viitepaikka = (alue) => VIITEPAIKAT[alue] ?? null;

// ---------------------------------------------------------------------------
// Säädata

/** {'2024-05-01': 7.3, ...} → Map(päivä → °C). Puuttuvat ja ei-numeeriset ohitetaan. */
export function sarja(obj) {
  const m = new Map();
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number' && Number.isFinite(v)) m.set(dayNum(k), v);
  }
  return m;
}

/**
 * Päiväkohtainen ilmastonormaali vertailuvuosilta: keskiarvo kalenteripäivittäin ('MM-DD'),
 * tasoitettuna liukuvalla keskiarvolla (oletus ±7 vrk). Palauttaa funktion päivä → °C.
 * Käytetään puuttuvien päivien ja ennustejakson jälkeisten päivien täyttöön.
 */
export function ilmastonormaali(sarjaMap, vuodet, puolileveys = 7) {
  const sum = new Map();
  const n = new Map();
  for (const [day, v] of sarjaMap) {
    const y = new Date(day * 86400000).getUTCFullYear();
    if (y < vuodet.alku || y > vuodet.loppu) continue;
    const k = mmdd(day);
    sum.set(k, (sum.get(k) ?? 0) + v);
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  // Karkausvuoden päivä 2000-pohjaisella kalenterilla (366 päivää)
  const keys = [];
  for (let d = dateOf(2000, 1, 1); d < dateOf(2001, 1, 1); d++) keys.push(mmdd(d));
  const raw = keys.map((k) => (n.get(k) ? sum.get(k) / n.get(k) : null));
  if (raw.some((v) => v == null)) {
    const puuttuu = keys.filter((k, i) => raw[i] == null);
    // 29.2. puuttuu, jos vuosia on vähän: täytetään viereisistä
    if (puuttuu.length === 1 && puuttuu[0] === '02-29') {
      const i = keys.indexOf('02-29');
      raw[i] = (raw[i - 1] + raw[i + 1]) / 2;
    } else {
      throw new Error(`Ilmastonormaalista puuttuu päiviä: ${puuttuu.slice(0, 5).join(', ')}…`);
    }
  }
  const L = raw.length;
  const smooth = raw.map((_, i) => {
    let s = 0;
    for (let j = -puolileveys; j <= puolileveys; j++) s += raw[(i + j + L) % L];
    return s / (2 * puolileveys + 1);
  });
  const byKey = new Map(keys.map((k, i) => [k, smooth[i]]));
  return (day) => byKey.get(mmdd(day));
}

/**
 * Yhdistää havainnot ja ilmastonormaalin: havaittu arvo, jos on, muuten normaali.
 * Palauttaa funktion päivä → °C.
 */
export function taydennetty(sarjaMap, normaali) {
  return (day) => (sarjaMap.has(day) ? sarjaMap.get(day) : normaali(day));
}

// ---------------------------------------------------------------------------
// Tapahtumat

/**
 * Jäidenlähtö: jää lähtee päivänä, jona PDD ≥ c·√FDD + d.
 * PDD = plusasteiden summa 1.3. alkaen, FDD = pakkasasteiden summa 1.10.(edellinen vuosi)–28.2.
 * @returns päivä tai null (ei lähde 31.8. mennessä)
 */
export function jaidenlahto(ta, vuosi, { c, d }) {
  let fdd = 0;
  for (let day = dateOf(vuosi - 1, 10, 1); day <= dateOf(vuosi, 2, 28); day++) {
    fdd += Math.max(0, -ta(day));
  }
  const raja = c * Math.sqrt(fdd) + d;
  let pdd = 0;
  for (let day = dateOf(vuosi, 3, 1); day <= dateOf(vuosi, 8, 31); day++) {
    pdd += Math.max(0, ta(day));
    if (pdd >= raja) return day;
  }
  return null;
}

/**
 * Termisen kevään alku: vuorokauden keskilämpötilojen summa edellisen syyskuun alusta;
 * kevät alkaa päivää sen jälkeen, kun summa on minimissään (tarkastelu 31.7. asti).
 * Jos minimi on ennen joulukuuta, termistä talvea ei ollut → null.
 */
export function terminenKevat(ta, vuosi) {
  let s = 0;
  let min = Infinity;
  let minDay = null;
  for (let day = dateOf(vuosi - 1, 9, 1); day <= dateOf(vuosi, 7, 31); day++) {
    s += ta(day);
    if (s < min) {
      min = s;
      minDay = day;
    }
  }
  if (minDay < dateOf(vuosi - 1, 12, 1)) return null;
  return minDay + 1;
}

/**
 * Kertyvä lämpösumma Σ max(0, Ta − pohja) alkupäivästä alkaen.
 * @returns taulukko indeksillä vuoden päivä (1…365/366); ennen alkua 0. Null, jos alku puuttuu.
 */
export function lamposumma(ta, vuosi, alku, pohja = LAMPOSUMMA.pohja) {
  if (alku == null) return null;
  const n = daysInYear(vuosi);
  const h = new Float64Array(n + 1);
  let s = 0;
  const y0 = dateOf(vuosi, 1, 1);
  for (let i = 1; i <= n; i++) {
    const day = y0 + i - 1;
    if (day >= alku) s += Math.max(0, ta(day) - pohja);
    h[i] = s;
  }
  return h;
}

/**
 * Veden lämpötila: Tw(t) = Te + (Tw(t−1) − Te)·exp(−k),
 * Te = a + b·Ta(t) + s·cos(2π·(pv − 172)/365), Tw ≥ 0 °C.
 * Laskenta alkaa alkupäivänä lämpötilasta Tw0 (järvet: jäidenlähtö, joet: 1.1.).
 * @returns taulukko indeksillä vuoden päivä; ennen alkua null.
 */
export function vedenLampotila(ta, vuosi, p, alku) {
  const n = daysInYear(vuosi);
  const out = new Array(n + 1).fill(null);
  if (alku == null) return out;
  const y0 = dateOf(vuosi, 1, 1);
  let tw = Math.max(0, p.Tw0);
  out[alku - y0 + 1] = tw;
  const kerroin = Math.exp(-p.k);
  for (let day = alku + 1; day < y0 + n; day++) {
    const pv = day - y0 + 1;
    const te = p.a + p.b * ta(day) + p.s * Math.cos((2 * Math.PI * (pv - 172)) / 365);
    tw = te + (tw - te) * kerroin;
    if (tw < 0) tw = 0;
    out[pv] = tw;
  }
  return out;
}

/** Keskitetty 3 vrk keskiarvo (kynnyspäivien määritys kuten Vesimalli-välilehden testeissä). */
export function keskiarvo3(arr) {
  return arr.map((v, i) => {
    if (v == null) return null;
    const vals = [arr[i - 1], v, arr[i + 1]].filter((x) => x != null);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  });
}

/** Ensimmäinen vuoden päivä, jona 3 vrk keskiarvo on ≥ kynnys. */
export function nouseeYli(tw, kynnys) {
  const sm = keskiarvo3(tw);
  for (let i = 1; i < sm.length; i++) if (sm[i] != null && sm[i] >= kynnys) return i;
  return null;
}

/** Ensimmäinen vuoden päivä vuoden huipun jälkeen, jona 3 vrk keskiarvo on ≤ kynnys. */
export function laskeeAlle(tw, kynnys) {
  const sm = keskiarvo3(tw);
  let huippu = null;
  for (let i = 1; i < sm.length; i++) if (sm[i] != null && (huippu == null || sm[i] > sm[huippu])) huippu = i;
  if (huippu == null) return null;
  for (let i = huippu; i < sm.length; i++) if (sm[i] != null && sm[i] <= kynnys) return i;
  return null;
}

// ---------------------------------------------------------------------------
// Kohde ja parametrit

export const VESITYYPIT = {
  pieni_jarvi: { nimi: 'Pieni järvi', laji: 'järvi' },
  iso_jarvi: { nimi: 'Iso järvi', laji: 'järvi' },
  koski: { nimi: 'Järvien välinen koski tai laskujoki', laji: 'joki' },
  pieni_joki: { nimi: 'Pieni joki tai puro', laji: 'joki' },
};

const pohjoinen = (alue) => alue === 'Lappi' || alue === 'Finnmark';

/**
 * Kohteen malliparametrit.
 * @param kohde {alue: 'E-Suomi'|'Lappi'|'Finnmark', vesityyppi, ylajarvi?: 'pieni_jarvi'|'iso_jarvi'}
 * @param vm data/vesimalli.json
 */
export function kohteenParametrit(kohde, vm) {
  const { alue, vesityyppi } = kohde;
  if (!VESITYYPIT[vesityyppi]) throw new Error(`Tuntematon vesityyppi ${vesityyppi}`);
  if (!['E-Suomi', 'Lappi', 'Finnmark'].includes(alue)) throw new Error(`Tuntematon alue ${alue}`);
  const malliAlue = pohjoinen(alue) ? 'pohjoinen' : 'E-Suomi';
  let jarvi = vesityyppi;
  if (vesityyppi === 'koski') {
    if (!kohde.ylajarvi) throw new Error('Koskelle tarvitaan yläpuolisen järven koko (ylajarvi)');
    jarvi = kohde.ylajarvi;
  }
  let vesi;
  let jaa = null;
  if (jarvi === 'pieni_joki') {
    vesi = vm.vesi.find((r) => r.tyyppi === 'pieni_joki');
  } else {
    vesi = vm.vesi.find((r) => r.tyyppi === jarvi && r.alue === malliAlue);
    jaa = vm.jaa.find((r) => r.tyyppi === jarvi && (r.alue === malliAlue || r.alue === 'kaikki'));
  }
  if (!vesi) throw new Error(`Vesimallin parametrit puuttuvat: ${jarvi} ${malliAlue}`);
  if (jarvi !== 'pieni_joki' && !jaa) throw new Error(`Jäämallin parametrit puuttuvat: ${jarvi} ${malliAlue}`);
  let epavarmuus = vesi.epavarmuus;
  let varmuus = vesi.varmuus;
  if (vesityyppi === 'koski') {
    const k = vm.vesi.find((r) => r.tyyppi === 'koski' && r.alue === malliAlue);
    if (k) ({ epavarmuus, varmuus } = k);
  }
  return {
    laji: VESITYYPIT[vesityyppi].laji,
    vesi: { ...vesi, epavarmuus, varmuus },
    jaa,
    // Lämpösumma: järvillä ja koskilla (yläpuolisen) järven jäidenlähdöstä, joilla 1.3.
    lamposummaJaidenlahdosta: jarvi !== 'pieni_joki',
  };
}

/**
 * Yhden vuoden tapahtumat ja käyrät kohteelle.
 * @param ta funktio päivä → ilman vrk-keskilämpötila (täydennetty)
 */
export function vuodenTila(ta, vuosi, par) {
  const jaidenlahtoPv = par.jaa ? jaidenlahto(ta, vuosi, par.jaa) : null;
  const tk = terminenKevat(ta, vuosi);
  const lsAlku = par.lamposummaJaidenlahdosta
    ? jaidenlahtoPv
    : dateOf(vuosi, LAMPOSUMMA.jokiAlkaa.m, LAMPOSUMMA.jokiAlkaa.d);
  const vesiAlku = par.jaa ? jaidenlahtoPv : dateOf(vuosi, 1, 1);
  return {
    vuosi,
    jaidenlahto: jaidenlahtoPv,
    terminenKevat: tk,
    lamposummaAlku: lsAlku,
    lamposumma: lamposumma(ta, vuosi, lsAlku),
    vesi: vedenLampotila(ta, vuosi, par.vesi, vesiAlku),
  };
}

const keskiarvo = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Keskimääräinen vuosi vertailukauden vuosista: tapahtumien keskimääräiset vuodenpäivät
 * ja lämpösummakäyrien keskiarvo vuodenpäivittäin.
 */
export function keskimaarainenVuosi(ta, par, kausi = VERTAILUKAUSI) {
  const tilat = [];
  for (let y = kausi.alku; y <= kausi.loppu; y++) tilat.push(vuodenTila(ta, y, par));
  const pv = (sel) => {
    const xs = tilat.map(sel).filter((d) => d != null).map(pvTavallinen);
    return { pv: xs.length ? Math.round(keskiarvo(xs)) : null, vuosia: xs.length };
  };
  const ls = new Float64Array(367);
  const lsN = new Array(367).fill(0);
  for (const t of tilat) {
    if (!t.lamposumma) continue;
    const karkaus = t.lamposumma.length === 367;
    for (let i = 1; i <= 365; i++) {
      ls[i] += t.lamposumma[karkaus && i >= 60 ? i + 1 : i];
      lsN[i]++;
    }
  }
  for (let i = 1; i <= 365; i++) ls[i] = lsN[i] ? ls[i] / lsN[i] : NaN;
  ls[366] = ls[365];
  return {
    kausi,
    vuosia: tilat.length,
    jaidenlahto: pv((t) => t.jaidenlahto),
    terminenKevat: pv((t) => t.terminenKevat),
    lamposummaAlku: pv((t) => t.lamposummaAlku),
    lamposumma: ls,
  };
}

// ---------------------------------------------------------------------------
// Lajien ikkunat

function kalenteriPaiva(vuosi, md) {
  const [m, d] = md.split('-').map(Number);
  return dateOf(vuosi, m, d);
}

/** Keskimääräisen vuoden kalenteripäivä → tämän vuoden päivä saman lämpösumman kohdalla. */
export function siirraLamposummalla(paiva, nyt, ka) {
  const vuosi = nyt.vuosi;
  const h = ka.lamposumma[pvTavallinen(paiva)];
  if (!(h > 0)) {
    // Ennen keskimääräistä laskennan alkua: siirretään alkupäivien erotuksella
    if (nyt.lamposummaAlku == null || ka.lamposummaAlku.pv == null) return null;
    return paiva + (pvTavallinen(nyt.lamposummaAlku) - ka.lamposummaAlku.pv);
  }
  const H = nyt.lamposumma;
  if (!H) return null;
  for (let i = 1; i < H.length; i++) if (H[i] >= h) return dateOf(vuosi, 1, 1) + i - 1;
  return null;
}

/**
 * Maalla elävät ryhmät: lämpösumma lasketaan aina 1.3. alkaen, myös järvillä ja koskilla,
 * koska järven jäidenlähtö ei ohjaa niiden kehitystä (päätös 9.12.2026).
 */
export const MAARYHMAT = ['Maahyönteiset'];
export const kayttaaMaanLamposummaa = (laji, par) => MAARYHMAT.includes(laji.ryhma) && par.lamposummaJaidenlahdosta;
/** Kohteen parametrit maan lämpösummalle: kuten kohde, mutta lämpösumma 1.3. alkaen. */
export const maanParametrit = (par) => ({ ...par, lamposummaJaidenlahdosta: false });

/**
 * Lajin ikkunat kohteelle tänä vuonna.
 * @param laji data/lajit.json-alkio
 * @param kohde {alue, vesityyppi, ylajarvi?}
 * @param nyt vuodenTila(...)
 * @param ka keskimaarainenVuosi(...): viitepaikan säästä, jos alueella on viitepaikka, muuten kohteen säästä
 * @param maa {nyt, ka} samat maanParametrit(par):lla; pakollinen maaryhmille järvillä ja koskilla
 * @returns null, jos laji ei kuulu kohteen alueelle tai vesityyppiin; muuten taulukko ikkunoita.
 */
export function lajinIkkunat(laji, kohde, nyt, ka, par, oletukset = OLETUKSET, maa = null) {
  if (!laji.alueet.includes(kohde.alue)) return null;
  if (laji.vesityyppi !== 'molemmat' && laji.vesityyppi !== par.laji) return null;
  const vuosi = nyt.vuosi;
  const y0 = dateOf(vuosi, 1, 1);
  return laji.ikkunat.map((ik) => {
    const saanto = ik.saanto[par.laji] ?? ik.saanto.kaikki;
    const kal = ik.kalenteri[kohde.alue];
    const tulos = { n: ik.n, saanto: saanto.teksti, alku: null, loppu: null, merkinnat: [], puuttuu: null };
    const kalAlku = kal?.alku ? kalenteriPaiva(vuosi, kal.alku) : null;
    const kalLoppu = kal?.loppu ? kalenteriPaiva(vuosi, kal.loppu) : null;
    const kalPituus = kalAlku != null && kalLoppu != null ? kalLoppu - kalAlku : null;
    const puute = (syy) => ({ ...tulos, puuttuu: syy });
    const pituusTaiKesto = (alku) => {
      if (saanto.kesto != null) return alku + saanto.kesto;
      if (kalPituus != null) {
        tulos.merkinnat.push('kesto arvio: kalenteri-ikkunan pituus');
        return alku + kalPituus;
      }
      tulos.merkinnat.push('kesto puuttuu');
      return null;
    };

    switch (saanto.tyyppi) {
      case 'kiintea': {
        if (!kalAlku) return puute(kal?.puuttuu ? 'ajoitus puuttuu alueelta' : 'kalenteri-ikkuna puuttuu');
        return { ...tulos, alku: kalAlku, loppu: kalLoppu };
      }
      case 'lamposumma': {
        if (!kalAlku) return puute(kal?.puuttuu ? 'ajoitus puuttuu alueelta' : 'kalenteri-ikkuna puuttuu');
        let [n, k] = [nyt, ka];
        if (kayttaaMaanLamposummaa(laji, par)) {
          if (!maa) throw new Error(`${laji.id}: maan lämpösumma (maa) puuttuu kutsusta`);
          [n, k] = [maa.nyt, maa.ka];
          tulos.merkinnat.push('lämpösumma 1.3. alkaen (maalla elävä)');
        }
        const a = siirraLamposummalla(kalAlku, n, k);
        const l = siirraLamposummalla(kalLoppu, n, k);
        if (a == null) return puute('lämpösumma ei riitä tänä vuonna');
        return { ...tulos, alku: a, loppu: l };
      }
      case 'kokoKausi': {
        const a = par.jaa ? nyt.jaidenlahto : nyt.terminenKevat;
        if (a == null) return puute(par.jaa ? 'jäidenlähtöä ei voitu arvioida' : 'termistä kevättä ei voitu laskea');
        tulos.merkinnat.push('koko kausi: loppua ei lasketa');
        return { ...tulos, alku: a, loppu: null, kokoKausi: true };
      }
      case 'jaidenlahto': {
        if (nyt.jaidenlahto == null) return puute('jäidenlähtöä ei voitu arvioida');
        const a = nyt.jaidenlahto + saanto.viive;
        return { ...tulos, alku: a, loppu: pituusTaiKesto(a) };
      }
      case 'terminenKevat': {
        if (nyt.terminenKevat == null) return puute('termistä kevättä ei voitu laskea');
        if (saanto.viive != null) {
          const a = nyt.terminenKevat + saanto.viive;
          return { ...tulos, alku: a, loppu: pituusTaiKesto(a) };
        }
        if (oletukset.puuttuvaViive !== 'johda') return puute('viive puuttuu');
        if (!kalAlku) return puute('viive ja ajoitus puuttuvat');
        if (ka.terminenKevat.pv == null) return puute('keskimääräistä termistä kevättä ei voitu laskea');
        const siirto = pvTavallinen(nyt.terminenKevat) - ka.terminenKevat.pv;
        tulos.merkinnat.push('viive johdettu kalenteri-ikkunasta');
        return { ...tulos, alku: kalAlku + siirto, loppu: kalLoppu + siirto, siirto };
      }
      case 'vesiNousee': {
        if (saanto.kynnys == null) {
          if (oletukset.puuttuvaKynnys !== 'kalenteri' || !kalAlku) return puute('kynnys puuttuu');
          tulos.merkinnat.push('kynnys puuttuu: kalenteri-ikkuna siirtämättä');
          return { ...tulos, alku: kalAlku, loppu: kalLoppu };
        }
        const i = nouseeYli(nyt.vesi, saanto.kynnys);
        if (i == null) return puute(`vesi ei nouse ${saanto.kynnys} °C:een`);
        const a = y0 + i - 1;
        return { ...tulos, alku: a, loppu: pituusTaiKesto(a) };
      }
      case 'vesiLaskee': {
        if (saanto.kynnys == null) return puute('kynnys puuttuu');
        const i = laskeeAlle(nyt.vesi, saanto.kynnys);
        if (i == null) return puute(`vesi ei laske ${saanto.kynnys} °C:een tämän vuoden aikana`);
        const a = y0 + i - 1;
        if (saanto.loppuKynnys != null) {
          const j = laskeeAlle(nyt.vesi, saanto.loppuKynnys);
          return { ...tulos, alku: a, loppu: j == null ? null : y0 + j - 1 };
        }
        return { ...tulos, alku: a, loppu: pituusTaiKesto(a) };
      }
      default:
        throw new Error(`Tuntematon sääntö ${saanto.tyyppi}`);
    }
  });
}

/** Ikkunan päivät ISO-muotoon (näkymiä ja testejä varten). */
export function ikkunaIso(ik) {
  return { ...ik, alku: ik.alku == null ? null : iso(ik.alku), loppu: ik.loppu == null ? null : iso(ik.loppu) };
}
