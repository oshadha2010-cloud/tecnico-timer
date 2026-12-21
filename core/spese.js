/* spese.js — le spese extra del giorno (autostrada, benzina, mangiare… tutto in una voce sola).
 *
 *   spese/<anno>.json   { versione: 1, anno, spese: [{ id: 's<data>', data, importo, nota, rimborsata, creato, modificato }],
 *                         tolte?: { 's<data>': '<quando ISO>' } }   (le voci tolte: vedi applica in archivio.js)
 *
 * Una voce per giorno, con l'importo e una nota facoltativa («autostrada + benzina + pranzo»).
 * Importo 0 = «quel giorno nessuna spesa»: conta come segnato, così il promemoria serale tace.
 * Sta in un file a parte, non dentro la giornata: così il timer che salva la giornata e la spesa
 * scritta nello stesso momento non si pestano i piedi, e c'è anche per un giorno senza lavoro.
 * Tutto qui dentro è puro, per i test. I soldi si sommano in centesimi interi.
 */

import { centesimi, dataIt, numeroIt } from './calcoli.js';

const RE_SPESE = /^spese\/(\d{4})\.json$/;
export const reSpese = RE_SPESE;
export const percorsoSpese = (data) => `spese/${String(data).slice(0, 4)}.json`;
export const idSpesa = (data) => `s${data}`;
export const MAX_SPESA = 5000;

/** "27,50" → 27.5; "0" → 0; vuoto, negativo, sopra 5.000 € o illeggibile → null. Al centesimo. */
export function leggiImporto(testo) {
  const n = numeroIt(testo);
  if (n == null || n < 0 || n > MAX_SPESA) return null;
  return centesimi(n) / 100;
}

/** Importo letto dal file: numero, o testo all'italiana («27,50», «1.234,50»). Illeggibile o negativo → null. */
function importoDaFile(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? numeroIt(v) : null;
  return n != null && Number.isFinite(n) && n >= 0 ? centesimi(n) / 100 : null;
}

/**
 * Lettura difensiva (i file si possono correggere a mano su GitHub). Una voce al giorno: l'id è
 * sempre s<data>, anche se nel file ne ha un altro (riga copiata e cambiata a mano). Un importo
 * illeggibile scarta la voce: il giorno torna «non inserito» e il promemoria lo ricorda,
 * invece di diventare in silenzio «nessuna spesa».
 */
export function normalizzaSpesa(r) {
  if (!r || typeof r !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.data))) return null;
  const importo = importoDaFile(r.importo);
  if (importo == null) return null;
  return {
    ...r,
    id: idSpesa(r.data),
    data: String(r.data),
    importo,
    nota: String(r.nota ?? '').slice(0, 200),
    rimborsata: importo > 0 && !!r.rimborsata,
  };
}

/**
 * Impostazioni del promemoria serale lette da stato.json (assenti = acceso alle 21:00).
 * Stessa logica di notifiche/promemoria.js, che resta senza import perché viene copiato da solo
 * nel repository dei dati: se si cambia qui, va cambiato anche lì.
 */
export const ORA_PROMEMORIA = '21:00';
const RE_ORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export function impostazioniPromemoria(stato) {
  const p = stato?.promemoria;
  return { attivo: p?.attivo !== false, ora: RE_ORA.test(String(p?.ora || '')) ? p.ora : ORA_PROMEMORIA };
}

/** La voce di quel giorno (anche «nessuna spesa»), o null. */
export const spesaDel = (spese, data) => (spese || []).find((x) => x && x.data === data) || null;
/** Per quel giorno c'è già qualcosa (una spesa o «nessuna spesa»)? Allora il promemoria tace. */
export const giornoSegnato = (spese, data) => !!spesaDel(spese, data);
/** Solo le voci con un importo. */
export const conImporto = (spese) => (spese || []).filter((x) => x && x.importo > 0);
export const delMeseSpese = (spese, mese) => conImporto(spese).filter((x) => x.data.startsWith(mese));

/** Totali in euro (sommati in centesimi): totale, rimborsate, da rimborsare, giorni con spese. */
export function sommeSpese(spese) {
  const lista = conImporto(spese);
  let totC = 0;
  let rimbC = 0;
  for (const x of lista) {
    const c = centesimi(x.importo);
    totC += c;
    if (x.rimborsata) rimbC += c;
  }
  return { giorni: lista.length, totale: totC / 100, totaleC: totC, rimborsate: rimbC / 100, daRimborsare: (totC - rimbC) / 100 };
}

const euroBreve = (n) => `${(centesimi(n) / 100).toFixed(2).replace('.', ',')} €`;

/** "27,50 € (autostrada + pranzo)" · "nessuna" */
export function testoSpesa(x) {
  if (!x) return '';
  if (!(x.importo > 0)) return 'nessuna';
  return `${euroBreve(x.importo)}${x.nota ? ` (${x.nota})` : ''}`;
}

/** Messaggio del commit per le spese. */
export function messaggioSpese(ops) {
  const op = ops[ops.length - 1];
  if (ops.length > 1) return `Spese extra: ${ops.length} giorni aggiornati`;
  const data = op.record?.data || String(op.id).slice(1);
  if (op.azione === 'togli') return `Spese extra del ${dataIt(data)}: tolte`;
  return `Spese extra del ${dataIt(data)}: ${testoSpesa(op.record)}`;
}
