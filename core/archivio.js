/* archivio.js — il database, come file JSON nel repository privato su GitHub.
 *
 *   giornate/<anno>.json          le giornate di lavoro: tratti lavorati, ore, straordinario, importo
 *   stato.json                    il timer acceso adesso e la prossima domanda (lo legge chi manda le notifiche)
 *   luoghi.json                   l'elenco delle aziende (da Repair Timer e create dall'app), con la posizione GPS
 *   spese/<anno>.json             le spese extra di ogni giorno (una voce: importo e nota), separate dagli straordinari
 *   notifiche/iscrizioni.json     i telefoni che ricevono le notifiche
 *   notifiche/registro.json       le notifiche mandate (lo scrive GitHub Actions, l'app lo legge soltanto)
 *
 * I file a lista (giornate, spese, luoghi, iscrizioni) possono avere anche `tolte`: le voci tolte
 * di recente, { id: quando }, perché una modifica più vecchia arrivata dopo non le faccia ricomparire.
 *
 * Sul telefono si tiene l'ultima copia letta di ogni file (remoto) più una coda di operazioni
 * non ancora inviate. Quello che si vede è sempre copia + coda: così l'app funziona senza
 * rete e niente si perde. Tutto qui dentro è puro, per poterlo verificare coi test.
 */

import { dataIt, hMM } from './calcoli.js';
import { normalizzaAzienda, normalizzaLuogo, normalizzaPosizione } from './luoghi.js';
import { idSpesa, messaggioSpese, normalizzaSpesa, percorsoSpese, reSpese } from './spese.js';
import { conteggio, importoExtra, trattiDi } from './orario.js';

export const FILE_STATO = 'stato.json';
export const FILE_LUOGHI = 'luoghi.json';
export const FILE_ISCRIZIONI = 'notifiche/iscrizioni.json';
export const FILE_REGISTRO = 'notifiche/registro.json';
const RE_GIORNATE = /^giornate\/(\d{4})\.json$/;

export const percorsoGiornata = (rec) => `giornate/${String(rec.data).slice(0, 4)}.json`;
export const idGiornata = (data) => `g${data}`;

export function tipoFile(path) {
  if (RE_GIORNATE.test(path)) return 'giornate';
  if (reSpese.test(path)) return 'spese';
  if (path === FILE_STATO) return 'stato';
  if (path === FILE_LUOGHI) return 'luoghi';
  if (path === FILE_ISCRIZIONI) return 'iscrizioni';
  if (path === FILE_REGISTRO) return 'registro';
  return null;
}

export function fileVuoto(path) {
  const tipo = tipoFile(path);
  if (tipo === 'giornate') return { versione: 1, anno: Number(RE_GIORNATE.exec(path)[1]), giornate: [] };
  if (tipo === 'spese') return { versione: 1, anno: Number(reSpese.exec(path)[1]), spese: [] };
  if (tipo === 'stato') return { versione: 1, timer: null, modificato: '' };
  if (tipo === 'iscrizioni') return { versione: 1, iscrizioni: [] };
  if (tipo === 'luoghi') return { versione: 1, luoghi: [] };
  return { versione: 1, inviate: [] };
}

