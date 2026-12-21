/* resoconti.js — straordinari del mese e dell'anno: totali, giorno per giorno, PDF, testo, CSV, pagati. */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { due, giornoLungo, hMM, isoData, MESI, numero, oreDecimali } from '../core/calcoli.js';
import { anniDisponibili, csv, delMese, euroFisso, luoghiGiornata, orariGiornata, perMese, somme, testoMese } from '../core/report.js';
import { perLuogo, testoLuogo } from '../core/luoghi.js';
import { delMeseSpese, sommeSpese } from '../core/spese.js';
import { apriSpese } from './spese.js';
import { pdfStraordinari } from '../core/resoconto-pdf.js';
import { avviso, condividiFile, condividiTesto, conferma, h, icona, metti } from './dom.js';
import { apriGiornata, bozzaDa } from './giornata.js';

let mese = isoData().slice(0, 7);

function sposta(delta) {
  const [a, m] = mese.split('-').map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  mese = `${d.getFullYear()}-${due(d.getMonth() + 1)}`;
}

const periodo = () => { const [a, m] = mese.split('-').map(Number); return `${MESI[m - 1]} ${a}`; };

export function disegnaResoconti(el) {
  const v = st.vista();
  const giornate = delMese(v.giornate, mese).filter((g) => g.segmenti?.length).sort((a, b) => a.data.localeCompare(b.data));
  const sm = somme(giornate);
  const anno = Number(mese.slice(0, 4));
  const mesi = perMese(v.giornate, anno);
  const sa = somme(v.giornate.filter((g) => g.data.startsWith(`${anno}-`)));
  const opz = { mese, tecnico: s.config.tecnico, intestazione: s.config.intestazione, tariffa: s.config.tariffa, cfg: st.cfgOrario(), spese: v.spese };
  const nonPagate = giornate.filter((g) => !g.pagato && g.minutiExtra > 0);
  const dove = perLuogo(giornate, st.cfgOrario());
  // spese extra: sempre a parte, con il loro totale (non si sommano agli straordinari)
  const spese = delMeseSpese(v.spese, mese).sort((a, b) => a.data.localeCompare(b.data));
  const ss = sommeSpese(spese);
  const daRimborsare = spese.filter((x) => !x.rimborsata);
  const speseAnno = (chiave) => sommeSpese(delMeseSpese(v.spese, chiave)).totale;

  metti(el,
    h('div', { class: 'testata-schermata' }, h('h1', {}, 'Resoconti')),
    h('section', { class: 'carta' },
      h('div', { class: 'mese-nav' },
        h('button', { type: 'button', class: 'tondo', 'aria-label': 'Mese precedente', onclick: () => { sposta(-1); disegnaResoconti(el); } }, icona('sinistra')),
        h('h2', {}, periodo()),
        h('button', { type: 'button', class: 'tondo', 'aria-label': 'Mese successivo', onclick: () => { sposta(1); disegnaResoconti(el); } }, icona('destra'))),
      h('div', { class: 'tessere' },
        h('div', { class: 'tessera' }, h('span', { class: 'tessera-etichetta' }, 'Giorni lavorati'), h('span', { class: 'tessera-valore' }, String(sm.giorni))),
        h('div', { class: 'tessera' }, h('span', { class: 'tessera-etichetta' }, 'Ore lavorate'), h('span', { class: 'tessera-valore' }, hMM(sm.minuti)), h('span', { class: 'tessera-nota' }, `ordinarie ${hMM(sm.ordinari)}`)),
        h('div', { class: 'tessera tessera-extra' }, h('span', { class: 'tessera-etichetta' }, 'Straordinario'), h('span', { class: 'tessera-valore', id: 'tot-extra' }, hMM(sm.extra)), h('span', { class: 'tessera-nota' }, `${numero(oreDecimali(sm.extra))} h`)),
        h('div', { class: 'tessera tessera-euro' }, h('span', { class: 'tessera-etichetta' }, 'Totale straordinari'), h('span', { class: 'tessera-valore', id: 'tot-euro' }, euroFisso(sm.importo)),
          sm.pagato > 0 ? h('span', { class: 'tessera-nota' }, `da pagare ${euroFisso(sm.daPagare)}`) : null)),
      h('div', { class: 'riga-azioni a-capo' },
        h('button', {
          type: 'button', class: 'btn btn-piccolo', id: 'pdf',
          onclick: () => condividiFile(pdfStraordinari(giornate, { ...opz, spese, periodo: periodo() }), `straordinari-${mese}.pdf`, 'application/pdf', { titolo: `Straordinari ${periodo()}` }),
        }, icona('documento'), 'PDF'),
        h('button', {
          type: 'button', class: 'btn btn-piccolo', id: 'testo',
          onclick: async () => { const r = await condividiTesto(testoMese(v.giornate, opz), `Straordinari ${periodo()}`); if (r === 'copiato') avviso('Testo copiato', { tipo: 'ok' }); },
        }, icona('condividi'), 'Testo'),
        h('button', {
          type: 'button', class: 'btn btn-piccolo', id: 'csv',
          onclick: () => condividiFile(csv(giornate, { spese }), `straordinari-${mese}.csv`, 'text/csv'),
        }, icona('documento'), 'CSV'),
        nonPagate.length ? h('button', {
          type: 'button', class: 'btn btn-piccolo',
          onclick: async () => {
            if (!(await conferma(`Segnare pagato lo straordinario di ${periodo()}?`, { si: 'Segna pagato', dettaglio: `${nonPagate.length} giornate, ${euroFisso(somme(nonPagate).daPagare)}.` }))) return;
            await st.segnaPagate(nonPagate, true);
            avviso('Segnato pagato', { tipo: 'ok' });
          },
        }, icona('spunta'), 'Segna pagato') : null)),
    h('section', { class: 'carta' },
      h('div', { class: 'carta-titolo' }, h('h2', {}, 'Giorno per giorno')),
      giornate.length
        ? h('div', { class: 'lista' }, giornate.map((g) => h('button', {
          type: 'button', class: 'voce', onclick: () => apriGiornata(bozzaDa(g, g.data)),
        },
        h('span', { class: 'voce-testo' },
          h('span', { class: 'voce-titolo' }, giornoLungo(g.data)),
          h('span', { class: 'voce-sotto' }, `${orariGiornata(g)}${g.origine === 'repair-timer' ? ' · ricostruita' : ''}`),
          luoghiGiornata(g) ? h('span', { class: 'voce-sotto voce-luoghi' }, luoghiGiornata(g)) : null),
        h('span', { class: 'voce-valori' },
          h('span', { class: 'voce-ore' }, `+${hMM(g.minutiExtra)}`),
          h('span', { class: 'voce-euro' }, euroFisso(g.importo))),
        v.inCoda.has(g.id) ? h('span', { class: 'etichetta-coda' }, 'da inviare') : null,
        g.pagato ? h('span', { class: 'etichetta-pagato' }, 'pagato') : null)))
        : h('p', { class: 'vuoto' }, 'Nessuna giornata in questo mese.')),
    h('section', { class: 'carta', id: 'spese-mese' },
      h('div', { class: 'carta-titolo' }, h('h2', {}, 'Spese extra'), h('span', { class: 'nota' }, 'a parte dagli straordinari')),
      h('div', { class: 'tessere tessere-piccole' },
        h('div', { class: 'tessera tessera-spese' }, h('span', { class: 'tessera-etichetta' }, 'Totale spese extra'), h('span', { class: 'tessera-valore', id: 'tot-spese' }, euroFisso(ss.totale)),
          ss.rimborsate > 0 ? h('span', { class: 'tessera-nota' }, `da rimborsare ${euroFisso(ss.daRimborsare)}`) : h('span', { class: 'tessera-nota' }, `${ss.giorni} ${ss.giorni === 1 ? 'giorno' : 'giorni'}`))),
      spese.length
        ? h('div', { class: 'lista' }, spese.map((x) => h('button', { type: 'button', class: 'voce', onclick: () => apriSpese(x.data) },
          h('span', { class: 'voce-testo' }, h('span', { class: 'voce-titolo' }, giornoLungo(x.data)), x.nota ? h('span', { class: 'voce-sotto' }, x.nota) : null),
          h('span', { class: 'voce-valori' }, h('span', { class: 'voce-ore' }, euroFisso(x.importo))),
          v.inCoda.has(x.id) ? h('span', { class: 'etichetta-coda' }, 'da inviare') : null,
          x.rimborsata ? h('span', { class: 'etichetta-pagato' }, 'rimborsate') : null)))
        : h('p', { class: 'vuoto' }, 'Nessuna spesa extra in questo mese.'),
      daRimborsare.length ? h('div', { class: 'riga-azioni a-capo' }, h('button', {
        type: 'button', class: 'btn btn-piccolo',
        onclick: async () => {
          if (!(await conferma(`Segnare rimborsate le spese extra di ${periodo()}?`, { si: 'Segna rimborsate', dettaglio: `${daRimborsare.length} giorni, ${euroFisso(sommeSpese(daRimborsare).totale)}.` }))) return;
          await st.segnaRimborsate(daRimborsare, true);
          avviso('Spese segnate rimborsate', { tipo: 'ok' });
        },
      }, icona('spunta'), 'Segna rimborsate')) : null),
    dove.length ? h('section', { class: 'carta', id: 'dove' },
      h('div', { class: 'carta-titolo' }, h('h2', {}, 'Dove hai lavorato')),
      h('table', { class: 'tabella-mesi tabella-luoghi' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Luogo'), h('th', {}, 'Giorni'), h('th', {}, 'Ore'), h('th', {}, 'Straord.'))),
        h('tbody', {}, dove.map((x) => h('tr', {},
          h('td', {}, x.luogo ? testoLuogo(x.luogo) : 'Non indicato'), h('td', {}, String(x.giorni)), h('td', {}, hMM(x.minuti)), h('td', {}, hMM(x.extra)))))),
      h('p', { class: 'nota' }, 'Ore di ogni luogo nel mese; lo straordinario è quello fuori orario fatto lì.')) : null,
    h('section', { class: 'carta' },
      h('div', { class: 'carta-titolo' }, h('h2', {}, `Anno ${anno}`),
        h('select', { class: 'campo corto', 'aria-label': 'Anno', onchange: (e) => { mese = `${e.target.value}-${mese.slice(5)}`; disegnaResoconti(el); } },
          anniDisponibili(v.giornate).map((x) => h('option', { value: x, selected: x === anno }, String(x))))),
      h('table', { class: 'tabella-mesi' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Mese'), h('th', {}, 'Giorni'), h('th', {}, 'Straord.'), h('th', {}, 'Importo'), h('th', {}, 'Spese'))),
        h('tbody', {}, mesi.filter((x) => x.giorni || speseAnno(x.chiave)).map((x) => h('tr', { class: x.chiave === mese ? 'scelto' : '', onclick: () => { mese = x.chiave; disegnaResoconti(el); } },
          h('td', {}, x.nome), h('td', {}, String(x.giorni)), h('td', {}, hMM(x.extra)), h('td', {}, euroFisso(x.importo)), h('td', {}, euroFisso(speseAnno(x.chiave)))))),
        h('tfoot', {}, h('tr', {}, h('th', {}, 'Totale'), h('th', {}, String(sa.giorni)), h('th', {}, hMM(sa.extra)), h('th', {}, euroFisso(sa.importo)),
          h('th', {}, euroFisso(sommeSpese(v.spese.filter((x) => x.data.startsWith(`${anno}-`))).totale))))),
      h('p', { class: 'nota' }, `Tariffa attuale ${euroFisso(s.config.tariffa)}/h; ogni giornata tiene la tariffa del giorno in cui è stata salvata. «Importo» = straordinari; «Spese» = spese extra, a parte.`)));
}
