// Laitteen tallennus (IndexedDB): kohteet, säädatan välimuisti, asetukset ja kuvat.
// Versio 2 (vaihe 3): kuvat (tallennetut kuvatiedostot), kuvavalinnat (valinta ja lukitus elinvaiheittain)
// ja kuvahaut (iNaturalist-hakujen tulokset ja taksonit).
// Versio 3 (vaihe 4): loki (havaintolokin merkinnät) ja omatKuvat (merkintöjen kuvat).
const NIMI = 'hatsisovellus';
const VERSIO = 3;
export const VARASTOT = ['kohteet', 'saa', 'kuvat', 'kuvavalinnat', 'kuvahaut', 'loki', 'omatKuvat'];
let yhteys = null;

function avaa() {
  if (!yhteys) {
    yhteys = new Promise((res, rej) => {
      const r = indexedDB.open(NIMI, VERSIO);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of VARASTOT) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('asetukset')) db.createObjectStore('asetukset');
      };
      r.onsuccess = () => {
        // Uusi versio toisessa välilehdessä: suljetaan tämä yhteys, jotta päivitys ei jää odottamaan.
        r.result.onversionchange = () => {
          r.result.close();
          yhteys = null;
        };
        res(r.result);
      };
      r.onblocked = () => rej(new Error('Sovellus on auki toisessa välilehdessä vanhalla versiolla. Sulje se ja lataa sivu uudelleen.'));
      r.onerror = () => rej(r.error);
    });
  }
  return yhteys;
}

async function kasittele(store, tila, fn) {
  const db = await avaa();
  return new Promise((res, rej) => {
    const t = db.transaction(store, tila);
    const pyynto = fn(t.objectStore(store));
    t.oncomplete = () => res(pyynto?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const hae = (store, avain) => kasittele(store, 'readonly', (s) => s.get(avain));
export const kaikki = (store) => kasittele(store, 'readonly', (s) => s.getAll());
export const tallenna = (store, arvo, avain) => kasittele(store, 'readwrite', (s) => (avain === undefined ? s.put(arvo) : s.put(arvo, avain)));
export const poista = (store, avain) => kasittele(store, 'readwrite', (s) => s.delete(avain));
