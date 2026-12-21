/* timer.js — la schermata «Oggi»: giornata, cronometro, straordinario e quanto vale. */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { cronometro, durataUmana, giornoLungo, hMM, isoData } from '../core/calcoli.js';
import { fasceDelGiorno, festivo, orarioMs, situazione, testoFasce } from '../core/orario.js';
import { delMese, euroFisso, orariGiornata, somme } from '../core/report.js';
import { testoLuogo } from '../core/luoghi.js';
import { controllaDomanda } from './domanda.js';
import { bottoneLuogo, scegliLuogo } from './luoghi.js';
import { apriGiornata, bozzaDa } from './giornata.js';
import { apriFoglio, avviso, h, icona, metti } from './dom.js';
import { apriImpostazioni } from './impostazioni.js';
import { apriSpese, cartaSpese } from './spese.js';
import { delMeseSpese, sommeSpese } from '../core/spese.js';

const MOTIVI = { 'fine-turno': 'fine orario', ancora: 'conferma', soglia: 'soglia di ore della giornata' };

const giornoDelTimer = () => s.timer?.data || isoData(new Date(st.adesso()));

function quandoDomanda(ms) {
  const oggi = isoData(new Date(st.adesso())) === isoData(new Date(ms));
  return oggi ? orarioMs(ms) : `${orarioMs(ms)} di domani`;
}

/* ───────────────────────────────────────────────────── testata */

function cartaGiorno(data) {
  const cfg = st.cfgOrario();
  const fasce = fasceDelGiorno(data, cfg);
  const nomeFestivo = festivo(data, cfg.altriFestivi);
  const oggi = isoData(new Date(st.adesso()));
  return h('section', { class: 'carta giorno-testa-carta' },
    h('div', { class: 'carta-titolo' },
      h('h2', {}, data === oggi ? `Oggi, ${giornoLungo(data)}` : giornoLungo(data)),
      nomeFestivo ? h('span', { class: 'etichetta-festivo' }, `Festivo: ${nomeFestivo}`) : null),
    h('p', { class: 'nota' }, `Orario ordinario: ${testoFasce(fasce)}`),
    data !== oggi && s.timer ? h('p', { class: 'nota avvertenza' }, 'Il timer è partito ieri: la giornata resta quella di partenza.') : null);
}

/* ─────────────────────────────────────────────────── cronometro */

function cartaCronometro(data) {
  const t = s.timer;
  const g = st.giornata(data);
  const ora = st.adesso();
  const ms = st.lavoratoMs(data, ora);

  if (!t) {
    if (g?.segmenti?.length) {
      const ultimaFine = g.segmenti[g.segmenti.length - 1].a.slice(11, 16);
      if (g.chiusa) {
        return h('section', { class: 'carta cronometro fermato' },
          h('div', { class: 'tempo', id: 'tempo' }, cronometro(ms)),
          h('p', { class: 'stato-timer' }, `Giornata finita alle ${ultimaFine}`),
          h('button', { type: 'button', class: 'btn btn-avvia', id: 'avvia', onclick: avvia }, icona('play', { pieno: true }), 'Riprendo il lavoro'));
      }
      return h('section', { class: 'carta cronometro in-pausa' },
        h('div', { class: 'tempo', id: 'tempo' }, cronometro(ms)),
        h('p', { class: 'stato-timer' }, `In pausa dalle ${ultimaFine}`),
        h('div', { class: 'bottoni-timer' },
          h('button', { type: 'button', class: 'btn btn-avvia', id: 'avvia', onclick: avvia }, icona('play', { pieno: true, classe: 'icona icona-spessa' }), 'Riprendo'),
          h('button', {
            type: 'button', class: 'btn', id: 'fine-giornata',
            onclick: () => unaVolta(async () => {
              await st.chiudiGiornata(data);
              avviso('Giornata chiusa', { tipo: 'ok' });
              dopoFineGiornata(data);
            }),
          }, icona('luna'), 'Fine giornata')));
    }
    return h('section', { class: 'carta cronometro fermo' },
      h('div', { class: 'tempo spento', id: 'tempo' }, '00:00:00'),
      h('button', { type: 'button', class: 'btn btn-avvia', id: 'avvia', onclick: avvia }, icona('play', { pieno: true }), 'Inizio lavoro'),
      h('button', { type: 'button', class: 'btn btn-testo', onclick: () => apriGiornata(bozzaDa(null, isoData(new Date(ora)))) }, icona('matita'), 'Registra a mano una giornata'));
  }

  const q = t.domanda;
  return h('section', { class: 'carta cronometro in-corso' },
    h('div', { class: 'tempo', id: 'tempo', role: 'timer', 'aria-live': 'off' }, cronometro(ms)),
    h('p', { class: 'stato-timer', id: 'stato-timer' }, `Al lavoro dalle ${orarioMs(t.da)}`, ' · ',
      h('button', { type: 'button', class: 'link', onclick: () => correggiInizio() }, 'correggi')),
    h('p', { class: `situazione ${situazione(ora, st.cfgOrario()).ordinario ? 'ordinario' : 'extra'}`, id: 'situazione' }, situazione(ora, st.cfgOrario()).testo),
    bottoneLuogo(t.luogo, () => cambiaLuogo(), { id: 'luogo' }),
    q ? h('p', { class: 'nota prossima-domanda', id: 'prossima-domanda' }, icona('campana'), ` Ti chiedo se lavori ancora alle ${quandoDomanda(q.quando)} (${MOTIVI[q.motivo] || q.motivo})`) : null,
    h('div', { class: 'bottoni-timer' },
      h('button', {
        type: 'button', class: 'btn btn-pausa', id: 'pausa',
        onclick: async () => {
          if (primaRispondi()) return;
          await st.ferma();
          avviso('In pausa: quando riprendi tocca «Riprendo»');
        },
      }, icona('pausa', { classe: 'icona icona-spessa' }), 'Pausa'),
      h('button', {
        type: 'button', class: 'btn btn-stop', id: 'stop',
        onclick: () => unaVolta(async () => {
          if (primaRispondi()) return;
          const giorno = s.timer?.data;
          const g2 = await st.ferma({ chiudi: true });
          if (g2) avviso(`Giornata salvata: ${hMM(g2.minuti)} lavorate, straordinario ${hMM(g2.minutiExtra)} = ${euroFisso(g2.importo)}`, { tipo: 'ok', durata: 6000 });
          dopoFineGiornata(giorno);
        }),
      }, icona('stop', { pieno: true }), 'Fine giornata')));
}

