/* giornata.js — il foglio per vedere e correggere una giornata: tratti lavorati, note, pagato.
 * Si usa anche per registrare a mano una giornata dimenticata. Le ore si ricalcolano mentre scrivi.
 */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { dataIt, giornoLungo, hMM, isoData } from '../core/calcoli.js';
import { calcolaGiornata, idGiornata } from '../core/archivio.js';
import { alMinuto, fasceDelGiorno, orarioMs, testoFasce } from '../core/orario.js';
import { euroFisso } from '../core/report.js';
import { apriFoglio, avviso, conferma, h, icona, metti } from './dom.js';
import { bottoneLuogo, scegliLuogo } from './luoghi.js';
import { segmentiDaBozza } from '../core/bozza.js';

export { segmentiDaBozza };

const msDa = (locale) => { const [d, o] = locale.split('T'); const [a, m, g] = d.split('-').map(Number); const [hh, mm] = o.split(':').map(Number); return new Date(a, m - 1, g, hh, mm).getTime(); };

/** Bozza modificabile da una giornata salvata (o vuota per quel giorno). */
export function bozzaDa(g, data) {
  return {
    id: g?.id || idGiornata(data),
    data: g?.data || data,
    // `dopo`: il tratto comincia il giorno dopo la giornata (dopo mezzanotte); luogo e GPS restano com'erano
    segmenti: (g?.segmenti || []).map((x) => ({
      da: x.da.slice(11, 16), a: x.a.slice(11, 16), dopo: x.da.slice(0, 10) > (g?.data || data),
      lungo: msDa(x.a) - msDa(x.da) >= 24 * 3600 * 1000, luogo: x.luogo || null, pos: x.pos || null,
    })),
    note: g?.note || '',
    pagato: !!g?.pagato,
    pagatoIl: g?.pagatoIl || null,
    tariffa: g?.tariffa ?? s.config.tariffa,
    chiusa: g ? !!g.chiusa : true,
    origine: g?.origine || null,
    creato: g?.creato || null,
    esistente: !!g,
  };
}

