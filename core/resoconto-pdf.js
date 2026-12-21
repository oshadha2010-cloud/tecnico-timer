/* resoconto-pdf.js — il riepilogo degli straordinari del mese in PDF A4: giorno per giorno e totale;
 * sotto, a parte e con il loro totale, le spese extra (non si sommano agli straordinari). */

import { dataIt, GIORNI, hMM, isoData, numero, oreDecimali } from './calcoli.js';
import { DocumentoPdf } from './pdf.js';
import { euroFisso, orariGiornata, somme, tariffaOraria, tariffeStraordinario, testoOrario, testoTariffa } from './report.js';
import { conImporto, sommeSpese } from './spese.js';

const VERDE = [0.05, 0.46, 0.43];
const TESTO = [0.1, 0.12, 0.16];
const GRIGIO = [0.42, 0.45, 0.52];
const RIGA = [0.86, 0.88, 0.92];

/**
 * @param {object[]} giornate  del periodo
 * @param {object} o { periodo, tecnico, intestazione, tariffa, cfg, oggi, spese }
 * @returns {Uint8Array}
 */
export function pdfStraordinari(giornate, { periodo, tecnico = '', intestazione = 'Repair Service', tariffa = 10, cfg = {}, oggi = new Date(), spese = [] }) {
  const doc = new DocumentoPdf();
  const righe = giornate.filter((g) => g.segmenti?.length).sort((a, b) => a.data.localeCompare(b.data));
  const X = { data: doc.m + 4, orari: doc.m + 96, lavorate: doc.destra - 170, extra: doc.destra - 92, importo: doc.destra - 4 };
  const larghezzaOrari = X.lavorate - 44 - X.orari;

  const intestazioneTabella = () => {
    doc.y -= 4;
    doc.riquadro(doc.m, doc.y - 6, doc.larghezzaUtile, 18, [0.93, 0.97, 0.96]);
    const o = { dim: 7.5, grassetto: true, colore: GRIGIO };
    doc.testo(X.data, doc.y, 'GIORNO', o);
    doc.testo(X.orari, doc.y, 'ORARI E LUOGHI', o);
    doc.testo(X.lavorate, doc.y, 'LAVORATE', { ...o, allinea: 'destra' });
    doc.testo(X.extra, doc.y, 'STRAORD.', { ...o, allinea: 'destra' });
    doc.testo(X.importo, doc.y, 'IMPORTO', { ...o, allinea: 'destra' });
    doc.y -= 20;
  };

  doc.testo(doc.m, doc.y - 8, intestazione.toUpperCase(), { dim: 17, grassetto: true, colore: VERDE });
  doc.testo(doc.destra, doc.y - 4, 'Riepilogo straordinari', { dim: 12, grassetto: true, allinea: 'destra' });
  doc.testo(doc.destra, doc.y - 18, `emesso il ${dataIt(isoData(oggi))}`, { dim: 8.5, colore: GRIGIO, allinea: 'destra' });
  doc.y -= 32;
  doc.linea(doc.m, doc.y, doc.destra, doc.y, { spessore: 1.2, colore: VERDE });
  doc.y -= 22;

  const colonna2 = doc.m + doc.larghezzaUtile * 0.55;
  doc.testo(doc.m, doc.y, 'TECNICO', { dim: 7.5, grassetto: true, colore: GRIGIO });
  doc.testo(colonna2, doc.y, 'PERIODO', { dim: 7.5, grassetto: true, colore: GRIGIO });
  doc.y -= 15;
  doc.testo(doc.m, doc.y, tecnico || '—', { dim: 13, grassetto: true });
  doc.testo(colonna2, doc.y, periodo, { dim: 11, grassetto: true });
  doc.y -= 14;
  for (const r of doc.aCapo(`Orario ordinario: ${testoOrario(cfg)}. Straordinario = ore lavorate fuori da questo orario.`, doc.larghezzaUtile, 8.5)) {
    doc.testo(doc.m, doc.y, r, { dim: 8.5, colore: GRIGIO });
    doc.y -= 11;
  }
  doc.y -= 10;

  // spazio di una pagina nuova sotto l'intestazione della tabella: 6 (onNuovaPagina) + 4 + 20
  // (intestazioneTabella e testaSpese), fino al piè di pagina
  const spazioPagina = doc.H - doc.m - 30 - (doc.m + doc.piede);

  /**
   * Una riga di tabella. A sinistra il giorno, a destra i numeri (`destra`) con sotto l'importo le
   * righe piccole (`sotto`: tariffa, «pagato»…): stanno sempre insieme, sulla pagina dove la riga
   * comincia. Al centro le righe di testo (orari, luoghi, note): se non stanno nella pagina continuano
   * sulle pagine dopo (nuovaPagina ridisegna l'intestazione della tabella) con «(segue)» accanto alla
   * data, invece di uscire dal fondo del foglio. Una riga che sta in una pagina non viene mai spezzata.
   */
  const rigaTabella = ({ giorno, data, xTesto, testi, destra, xSotto, sotto = [] }) => {
    const altoTesti = testi.reduce((h, t) => h + t.passo, 0);
    const altoDestra = (1 + sotto.length) * 10.5;
    doc.serve(Math.min(Math.max(altoTesti, altoDestra) + 10, spazioPagina - 1));
    const y0 = doc.y;
    doc.testo(X.data, y0, giorno, { dim: 9 });
    destra(y0);
    sotto.forEach(([t, o], i) => doc.testo(xSotto, y0 - (i + 1) * 10.5, t, { dim: 7.5, allinea: 'destra', ...o }));
    let y = y0;
    let girata = false;
    for (const t of testi) {
      if (y - 10 < doc.m + doc.piede) {
        doc.nuovaPagina();
        girata = true;
        y = doc.y;
        doc.testo(X.data, y, `${dataIt(data)} (segue)`, { dim: 8, colore: GRIGIO });
      }
      doc.testo(xTesto, y, t.testo, { dim: t.dim, colore: t.colore });
      y -= t.passo;
    }
    doc.y = (girata ? y : Math.min(y, y0 - altoDestra)) - 3;
    doc.linea(doc.m, doc.y + 6, doc.destra, doc.y + 6, { colore: RIGA });
    doc.y -= 8;
  };

  // più tariffe nel periodo: ogni giorno con straordinario dice la sua sotto l'importo
  const piuTariffe = tariffeStraordinario(righe).length > 1;
  const PAGATO = { grassetto: true, colore: [0.1, 0.5, 0.25] };

  doc.onNuovaPagina = () => { doc.y -= 6; intestazioneTabella(); };
  intestazioneTabella();
  if (!righe.length) {
    doc.testo(X.data, doc.y, 'Nessuna giornata nel periodo.', { dim: 10, colore: GRIGIO });
    doc.y -= 20;
  }
  for (const g of righe) {
    const [a, m, d] = g.data.split('-').map(Number);
    const orari = doc.aCapo(orariGiornata(g, { luoghi: true }), larghezzaOrari, 9);
    const note = g.note ? doc.aCapo(g.note, larghezzaOrari, 8) : [];
    const sotto = [];
    if (piuTariffe && g.minutiExtra > 0) sotto.push([`× ${tariffaOraria(g.tariffa)}`, { colore: GRIGIO }]);
    if (g.pagato) sotto.push(['pagato', PAGATO]);
    rigaTabella({
      giorno: `${GIORNI[new Date(a, m - 1, d).getDay()].slice(0, 3)} ${dataIt(g.data)}`,
      data: g.data,
      xTesto: X.orari,
      testi: [
        ...orari.map((r) => ({ testo: r, dim: 9, passo: 11.5, colore: TESTO })),
        ...note.map((r) => ({ testo: r, dim: 8, passo: 10, colore: GRIGIO })),
      ],
      destra: (y0) => {
        doc.testo(X.lavorate, y0, hMM(g.minuti), { dim: 9, allinea: 'destra' });
        doc.testo(X.extra, y0, hMM(g.minutiExtra), { dim: 9, grassetto: true, allinea: 'destra' });
        doc.testo(X.importo, y0, euroFisso(g.importo), { dim: 9, grassetto: true, allinea: 'destra', colore: g.minutiExtra ? TESTO : GRIGIO });
      },
      xSotto: X.importo,
      sotto,
    });
  }

  const s = somme(righe);
  const voci = [
    ['Giorni lavorati', String(s.giorni)],
    ['Ore lavorate', `${hMM(s.minuti)} h`],
    ['di cui ordinarie', `${hMM(s.ordinari)} h`],
    ['Ore di straordinario', `${hMM(s.extra)} h (${numero(oreDecimali(s.extra))})`],
    ['Tariffa straordinario', testoTariffa(righe, tariffa)],
  ];
  const finali = [['TOTALE STRAORDINARI', euroFisso(s.importo)]];
  if (s.pagato > 0) finali.push(['Già pagato', `- ${euroFisso(s.pagato)}`], ['DA PAGARE', euroFisso(s.daPagare)]);
  doc.onNuovaPagina = null;
  doc.serve(voci.length * 15 + finali.length * 22 + 30);
  doc.y -= 10;
  const xE = doc.destra - 250;
  for (const [e, v] of voci) {
    doc.testo(xE, doc.y, e, { dim: 9.5, colore: GRIGIO });
    doc.testo(doc.destra - 4, doc.y, v, { dim: 9.5, allinea: 'destra' });
    doc.y -= 15;
  }
  doc.y -= 2;
  for (const [e, v] of finali) {
    const forte = e.startsWith('TOTALE') || e === 'DA PAGARE';
    if (forte) doc.riquadro(xE - 8, doc.y - 7, doc.destra - xE + 8, 22, [0.9, 0.97, 0.95]);
    doc.testo(xE, doc.y, e, { dim: forte ? 11 : 9.5, grassetto: forte, colore: forte ? TESTO : GRIGIO });
    doc.testo(doc.destra - 4, doc.y, v, { dim: forte ? 12 : 9.5, grassetto: forte, colore: forte ? VERDE : TESTO, allinea: 'destra' });
    doc.y -= 22;
  }

  // ── spese extra: sezione a parte, con il suo totale
  const sp = conImporto(spese).sort((a, b) => a.data.localeCompare(b.data));
  if (sp.length) {
    const XS = { data: doc.m + 4, nota: doc.m + 96, importo: doc.destra - 4 };
    const larghezzaNota = XS.importo - 80 - XS.nota;
    const testaSpese = () => {
      doc.y -= 4;
      doc.riquadro(doc.m, doc.y - 6, doc.larghezzaUtile, 18, [0.97, 0.95, 0.9]);
      const o = { dim: 7.5, grassetto: true, colore: GRIGIO };
      doc.testo(XS.data, doc.y, 'GIORNO', o);
      doc.testo(XS.nota, doc.y, 'NOTA', o);
      doc.testo(XS.importo, doc.y, 'SPESE EXTRA', { ...o, allinea: 'destra' });
      doc.y -= 20;
    };
    doc.serve(90);
    doc.y -= 18;
    doc.testo(doc.m, doc.y, 'Spese extra', { dim: 12, grassetto: true });
    doc.testo(doc.destra, doc.y, 'a parte, non comprese negli straordinari', { dim: 8.5, colore: GRIGIO, allinea: 'destra' });
    doc.y -= 16;
    doc.onNuovaPagina = () => { doc.y -= 6; testaSpese(); };
    testaSpese();
    for (const x of sp) {
      const [a, m, d] = x.data.split('-').map(Number);
      // una nota fatta solo di emoji nel PDF resta vuota (testoWinAnsi le toglie): allora «—»
      const scritte = doc.aCapo(x.nota || '', larghezzaNota, 9);
      const vuota = !scritte.some(Boolean);
      const note = vuota ? ['—'] : scritte;
      rigaTabella({
        giorno: `${GIORNI[new Date(a, m - 1, d).getDay()].slice(0, 3)} ${dataIt(x.data)}`,
        data: x.data,
        xTesto: XS.nota,
        testi: note.map((r) => ({ testo: r, dim: 9, passo: 11.5, colore: vuota ? GRIGIO : TESTO })),
        destra: (y0) => doc.testo(XS.importo, y0, euroFisso(x.importo), { dim: 9, grassetto: true, allinea: 'destra' }),
        xSotto: XS.importo,
        sotto: x.rimborsata ? [['rimborsate', PAGATO]] : [],
      });
    }
    const ss = sommeSpese(sp);
    const finaliSpese = [['TOTALE SPESE EXTRA', euroFisso(ss.totale)]];
    if (ss.rimborsate > 0) finaliSpese.push(['Già rimborsate', `- ${euroFisso(ss.rimborsate)}`], ['DA RIMBORSARE', euroFisso(ss.daRimborsare)]);
    doc.onNuovaPagina = null;
    doc.serve(finaliSpese.length * 22 + 20);
    doc.y -= 8;
    for (const [e, v] of finaliSpese) {
      const forte = e.startsWith('TOTALE') || e === 'DA RIMBORSARE';
      if (forte) doc.riquadro(xE - 8, doc.y - 7, doc.destra - xE + 8, 22, [0.97, 0.95, 0.9]);
      doc.testo(xE, doc.y, e, { dim: forte ? 11 : 9.5, grassetto: forte, colore: forte ? TESTO : GRIGIO });
      doc.testo(doc.destra - 4, doc.y, v, { dim: forte ? 12 : 9.5, grassetto: forte, colore: TESTO, allinea: 'destra' });
      doc.y -= 22;
    }
  }

  doc.suOgniPagina((pagina, di) => {
    doc.linea(doc.m, doc.m + 8, doc.destra, doc.m + 8, { colore: RIGA });
    doc.testo(doc.m, doc.m - 4, `${intestazione} · Straordinari ${tecnico ? `${tecnico} · ` : ''}${periodo}`, { dim: 7.5, colore: GRIGIO });
    doc.testo(doc.destra, doc.m - 4, `Pagina ${pagina} di ${di}`, { dim: 7.5, colore: GRIGIO, allinea: 'destra' });
  });
  return doc.bytes({ titolo: `Straordinari ${periodo}`, autore: tecnico || intestazione });
}