export const nuovoId = (prefisso = 'i') =>
  `${prefisso}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const copia = (x) => JSON.parse(JSON.stringify(x));
const oggettoSemplice = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** I file a lista: il nome del campo con l'elenco è quello del tipo. */
export const TIPI_LISTA = ['giornate', 'spese', 'luoghi', 'iscrizioni'];

/**
 * Un istante per «vince l'ultima modifica»: solo ISO (AAAA-MM-GGTHH:MM…). Una data scritta a mano
 * in un altro formato («21/12/2026») vale come assente, altrimenti nel confronto tra testi
 * sembrerebbe più recente di tutto e bloccherebbe per sempre correzioni e «Togli».
 */
const RE_ISTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
export const istante = (x) => (RE_ISTANTE.test(String(x ?? '')) ? String(x) : '');

/** Le voci tolte restano segnate (lapidi) per 400 giorni, poi si dimenticano. */
const VITA_LAPIDI_MS = 400 * 24 * 60 * 60 * 1000;

/**
 * L'identità di un record nel suo file. Per le spese è la data (una voce al giorno): una riga
 * copiata a mano con l'id di un altro giorno resta del suo giorno.
 */
const chiaveRecord = (tipo, r) => (tipo === 'spese' ? idSpesa(r?.data) : r?.id);
const chiaveOp = (tipo, op) => (tipo === 'spese' && op.record?.data ? idSpesa(op.record.data) : op.id);

/**
 * Applica al contenuto di un file le operazioni in coda che lo riguardano, senza toccarlo.
 * Operazione: { path, id, azione: 'metti'|'togli', record?, quando, base? }.
 *
 * Vince l'ultima modifica: se nel file c'è già una versione più recente del record
 * (cambiata da un altro dispositivo dopo la nostra), l'operazione si lascia perdere.
 * Nei file a lista un «togli» lascia una lapide in un campo a parte, `tolte: { id: quando }`
 * (mai dentro l'elenco: la versione 1.0.0 dell'app e le notifiche la leggerebbero come una voce):
 * un «metti» più vecchio della lapide si lascia perdere (non resuscita la voce tolta dopo),
 * uno più recente la toglie.
 * `base` (facoltativa): il `modificato` del record su cui si è deciso l'operazione; se nel file
 * il record nel frattempo è cambiato (o non c'è più), l'operazione si lascia perdere.
 *
 * Resta pura e tollerante (la usa anche vista() a ogni disegno): le operazioni lasciate perdere
 * si possono raccogliere in `scarti` ({ op, motivo: 'recente'|'tolta'|'cambiata' }).
 */
export function applica(path, dati, ops, { scarti = null, ora = Date.now() } = {}) {
  const tipo = tipoFile(path);
  if (!tipo || tipo === 'registro') return dati;
  const base = oggettoSemplice(dati) ? copia(dati) : fileVuoto(path);

  if (tipo === 'stato') {
    for (const op of ops) {
      if (op.path !== path) continue;
      // scritto da questa versione (con luoghi e spese): l'import dal Mac aspetta questo segno, perché
      // la versione 1.0.0 riscrivendo una giornata ne toglierebbe i luoghi
      base.versioneDati = 2;
      if (op.id === 'promemoria') {
        // impostazioni del promemoria serale delle spese: un record a sé, non tocca il timer
        if (istante(base.promemoria?.modificato) > String(op.quando || '')) continue;
        base.promemoria = op.record ?? null;
        continue;
      }
      if (istante(base.modificato) > String(op.quando || '')) continue;
      base.timer = op.azione === 'togli' ? null : (op.record ?? null);
      base.modificato = op.quando;
      if (op.evento) base.evento = op.evento;
    }
    return base;
  }

  const lista = Array.isArray(base[tipo]) ? base[tipo].filter((r) => r && typeof r === 'object') : [];
  const scarta = (op, motivo) => { if (scarti) scarti.push({ op, motivo }); };
  const limite = new Date(ora - VITA_LAPIDI_MS).toISOString();
  const tolte = Object.create(null); // gli id vengono dal file: niente prototipo da sporcare
  for (const [id, quando] of Object.entries(oggettoSemplice(base.tolte) ? base.tolte : {})) {
    if (istante(quando) && quando >= limite) tolte[id] = quando;
  }
  for (const op of ops) {
    if (op.path !== path) continue;
    const id = chiaveOp(tipo, op);
    const quando = istante(op.quando);
    const trovati = [];
    lista.forEach((r, i) => { if (chiaveRecord(tipo, r) === id) trovati.push(i); });
    const rif = trovati.length ? lista[trovati[0]] : null; // quello che si vede nell'app
    if ('base' in op && (!rif || String(rif.modificato ?? '') !== String(op.base ?? ''))) { scarta(op, 'cambiata'); continue; }
    if (rif && istante(rif.modificato) > String(op.quando || '')) { scarta(op, 'recente'); continue; }
    if (op.azione === 'togli') {
      for (const i of trovati.reverse()) lista.splice(i, 1);
      if (quando && !(tolte[id] >= quando)) tolte[id] = quando;
    } else if (op.record) {
      if (tolte[id] && !(quando > tolte[id])) { scarta(op, 'tolta'); continue; }
      delete tolte[id];
      // i doppioni dello stesso record (righe copiate a mano) se ne vanno: ne resta uno, quello nuovo
      for (const i of trovati.slice(1).reverse()) lista.splice(i, 1);
      if (trovati.length) lista[trovati[0]] = op.record;
      else lista.push(op.record);
    }
  }
  base[tipo] = tipo === 'giornate' || tipo === 'spese'
    ? lista.sort((a, b) => String(a.data).localeCompare(String(b.data)))
    : lista.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  if (Object.keys(tolte).length) base.tolte = Object.fromEntries(Object.entries(tolte).sort(([a], [b]) => a.localeCompare(b)));
  else delete base.tolte;
  return base;
}

/** Perché un'operazione non è arrivata su GitHub (per l'esito della sincronizzazione). */
export function messaggioScarto(path, op, motivo) {
  const tipo = tipoFile(path);
  const giorno = (pref) => dataIt(op.record?.data || String(op.id || '').slice(pref));
  const cosa = tipo === 'spese' ? `Spese extra del ${giorno(1)}`
    : tipo === 'giornate' ? `Giornata del ${giorno(1)}`
      : tipo === 'luoghi' ? `Azienda «${op.record?.nome || op.id}»`
        : tipo === 'iscrizioni' ? 'Iscrizione alle notifiche' : path;
  const fatto = op.azione === 'togli' ? 'non tolta' : 'non salvata';
  if (motivo === 'cambiata') return `${cosa}: non aggiornata, nel frattempo è cambiata (o è stata tolta) su un altro dispositivo. Controlla e ripeti.`;
  if (motivo === 'tolta') return `${cosa}: ${fatto}, era stata tolta più tardi su un altro dispositivo. Se serve, inseriscila di nuovo.`;
  return `${cosa}: ${fatto}, su GitHub c'è una modifica più recente (da un altro dispositivo o a mano). Controlla e ripeti.`;
}

