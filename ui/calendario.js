/* calendario.js — il mese a colpo d'occhio: giorni lavorati, straordinario di ogni giorno, festivi. */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { due, durataUmana, giornoLungo, hMM, isoData, MESI } from '../core/calcoli.js';
import { fasceDelGiorno, festivo, testoFasce } from '../core/orario.js';
import { delMese, euroFisso, orariGiornata, somme } from '../core/report.js';
import { testoLuogo } from '../core/luoghi.js';
import { h, icona, metti } from './dom.js';
import { apriGiornata, bozzaDa } from './giornata.js';
import { apriSpese, rigaSpese } from './spese.js';
import { delMeseSpese, sommeSpese } from '../core/spese.js';

const INTESTAZIONE = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const NOMI_GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

let mese = isoData().slice(0, 7);
let giorno = isoData();

function spostaMese(delta) {
  const [a, m] = mese.split('-').map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  mese = `${d.getFullYear()}-${due(d.getMonth() + 1)}`;
  const oggi = isoData();
  if (oggi.startsWith(mese)) giorno = oggi;
  else giorno = delMese(st.vista().giornate, mese).map((g) => g.data).sort()[0] || `${mese}-01`;
}

export function vaiAl(data) { giorno = data; mese = data.slice(0, 7); }

export function disegnaCalendario(el) {
  const v = st.vista();
  const cfg = st.cfgOrario();
  const [a, m] = mese.split('-').map(Number);
  const primo = new Date(a, m - 1, 1);
  const giorniNelMese = new Date(a, m, 0).getDate();
  const vuotiPrima = (primo.getDay() + 6) % 7; // lunedì = 0
  const oggi = isoData();

  const celle = [];
  for (let i = 0; i < vuotiPrima; i++) celle.push(h('span', { class: 'giorno vuoto', 'aria-hidden': 'true' }));
  for (let g = 1; g <= giorniNelMese; g++) {
    const data = `${mese}-${due(g)}`;
    const gg = v.perData.get(data);
    const inCorso = s.timer?.data === data;
    const extra = inCorso ? st.contiGiorno(data).extra : gg?.minutiExtra || 0;
    const lavorato = !!(gg?.segmenti?.length || inCorso);
    const settimana = (vuotiPrima + g - 1) % 7;
    const nomeFestivo = festivo(data, cfg.altriFestivi);
    const classi = ['giorno'];
    if (data === oggi) classi.push('oggi');
    if (data === giorno) classi.push('scelto');
    if (lavorato) classi.push('pieno');
    if (extra > 0) classi.push('con-extra');
    if (settimana === 6 || nomeFestivo) classi.push('festivo');
    if (nomeFestivo) classi.push('festa');
    celle.push(h('button', {
      type: 'button', class: classi.join(' '),
      'aria-label': `${NOMI_GIORNI[settimana]} ${g} ${MESI[m - 1]}${nomeFestivo ? ` (${nomeFestivo})` : ''}${lavorato ? `: straordinario ${durataUmana(extra)}` : ''}`,
      'aria-pressed': data === giorno ? 'true' : 'false',
      onclick: () => { giorno = data; disegnaCalendario(el); },
    },
    h('span', { class: 'giorno-num' }, String(g)),
    lavorato ? h('span', { class: 'giorno-ore' }, extra ? `+${hMM(extra)}` : '0:00') : null,
    gg && v.inCoda.has(gg.id) ? h('span', { class: 'giorno-coda', 'aria-hidden': 'true' }) : null,
    gg?.origine === 'repair-timer' ? h('span', { class: 'giorno-ricostruito', 'aria-hidden': 'true' }) : null));
  }

  const tot = somme(delMese(v.giornate, mese));
  const g = v.perData.get(giorno);
  const nomeFestivo = festivo(giorno, cfg.altriFestivi);
  const conti = st.contiGiorno(giorno);

  metti(el,
    h('div', { class: 'testata-schermata' }, h('h1', {}, 'Calendario')),
    h('section', { class: 'carta' },
      h('div', { class: 'mese-nav' },
        h('button', { type: 'button', class: 'tondo', 'aria-label': 'Mese precedente', onclick: () => { spostaMese(-1); disegnaCalendario(el); } }, icona('sinistra')),
        h('h2', { 'aria-live': 'polite' }, `${MESI[m - 1]} ${a}`),
        h('button', { type: 'button', class: 'tondo', 'aria-label': 'Mese successivo', onclick: () => { spostaMese(1); disegnaCalendario(el); } }, icona('destra'))),
      h('div', { class: 'griglia-mese', role: 'group', 'aria-label': `Giorni di ${MESI[m - 1]} ${a}` },
        ...INTESTAZIONE.map((x, i) => h('span', { class: `giorno-testa${i >= 6 ? ' festivo' : ''}`, 'aria-hidden': 'true' }, x)),
        ...celle),
      h('p', { class: 'riepilogo-mese' }, tot.giorni
        ? `Straordinario ${hMM(tot.extra)} h = ${euroFisso(tot.importo)} · ${tot.giorni} ${tot.giorni === 1 ? 'giorno' : 'giorni'} · lavorate ${durataUmana(tot.minuti)}`
        : 'Nessuna giornata in questo mese.'),
      (() => { const ss = sommeSpese(delMeseSpese(st.vista().spese, mese)); return ss.giorni ? h('p', { class: 'nota', id: 'spese-mese-cal' }, `Spese extra del mese (a parte): ${euroFisso(ss.totale)} · ${ss.giorni} ${ss.giorni === 1 ? 'giorno' : 'giorni'}`) : null; })(),
      h('p', { class: 'nota legenda' }, 'In ogni giorno: le ore di straordinario. Rosso: domenica e festivi. Puntino viola: ricostruita da Repair Timer.')),
    h('section', { class: 'carta' },
      h('div', { class: 'carta-titolo' },
        h('h2', {}, giornoLungo(giorno)),
        nomeFestivo ? h('span', { class: 'etichetta-festivo' }, `Festivo: ${nomeFestivo}`) : null),
      h('p', { class: 'nota' }, `Orario ordinario: ${testoFasce(fasceDelGiorno(giorno, cfg))}`),
      g?.segmenti?.length || s.timer?.data === giorno
        ? h('div', {},
          h('p', {}, orariGiornata(g || { segmenti: [] }, { luoghi: true }) || '',
            s.timer?.data === giorno ? ` (timer acceso${s.timer.luogo ? `, ora: ${testoLuogo(s.timer.luogo)}` : ''})` : ''),
          h('div', { class: 'tessere tessere-piccole' },
            h('div', { class: 'tessera' }, h('span', { class: 'tessera-etichetta' }, 'Lavorate'), h('span', { class: 'tessera-valore' }, hMM(conti.totale))),
            h('div', { class: 'tessera tessera-extra' }, h('span', { class: 'tessera-etichetta' }, 'Straordinario'), h('span', { class: 'tessera-valore' }, hMM(conti.extra))),
            h('div', { class: 'tessera tessera-euro' }, h('span', { class: 'tessera-etichetta' }, g?.pagato ? 'Pagato' : 'Importo'), h('span', { class: 'tessera-valore' }, euroFisso(conti.importo)))),
          g?.note ? h('p', { class: 'nota' }, g.note) : null,
          g?.origine === 'repair-timer' ? h('p', { class: 'nota' }, 'Ricostruita da Repair Timer: solo il tempo dai clienti. Tocca «Modifica» per aggiungere spostamenti, ufficio, sere.') : null)
        : h('p', { class: 'vuoto' }, 'Nessun lavoro registrato in questo giorno.'),
      rigaSpese(giorno),
      h('div', { class: 'riga-azioni a-capo' },
        h('button', { type: 'button', class: 'btn btn-piccolo', onclick: () => apriGiornata(bozzaDa(g, giorno)) },
          icona(g ? 'matita' : 'piu'), g ? 'Modifica' : 'Aggiungi in questo giorno'),
        h('button', { type: 'button', class: 'btn btn-piccolo', id: 'cal-spese', onclick: () => apriSpese(giorno) }, icona('euro'), 'Spese extra'))));
}
