/* stato.js — lo stato dell'app e le azioni che lo cambiano.
 * Tutto passa di qui: timer della giornata, domande «stai ancora lavorando?», luogo e GPS,
 * coda verso GitHub, notifiche. Chi disegna si iscrive con ascolta() e ridisegna quando qualcosa cambia.
 */

import * as store from './core/store.js';
import {
  accoda, calcolaGiornata, idGiornata, nuovoId, opEliminaGiornata, opEliminaLuogo, opEliminaSpesa, opIscrizione,
  opPromemoria, opSalvaGiornata, opSalvaLuogo, opSalvaSpesa, opStato, opTogliIscrizione, vista as calcolaVista,
} from './core/archivio.js';
import { idSpesa, impostazioniPromemoria, normalizzaSpesa, spesaDel } from './core/spese.js';
import { isoData } from './core/calcoli.js';
import { riconosci } from './core/geo.js';
import { creaGitHub, ErroreGitHub } from './core/github.js';
import { chiaveLuogo, posizioneDaTenere, stessoLuogo, testoLuogo } from './core/luoghi.js';
import {
  alMinuto, conteggio, FASCE_PREDEFINITE, importoExtra, localeDaMs, msDaLocale, orarioMs, prossimaDomanda, trattiDi,
} from './core/orario.js';
import { creaSync } from './core/sync.js';
import { VAPID_PUBBLICA } from './core/vapid.js';

export const WORKFLOW = 'notifiche.yml';

export const CONFIG_PREDEFINITA = {
  repo: 'oshadha2010-cloud/tecnico-timer-dati',
  token: '',
  api: 'https://api.github.com',
  tecnico: 'Oshada',
  intestazione: 'Repair Service',
  tariffa: 10, // € all'ora di straordinario
  fasce: FASCE_PREDEFINITE, // orario ordinario: lun–ven 9–12 e 14–19, sabato 9–12
  festivi: true, // festivi nazionali in priorità: tutto straordinario
  altriFestivi: [], // ["MM-GG"], es. il patrono
  intervalloMin: 60, // nello straordinario, ogni quanto chiedere «stai ancora lavorando?»
  avviso12h: true,
  sogliaOre: 12,
  raggio: 150, // metri: entro quanto un'azienda col GPS salvato è «qui»
  promemoriaSpese: true, // la sera, nei giorni lavorati, notifica «inserisci le spese extra»
  oraSpese: '21:00',
  dispositivo: '', // id di questo telefono nelle iscrizioni alle notifiche
  benvenutoFatto: false,
};

export const s = {
  pronto: false,
  config: { ...CONFIG_PREDEFINITA },
  sinc: { ramo: 'main', remoto: {}, operazioni: [] }, // lo usa sync.js: mai sostituire l'oggetto
  timer: null, // { id, data, da, confermato, domanda, avviato, luogo, pos }
  posizione: null, // { lat, lon, acc, quando } — l'ultima letta dal GPS, solo in memoria
  cercoGps: false,
  erroreGps: '',
  ultimaSync: null,
  statoSync: 'mai', // mai | in-corso | ok | offline | errore | scollegato
  erroreSync: '',
};

/** L'ora: nei test e2e si sposta l'orologio del browser, qui non serve altro. */
export const adesso = () => Date.now();

/* ─────────────────────────────────────────────────────────── eventi */

const ascoltatori = new Set();
export function ascolta(fn) {
  ascoltatori.add(fn);
  return () => ascoltatori.delete(fn);
}
let programmato = false;
export function emetti() {
  if (programmato) return;
  programmato = true;
  queueMicrotask(() => {
    programmato = false;
    for (const fn of ascoltatori) {
      try { fn(); } catch (e) { console.error(e); }
    }
  });
}

/* ────────────────────────────────────────────────────────── memoria */

const CHIAVI = ['config', 'sinc', 'timer', 'ultimaSync'];

export async function carica() {
  const [config, sinc, timer, ultimaSync] = await Promise.all(CHIAVI.map((k) => store.leggi(k)));
  if (config) s.config = { ...CONFIG_PREDEFINITA, ...config };
  if (sinc) Object.assign(s.sinc, { remoto: sinc.remoto || {}, operazioni: sinc.operazioni || [], ramo: sinc.ramo || 'main' });
  s.timer = timer || null;
  s.ultimaSync = ultimaSync || null;
  s.statoSync = s.config.token ? 'mai' : 'scollegato';
  s.pronto = true;
  invalida();
  store.chiediPersistenza();
  emetti();
}

