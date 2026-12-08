// Laitteen tallennus (IndexedDB): kohteet, säädatan välimuisti ja asetukset.
// Vaihe 4 lisää lokin ja kuvat (versio nostetaan silloin).
const NIMI = 'hatsisovellus';
const VERSIO = 1;
let yhteys = null;

function avaa() {
  if (!yhteys) {
    yhteys = new Promise((res, rej) => {
      const r = indexedDB.open(NIMI, VERSIO);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of ['kohteet', 'saa']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('asetukset')) db.createObjectStore('asetukset');
      };
      r.onsuccess = () => res(r.result);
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
