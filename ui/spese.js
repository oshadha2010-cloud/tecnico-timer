/* spese.js — le spese extra del giorno: una voce sola (importo + nota), il foglio per scriverla,
 * la carta nella schermata Oggi e la riga per il calendario.
 */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { dataIt, giornoLungo, isoData } from '../core/calcoli.js';
import { leggiImporto, spesaDel, testoSpesa } from '../core/spese.js';
import { euroFisso, luoghiGiornata } from '../core/report.js';
import { testoLuogo } from '../core/luoghi.js';
import { apriFoglio, avviso, conferma, h, icona } from './dom.js';

const oggi = () => isoData(new Date(st.adesso()));
const quale = (data) => (data === oggi() ? 'oggi' : `del ${dataIt(data)}`);
const testoImporto = (x) => (x?.importo > 0 ? x.importo.toFixed(2).replace('.', ',') : '');
/** Quello che l'utente vede di una voce: se cambia mentre il foglio è aperto, prima di sovrascrivere si chiede. */
const impronta = (x) => (x ? `${x.importo}|${x.nota || ''}|${x.rimborsata ? 1 : 0}` : '');
const descrivi = (x) => (!x ? 'non inserite' : x.importo > 0 ? testoSpesa(x) : '«nessuna spesa»');

/** I fogli delle spese aperti, per data: lo stesso giorno non si apre mai due volte. */
const aperti = new Map();

/** Dove hai lavorato quel giorno: aiuta a ricordare autostrade e pranzi. */
function doveQuelGiorno(data) {
  const g = st.giornata(data);
  const parti = luoghiGiornata(g || { segmenti: [] }).split(', ').filter(Boolean);
  if (s.timer?.data === data && s.timer.luogo) parti.push(testoLuogo(s.timer.luogo));
  return [...new Set(parti)].join(', ');
}

/**
 * Foglio delle spese extra di un giorno. `nota`: riga in cima (es. dopo «Fine giornata»).
 * Se il foglio di quel giorno è già aperto (es. «Fine giornata» e poi il tocco sul promemoria)
 * si riusa quello: due fogli uguali, uno sopra l'altro, farebbero sovrascrivere la spesa appena salvata.
 */