export async function salva(chiave) {
  await store.scrivi(chiave, chiave === 'sinc'
    ? { ramo: s.sinc.ramo, remoto: s.sinc.remoto, operazioni: s.sinc.operazioni }
    : s[chiave]);
}

/* ──────────────────────────────────────────────────────── viste */

let cache = null;
export function invalida() { cache = null; }

/** Giornate, stato e notifiche come li vede l'app (copia di GitHub + coda). */
export function vista() {
  if (!cache) {
    const v = calcolaVista(s.sinc.remoto, s.sinc.operazioni);
    const perData = new Map(v.giornate.map((g) => [g.data, g]));
    const perLuogo = new Map(v.luoghi.map((l) => [l.id, l]));
    const inCoda = new Set(s.sinc.operazioni.map((o) => o.id));
    cache = { ...v, perData, perLuogo, inCoda };
  }
  return cache;
}

export const giornata = (data) => vista().perData.get(data) || null;
/** Le spese extra di quel giorno (una voce; importo 0 = «nessuna spesa»), o null. */
export const spesa = (data) => spesaDel(vista().spese, data);
export const aziendaDi = (id) => vista().perLuogo.get(id) || null;

/** In quale azienda sono secondo il GPS (e le più vicine). */
export const doveSono = () => riconosci(s.posizione, vista().luoghi, { raggio: s.config.raggio || 150 });
export const daInviare = () => new Set(s.sinc.operazioni.map((o) => `${o.path}|${o.id}`)).size;

/** La configurazione dell'orario (quella che usano conteggi e domande). */
export const cfgOrario = () => s.config;

/** I tratti di un giorno in ms, compreso quello in corso (che finisce a `ora`). */
export function trattiDelGiorno(data, ora = adesso()) {
  const tratti = trattiDi(giornata(data)?.segmenti);
  if (s.timer && s.timer.data === data) tratti.push({ da: s.timer.da, a: Math.max(s.timer.da, ora) });
  return tratti;
}

/**
 * Ore di un giorno: totale, ordinario, extra in minuti, importo in €. Una giornata chiusa si mostra
 * con i valori salvati (gli stessi di calendario, resoconti e PDF); quella col timer acceso si
 * ricalcola in diretta, contando i minuti interi come farà ferma().
 */
export function contiGiorno(data, ora = adesso()) {
  const g = giornata(data);
  if (!(s.timer && s.timer.data === data)) {
    if (g) return { totale: g.minuti, ordinario: g.minutiOrdinari, extra: g.minutiExtra, tariffa: g.tariffa, importo: g.importo };
    return { totale: 0, ordinario: 0, extra: 0, tariffa: s.config.tariffa, importo: 0 };
  }
  const c = conteggio(trattiDelGiorno(data, alMinuto(ora)), cfgOrario());
  const tariffa = g?.tariffa ?? s.config.tariffa;
  return { ...c, tariffa, importo: importoExtra(c.extra, tariffa) };
}

/** Il tempo lavorato oggi in ms (per il cronometro, al secondo). */
export function lavoratoMs(data, ora = adesso()) {
  return trattiDelGiorno(data, ora).reduce((t, x) => t + (x.a - x.da), 0);
}

/** C'è una domanda «stai ancora lavorando?» arrivata e senza risposta? */
export const domandaScaduta = (ora = adesso()) => !!(s.timer?.domanda && ora >= s.timer.domanda.quando);

/* ─────────────────────────────────────────────────────────── GitHub */

let motore = null;
let chiaveMotore = '';

function client() {
  return creaGitHub({ token: s.config.token, repo: s.config.repo, api: s.config.api });
}

/** Nel repository dei dati finiscono nomi dei clienti, GPS e spese: mai in uno pubblico. */
export const AVVISO_PUBBLICO = 'Il repository dei dati è PUBBLICO: nomi dei clienti, posizioni GPS, spese, orari e importi '
  + 'sarebbero visibili a tutti. Rendilo privato su GitHub (Settings → General → Danger Zone → Change visibility), poi riprova.';

let privatoVisto = ''; // api|repo|token già trovato privato in questa sessione: non si richiede a ogni giro

/** Il repository è privato? Se no, errore (tipo 'pubblico'): non si collega e non si scrive niente. */
async function controllaPrivato(gh, chiave) {
  if (privatoVisto === chiave) return;
  const info = await gh.info();
  if (info?.private !== true) throw new ErroreGitHub(AVVISO_PUBBLICO, { tipo: 'pubblico' });
  privatoVisto = chiave;
}