/**
 * «Fine giornata» (col timer acceso o dalla pausa): se per quel giorno non ci sono ancora,
 * si chiedono subito le spese extra.
 */
function dopoFineGiornata(data) {
  if (data && !st.spesa(data)) apriSpese(data, { nota: 'Giornata chiusa. Hai avuto spese extra (autostrada, benzina, mangiare…)?' });
}

/*
 * Un doppio tocco su «Fine giornata» non chiude due volte: finché la prima chiusura scrive,
 * la seconda non parte. Sta fuori dalla carta perché la carta si ridisegna durante l'attesa.
 */
let inCorso = false;
async function unaVolta(fn) {
  if (inCorso) return;
  inCorso = true;
  try { await fn(); } finally { inCorso = false; }
}

/**
 * C'è una domanda «stai ancora lavorando?» senza risposta: prima di fermare si chiede fino a che ora
 * hai lavorato (altrimenti si salverebbe come lavorato anche il tempo mai confermato).
 */
function primaRispondi() {
  if (!st.domandaScaduta()) return false;
  controllaDomanda({ forza: true });
  avviso('Prima dimmi fino a che ora hai lavorato', { durata: 4000 });
  return true;
}

/** Il luogo dell'ultimo tratto salvato oggi (per «Come prima» alla ripresa). */
function ultimoLuogo(data) {
  const seg = st.giornata(data)?.segmenti || [];
  return seg.length ? seg[seg.length - 1].luogo || null : null;
}

/** «Dove sei?» col timer acceso: il luogo vale da adesso o per tutto il tratto. */
function cambiaLuogo() {
  const t = s.timer;
  if (!t || primaRispondi()) return;
  scegliLuogo({
    titolo: t.luogo ? 'Cambia luogo' : 'Dove sei?',
    attuale: t.luogo,
    suggerito: t.luogo ? null : ultimoLuogo(t.data),
    ricorda: true,
    cambio: t.luogo ? { da: t.da } : null,
    onScelta: async (luogo, { daAdesso }) => {
      // il foglio è rimasto aperto e intanto il timer è stato fermato o riavviato: non si tocca quello nuovo
      if (s.timer?.id !== t.id) { avviso('Il timer è cambiato nel frattempo: scegli di nuovo il luogo', { tipo: 'errore' }); return; }
      try {
        await st.impostaLuogo(luogo, { daAdesso });
      } catch (e) { avviso(e.message, { tipo: 'errore' }); controllaDomanda({ forza: true }); return; }
      avviso(daAdesso && s.timer ? `${testoLuogo(luogo)} dalle ${orarioMs(s.timer.da)}` : `Luogo: ${testoLuogo(luogo)}`, { tipo: 'ok' });
    },
  });
}

