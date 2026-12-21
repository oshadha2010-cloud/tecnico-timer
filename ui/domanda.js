/* domanda.js — «Stai ancora lavorando?»: il foglio che compare quando la domanda è arrivata
 * (notifica toccata, app riaperta, o app aperta all'ora giusta). Senza risposta il tempo
 * dopo l'ultima conferma resta «da confermare»: si decide qui fino a che ora vale.
 */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { durataUmana, isoData } from '../core/calcoli.js';
import { orarioMs } from '../core/orario.js';
import { apriFoglio, avviso, h, icona } from './dom.js';

let aperta = null;
let rinviataFino = 0;

const quandoBreve = (ms) => {
  const oggi = isoData() === isoData(new Date(ms));
  return oggi ? orarioMs(ms) : `${orarioMs(ms)} del ${new Date(ms).toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' })}`;
};

/** Da chiamare spesso (ogni secondo, al ritorno in primo piano): apre il foglio se serve. */
export function controllaDomanda({ forza = false } = {}) {
  if (!s.pronto) return;
  if (!s.timer || !st.domandaScaduta()) {
    if (aperta) { aperta.chiudi('superata'); aperta = null; }
    return;
  }
  if (aperta) return;
  if (!forza && Date.now() < rinviataFino) return;
  apri();
}

/**
 * Giorno e ora in cui ho smesso → istante. Il giorno lo sceglie chi risponde (compare solo se
 * dall'ultima conferma è cambiata la data): niente salti di 24 ore indovinati, niente sorprese
 * col cambio dell'ora legale. Deve stare tra l'ultima conferma e adesso.
 */
export function istanteDa(giorno, hhmm, t, ora = st.adesso()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m || +m[1] > 23 || +m[2] > 59) return { errore: 'Scrivi un orario, es. 18:30' };
  const g = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(giorno || ''));
  if (!g) return { errore: 'Scegli il giorno' };
  const ms = new Date(+g[1], +g[2] - 1, +g[3], +m[1], +m[2]).getTime();
  if (ms < t.confermato - 60000) return { errore: `È prima dell'ultima conferma (${quandoBreve(t.confermato)})` };
  if (ms > ora) return { errore: 'È più tardi di adesso' };
  return { ms };
}

function apri() {
  const t = s.timer;
  const q = t.domanda;
  const ora = st.adesso();
  const daConfermare = Math.max(0, Math.round((ora - t.confermato) / 60000));
  const smessoAlle = Math.max(q.quando, t.confermato);
  let risposto = false;

  const campoOra = h('input', { type: 'time', class: 'campo', value: orarioMs(smessoAlle), 'aria-label': 'Ora in cui hai smesso' });
  // il giorno serve solo se dall'ultima conferma è cambiata la data (es. app riaperta il giorno dopo)
  const piuGiorni = isoData(new Date(t.confermato)) !== isoData(new Date(ora));
  const campoGiorno = h('input', {
    type: 'date', class: 'campo', value: isoData(new Date(smessoAlle)), min: isoData(new Date(t.confermato)), max: isoData(new Date(ora)),
    'aria-label': 'Giorno in cui hai smesso',
  });
  const errore = h('p', { class: 'nota avvertenza', 'aria-live': 'polite' });
  const altraOra = h('div', { class: 'altra-ora', hidden: true },
    piuGiorni ? h('label', { class: 'etichetta-campo' }, 'Il giorno', campoGiorno) : null,
    h('label', { class: 'etichetta-campo' }, 'Ho smesso alle', campoOra),
    errore,
    h('button', {
      type: 'button', class: 'btn btn-primario',
      onclick: async () => {
        const r = istanteDa(piuGiorni ? campoGiorno.value : isoData(new Date(t.confermato)), campoOra.value, s.timer);
        if (r.errore) { errore.textContent = r.errore; return; }
        await fine(r.ms);
      },
    }, icona('spunta'), 'Ferma a quest\'ora'));

  async function si() {
    risposto = true;
    await st.confermaLavoro();
    f.chiudi('fatto');
    const d = s.timer?.domanda;
    avviso(`Confermato fino alle ${orarioMs(st.adesso())}${d ? `: ti richiedo alle ${quandoBreve(d.quando)}` : ''}`, { tipo: 'ok', durata: 4500 });
  }

  async function fine(ms) {
    risposto = true;
    await st.ferma({ fine: ms });
    f.chiudi('fatto');
    avviso(`Fermato alle ${quandoBreve(ms)}. Quando riprendi tocca «Riprendo», a fine giornata «Fine giornata».`, { durata: 6000 });
  }

  const corpo = h('div', { class: 'domanda' },
    h('p', { class: 'domanda-testo' }, q.testo),
    h('p', { class: 'nota' }, `Ultima conferma alle ${quandoBreve(t.confermato)}${daConfermare ? ` · da allora ${durataUmana(daConfermare)} da confermare` : ''}.`),
    h('div', { class: 'bottoni' },
      h('button', { type: 'button', class: 'btn btn-avvia', id: 'domanda-si', onclick: si }, icona('play', { pieno: true }), 'Sì, sto lavorando'),
      h('button', { type: 'button', class: 'btn btn-stop', id: 'domanda-no', onclick: () => fine(smessoAlle) }, icona('stop', { pieno: true }), `No, ho smesso alle ${orarioMs(smessoAlle)}`),
      h('button', {
        type: 'button', class: 'btn btn-testo', id: 'domanda-altra',
        onclick: () => { altraOra.hidden = false; campoOra.focus(); },
      }, icona('orologio'), 'Ho smesso a un\'altra ora…')),
    altraOra);

  const f = apriFoglio(corpo, {
    titolo: 'Stai ancora lavorando?', classe: 'foglio-domanda',
    onChiudi: () => {
      aperta = null;
      if (!risposto) rinviataFino = Date.now() + 5 * 60 * 1000; // chiuso senza rispondere: lo richiedo fra 5 minuti
    },
  });
  aperta = f;
}