/** Mette un'operazione in coda: una sola per record e file, l'ultima vince. */
export const accoda = (ops, op) => [...ops.filter((o) => !(o.path === op.path && o.id === op.id)), op];

export const opSalvaGiornata = (rec) =>
  ({ path: percorsoGiornata(rec), id: rec.id, azione: 'metti', record: rec, quando: rec.modificato });

export const opEliminaGiornata = (rec, quando = new Date().toISOString()) =>
  ({ path: percorsoGiornata(rec), id: rec.id, azione: 'togli', quando });

/** Il timer (o null quando è fermo) nel file letto da chi manda le notifiche. */
export const opStato = (timer, evento, quando = new Date().toISOString()) =>
  ({ path: FILE_STATO, id: 'timer', azione: 'metti', record: timer, quando, evento });

/** Impostazioni del promemoria serale delle spese, in stato.json (le legge GitHub Actions). */
export const opPromemoria = (attivo, ora, quando = new Date().toISOString()) =>
  ({ path: FILE_STATO, id: 'promemoria', azione: 'metti', record: { attivo: !!attivo, ora, modificato: quando }, quando });

/** Le spese si riconoscono dalla data (una voce al giorno): l'id è sempre s<data>. */
export const opSalvaSpesa = (rec) =>
  ({ path: percorsoSpese(rec.data), id: idSpesa(rec.data), azione: 'metti', record: { ...rec, id: idSpesa(rec.data) }, quando: rec.modificato });

export const opEliminaSpesa = (rec, quando = new Date().toISOString()) =>
  ({ path: percorsoSpese(rec.data), id: idSpesa(rec.data), azione: 'togli', quando });

export const opSalvaLuogo = (rec) =>
  ({ path: FILE_LUOGHI, id: rec.id, azione: 'metti', record: rec, quando: rec.modificato });

export const opEliminaLuogo = (id, quando = new Date().toISOString()) =>
  ({ path: FILE_LUOGHI, id, azione: 'togli', quando });

export const opIscrizione = (rec) =>
  ({ path: FILE_ISCRIZIONI, id: rec.id, azione: 'metti', record: rec, quando: rec.modificato });

export const opTogliIscrizione = (id, quando = new Date().toISOString()) =>
  ({ path: FILE_ISCRIZIONI, id, azione: 'togli', quando });

/* ─────────────────────────────────────────────────── lettura difensiva */

const numOppure = (v, altrimenti) => {
  if (v === null || v === undefined || v === '') return altrimenti;
  const n = Number(v);
  return Number.isFinite(n) ? n : altrimenti;
};

const RE_LOCALE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/**
 * Ricalcola ore e importo di una giornata dai suoi tratti, con l'orario dato.
 * La tariffa resta quella fotografata nella giornata: cambiarla dopo non riscrive il passato.
 */
export function calcolaGiornata(rec, cfg) {
  const c = conteggio(trattiDi(rec.segmenti), cfg);
  return {
    ...rec,
    minuti: c.totale,
    minutiOrdinari: c.ordinario,
    minutiExtra: c.extra,
    importo: importoExtra(c.extra, rec.tariffa),
  };
}

/** I file si possono correggere anche a mano su GitHub: qui si rimettono in riga i tipi. */
export function normalizzaGiornata(r) {
  if (!r || typeof r !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.data))) return null;
  const segmenti = (Array.isArray(r.segmenti) ? r.segmenti : [])
    .filter((s) => s && RE_LOCALE.test(String(s.da)) && RE_LOCALE.test(String(s.a)) && String(s.a) > String(s.da))
    .map((s) => {
      const t = { da: String(s.da), a: String(s.a) };
      const luogo = normalizzaLuogo(s.luogo);
      const pos = normalizzaPosizione(s.pos);
      if (luogo) t.luogo = luogo;
      if (pos) t.pos = pos;
      return t;
    })
    .sort((x, y) => x.da.localeCompare(y.da));
  const minuti = Math.max(0, Math.round(numOppure(r.minuti, 0)));
  const extra = Math.max(0, Math.round(numOppure(r.minutiExtra, 0)));
  const tariffa = numOppure(r.tariffa, 0);
  return {
    ...r,
    id: String(r.id || idGiornata(r.data)),
    data: String(r.data),
    segmenti,
    minuti,
    minutiExtra: extra,
    minutiOrdinari: Math.max(0, Math.round(numOppure(r.minutiOrdinari, minuti - extra))),
    tariffa,
    importo: numOppure(r.importo, importoExtra(extra, tariffa)),
    note: String(r.note ?? ''),
    pagato: !!r.pagato,
    pagatoImporto: Number.isFinite(Number(r.pagatoImporto)) && r.pagatoImporto !== null && r.pagatoImporto !== '' ? Number(r.pagatoImporto) : null,
    chiusa: !!r.chiusa,
  };
}