export function apriGiornata(b) {
  const timerQui = s.timer && s.timer.data === b.data;
  // com'era la giornata all'apertura: se intanto cambia (timer fermato dalla domanda), non si sovrascrive
  // (il timer conta solo se è di quel giorno: un timer di oggi non rende vecchia la modifica di ieri)
  const firma = () => {
    const t = s.timer && s.timer.data === b.data ? s.timer : null;
    return JSON.stringify([st.giornata(b.data)?.modificato || null, t?.id || null, t?.da || null]);
  };
  let firmaIniziale = firma();
  const inCorso = () => (s.timer && s.timer.data === b.data ? { da: s.timer.da, a: alMinuto(st.adesso()) } : null);
  const righe = h('div', { class: 'tratti' });
  const totali = h('div', { class: 'tessere tessere-piccole' });
  const errore = h('p', { class: 'nota avvertenza', 'aria-live': 'polite' });
  const campoData = h('input', { type: 'date', class: 'campo', value: b.data, disabled: b.esistente || timerQui, 'aria-label': 'Giorno' });
  const note = h('textarea', { class: 'campo', rows: 2, value: b.note, placeholder: 'Note (es. trasferta, reperibilità)', 'aria-label': 'Note' });
  const pagato = h('input', { type: 'checkbox', class: 'interruttore', checked: b.pagato, 'aria-label': 'Straordinario già pagato' });
  const orarioGiorno = h('p', { class: 'nota' });
  let importoCalcolato = 0;

  function ricalcola() {
    orarioGiorno.textContent = `Orario ordinario del ${dataIt(b.data)}: ${testoFasce(fasceDelGiorno(b.data, st.cfgOrario()))}`;
    const r = segmentiDaBozza(b, { inCorso: inCorso() });
    errore.textContent = r.errore || '';
    if (r.errore) return null;
    const g = calcolaGiornata({ segmenti: r.segmenti, tariffa: b.tariffa }, st.cfgOrario());
    importoCalcolato = g.importo;
    metti(totali,
      h('div', { class: 'tessera' }, h('span', { class: 'tessera-etichetta' }, 'Lavorate'), h('span', { class: 'tessera-valore' }, hMM(g.minuti))),
      h('div', { class: 'tessera tessera-extra' }, h('span', { class: 'tessera-etichetta' }, 'Straordinario'), h('span', { class: 'tessera-valore' }, hMM(g.minutiExtra))),
      h('div', { class: 'tessera tessera-euro' }, h('span', { class: 'tessera-etichetta' }, `A ${euroFisso(b.tariffa)}/h`), h('span', { class: 'tessera-valore' }, euroFisso(g.importo))));
    return r.segmenti;
  }

  function disegnaRighe() {
    metti(righe,
      b.segmenti.map((x, i) => {
        const da = h('input', { type: 'time', class: 'campo', value: x.da, 'aria-label': `Inizio tratto ${i + 1}` });
        const a = h('input', { type: 'time', class: 'campo', value: x.a, 'aria-label': `Fine tratto ${i + 1}` });
        da.addEventListener('input', () => { x.da = da.value; x.lungo = false; ricalcola(); });
        a.addEventListener('input', () => { x.a = a.value; x.lungo = false; ricalcola(); });
        const dopo = h('button', {
          type: 'button', class: `chip-dopo${x.dopo ? ' attivo' : ''}`, 'aria-pressed': x.dopo ? 'true' : 'false',
          title: 'Comincia dopo mezzanotte (il giorno dopo)', 'aria-label': `Tratto ${i + 1} dopo mezzanotte`,
          onclick: () => { x.dopo = !x.dopo; disegnaRighe(); ricalcola(); },
        }, '+1');
        const luogo = bottoneLuogo(x.luogo, () => scegliLuogo({
          titolo: `Dove, ${x.da || '…'}–${x.a || '…'}`, attuale: x.luogo, gps: false,
          onScelta: (l) => { x.luogo = l; disegnaRighe(); },
        }), { vuoto: 'Luogo non indicato' });
        return h('div', { class: 'tratto-blocco' },
          h('div', { class: 'tratto-riga' },
            da, h('span', { class: 'trattino' }, '–'), a, dopo,
            h('button', { type: 'button', class: 'tondo piccolo', 'aria-label': `Togli il tratto ${i + 1}`, onclick: () => { b.segmenti.splice(i, 1); disegnaRighe(); ricalcola(); } }, icona('cestino'))),
          luogo);
      }),
      b.segmenti.length ? null : h('p', { class: 'vuoto' }, 'Nessun tratto: aggiungine uno.'),
      timerQui ? h('p', { class: 'nota' }, `In corso dalle ${orarioMs(s.timer.da)}: quel tratto si salva da solo quando fai pausa o fine giornata.`) : null);
  }

  campoData.addEventListener('change', () => {
    if (!campoData.value) return;
    b.data = campoData.value;
    b.id = idGiornata(b.data);
    firmaIniziale = firma(); // un altro giorno: si confronta con quello
    ricalcola();
  });

  async function salva(e) {
    e.preventDefault();
    if (firma() !== firmaIniziale) {
      f.chiudi('cambiata');
      avviso('Mentre la modificavi la giornata è cambiata (timer fermato o ripreso): riaprila e rifai la modifica.', { tipo: 'errore', durata: 7000 });
      return;
    }
    const segmenti = ricalcola();
    if (!segmenti) return;
    if (!b.esistente && st.giornata(b.data) && !(await conferma(`Il ${dataIt(b.data)} c'è già`, { si: 'Sostituisci', pericolo: true, dettaglio: 'Quella giornata viene sostituita da questa.' }))) return;
    const g0 = st.giornata(b.data) || {};
    const rec = {
      ...g0,
      id: b.id, data: b.data, segmenti, note: note.value.trim(),
      pagato: pagato.checked, pagatoIl: pagato.checked ? (b.pagatoIl || isoData()) : null,
      // già pagata e ancora spuntata: resta pagato quanto prima (se ora è di più torna «da pagare» per la differenza);
      // spuntata adesso: pagato tutto; tolta la spunta: niente pagato
      pagatoImporto: pagato.checked
        ? (b.pagato ? (Number.isFinite(g0.pagatoImporto) ? g0.pagatoImporto : (g0.importo ?? importoCalcolato)) : importoCalcolato)
        : (b.pagato ? null : (g0.pagatoImporto ?? null)),
      tariffa: b.tariffa, chiusa: b.chiusa, creato: b.creato || g0.creato,
    };
    if (b.origine) rec.origine = b.origine;
    if (!segmenti.length && !timerQui) {
      if (b.esistente && await conferma('Nessun tratto: togliere la giornata?', { si: 'Togli', pericolo: true })) {
        await st.eliminaGiornata(g0);
        f.chiudi('fatto');
        avviso('Giornata tolta');
      }
      return;
    }
    const g = await st.salvaGiornata(rec);
    f.chiudi('fatto');
    const tornata = rec.pagato && !g.pagato ? ' · c\'è straordinario nuovo: torna «da pagare»' : '';
    avviso(`Salvata: ${hMM(g.minuti)} lavorate, straordinario ${hMM(g.minutiExtra)} = ${euroFisso(g.importo)}${tornata}`, { tipo: 'ok', durata: 5000 });
  }

  const corpo = h('form', { class: 'modulo giornata', onsubmit: salva },
    b.esistente ? null : h('label', { class: 'etichetta-campo' }, 'Giorno', campoData),
    orarioGiorno,
    h('div', { class: 'titolo-campo' }, h('span', {}, 'Tratti lavorati'),
      h('button', {
        type: 'button', class: 'btn btn-piccolo',
        onclick: () => {
          const ultimo = b.segmenti[b.segmenti.length - 1];
          // dopo un tratto che passa la mezzanotte, il nuovo comincia il giorno dopo
          const dopo = !!ultimo && (ultimo.dopo || (ultimo.a && ultimo.a < ultimo.da));
          b.segmenti.push({ da: ultimo ? ultimo.a : '06:00', a: '', dopo, luogo: ultimo?.luogo || null, pos: null });
          disegnaRighe();
          righe.querySelectorAll('input[type=time]')[b.segmenti.length * 2 - 1]?.focus();
        },
      }, icona('piu'), 'Aggiungi tratto')),
    righe,
    errore,
    totali,
    h('label', { class: 'etichetta-campo' }, 'Note', note),
    h('label', { class: 'riga-interruttore' }, h('span', {}, h('strong', {}, 'Straordinario già pagato')), pagato),
    b.origine === 'repair-timer' ? h('p', { class: 'nota' }, 'Ricostruita dai dati di Repair Timer: contiene solo il tempo passato dai clienti. Aggiungi qui spostamenti, ufficio, sere.') : null,
    h('p', { class: 'nota' }, `Tariffa di questa giornata: ${euroFisso(b.tariffa)}/h (cambiare la tariffa nelle impostazioni non riscrive le giornate già salvate).`),
    h('div', { class: 'bottoni' },
      h('button', { type: 'submit', class: 'btn btn-primario btn-grande' }, icona('spunta'), 'Salva'),
      b.esistente && !timerQui ? h('button', {
        type: 'button', class: 'btn btn-pericolo-testo',
        onclick: async () => {
          if (!(await conferma(`Togliere la giornata del ${dataIt(b.data)}?`, { si: 'Togli', pericolo: true, dettaglio: 'Su GitHub resta nella cronologia dei commit.' }))) return;
          await st.eliminaGiornata(st.giornata(b.data));
          f.chiudi('fatto');
          avviso('Giornata tolta');
        },
      }, icona('cestino'), 'Togli la giornata') : null));

  disegnaRighe();
  ricalcola();
  const f = apriFoglio(corpo, { titolo: b.esistente ? giornoLungo(b.data) : 'Giornata a mano', classe: 'foglio-alto' });
  return f;
}