function motoreSync() {
  const chiave = `${s.config.api}|${s.config.repo}|${s.config.token}`;
  if (!motore || chiave !== chiaveMotore) {
    const gh = client();
    motore = creaSync({
      gh,
      stato: s.sinc,
      persisti: async () => { invalida(); await salva('sinc'); emetti(); },
      // una volta per sessione, prima della prima scrittura: il repository potrebbe essere diventato pubblico
      primaDiScrivere: () => controllaPrivato(gh, chiave),
    });
    chiaveMotore = chiave;
  }
  return motore;
}

export async function sincronizza({ manuale = false } = {}) {
  if (!s.config.token) { s.statoSync = 'scollegato'; emetti(); return null; }
  if (!manuale && globalThis.navigator?.onLine === false) { s.statoSync = 'offline'; emetti(); return null; }
  s.statoSync = 'in-corso';
  emetti();
  try {
    const esito = await motoreSync().sincronizza();
    s.ultimaSync = new Date().toISOString();
    s.statoSync = esito.errori.length ? 'errore' : 'ok';
    s.erroreSync = esito.errori.map((e) => e.messaggio).join('\n');
    await salva('ultimaSync');
    await allineaTimer();
    return esito;
  } catch (e) {
    s.statoSync = e.tipo === 'rete' ? 'offline' : 'errore';
    s.erroreSync = e.message || String(e);
    return null;
  } finally {
    invalida();
    emetti();
  }
}

/**
 * Se il timer l'ha cambiato un altro dispositivo (stato.json più recente del nostro),
 * si prende quello: un solo timer, ovunque lo guardi.
 */
async function allineaTimer() {
  const remoto = vista().stato;
  if (!remoto || s.sinc.operazioni.some((o) => o.path === 'stato.json')) return;
  const mio = s.timer?.modificato || '';
  if (String(remoto.modificato || '') <= mio) return;
  const t = remoto.timer;
  if ((t?.id || null) === (s.timer?.id || null) && t?.confermato === s.timer?.confermato
    && t?.da === s.timer?.da && chiaveLuogo(t?.luogo) === chiaveLuogo(s.timer?.luogo)) return;
  s.timer = t ? { ...t } : null;
  await salva('timer');
}

/** Prova token e repository. */
export async function verificaCollegamento({ repo, token, api = s.config.api }) {
  const gh = creaGitHub({ token, repo, api });
  const info = await gh.info();
  if (info?.private === true) privatoVisto = `${api}|${repo}|${token}`;
  return { privato: info?.private === true, ramo: info.default_branch || 'main', nome: info.full_name };
}

/** Collega il repository dei dati: solo se è privato (altrimenti lancia un errore con AVVISO_PUBBLICO). */
export async function collega({ repo, token, ramo }) {
  await controllaPrivato(creaGitHub({ token, repo, api: s.config.api }), `${s.config.api}|${repo}|${token}`);
  const cambiaRepo = repo !== s.config.repo;
  s.config = { ...s.config, repo, token };
  s.sinc.ramo = ramo;
  if (cambiaRepo) s.sinc.remoto = {}; // un altro database: la copia locale non vale più (la coda sì)
  await Promise.all([salva('config'), salva('sinc')]);
  emetti();
  const esito = await sincronizza({ manuale: true });
  aggiornaIscrizione().catch(() => {});
  return esito;
}

export async function scollega() {
  s.config = { ...s.config, token: '' };
  await salva('config');
  s.statoSync = 'scollegato';
  emetti();
}

/** Dimentica la copia locale e riscarica tutto (la coda di invio resta). */
export async function riscaricaTutto() {
  s.sinc.remoto = {};
  invalida();
  await salva('sinc');
  return sincronizza({ manuale: true });
}

export async function salvaConfig(modifiche) {
  s.config = { ...s.config, ...modifiche };
  await salva('config');
  invalida();
  // l'orario o l'intervallo cambiati spostano la prossima domanda
  if (s.timer && ['fasce', 'festivi', 'altriFestivi', 'intervalloMin', 'avviso12h', 'sogliaOre'].some((k) => k in modifiche)) {
    await cambiaTimer({ ...s.timer }, 'orario cambiato');
  }
  if ('promemoriaSpese' in modifiche || 'oraSpese' in modifiche) await allineaPromemoria();
  emetti();
}