async function avvia() {
  const prima = ultimoLuogo(giornoDelTimer());
  await st.avvia();
  const id = s.timer?.id;
  // il tempo parte subito; il luogo si sceglie adesso (col GPS) o dopo, dal tasto sotto il cronometro
  scegliLuogo({
    attuale: null, suggerito: prima, ricorda: true,
    onScelta: async (luogo) => {
      if (s.timer?.id !== id) { avviso('Il timer è cambiato nel frattempo: scegli il luogo dal tasto sotto il cronometro', { tipo: 'errore' }); return; }
      await st.impostaLuogo(luogo);
    },
  });
  const q = s.timer?.domanda;
  const cfg = st.cfgOrario();
  const nome = festivo(s.timer.data, cfg.altriFestivi);
  if (nome) {
    avviso(`Oggi è festivo (${nome})${cfg.festivi !== false ? ': tutte le ore sono straordinario' : ''}. ${q ? `Prima domanda alle ${quandoDomanda(q.quando)}.` : ''}`, { tipo: 'errore', durata: 7000 });
    return;
  }
  avviso(`Buon lavoro! ${q ? `Prima domanda alle ${quandoDomanda(q.quando)}.` : ''}`, { tipo: 'ok', durata: 4000 });
}

function correggiInizio() {
  const t = s.timer;
  const campo = h('input', { type: 'time', class: 'campo', value: orarioMs(t.da), 'aria-label': 'Ora di inizio' });
  const errore = h('p', { class: 'nota avvertenza' });
  const f = apriFoglio(h('form', {
    class: 'modulo',
    onsubmit: async (e) => {
      e.preventDefault();
      const m = /^(\d{1,2}):(\d{2})$/.exec(campo.value);
      if (!m) { errore.textContent = 'Scrivi l\'ora, es. 06:00'; return; }
      // oggi a quell'ora; se è più tardi di adesso, ieri (sul calendario, non 24 ore in ms: ora legale)
      const ora = st.adesso();
      const oggi = new Date(ora);
      let ms = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate(), +m[1], +m[2]).getTime();
      const ieri = ms > ora;
      if (ieri) ms = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - 1, +m[1], +m[2]).getTime();
      if (ora - ms > 18 * 3600 * 1000) { errore.textContent = 'Più di 18 ore fa: per i giorni passati usa il Calendario.'; return; }
      try {
        await st.correggiInizio(ms);
        f.chiudi('fatto');
        avviso(`Inizio corretto: ${ieri ? 'ieri ' : ''}alle ${orarioMs(ms)}`, { tipo: 'ok' });
      } catch (err) { errore.textContent = `Non va: ${err.message}`; }
    },
  },
  h('p', { class: 'nota' }, 'Se hai fatto partire il timer in ritardo, metti l\'ora in cui hai cominciato davvero (un\'ora più tardi di adesso vale per ieri).'),
  h('label', { class: 'etichetta-campo' }, 'Ho cominciato alle', campo),
  errore,
  h('div', { class: 'bottoni' }, h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), 'Correggi'))),
  { titolo: 'Ora di inizio', classe: 'foglio-piccolo' });
}

/* ───────────────────────────────────────────────────── conti */

function cartaConti(data) {
  const c = st.contiGiorno(data);
  return h('section', { class: 'tessere tessere-oggi' },
    h('div', { class: 'tessera' }, h('span', { class: 'tessera-etichetta' }, 'Lavorate'), h('span', { class: 'tessera-valore', id: 'c-lavorate' }, hMM(c.totale))),
    h('div', { class: 'tessera tessera-extra' }, h('span', { class: 'tessera-etichetta' }, 'Straordinario'), h('span', { class: 'tessera-valore', id: 'c-extra' }, hMM(c.extra))),
    h('div', { class: 'tessera tessera-euro' }, h('span', { class: 'tessera-etichetta' }, `A ${euroFisso(c.tariffa)}/h`), h('span', { class: 'tessera-valore', id: 'c-euro' }, euroFisso(c.importo))));
}

