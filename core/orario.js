/* orario.js — orario di lavoro, festivi, straordinari e domande «stai ancora lavorando?».
 *
 * Straordinario = tempo lavorato FUORI dalle fasce dell'orario ordinario:
 *   lunedì–venerdì 09:00–12:00 e 14:00–19:00, sabato 09:00–12:00,
 *   domenica e festivi nazionali (in priorità sull'orario del giorno): tutto straordinario.
 *   Tutto il resto del tempo è straordinario. Un interruttore nelle impostazioni toglie la regola dei festivi.
 * Tutto puro (niente DOM, niente rete): lo usano l'app, lo script delle notifiche e i test.
 * Gli orari sono sempre ora locale del telefono.
 */

import { due, isoData } from './calcoli.js';

const MIN = 60000;
const GIORNO = 24 * 60 * MIN;

/** Fasce in minuti dalla mezzanotte, per giorno della settimana (0 = domenica). */
export const FASCE_PREDEFINITE = [
  [], // domenica
  [[540, 720], [840, 1140]],
  [[540, 720], [840, 1140]],
  [[540, 720], [840, 1140]],
  [[540, 720], [840, 1140]],
  [[540, 720], [840, 1140]],
  [[540, 720]], // sabato
];

export const NOMI_GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/* ─────────────────────────────────────────────────────────── festivi */

/** Domenica di Pasqua (calendario gregoriano, algoritmo di Meeus/Jones/Butcher). */
export function pasqua(anno) {
  const a = anno % 19, b = Math.floor(anno / 100), c = anno % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mese = Math.floor((h + l - 7 * m + 114) / 31), giorno = ((h + l - 7 * m + 114) % 31) + 1;
  return `${anno}-${due(mese)}-${due(giorno)}`;
}

const FESTIVI_FISSI = {
  '01-01': 'Capodanno', '01-06': 'Epifania', '04-25': 'Festa della Liberazione', '05-01': 'Festa del Lavoro',
  '06-02': 'Festa della Repubblica', '08-15': 'Ferragosto', '11-01': 'Ognissanti', '12-08': 'Immacolata',
  '12-25': 'Natale', '12-26': 'Santo Stefano',
};

/**
 * Legge i giorni festivi in più (es. il patrono), all'italiana giorno/mese: "15/02, 8.9, 1-5"
 * → ["02-15", "09-08", "05-01"]. Se un pezzo non si capisce (o il giorno non esiste) → null:
 * meglio dire «non chiaro» che perdere in silenzio un festivo.
 */
export function leggiAltriFestivi(testo) {
  const out = [];
  const GIORNI_MESE = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (const pezzo of String(testo || '').split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d{1,2})[/.-](\d{1,2})$/.exec(pezzo);
    if (!m) return null;
    const g = +m[1], me = +m[2];
    if (me < 1 || me > 12 || g < 1 || g > GIORNI_MESE[me - 1]) return null;
    out.push(`${due(me)}-${due(g)}`);
  }
  return [...new Set(out)];
}

export const testoAltriFestivi = (lista) => (lista || []).map((x) => `${x.slice(3)}/${x.slice(0, 2)}`).join(', ');

/** Nome del festivo di quel giorno ("Natale", "Lunedì dell'Angelo"…) o null. */
export function festivo(iso, altri = []) {
  const md = String(iso).slice(5, 10);
  if (FESTIVI_FISSI[md]) return FESTIVI_FISSI[md];
  const anno = Number(String(iso).slice(0, 4));
  const p = pasqua(anno);
  if (iso === p) return 'Pasqua';
  const [a, m, g] = p.split('-').map(Number);
  if (iso === isoData(new Date(a, m - 1, g + 1))) return 'Lunedì dell\'Angelo';
  if ((altri || []).includes(md)) return 'Festivo';
  return null;
}

/* ─────────────────────────────────────────────────────────── orario */

/** La configurazione dell'orario con i valori predefiniti dove manca qualcosa. */
export function configOrario(c = {}) {
  return {
    fasce: Array.isArray(c.fasce) && c.fasce.length === 7 ? c.fasce : FASCE_PREDEFINITE,
    festivi: c.festivi !== false, // festivo = tutto straordinario, anche se cade in settimana
    altriFestivi: Array.isArray(c.altriFestivi) ? c.altriFestivi : [],
    intervalloMin: Number(c.intervalloMin) > 0 ? Number(c.intervalloMin) : 60,
    avviso12h: c.avviso12h !== false,
    sogliaOre: Number(c.sogliaOre) > 0 ? Number(c.sogliaOre) : 12,
  };
}