/**
 * Il promemoria serale delle spese lo manda GitHub Actions: le impostazioni vanno in stato.json.
 * Assente = acceso alle 21:00, quindi col predefinito non si scrive niente. Quello che vale è
 * impostazioniPromemoria(vista().stato) (la stessa lettura di GitHub Actions); la config del
 * telefono è solo il desiderio da scriverci.
 */
export async function allineaPromemoria() {
  const suGitHub = impostazioniPromemoria(vista().stato);
  const { attivo, ora } = impostazioniPromemoria({ promemoria: { attivo: s.config.promemoriaSpese, ora: s.config.oraSpese } });
  if (suGitHub.attivo === attivo && suGitHub.ora === ora) return;
  await metti([opPromemoria(attivo, ora)]);
}

/* ─────────────────────────────────────────────────── spese extra */

/**
 * Le spese extra del giorno: una voce (importo e nota), separate dagli straordinari.
 * Importo 0 = «nessuna spesa». Già rimborsate e cambiate di importo: tornano da rimborsare.
 */
export async function salvaSpesa({ data, importo, nota = '' }) {
  const ora = new Date().toISOString();
  const prima = spesa(data);
  const n = Math.round((Number(importo) || 0) * 100) / 100;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data)) || !(n >= 0)) throw new Error('Spesa non valida');
  const restaRimborsata = !!prima?.rimborsata && n === prima.importo;
  const rec = normalizzaSpesa({
    ...(prima || {}), id: idSpesa(data), data, importo: n, nota: String(nota || '').trim(),
    rimborsata: restaRimborsata, rimborsataIl: restaRimborsata ? prima.rimborsataIl || null : null,
    creato: prima?.creato || ora, modificato: ora,
  });
  await metti([opSalvaSpesa(rec)]);
  return rec;
}

export async function eliminaSpesa(rec) {
  if (rec) await metti([opEliminaSpesa(rec)]);
}

/**
 * Segna rimborsate (o da rimborsare) le spese viste. L'operazione porta la base, cioè il `modificato`
 * della voce vista: se su GitHub nel frattempo la voce è cambiata (altro importo da un altro
 * dispositivo) non la si riscrive con la copia vecchia, e la sincronizzazione lo segnala.
 */
export async function segnaRimborsate(spese, rimborsata = true) {
  const quando = new Date().toISOString();
  const ops = spese.filter((x) => x.importo > 0).map((x) => {
    const op = opSalvaSpesa({ ...x, rimborsata, rimborsataIl: rimborsata ? isoData() : null, modificato: quando });
    // una modifica di questa voce ancora in coda: l'operazione nuova la sostituisce, quindi vale la sua base
    const inCoda = s.sinc.operazioni.find((o) => o.path === op.path && o.id === op.id);
    if (!inCoda) op.base = String(x.modificato ?? '');
    else if ('base' in inCoda) op.base = inCoda.base;
    return op;
  });
  if (ops.length) await metti(ops);
}

/* ───────────────────────────────────────────────────── scritture */

async function metti(ops) {
  for (const op of ops) s.sinc.operazioni = accoda(s.sinc.operazioni, op);
  invalida();
  await salva('sinc');
  emetti();
  sincronizza();
}

/** Salva una giornata ricalcolando ore, straordinario e importo. */
export async function salvaGiornata(rec) {
  const ora = new Date().toISOString();
  const r = calcolaGiornata({
    tecnico: s.config.tecnico || '',
    ...rec,
    id: rec.id || idGiornata(rec.data),
    tariffa: rec.tariffa ?? s.config.tariffa,
    modificato: ora,
  }, cfgOrario());
  if (!r.creato) r.creato = ora;
  // pagata con una versione vecchia (senza pagatoImporto): vale l'importo di allora, non quello ricalcolato
  if (r.pagato && !Number.isFinite(r.pagatoImporto)) {
    const prima = giornata(r.data);
    r.pagatoImporto = prima?.pagato && Number.isFinite(prima.importo) ? prima.importo : r.importo;
  }
  // pagata e poi cresciuta (ripresa dopo il pagamento): la parte nuova è da pagare
  if (r.pagato && Number.isFinite(r.pagatoImporto) && r.importo > r.pagatoImporto + 0.004) r.pagato = false;
  await metti([opSalvaGiornata(r)]);
  return r;
}

export async function eliminaGiornata(rec) {
  await metti([opEliminaGiornata(rec)]);
}

