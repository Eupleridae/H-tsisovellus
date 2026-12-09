// Taulukon tekstien jäsentimet (Lajikortit-välilehden sarakkeet 13a–13h).

/** '6,5' tai 6.5 → 6.5; '?' tai tyhjä → null */
export function parseLuku(x) {
  if (x == null || x === '?' || x === '') return null;
  if (typeof x === 'number') return x;
  const v = Number(String(x).replace(',', '.'));
  if (!Number.isFinite(v)) throw new Error(`Ei luku: '${x}'`);
  return v;
}

const LUKU = String.raw`(\d+(?:,\d+)?|\?)`;
const KESTO = String.raw`(?:, kesto (\d+) vrk)?`;
const MALLIT = [
  [/^lämpösumma$/, () => ({ tyyppi: 'lamposumma' })],
  [/^kiinteä$/, () => ({ tyyppi: 'kiintea' })],
  [/^koko kausi$/, () => ({ tyyppi: 'kokoKausi' })],
  [new RegExp(`^jäidenlähtö \\+ ${LUKU} vrk${KESTO}$`), (m) => ({ tyyppi: 'jaidenlahto', viive: parseLuku(m[1]), kesto: parseLuku(m[2]) })],
  [new RegExp(`^terminen kevät \\+ ${LUKU} vrk${KESTO}$`), (m) => ({ tyyppi: 'terminenKevat', viive: parseLuku(m[1]), kesto: parseLuku(m[2]) })],
  [new RegExp(`^vesi nousee ${LUKU} °C${KESTO}$`), (m) => ({ tyyppi: 'vesiNousee', kynnys: parseLuku(m[1]), kesto: parseLuku(m[2]) })],
  [new RegExp(`^vesi laskee ${LUKU} °C(?: → ${LUKU} °C)?${KESTO}$`), (m) => ({ tyyppi: 'vesiLaskee', kynnys: parseLuku(m[1]), loppuKynnys: parseLuku(m[2]), kesto: parseLuku(m[3]) })],
];

function yksi(teksti) {
  const t = teksti.trim();
  for (const [re, f] of MALLIT) {
    const m = t.match(re);
    if (m) {
      const s = f(m);
      for (const k of Object.keys(s)) if (s[k] === undefined) s[k] = null;
      return { ...s, teksti: t };
    }
  }
  throw new Error(`Tuntematon laskentasääntö: '${teksti}'`);
}

/** 'lämpösumma' → {kaikki: {...}}; 'järvi: … | joki: …' → {järvi: {...}, joki: {...}} */
export function parseSaanto(teksti) {
  if (!teksti) throw new Error('Laskentasääntö puuttuu');
  if (!teksti.includes('|')) return { kaikki: yksi(teksti) };
  const out = {};
  for (const osa of teksti.split('|')) {
    const m = osa.trim().match(/^(järvi|joki): (.+)$/);
    if (!m) throw new Error(`Jaetussa säännössä pitää olla 'järvi: …' ja 'joki: …': '${osa}'`);
    out[m[1]] = yksi(m[2]);
  }
  if (!out['järvi'] || !out.joki) throw new Error(`Jaetusta säännöstä puuttuu järvi tai joki: '${teksti}'`);
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
function pvm(t) {
  const m = t.match(/^(\d{1,2})\.(\d{1,2})\.$/);
  if (!m) throw new Error(`Ei päivämäärä: '${t}'`);
  const d = Number(m[1]);
  const kk = Number(m[2]);
  const pituus = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][kk - 1];
  if (!pituus || d < 1 || d > pituus) throw new Error(`Virheellinen päivämäärä: '${t}'`);
  return `${pad(kk)}-${pad(d)}`;
}

/**
 * Kalenterisolu alueelle: 'd.m.–d.m.' → {alku:'MM-DD', loppu:'MM-DD'}; 'koko kausi' → {kokoKausi:true};
 * 'PUUTTUU' → {puuttuu:true}; '–' → alue ei koske lajia (ei avainta).
 * Tarkistaa, että '–' on täsmälleen niillä alueilla, jotka eivät kuulu lajilistan alueisiin.
 */