/** Le fasce ordinarie di un giorno ("2026-12-21"): vuote la domenica e nei festivi. */
export function fasceDelGiorno(iso, cfg = {}) {
  const c = configOrario(cfg);
  if (c.festivi && festivo(iso, c.altriFestivi)) return [];
  const [a, m, g] = String(iso).split('-').map(Number);
  return (c.fasce[new Date(a, m - 1, g).getDay()] || []).filter((f) => Array.isArray(f) && f[1] > f[0]);
}

/** "09:00–12:00, 14:00–19:00" oppure "tutto straordinario". */
export function testoFasce(fasce) {
  if (!fasce?.length) return 'tutto straordinario';
  return fasce.map(([a, b]) => `${hm(a)}–${hm(b)}`).join(', ');
}

const hm = (min) => `${due(Math.floor(min / 60))}:${due(min % 60)}`;

/** Legge "9-12 14-19", "09:00-12:30, 14:00-18:00", "" (= niente) → fasce ordinate. null se non si capisce. */
export function leggiFasce(testo) {
  const t = String(testo || '').trim().toLowerCase();
  if (!t || /^(nessun|niente|riposo|chiuso|-)/.test(t)) return [];
  const fasce = [];
  const re = /(\d{1,2})(?:[:.](\d{2}))?\s*[-–—]\s*(\d{1,2})(?:[:.](\d{2}))?/g;
  let m;
  let resto = t;
  while ((m = re.exec(t))) {
    const a = +m[1] * 60 + (+m[2] || 0), b = +m[3] * 60 + (+m[4] || 0);
    if (+m[1] > 23 || +m[3] > 24 || (m[2] && +m[2] > 59) || (m[4] && +m[4] > 59) || b <= a || b > 1440) return null;
    fasce.push([a, b]);
    resto = resto.replace(m[0], '');
  }
  if (!fasce.length || /\d/.test(resto)) return null;
  fasce.sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < fasce.length; i++) if (fasce[i][0] < fasce[i - 1][1]) return null;
  return fasce;
}

/* ─────────────────────────────────────────────────────── istanti */

/** "2026-12-21T06:00" → ms, ora locale. */
export function msDaLocale(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s || ''));
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}

/** ms → "2026-12-21T06:00", ora locale (i secondi si buttano: si conta al minuto). */
export function localeDaMs(ms) {
  const d = new Date(ms);
  return `${isoData(d)}T${due(d.getHours())}:${due(d.getMinutes())}`;
}

/** Al minuto intero (per difetto). */
export const alMinuto = (ms) => Math.floor(ms / MIN) * MIN;

const mezzanotte = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const mezzanotteDopo = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };
const msFascia = (giornoMs, min) => { const d = new Date(giornoMs); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(min / 60), min % 60).getTime(); };

/** Le fasce ordinarie di quel giorno come intervalli [da, a) in ms. */
function intervalliOrdinari(giornoMs, cfg) {
  return fasceDelGiorno(isoData(new Date(giornoMs)), cfg).map(([a, b]) => [msFascia(giornoMs, a), msFascia(giornoMs, b)]);
}

/** true se in quell'istante si è dentro l'orario ordinario. */
export function inOrario(ms, cfg) {
  return intervalliOrdinari(mezzanotte(ms), cfg).some(([a, b]) => ms >= a && ms < b);
}

/* ─────────────────────────────────────────────────────── conteggi */

/**
 * Ordinario e straordinario di una lista di tratti [{da, a}] in ms.
 * Un tratto che passa la mezzanotte si conta con l'orario di ciascun giorno.
 * @returns {{totale:number, ordinario:number, extra:number}} minuti interi (extra = totale − ordinario)
 */
export function conteggio(tratti, cfg) {
  let totale = 0, ordinario = 0;
  for (const { da, a } of tratti || []) {
    if (!(a > da)) continue;
    totale += a - da;
    for (let g = mezzanotte(da); g < a; g = mezzanotteDopo(g)) {
      for (const [x, y] of intervalliOrdinari(g, cfg)) {
        const sopra = Math.min(a, y) - Math.max(da, x);
        if (sopra > 0) ordinario += sopra;
      }
    }
  }
  const tot = Math.round(totale / MIN);
  const ord = Math.min(tot, Math.round(ordinario / MIN));
  return { totale: tot, ordinario: ord, extra: tot - ord };
}

/** I tratti di una giornata salvata ({segmenti:[{da:"…T06:00", a:"…T12:00"}]}) in ms. */
export const trattiDi = (segmenti) => (segmenti || [])
  .map((s) => ({ da: msDaLocale(s.da), a: msDaLocale(s.a) }))
  .filter((t) => Number.isFinite(t.da) && Number.isFinite(t.a) && t.a > t.da);

/** Importo dello straordinario in euro (centesimi interi per non perdere soldi negli arrotondamenti). */
export function importoExtra(minutiExtra, tariffa) {
  const c = Math.round((Number(tariffa) || 0) * 100);
  return Math.round(((minutiExtra || 0) * c) / 60) / 100;
}