export async function segnaPagate(giornate, pagato = true) {
  const quando = new Date().toISOString();
  await metti(giornate.map((g) => opSalvaGiornata({
    ...g, pagato, pagatoIl: pagato ? isoData() : null, pagatoImporto: pagato ? g.importo : null, modificato: quando,
  })));
}

/* ──────────────────────────────────────────────────────── timer */

/** Ricalcola la prossima domanda, salva sul telefono e manda lo stato a GitHub. */
async function cambiaTimer(t, evento) {
  const quando = new Date().toISOString();
  if (t) {
    const primaMin = conteggio(trattiDi(giornata(t.data)?.segmenti), cfgOrario()).totale;
    // inizio = quando è partito il timer: dopo un cambio di luogo il tratto è nuovo, la serata no
    t.domanda = prossimaDomanda({ da: t.da, inizio: t.avviato ?? t.da, confermato: t.confermato, primaMin }, cfgOrario());
    t.modificato = quando;
  }
  s.timer = t;
  await salva('timer');
  await metti([opStato(t ? { ...t } : null, evento, quando)]);
}

/**
 * Inizio lavoro (o ripresa dopo una pausa): parte un tratto nuovo nella giornata di oggi.
 * Il luogo si può dare subito o dopo (impostaLuogo); la posizione è quella del GPS, se fresca.
 */
export async function avvia({ luogo = null } = {}) {
  if (s.timer) return s.timer;
  const ora = alMinuto(adesso());
  const data = isoData(new Date(ora));
  const g = giornata(data);
  if (g?.chiusa) await salvaGiornata({ ...g, chiusa: false }); // giornata riaperta
  const t = { id: nuovoId('t'), data, da: ora, confermato: ora, avviato: ora, luogo: luogo || null, pos: posizioneDaTenere(s.posizione, adesso()) };
  await cambiaTimer(t, `${g?.segmenti?.length ? 'ripreso' : 'avviato'} alle ${orarioMs(ora)}${luogo ? ` · ${testoLuogo(luogo)}` : ''}`);
  return s.timer;
}

/**
 * Il luogo del tratto in corso. `daAdesso`: sono arrivato adesso in un altro posto → il tratto di
 * prima si chiude (col suo luogo) e ne parte uno nuovo, senza pausa e senza toccare le domande.
 * Altrimenti (o se il tratto non aveva ancora un luogo) il luogo vale per tutto il tratto.
 */
export async function impostaLuogo(luogo, { daAdesso = false } = {}) {
  const t = s.timer;
  if (!t || !luogo) return null;
  const ora = alMinuto(adesso());
  const pos = posizioneDaTenere(s.posizione, adesso());
  if (!daAdesso || !t.luogo || ora <= t.da || stessoLuogo(t.luogo, luogo)) {
    // «Correggo» su un tratto che aveva già un luogo: la posizione resta quella di quando era cominciato
    await cambiaTimer({ ...t, luogo, pos: (t.luogo ? t.pos : pos || t.pos) || null }, `luogo: ${testoLuogo(luogo)}`);
    return s.timer;
  }
  // il tratto di prima si salva fino ad adesso: con una domanda senza risposta salverebbe tempo mai confermato
  if (domandaScaduta()) throw new Error('Prima dimmi fino a che ora hai lavorato');
  const g = giornata(t.data) || { id: idGiornata(t.data), data: t.data, segmenti: [], note: '', pagato: false };
  const segmenti = [...(g.segmenti || []), segmentoDi(t, ora)].sort((x, y) => x.da.localeCompare(y.da));
  await salvaGiornata({ ...g, segmenti: unisci(segmenti), chiusa: false });
  await cambiaTimer({ ...t, da: ora, luogo, pos, confermato: Math.max(t.confermato, ora) }, `${testoLuogo(luogo)} dalle ${orarioMs(ora)}`);
  return s.timer;
}

/** Il tratto da salvare nella giornata, dal timer fino ad `a` (ms). */
function segmentoDi(t, a) {
  const seg = { da: localeDaMs(t.da), a: localeDaMs(a) };
  if (t.luogo) seg.luogo = t.luogo;
  if (t.pos) seg.pos = t.pos;
  return seg;
}

/** «Sì, sto ancora lavorando»: tutto confermato fino ad adesso, la domanda si sposta avanti. */
export async function confermaLavoro() {
  if (!s.timer) return null;
  const ora = adesso();
  await cambiaTimer({ ...s.timer, confermato: ora }, `confermato alle ${orarioMs(ora)}`);
  return s.timer;
}

