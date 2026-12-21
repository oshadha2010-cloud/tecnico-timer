/* luoghi.js — dove si lavora: un'azienda dell'elenco (riconosciuta col GPS) oppure un tipo fisso
 * (in viaggio, ufficio, da remoto, da un privato, altro).
 *
 * Ogni tratto di lavoro porta il suo luogo: { tipo, id?, nome }. Il nome è fotografato nel tratto,
 * così resoconti e PDF restano giusti anche se l'azienda poi cambia nome o sparisce dall'elenco.
 * L'elenco delle aziende sta in luoghi.json (copiato da Repair Timer con ./bin/tecnico-timer aziende,
 * più quelle create dall'app). Tutto qui dentro è puro, per i test.
 */

import { conteggio, trattiDi } from './orario.js';

/** I tipi fissi, nell'ordine in cui si propongono. `nome` è quello che si legge nei resoconti. */
export const TIPI = [
  { tipo: 'viaggio', nome: 'In viaggio', icona: 'auto' },
  { tipo: 'ufficio', nome: 'Ufficio / laboratorio', icona: 'palazzo' },
  { tipo: 'remoto', nome: 'Da remoto', icona: 'casa' },
  { tipo: 'privato', nome: 'Da un privato', icona: 'persona', conNome: true },
  { tipo: 'altro', nome: 'Altro', icona: 'puntini', conNome: true },
];
const PER_TIPO = new Map(TIPI.map((t) => [t.tipo, t]));
export const tipoDi = (tipo) => PER_TIPO.get(tipo) || null;

export const normale = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Un luogo per un tipo fisso; per privato/altro il nome scritto (es. «Sig. Rossi»). */
export function luogoTipo(tipo, nome = '') {
  const t = tipoDi(tipo);
  if (!t) return null;
  const n = String(nome || '').trim().slice(0, 80);
  return { tipo, nome: t.conNome && n ? n : t.nome };
}

/** Il luogo di un tratto per un'azienda dell'elenco. */
export const luogoAzienda = (az) => (az ? { tipo: 'azienda', id: String(az.id), nome: String(az.nome || az.id) } : null);

/** Lettura difensiva del luogo di un tratto (anche da file corretti a mano). */
export function normalizzaLuogo(l) {
  if (!l || typeof l !== 'object') return null;
  const tipo = String(l.tipo || '');
  if (tipo === 'azienda') {
    if (!l.id) return null;
    return { tipo, id: String(l.id), nome: String(l.nome || l.id).slice(0, 120) };
  }
  if (!PER_TIPO.has(tipo)) return null;
  const nome = String(l.nome || PER_TIPO.get(tipo).nome).slice(0, 120);
  return { tipo, nome };
}

/** Due tratti sono nello stesso luogo? (per unire tratti che si toccano) */
export const chiaveLuogo = (l) => (l ? (l.tipo === 'azienda' ? `azienda:${l.id}` : `${l.tipo}:${normale(l.nome)}`) : '');
export const stessoLuogo = (a, b) => chiaveLuogo(a) === chiaveLuogo(b);

/** Testo del luogo: «Officina Uno», «In viaggio», «Sig. Rossi (privato)». Vuoto se non scelto. */
export function testoLuogo(l) {
  if (!l) return '';
  if (l.tipo === 'privato' && l.nome !== tipoDi('privato').nome) return `${l.nome} (privato)`;
  return l.nome || tipoDi(l.tipo)?.nome || '';
}

export const iconaLuogo = (l) => (l?.tipo === 'azienda' ? 'palazzo' : tipoDi(l?.tipo)?.icona || 'pin');

/** Posizione GPS da tenere nel tratto: arrotondata (5 decimali ≈ 1 m) e solo se ha senso. */
export function posizioneDaTenere(p, ora = Date.now(), maxEta = 10 * 60 * 1000) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;
  if (Number.isFinite(p.quando) && ora - p.quando > maxEta) return null;
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  return { lat: r5(p.lat), lon: r5(p.lon), acc: Number.isFinite(p.acc) ? Math.round(p.acc) : null };
}

export function normalizzaPosizione(p) {
  if (!p || typeof p !== 'object') return null;
  const lat = Number(p.lat), lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const acc = Number(p.acc);
  return { lat, lon, acc: Number.isFinite(acc) ? Math.round(acc) : null };
}

/**
 * Un'azienda dell'elenco (luoghi.json), con i tipi rimessi in riga. I campi in più restano, compreso
 * `posizioneTolta` (true dopo «Togli posizione» nella scheda: ./bin/tecnico-timer aziende allora
 * non ci ricopia la posizione di Repair Timer; torna false o sparisce quando si salva una posizione).
 */
export function normalizzaAzienda(a) {
  if (!a || typeof a !== 'object' || !a.id || !String(a.nome || '').trim()) return null;
  const num = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
  return {
    ...a,
    id: String(a.id),
    nome: String(a.nome).trim(),
    alias: Array.isArray(a.alias) ? a.alias.map(String) : [],
    lat: num(a.lat),
    lon: num(a.lon),
    raggio: num(a.raggio),
    precisione: num(a.precisione),
    ...('posizioneTolta' in a ? { posizioneTolta: a.posizioneTolta === true } : {}),
  };
}

export function corrisponde(az, q) {
  if (!q) return true;
  return [az.nome, az.id, ...(az.alias || [])].some((x) => normale(x).includes(q));
}

/**
 * Ore per luogo in un gruppo di giornate: [{ chiave, luogo, minuti, extra, giorni }], dal più lavorato.
 * I tratti senza luogo finiscono sotto «Luogo non indicato». Lo straordinario di ogni tratto si
 * conta da solo: la somma per luogo torna con il totale della giornata.
 */
export function perLuogo(giornate, cfg) {
  const mappa = new Map();
  for (const g of giornate) {
    for (const seg of g.segmenti || []) {
      const l = seg.luogo || null;
      const chiave = chiaveLuogo(l) || 'nessuno';
      if (!mappa.has(chiave)) mappa.set(chiave, { chiave, luogo: l, minuti: 0, extra: 0, giorni: new Set() });
      const c = conteggio(trattiDi([seg]), cfg);
      const v = mappa.get(chiave);
      v.minuti += c.totale;
      v.extra += c.extra;
      v.giorni.add(g.data);
    }
  }
  return [...mappa.values()]
    .map((v) => ({ ...v, giorni: v.giorni.size }))
    .sort((a, b) => b.minuti - a.minuti || testoLuogo(a.luogo).localeCompare(testoLuogo(b.luogo), 'it'));
}