/* ──────────────────────────────────────────────────────── domande */

/** Prossima fine di una fascia ordinaria dopo l'istante `ms` (entro due settimane). */
export function prossimaFineTurno(ms, cfg) {
  for (let g = mezzanotte(ms), n = 0; n < 15; g = mezzanotteDopo(g), n++) {
    for (const [, b] of intervalliOrdinari(g, cfg)) if (b > ms) return b;
  }
  return null;
}

/**
 * Nello straordinario si chiede ogni tanto se si sta ancora lavorando, ma non al mattino
 * prima di attaccare: se hai avviato il timer alle 6, stai lavorando di sicuro.
 * "Sorvegliato" = dopo la fine di un turno di oggi, oppure in un giorno senza orario
 * (domenica, festivo), oppure dopo l'ultimo turno, oppure di notte con un timer partito
 * il giorno prima (lavoro oltre la mezzanotte).
 * @param {number} ms   istante dell'ultima conferma
 * @param {number} da   quando è partito il tratto in corso
 */
export function sorvegliato(ms, cfg, da = ms) {
  if (inOrario(ms, cfg)) return false;
  const fasce = intervalliOrdinari(mezzanotte(ms), cfg);
  if (!fasce.length) return true;
  if (fasce.some(([, b]) => b <= ms) || !fasce.some(([a]) => a > ms)) return true;
  return mezzanotte(da) !== mezzanotte(ms);
}

/**
 * Quando fare la prossima domanda «stai ancora lavorando?» e perché.
 * @param {object} t   { da: inizio del tratto in corso, inizio: quando è partito il timer (di base da),
 *                       confermato: ultima conferma (o l'avvio),
 *                       primaMin: minuti già lavorati oggi nei tratti chiusi, avvisato12h }
 * @returns {{quando:number, motivo:'fine-turno'|'ancora'|'soglia', testo:string}|null}
 */
export function prossimaDomanda(t, cfgIn) {
  const cfg = configOrario(cfgIn);
  const c = t.confermato ?? t.da;
  const candidati = [];

  const fine = prossimaFineTurno(c, cfg);
  if (fine != null) {
    const d = new Date(fine);
    candidati.push({ quando: fine, motivo: 'fine-turno', testo: `Sono le ${due(d.getHours())}:${due(d.getMinutes())}, è finito l'orario: stai ancora lavorando?` });
  }

  if (sorvegliato(c, cfg, t.inizio ?? t.da)) {
    const b = c + cfg.intervalloMin * MIN;
    // se nel frattempo comincia un turno, la domanda la farà la sua fine
    const inizioTurno = intervalliOrdinari(mezzanotte(c), cfg).concat(intervalliOrdinari(mezzanotteDopo(c), cfg))
      .map(([a]) => a).find((a) => a > c);
    if (!(inizioTurno != null && inizioTurno <= b)) {
      candidati.push({ quando: b, motivo: 'ancora', testo: 'Sei in straordinario: stai ancora lavorando?' });
    }
  }

  if (cfg.avviso12h && !t.avvisato12h) {
    const soglia = t.da + (cfg.sogliaOre * 60 - (t.primaMin || 0)) * MIN;
    if (soglia > c) candidati.push({ quando: soglia, motivo: 'soglia', testo: `Oggi hai superato ${cfg.sogliaOre} ore di lavoro: stai ancora lavorando?` });
  }

  if (!candidati.length) return null;
  candidati.sort((x, y) => x.quando - y.quando);
  return candidati[0];
}

/* ─────────────────────────────────────────────────────── testi */

/** In che parte della giornata sono: per la riga di stato del timer. */
export function situazione(ms, cfg) {
  const giorno = mezzanotte(ms);
  const iso = isoData(new Date(ms));
  const c = configOrario(cfg);
  const nomeFestivo = c.festivi ? festivo(iso, c.altriFestivi) : null;
  const fasce = intervalliOrdinari(giorno, cfg);
  const dentro = fasce.find(([a, b]) => ms >= a && ms < b);
  if (dentro) return { ordinario: true, testo: `Orario ordinario fino alle ${orarioMs(dentro[1])}` };
  if (!fasce.length) {
    const d = new Date(ms).getDay();
    return { ordinario: false, testo: nomeFestivo ? `${nomeFestivo}: tutto straordinario` : `${d === 0 ? 'Domenica' : NOMI_GIORNI[d]}: tutto straordinario` };
  }
  const dopo = fasce.find(([a]) => a > ms);
  return { ordinario: false, testo: dopo ? `Straordinario fino alle ${orarioMs(dopo[0])}` : 'Straordinario (finito l\'orario)' };
}

export const orarioMs = (ms) => { const d = new Date(ms); return `${due(d.getHours())}:${due(d.getMinutes())}`; };

export { GIORNO, MIN };