/**
 * Chiude il tratto in corso all'istante `fine` (per difetto adesso) e lo scrive nella giornata.
 * `chiudi` = fine giornata (altrimenti è una pausa: si riprende con avvia()).
 * @returns la giornata salvata (o null se il tratto era vuoto)
 */
export async function ferma({ fine = adesso(), chiudi = false } = {}) {
  const t = s.timer;
  if (!t) return null;
  const a = alMinuto(Math.min(fine, adesso()));
  let salvata = null;
  const g = giornata(t.data) || { id: idGiornata(t.data), data: t.data, segmenti: [], note: '', pagato: false };
  if (a > t.da) {
    const segmenti = [...(g.segmenti || []), segmentoDi(t, a)]
      .sort((x, y) => x.da.localeCompare(y.da));
    salvata = await salvaGiornata({ ...g, segmenti: unisci(segmenti), chiusa: chiudi });
  } else if (chiudi && giornata(t.data)) {
    salvata = await salvaGiornata({ ...g, chiusa: true });
  }
  await cambiaTimer(null, `${chiudi ? 'fine giornata' : 'pausa'} alle ${orarioMs(a > t.da ? a : t.da)}`);
  return salvata;
}

/** Fine giornata senza timer acceso (dopo una pausa). */
export async function chiudiGiornata(data) {
  const g = giornata(data);
  if (g && !g.chiusa) await salvaGiornata({ ...g, chiusa: true });
}

/**
 * Tratti che si toccano o si sovrappongono nello stesso luogo diventano uno solo; in luoghi diversi
 * restano separati, e se si sovrappongono il secondo parte dove finisce il primo (mai minuti contati due volte).
 */
export function unisci(segmenti) {
  const out = [];
  for (const s0 of [...segmenti].sort((x, y) => x.da.localeCompare(y.da))) {
    const ultimo = out[out.length - 1];
    if (!ultimo || s0.da > ultimo.a) { out.push({ ...s0 }); continue; }
    if (stessoLuogo(ultimo.luogo, s0.luogo)) { if (s0.a > ultimo.a) ultimo.a = s0.a; continue; }
    if (s0.a > ultimo.a) out.push({ ...s0, da: ultimo.a });
  }
  return out;
}

/** Correzione dell'ora di inizio del tratto in corso (se hai avviato in ritardo). */
export async function correggiInizio(ms) {
  if (!s.timer) return;
  const da = alMinuto(Math.min(ms, adesso()));
  const data = isoData(new Date(da));
  const d0 = new Date(da);
  const ieri = isoData(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - 1));
  // anche ieri: un tratto di ieri sera può passare la mezzanotte
  const salvati = [data, s.timer.data, ieri].flatMap((x) => trattiDi(giornata(x)?.segmenti));
  if (salvati.some((x) => x.a > da)) throw new Error('si sovrapporrebbe a un tratto già salvato');
  const t = s.timer;
  const avviato = t.avviato == null || t.avviato === t.da || da < t.avviato ? da : t.avviato;
  await cambiaTimer({ ...t, da, avviato, confermato: Math.max(da, t.confermato), data }, `inizio corretto alle ${orarioMs(da)}`);
}

export { msDaLocale };

/* ──────────────────────────────────────────────────── luoghi e GPS */

/** Salva un'azienda dell'elenco (nuova se senza id): va in luoghi.json su GitHub. */
export async function salvaLuogo(dati) {
  const ora = new Date().toISOString();
  const rec = {
    alias: [], lat: null, lon: null, raggio: null, precisione: null,
    ...dati,
    id: dati.id || nuovoId('l'),
    nome: String(dati.nome || '').trim(),
    origine: dati.origine || 'app',
    creato: dati.creato || ora,
    modificato: ora,
  };
  if (!rec.nome) throw new Error('Scrivi il nome dell\'azienda');
  await metti([opSalvaLuogo(rec)]);
  return rec;
}

export async function eliminaLuogo(id) {
  await metti([opEliminaLuogo(id)]);
}

/** Ricorda per quell'azienda la posizione attuale del GPS (per riconoscerla la prossima volta). */
export async function ricordaPosizione(az, p = s.posizione) {
  if (!az || !p) return null;
  const rec = { ...az, lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6, precisione: Math.round(p.acc), posizioneDel: isoData() };
  delete rec.posizioneTolta; // c'è di nuovo una posizione: il «Togli posizione» di prima non vale più
  return salvaLuogo(rec);
}

