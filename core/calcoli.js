/* calcoli.js — tempi e importi di un intervento.
 * Funzioni pure: le usa l'app e le verificano i test. I soldi si contano in centesimi interi,
 * così 0,1 + 0,2 fa sempre 0,30 e i totali del resoconto tornano con la somma delle righe.
 */

export const due = (n) => String(n).padStart(2, '0');

/** "2026-09-24" nel fuso del telefono (toISOString darebbe il giorno UTC). */
export const isoData = (d = new Date()) =>
  `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;

/** "09:05" */
export const orario = (d = new Date()) => `${due(d.getHours())}:${due(d.getMinutes())}`;

/** "24/09/2026" */
export function dataIt(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
export const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
  'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

export function daIso(iso) {
  const [a, m, g] = String(iso).split('-').map(Number);
  return new Date(a, m - 1, g);
}

/** "mer 24 settembre" */
export function giornoLungo(iso) {
  const d = daIso(iso);
  return `${GIORNI[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESI[d.getMonth()]}`;
}

/** "settembre 2026" da "2026-09" */
export function nomeMese(chiave) {
  const [a, m] = String(chiave).split('-').map(Number);
  return `${MESI[m - 1] || '?'} ${a}`;
}

export function minutiDaOrario(hhmm) {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

export function orarioDaMinuti(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${due(Math.floor(m / 60))}:${due(m % 60)}`;
}

/** Minuti tra due orari; se la fine viene prima dell'inizio si è passata la mezzanotte. */
export function durataTra(inizio, fine) {
  const a = minutiDaOrario(inizio), b = minutiDaOrario(fine);
  if (a == null || b == null) return null;
  const d = b - a;
  return d < 0 ? d + 1440 : d;
}

/* ─────────────────────────────────────────────────────────── cronometro */

/** Il timer è fatto di istanti (ms), non di un contatore: sopravvive all'app chiusa e al riavvio. */
export function pausaMs(timer, ora = Date.now()) {
  let tot = 0;
  for (const p of timer?.pause || []) tot += Math.max(0, (p.a ?? ora) - p.da);
  return tot;
}

export function trascorsoMs(timer, ora = Date.now()) {
  if (!timer?.inizio) return 0;
  return Math.max(0, ora - timer.inizio - pausaMs(timer, ora));
}

export const inPausa = (timer) => {
  const p = timer?.pause;
  return !!p?.length && p[p.length - 1].a == null;
};

/** "02:35:07" */
export function cronometro(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${due(Math.floor(s / 3600))}:${due(Math.floor(s / 60) % 60)}:${due(s % 60)}`;
}

/* ─────────────────────────────────────────────────────────────── durate */

/** "2 h 35 min", "45 min", "3 h" */
export function durataUmana(min) {
  const m = Math.max(0, Math.round(min || 0));
  const h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** "2:35" — come si scrive su un rapportino */
export function hMM(min) {
  const m = Math.max(0, Math.round(min || 0));
  return `${Math.floor(m / 60)}:${due(m % 60)}`;
}

/**
 * Legge una durata scritta a mano. L'app mostra sempre come l'ha capita, quindi le regole
 * possono essere semplici: "2:35" e "2.35" = ore e minuti; "2,5" e "2.5" = ore decimali;
 * "2h35", "2h", "45m"; un numero nudo fino a 10 sono ore, oltre sono minuti ("90").
 */
export function minutiDaDurata(testo) {
  const s = String(testo ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/min$/, 'm');
  if (!s) return null;
  let m = /^(\d{1,3})(?::(\d{1,2})|\.(\d{2}))$/.exec(s);
  if (m) {
    const mi = +(m[2] ?? m[3]);
    return mi < 60 ? +m[1] * 60 + mi : null;
  }
  m = /^(\d{1,3})[.,](\d{1,2})$/.exec(s);
  if (m) return Math.round(parseFloat(`${m[1]}.${m[2]}`) * 60);
  m = /^(\d{1,3})h(?:(\d{1,2})m?)?$/.exec(s);
  if (m) return m[2] != null && +m[2] >= 60 ? null : +m[1] * 60 + (m[2] ? +m[2] : 0);
  m = /^(\d{1,4})m$/.exec(s);
  if (m) return +m[1];
  m = /^(\d{1,4})$/.exec(s);
  if (m) return +m[1] <= 10 ? +m[1] * 60 : +m[1];
  return null;
}

/** 2,58 (ore decimali, due cifre) */
export const oreDecimali = (min) => Math.round(((min || 0) / 60) * 100) / 100;

/**
 * Minuti da fatturare: per eccesso al passo (15 = quarto d'ora) e mai sotto il minimo.
 * Con passo 0 e minimo 0 restano i minuti esatti.
 */
export function arrotonda(min, passo = 0, minimo = 0) {
  let m = Math.max(0, Math.round(min || 0));
  if (passo > 0) m = Math.ceil(m / passo) * passo;
  if (minimo > 0 && m > 0 && m < minimo) m = minimo;
  return m;
}

/* ─────────────────────────────────────────────────────────────── importi */

export const centesimi = (euro) => Math.round((Number(euro) || 0) * 100);

/**
 * Numero scritto all'italiana: "45,90", "1.234,50", "45.9", " 20 € ".
 * Il punto delle migliaia vale solo con un primo gruppo senza zero davanti: "0.500" è 0,5, non 500.
 */
export function numeroIt(testo) {
  let s = String(testo ?? '').trim().replace(/[\s€]/g, '');
  if (!s) return null;
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  if (!/^-?\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Totale di una riga di materiale in centesimi (quantità × prezzo unitario). */
export const rigaMaterialeC = (m) =>
  m && m.prezzo != null ? Math.round((Number(m.qta) || 0) * centesimi(m.prezzo)) : 0;

/**
 * Importi di un intervento, IVA esclusa. Tariffa e chiamata sono quelle fotografate
 * nell'intervento al salvataggio: cambiare il listino dopo non riscrive il passato.
 */
export function importi(rec) {
  const minuti = rec?.minutiFatturati ?? rec?.minuti ?? 0;
  const manodoperaC = Math.round((minuti * centesimi(rec?.tariffa)) / 60);
  const chiamataC = centesimi(rec?.chiamata);
  const materialiC = (rec?.materiali || []).reduce((t, m) => t + rigaMaterialeC(m), 0);
  return {
    manodopera: manodoperaC / 100,
    chiamata: chiamataC / 100,
    materiali: materialiC / 100,
    totale: (manodoperaC + chiamataC + materialiC) / 100,
  };
}

const formatoEuro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const formatoNumero = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });

/** "1.234,50 €" */
export const euro = (n) => formatoEuro.format(Number(n) || 0);

/** "2,5" */
export const numero = (n) => formatoNumero.format(Number(n) || 0);

/** Da un nome a un identificativo, con le stesse regole di repair-site (così coincide col nodo sul Mac). */
const PAROLE_VUOTE = new Set(['srl', 's.r.l', 'srls', 'spa', 's.p.a', 'snc', 'sas', 'sdf', 'ditta', 'azienda', 'soc', 'coop', 'srl.']);
export function slug(nome) {
  const s = String(nome ?? '')
    .normalize('NFKD')
    .replace(/[^\x00-\x7f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ');
  return s.split(/\s+/).filter((t) => t && !PAROLE_VUOTE.has(t)).join('-') || 'azienda';
}