/**
 * Tutto quello che l'app mostra: giornate = copia remota + coda; più stato, iscrizioni e
 * registro delle notifiche così come sono su GitHub (con la coda applicata).
 */
export function vista(remoto, ops) {
  const percorsi = new Set([...Object.keys(remoto || {}), ...(ops || []).map((o) => o.path)]);
  const giornate = [];
  const visti = new Set();
  let stato = null;
  let iscrizioni = [];
  let registro = [];
  let luoghi = [];
  const spese = [];
  const giorniSpese = new Set();
  for (const p of [...percorsi].sort()) {
    const tipo = tipoFile(p);
    if (!tipo) continue;
    const suoi = (ops || []).filter((o) => o.path === p);
    const dati = suoi.length ? applica(p, remoto?.[p]?.dati, suoi) : remoto?.[p]?.dati;
    if (!dati || typeof dati !== 'object') continue;
    if (tipo === 'stato') stato = dati;
    else if (tipo === 'iscrizioni') iscrizioni = Array.isArray(dati.iscrizioni) ? dati.iscrizioni.filter((x) => x?.id && x?.endpoint) : [];
    else if (tipo === 'luoghi') luoghi = (Array.isArray(dati.luoghi) ? dati.luoghi : []).map(normalizzaAzienda).filter(Boolean);
    else if (tipo === 'registro') registro = Array.isArray(dati.inviate) ? dati.inviate.filter((x) => x && typeof x === 'object') : [];
    else if (tipo === 'spese') {
      // una voce di un altro anno finita qui a mano non si mostra: salvarla o toglierla andrebbe nel file del suo anno
      const anno = `${reSpese.exec(p)[1]}-`;
      for (const r of Array.isArray(dati.spese) ? dati.spese : []) {
        const n = normalizzaSpesa(r);
        if (n && n.data.startsWith(anno) && !giorniSpese.has(n.data)) { giorniSpese.add(n.data); spese.push(n); }
      }
    } else {
      for (const r of Array.isArray(dati.giornate) ? dati.giornate : []) {
        const n = normalizzaGiornata(r);
        if (n && !visti.has(n.data)) { visti.add(n.data); giornate.push(n); }
      }
    }
  }
  giornate.sort((a, b) => b.data.localeCompare(a.data));
  luoghi.sort((a, b) => a.nome.localeCompare(b.nome, 'it', { sensitivity: 'base' }));
  spese.sort((a, b) => b.data.localeCompare(a.data));
  return { giornate, stato, iscrizioni, registro, luoghi, spese };
}

/** Messaggio del commit: si legge nella cronologia del repository. */
export function messaggioCommit(path, ops) {
  const tipo = tipoFile(path);
  const op = ops[ops.length - 1];
  if (tipo === 'stato') {
    if (op.id === 'promemoria') return `Promemoria spese: ${op.record?.attivo ? `alle ${op.record.ora}` : 'spento'}`;
    return `Timer: ${op.evento || (op.record ? 'aggiornato' : 'fermato')}`;
  }
  if (tipo === 'spese') return messaggioSpese(ops);
  if (tipo === 'luoghi') {
    if (ops.length > 1) return `${ops.length} luoghi aggiornati`;
    return op.azione === 'togli' ? 'Luoghi: tolto un luogo' : `Luogo: ${op.record?.nome || op.id}`;
  }
  if (tipo === 'iscrizioni') return op.azione === 'togli' ? 'Notifiche: tolto un dispositivo' : `Notifiche: ${op.record?.nome || 'dispositivo'} registrato`;
  if (ops.length === 1) {
    if (op.azione === 'togli') return `Giornata del ${dataIt(op.id.slice(1))}: tolta`;
    const r = op.record;
    return `Giornata del ${dataIt(r.data)}: ${hMM(r.minuti)} lavorate, straordinario ${hMM(r.minutiExtra)}`;
  }
  return `${ops.length} giornate aggiornate`;
}