export function parseKalenteri(solut, alueet) {
  const out = {};
  for (const [alue, raw] of Object.entries(solut)) {
    const t = raw == null ? null : String(raw).replace(/^'/, '').trim();
    const kuuluu = alueet.includes(alue);
    if (t == null || t === '') throw new Error(`Kalenterisolu tyhjä alueella ${alue}`);
    if (t === '–') {
      if (kuuluu) throw new Error(`Alue ${alue} on lajilistassa, mutta kalenterissa '–'`);
      continue;
    }
    if (!kuuluu) throw new Error(`Alue ${alue} ei ole lajilistassa, mutta kalenterissa '${t}'`);
    if (t === 'PUUTTUU') out[alue] = { puuttuu: true };
    else if (t === 'koko kausi') out[alue] = { kokoKausi: true };
    else {
      const m = t.match(/^(\d{1,2}\.\d{1,2}\.)–(\d{1,2}\.\d{1,2}\.)$/);
      if (!m) throw new Error(`Tuntematon kalenteri-ikkuna '${t}' alueella ${alue}`);
      const alku = pvm(m[1]);
      const loppu = pvm(m[2]);
      if (loppu < alku) throw new Error(`Ikkuna päättyy ennen alkua: '${t}'`);
      out[alue] = { alku, loppu };
    }
  }
  return out;
}

export function parseAlueet(t) {
  if (t === 'Kaikki') return ['E-Suomi', 'Lappi', 'Finnmark'];
  const a = t.split(',').map((x) => x.trim());
  for (const x of a) if (!['E-Suomi', 'Lappi', 'Finnmark'].includes(x)) throw new Error(`Tuntematon alue '${x}'`);
  return a;
}

export function parseVesityyppi(t) {
  const v = { Joki: 'joki', 'Järvi': 'järvi', Molemmat: 'molemmat' }[t];
  if (!v) throw new Error(`Tuntematon vesityyppi '${t}'`);
  return v;
}

// ---------------------------------------------------------------------------
// Kuvat (Lajikortit-välilehden sarakkeet 11a–12e ja 14a–14b)

/** Elinvaiheet elinkierron järjestyksessä; avain = sarake 12a–12e. */
export const ELINVAIHEET = ['toukka', 'kotelo', 'subimago', 'aikuinen', 'poikanen'];
const TASOT = ['laji', 'suku', 'heimo', 'ei kuvaa', 'tarkistamatta'];

/**
 * Kuvasarakkeet → { edustaja, perustelu, inaturalist (luku tai null), inaturalistHuom,
 *   vaiheet: [{vaihe, saatavuus}] jäljiteltävä vaihe ensin, sitten elinkierron järjestys,
 *   jaljiteltava (vaihe tai null = tulkinnanvarainen), jaljiteltavaPeruste }.
 * Tyhjä 12-sarake = vaihetta ei kuvata kortilla.
 */
export function parseKuvat({ edustaja, perustelu, inat, saatavuus, jaljiteltava, peruste }) {
  const vaiheet = [];
  for (const v of ELINVAIHEET) {
    const s = saatavuus[v];
    if (s == null) continue;
    if (!TASOT.includes(s)) throw new Error(`Tuntematon kuvien saatavuus '${s}' (${v})`);
    vaiheet.push({ vaihe: v, saatavuus: s });
  }
  if (!vaiheet.length) throw new Error('Kuvasarakkeissa 12a–12e ei ole yhtään elinvaihetta');
  const t = inat == null ? '' : String(inat).replace(/^'/, '').trim();
  let inaturalist = null;
  let inaturalistHuom = null;
  if (/^\d+$/.test(t)) inaturalist = Number(t);
  else if (t.startsWith('PUUTTUU')) inaturalistHuom = t;
  else throw new Error(`iNaturalist-tunniste ei ole luku eikä PUUTTUU: '${t}'`);
  if (!edustaja) throw new Error('Edustajalaji (11a) puuttuu');
  if (inaturalist == null && vaiheet.some((x) => x.saatavuus === 'laji')) throw new Error('Lajitason kuvat, mutta iNaturalist-tunniste puuttuu');
  const j = jaljiteltava == null ? '' : String(jaljiteltava).trim();
  let jalj = null;
  if (j !== '?') {
    if (!vaiheet.some((x) => x.vaihe === j)) throw new Error(`Jäljiteltävä vaihe '${j}' ei ole kortin elinvaiheissa`);
    jalj = j;
  }
  if (!peruste) throw new Error('Jäljiteltävän vaiheen peruste (14b) puuttuu');
  if (jalj) vaiheet.sort((a, b) => (b.vaihe === jalj) - (a.vaihe === jalj));
  return { edustaja, perustelu, inaturalist, inaturalistHuom, vaiheet, jaljiteltava: jalj, jaljiteltavaPeruste: peruste };
}