export function apriSpese(data, { nota = '' } = {}) {
  const gia = aperti.get(data);
  if (gia) { setTimeout(() => gia.el.querySelector('#spesa-importo')?.focus(), 80); return gia; }
  const prima = spesaDel(st.vista().spese, data);
  const testoPrima = testoImporto(prima);
  const importo = h('input', {
    class: 'campo campo-importo', id: 'spesa-importo', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off',
    value: testoPrima, 'aria-label': 'Spese extra in euro',
  });
  const notaCampo = h('input', {
    class: 'campo', id: 'spesa-nota', maxlength: 200, autocomplete: 'off', value: prima?.nota || '',
    placeholder: 'es. autostrada + benzina + pranzo', 'aria-label': 'Nota delle spese',
  });
  const errore = h('p', { class: 'nota avvertenza', 'aria-live': 'polite' });
  let fatto = false;
  let inCorso = false; // un doppio tocco su Salva non scrive due volte

  /**
   * Nel frattempo la voce è cambiata (salvata da un altro foglio, da «Togli» o arrivata da un altro
   * telefono con la sincronizzazione)? Allora si chiede prima di sovrascriverla.
   */
  async function vaBene(nuova) {
    const adesso = st.spesa(data);
    if (impronta(adesso) === impronta(prima)) return true;
    return conferma(`Le spese ${quale(data)} sono cambiate nel frattempo`, {
      si: 'Sostituisci', pericolo: true,
      dettaglio: `Adesso: ${descrivi(adesso)}. Al loro posto: ${descrivi(nuova)}.`,
    });
  }

  async function scrivi(importoNuovo, notaNuova, motivo) {
    if (inCorso) return;
    inCorso = true;
    try {
      if (!(await vaBene({ importo: importoNuovo, nota: notaNuova }))) return;
      // da un importo a «nessuna spesa»: si conferma (se la voce è cambiata l'ha già chiesto vaBene)
      if (importoNuovo === 0 && prima?.importo > 0 && impronta(st.spesa(data)) === impronta(prima)
        && !(await conferma(`Segnare «nessuna spesa» ${quale(data)}?`, {
          si: 'Nessuna spesa', pericolo: true, dettaglio: `Adesso c'è ${testoSpesa(prima)}: l'importo va a zero.`,
        }))) return;
      const rec = await st.salvaSpesa({ data, importo: importoNuovo, nota: notaNuova });
      fatto = true;
      f.chiudi(motivo);
      avviso(rec.importo > 0 ? `Spese extra ${quale(data)}: ${testoSpesa(rec)}` : `Segnato: nessuna spesa ${quale(data)}`, { tipo: 'ok' });
    } finally {
      inCorso = false;
    }
  }

  async function salva(e) {
    e.preventDefault();
    const n = leggiImporto(importo.value);
    // 0 vale «nessuna spesa» (anche su un giorno che aveva già un importo, con conferma)
    if (n == null) { errore.textContent = 'Scrivi quanto hai speso, es. 27,50 (fino a 5.000 €). Se niente, scrivi 0.'; importo.focus(); return; }
    errore.textContent = '';
    await scrivi(n, notaCampo.value.trim(), n > 0 ? 'salvata' : 'nessuna');
  }

  const nessuna = () => scrivi(0, '', 'nessuna');

  async function togli() {
    if (!(await conferma(`Togliere le spese extra ${quale(data)}?`, { si: 'Togli', pericolo: true }))) return;
    // si toglie la voce di adesso (potrebbe essere cambiata da quando il foglio è aperto)
    const adesso = st.spesa(data);
    if (adesso) await st.eliminaSpesa(adesso);
    fatto = true;
    f.chiudi('tolta');
    avviso('Spese extra tolte');
  }

  const dove = doveQuelGiorno(data);
  const f = apriFoglio(h('form', { class: 'modulo spese', onsubmit: salva },
    nota ? h('p', { class: 'nota avviso-spese' }, nota) : null,
    dove ? h('p', { class: 'nota' }, `Dove: ${dove}`) : null,
    h('p', { class: 'nota' }, 'Una voce sola per il giorno: autostrada, benzina, mangiare e ogni altra spesa, sommate.'),
    h('label', { class: 'etichetta-campo' }, 'Totale spese extra (€)', importo),
    h('label', { class: 'etichetta-campo' }, 'Nota (facoltativa)', notaCampo),
    errore,
    prima?.rimborsata ? h('p', { class: 'nota' }, 'Già rimborsate: se cambi l\'importo tornano da rimborsare.') : null,
    h('div', { class: 'bottoni' },
      h('button', { type: 'submit', class: 'btn btn-primario', id: 'spesa-salva' }, icona('spunta'), 'Salva'),
      !(prima?.importo > 0) ? h('button', { type: 'button', class: 'btn', id: 'spese-nessuna', onclick: nessuna }, `${data === oggi() ? 'Oggi' : 'Quel giorno'} nessuna spesa`) : null,
      prima ? h('button', { type: 'button', class: 'btn btn-pericolo-testo', onclick: togli }, icona('cestino'), prima.importo > 0 ? 'Togli le spese' : 'Togli «nessuna spesa»') : null)),
  {
    titolo: `Spese extra ${data === oggi() ? 'di oggi' : `di ${giornoLungo(data)}`}`,
    // la nota conta solo con l'importo scritto: da sola non si salva (e «nessuna spesa» la azzera)
    primaDiChiudere: async () => fatto || !importo.value.trim()
      || (importo.value.trim() === testoPrima && notaCampo.value.trim() === (prima?.nota || ''))
      || conferma('Le spese scritte non sono salvate. Chiudere lo stesso?', { si: 'Chiudi senza salvare', pericolo: true }),
    onChiudi: () => { if (aperti.get(data) === f) aperti.delete(data); },
  });
  aperti.set(data, f);
  setTimeout(() => importo.focus(), 80);
  return f;
}

/** Carta «Spese extra di oggi» nella schermata Oggi (o del giorno del timer, se è partito ieri). */
export function cartaSpese(data) {
  const x = spesaDel(st.vista().spese, data);
  const diOggi = data === oggi();
  return h('section', { class: 'carta carta-spese' },
    h('div', { class: 'carta-titolo' }, h('h2', {}, diOggi ? 'Spese extra di oggi' : `Spese extra di ${giornoLungo(data)}`),
      h('button', { type: 'button', class: 'btn btn-piccolo', id: 'apri-spese', onclick: () => apriSpese(data) }, icona(x ? 'matita' : 'piu'), x ? 'Cambia' : 'Inserisci')),
    x?.importo > 0
      ? h('p', { class: 'spese-oggi' }, h('strong', { id: 'spese-oggi' }, euroFisso(x.importo)), x.nota ? ` · ${x.nota}` : '')
      : h('p', { class: 'nota' }, x
        ? `Segnato: nessuna spesa ${diOggi ? 'oggi' : 'quel giorno'}.`
        : `Autostrada, benzina, mangiare: il totale ${diOggi ? 'di oggi' : 'del giorno'} in una voce. La sera arriva il promemoria.`));
}

/** Riga delle spese extra di un giorno per il dettaglio del calendario. */
export function rigaSpese(data) {
  const x = spesaDel(st.vista().spese, data);
  return h('p', { class: 'nota riga-spese' }, x
    ? `Spese extra: ${x.importo > 0 ? `${euroFisso(x.importo)}${x.nota ? ` (${x.nota})` : ''}${x.rimborsata ? ' · rimborsate' : ''}` : 'nessuna'}`
    : 'Spese extra: non inserite.');
}