function cartaTratti(data) {
  const g = st.giornata(data);
  const dove = (l) => (l ? ` · ${testoLuogo(l)}` : '');
  const righe = orariGiornata(g || { segmenti: [] }).split(', ').filter(Boolean).map((t, i) => `${t}${dove(g.segmenti[i].luogo)}`);
  if (s.timer && s.timer.data === data) righe.push(`${orarioMs(s.timer.da)}–in corso${dove(s.timer.luogo)}`);
  if (!righe.length) return null;
  return h('section', { class: 'carta' },
    h('div', { class: 'carta-titolo' }, h('h2', {}, data === isoData(new Date(st.adesso())) ? 'Tratti di oggi' : `Tratti di ${giornoLungo(data)}`),
      h('button', { type: 'button', class: 'btn btn-piccolo', onclick: () => apriGiornata(bozzaDa(g, data)) }, icona('matita'), 'Modifica')),
    h('div', { class: 'chips' }, righe.map((r) => h('span', { class: 'chip' }, r))),
    g?.origine === 'repair-timer' ? h('p', { class: 'nota' }, 'Ricostruita dai dati di Repair Timer.') : null,
    st.vista().inCoda.has(g?.id) ? h('p', { class: 'nota' }, 'Da inviare a GitHub (parte appena c\'è rete).') : null);
}

function cartaMese() {
  const mese = isoData(new Date(st.adesso())).slice(0, 7);
  const v = delMese(st.vista().giornate, mese);
  const sm = somme(v);
  return h('section', { class: 'carta riepilogo-breve' },
    h('div', { class: 'carta-titolo' }, h('h2', {}, 'Questo mese'), h('span', { class: 'nota' }, `${sm.giorni} ${sm.giorni === 1 ? 'giorno' : 'giorni'}`)),
    h('p', { class: 'riepilogo-mese' }, sm.giorni
      ? `Straordinario ${hMM(sm.extra)} h = ${euroFisso(sm.importo)} · lavorate ${durataUmana(sm.minuti)}`
      : 'Nessuna giornata registrata questo mese.'),
    (() => { const ss = sommeSpese(delMeseSpese(st.vista().spese, mese)); return ss.giorni ? h('p', { class: 'riepilogo-mese' }, `Spese extra (a parte): ${euroFisso(ss.totale)}`) : null; })(),
    h('p', { class: 'nota' }, 'Conta le giornate salvate; quella in corso entra quando la chiudi o fai pausa.'));
}

function avvisoNotifiche() {
  const n = st.statoNotifiche();
  if (n.attive || !s.config.token) return null;
  return h('section', { class: 'carta avviso-notifiche' },
    h('div', { class: 'dove-riga' },
      h('span', { class: 'dove-icona' }, icona('campana')),
      h('div', { class: 'dove-testo' },
        h('div', { class: 'dove-nome' }, 'Notifiche non attive'),
        h('div', { class: 'nota' }, n.ok ? 'Senza notifiche la domanda «stai ancora lavorando?» la vedi solo aprendo l\'app.' : n.motivo)),
      n.ok ? h('button', { type: 'button', class: 'btn btn-piccolo', onclick: () => apriImpostazioni('notifiche') }, 'Attiva') : null));
}

/* ──────────────────────────────────────────────────────── schermata */

export function disegnaTimer(el) {
  const data = giornoDelTimer();
  metti(el,
    cartaGiorno(data),
    cartaCronometro(data),
    cartaConti(data),
    cartaTratti(data),
    cartaSpese(data),
    avvisoNotifiche(),
    cartaMese());
}

let ultimaSituazione = '';
/** Ogni secondo cambiano solo i numeri: il resto non si ridisegna. */
export function battito() {
  const el = document.getElementById('tempo');
  if (!el || !s.timer) return;
  const data = giornoDelTimer();
  const ora = st.adesso();
  el.textContent = cronometro(st.lavoratoMs(data, ora));
  const c = st.contiGiorno(data, ora);
  const metti1 = (id, v) => { const x = document.getElementById(id); if (x && x.textContent !== v) x.textContent = v; };
  metti1('c-lavorate', hMM(c.totale));
  metti1('c-extra', hMM(c.extra));
  metti1('c-euro', euroFisso(c.importo));
  const sit = situazione(ora, st.cfgOrario());
  const x = document.getElementById('situazione');
  if (x && sit.testo !== ultimaSituazione) {
    ultimaSituazione = sit.testo;
    x.textContent = sit.testo;
    x.className = `situazione ${sit.ordinario ? 'ordinario' : 'extra'}`;
  }
}