let giro = null; // la ricerca GPS in corso: una nuova ricerca chiude quella di prima

const POSIZIONE_VECCHIA_MS = 2 * 60 * 1000;

/**
 * Chiede la posizione e la raffina per qualche secondo (il primo punto al chiuso è spesso
 * approssimativo). Risolve al primo punto buono di questa ricerca; gli aggiornamenti arrivano con
 * emetti(). Se in questa ricerca non arriva nessun punto (errore o tempo scaduto) risolve con null:
 * mai con la posizione di prima, che può essere quella di un'altra azienda.
 */
export function aggiornaPosizione({ durata = 12000 } = {}) {
  // una posizione di più di 2 minuti fa non vale più: niente «Sei da …» né distanze mentre si cerca
  if (s.posizione && !(adesso() - s.posizione.quando <= POSIZIONE_VECCHIA_MS)) s.posizione = null;
  return new Promise((risolvi) => {
    const geo = globalThis.navigator?.geolocation;
    if (!geo) { s.erroreGps = 'Questo dispositivo non fornisce la posizione'; emetti(); risolvi(null); return; }
    if (giro) giro.chiudi();
    const mio = { osservatore: null, risolto: false };
    giro = mio;
    s.cercoGps = true;
    s.erroreGps = '';
    emetti();
    let scadenza = null;
    // chiude solo la propria ricerca: il timeout di una ricerca vecchia non ferma quella nuova
    mio.chiudi = () => {
      clearTimeout(scadenza);
      if (mio.osservatore != null) geo.clearWatch(mio.osservatore);
      mio.osservatore = null;
      if (giro === mio) { giro = null; s.cercoGps = false; emetti(); }
      if (!mio.risolto) { mio.risolto = true; risolvi(null); } // nessun punto in questa ricerca
    };
    scadenza = setTimeout(mio.chiudi, durata);
    mio.osservatore = geo.watchPosition((p) => {
      if (giro !== mio) return;
      const nuova = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy), quando: adesso() };
      const vecchia = s.posizione;
      // si tiene il punto più preciso, ma uno vecchio di un minuto non vale più
      if (!vecchia || nuova.acc <= vecchia.acc || adesso() - vecchia.quando > 60000 || !mio.risolto) s.posizione = nuova;
      s.erroreGps = '';
      emetti();
      if (!mio.risolto) { mio.risolto = true; risolvi(s.posizione); }
      if (nuova.acc <= 20) mio.chiudi();
    }, (e) => {
      if (giro !== mio) return;
      s.erroreGps = e.code === 1
        ? 'Posizione non consentita. Su iPhone: Impostazioni → Privacy e sicurezza → Localizzazione → Siti web di Safari → «Mentre usi l\'app», con Posizione esatta attiva.'
        : e.code === 3 ? 'Il GPS non risponde (al chiuso capita): scegli il luogo a mano.'
          : 'Posizione non disponibile in questo momento.';
      mio.chiudi();
    }, { enableHighAccuracy: true, timeout: durata, maximumAge: 20000 });
  });
}

/* ─────────────────────────────────────────────────────── notifiche */

const daB64u = (testo) => {
  const b64 = String(testo).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export function supportoNotifiche() {
  const g = globalThis;
  if (!VAPID_PUBBLICA) return { ok: false, motivo: 'Le notifiche non sono ancora predisposte sul Mac (./bin/tecnico-timer dati).' };
  if (!('serviceWorker' in (g.navigator || {})) || !('PushManager' in g) || !('Notification' in g)) {
    const ios = /iPhone|iPad|iPod/.test(g.navigator?.userAgent || '');
    const standalone = g.matchMedia?.('(display-mode: standalone)').matches || g.navigator?.standalone === true;
    return {
      ok: false,
      motivo: ios && !standalone
        ? 'Su iPhone le notifiche funzionano solo con l\'app nella schermata Home (Condividi → Aggiungi alla schermata Home), iOS 16.4 o più recente.'
        : 'Questo browser non supporta le notifiche push.',
    };
  }
  return { ok: true, permesso: g.Notification.permission };
}

function nomeDispositivo() {
  const ua = globalThis.navigator?.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'Browser';
}

/** Chiede il permesso e iscrive questo telefono: l'iscrizione va su GitHub, la usa GitHub Actions. */
export async function attivaNotifiche() {
  const sup = supportoNotifiche();
  if (!sup.ok) throw new Error(sup.motivo);
  const permesso = await Notification.requestPermission();
  if (permesso !== 'granted') {
    throw new Error(permesso === 'denied'
      ? 'Notifiche negate. Su iPhone: Impostazioni → Notifiche → Tecnico Timer → Consenti notifiche.'
      : 'Permesso non dato: riprova e tocca «Consenti».');
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await iscrizioneAttuale(reg);
  await registraIscrizione(sub);
  return sub;
}

/** L'iscrizione push di questo telefono, rifatta se era legata a una chiave VAPID vecchia. */
async function iscrizioneAttuale(reg) {
  const chiave = daB64u(VAPID_PUBBLICA);
  let sub = await reg.pushManager.getSubscription();
  const sua = sub?.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
  if (sub && sua && (sua.length !== chiave.length || sua.some((b, i) => b !== chiave[i]))) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chiave });
  return sub;
}

