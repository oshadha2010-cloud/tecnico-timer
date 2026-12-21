/* store.js — la memoria del telefono: IndexedDB chiave → valore, con ripiego su localStorage.
 * Su iOS la connessione a IndexedDB a volte cade quando l'app torna dallo sfondo:
 * in quel caso si riapre e si riprova una volta.
 */

const NOME = 'tecnico-timer';
const STORE = 'kv';
let db = null;

function apri() {
  if (db) return db;
  db = new Promise((ok, ko) => {
    if (!globalThis.indexedDB) { ko(new Error('IndexedDB non disponibile')); return; }
    const req = indexedDB.open(NOME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      req.result.onclose = () => { db = null; };
      ok(req.result);
    };
    req.onerror = () => ko(req.error);
    req.onblocked = () => ko(new Error('IndexedDB bloccato'));
  }).catch((e) => { db = null; throw e; });
  return db;
}

async function transazione(modo, azione) {
  for (let tentativo = 1; ; tentativo++) {
    try {
      const conn = await apri();
      return await new Promise((ok, ko) => {
        const t = conn.transaction(STORE, modo);
        const req = azione(t.objectStore(STORE));
        t.oncomplete = () => ok(req?.result);
        t.onerror = () => ko(t.error);
        t.onabort = () => ko(t.error || new Error('transazione annullata'));
      });
    } catch (e) {
      db = null;
      if (tentativo >= 2) throw e;
    }
  }
}

const chiaveLocale = (k) => `tecnico-timer:${k}`;
const memoria = new Map(); // ultimo ripiego (prove in Node, memoria del browser bloccata)

export async function leggi(chiave) {
  try {
    return await transazione('readonly', (s) => s.get(chiave));
  } catch {
    try {
      if (!globalThis.localStorage) return memoria.has(chiave) ? JSON.parse(memoria.get(chiave)) : undefined;
      const v = localStorage.getItem(chiaveLocale(chiave));
      return v == null ? undefined : JSON.parse(v);
    } catch { return undefined; }
  }
}

export async function scrivi(chiave, valore) {
  try {
    await transazione('readwrite', (s) => s.put(valore, chiave));
  } catch {
    if (globalThis.localStorage) localStorage.setItem(chiaveLocale(chiave), JSON.stringify(valore));
    else memoria.set(chiave, JSON.stringify(valore));
  }
}

/** Chiede a iOS di non cancellare i dati dell'app quando serve spazio. */
export async function chiediPersistenza() {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