async function registraIscrizione(sub) {
  const j = sub.toJSON();
  const id = s.config.dispositivo || nuovoId('d');
  const esistente = vista().iscrizioni.find((x) => x.id === id);
  if (esistente?.endpoint === j.endpoint && esistente?.keys?.auth === j.keys?.auth) return esistente;
  const ora = new Date().toISOString();
  const rec = { id, nome: nomeDispositivo(), endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth }, creato: esistente?.creato || ora, modificato: ora };
  if (s.config.dispositivo !== id) await salvaConfig({ dispositivo: id });
  await metti([opIscrizione(rec)]);
  return rec;
}

/** All'avvio: se il permesso c'è, l'iscrizione su GitHub deve essere quella attuale di questo telefono. */
export async function aggiornaIscrizione() {
  const sup = supportoNotifiche();
  if (!sup.ok || sup.permesso !== 'granted' || !s.config.token) return null;
  const reg = await navigator.serviceWorker.ready;
  const rec = await registraIscrizione(await iscrizioneAttuale(reg));
  await togliIscrizioniScadute();
  return rec;
}

/**
 * Le iscrizioni di altri telefoni (o di questo prima di reinstallare l'app) che il servizio push
 * dà per scadute (404/410 nell'ultimo invio) si tolgono: altrimenti ogni giro le riprova.
 */
async function togliIscrizioniScadute() {
  const ultimo = new Map();
  for (const v of [...vista().registro].sort((a, b) => a.quando - b.quando)) {
    for (const e of v.esiti || []) if (e?.dispositivo) ultimo.set(e.dispositivo, { ...e, quando: v.quando });
  }
  // solo se l'invio fallito è dopo l'ultima iscrizione: un telefono che si è appena reiscritto resta
  const via = vista().iscrizioni.filter((x) => {
    const u = ultimo.get(x.id);
    return x.id !== s.config.dispositivo && u?.scaduta && u.quando > (Date.parse(x.modificato) || 0);
  });
  if (via.length) await metti(via.map((x) => opTogliIscrizione(x.id)));
}

/** Questo telefono è iscritto (su GitHub) e il permesso c'è? */
export function statoNotifiche() {
  const sup = supportoNotifiche();
  const iscritto = !!s.config.dispositivo && vista().iscrizioni.some((x) => x.id === s.config.dispositivo);
  return { ...sup, iscritto, attive: sup.ok && sup.permesso === 'granted' && iscritto };
}

/** Chiede a GitHub Actions di mandare subito una notifica di prova (arriva in circa un minuto). */
export async function provaNotifica() {
  if (!s.config.token) throw new Error('Prima collega GitHub');
  // l'iscrizione di questo telefono deve essere già su GitHub, se no la prova non lo trova
  if (s.sinc.operazioni.some((o) => o.path === 'notifiche/iscrizioni.json')) await sincronizza({ manuale: true });
  if (s.sinc.operazioni.some((o) => o.path === 'notifiche/iscrizioni.json')) {
    throw new Error('L\'iscrizione di questo telefono non è ancora arrivata su GitHub: serve la rete, poi riprova.');
  }
  try {
    await client().avviaWorkflow(WORKFLOW, s.sinc.ramo || 'main', { prova: 'true' });
  } catch (e) {
    if (e.tipo === 'permessi') throw new Error('Il token non può avviare GitHub Actions: serve anche il permesso «Actions: Read and write» (rifai il token).');
    if (e.tipo === 'nontrovato') throw new Error('Il workflow delle notifiche non c\'è nel repository dei dati: sul Mac ./bin/tecnico-timer dati');
    throw e;
  }
}
