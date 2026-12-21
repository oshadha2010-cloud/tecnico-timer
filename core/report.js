/* report.js — riepiloghi delle giornate: mese, anno, testo da mandare, CSV per la contabilità.
 * I soldi si sommano in centesimi interi: il totale torna sempre con la somma delle righe.
 */

import { centesimi, dataIt, GIORNI, hMM, MESI, numero, oreDecimali } from './calcoli.js';
import { conImporto, delMeseSpese, sommeSpese, testoSpesa } from './spese.js';
import { testoLuogo } from './luoghi.js';
import { configOrario, NOMI_GIORNI, testoFasce } from './orario.js';

export const meseDi = (g) => String(g.data).slice(0, 7);
export const delMese = (giornate, mese) => giornate.filter((g) => meseDi(g) === mese);

/**
 * Quanto di una giornata è già pagato, in centesimi. Una giornata pagata e poi cresciuta
 * (ripresa dopo il pagamento) torna «da pagare» e tiene in pagatoImporto la parte già pagata.
 */
export function pagatoC(g) {
  const tot = centesimi(g.importo);
  if (g.pagato) return tot;
  return Number.isFinite(g.pagatoImporto) ? Math.min(tot, centesimi(g.pagatoImporto)) : 0;
}

/** Totali di un gruppo di giornate (minuti e euro). */
export function somme(giornate) {
  let minuti = 0, ordinari = 0, extra = 0, importoC = 0, giaC = 0, giorni = 0, giorniExtra = 0;
  for (const g of giornate) {
    if (!g.minuti && !g.segmenti?.length) continue;
    giorni++;
    minuti += g.minuti || 0;
    ordinari += g.minutiOrdinari || 0;
    extra += g.minutiExtra || 0;
    if (g.minutiExtra > 0) giorniExtra++;
    const c = centesimi(g.importo);
    importoC += c;
    giaC += pagatoC(g);
  }
  return {
    giorni, giorniExtra, minuti, ordinari, extra,
    importo: importoC / 100, pagato: giaC / 100, daPagare: (importoC - giaC) / 100,
  };
}

/** I 12 mesi di un anno con i loro totali. */
export function perMese(giornate, anno) {
  return MESI.map((nome, i) => {
    const chiave = `${anno}-${String(i + 1).padStart(2, '0')}`;
    return { chiave, nome, ...somme(delMese(giornate, chiave)) };
  });
}

export function anniDisponibili(giornate, oggi = new Date()) {
  const anni = new Set(giornate.map((g) => Number(String(g.data).slice(0, 4))));
  anni.add(oggi.getFullYear());
  return [...anni].sort((a, b) => b - a);
}

/**
 * "06:00–13:10, 14:00–22:00" (una fine il giorno dopo diventa "01:30 (+1)"; un tratto che comincia
 * dopo mezzanotte "(+1) 01:00–03:00"). Con `luoghi`: "06:00–07:30 In viaggio, 07:30–13:10 Officina Uno".
 */
export function orariGiornata(g, { luoghi = false } = {}) {
  return (g.segmenti || []).map((s) => {
    const parteDopo = !!g.data && s.da.slice(0, 10) > g.data;
    const finisceDopo = s.a.slice(0, 10) !== s.da.slice(0, 10);
    const dove = luoghi && s.luogo ? ` ${testoLuogo(s.luogo)}` : '';
    return `${parteDopo ? '(+1) ' : ''}${s.da.slice(11, 16)}–${s.a.slice(11, 16)}${finisceDopo ? ` (+${parteDopo ? 2 : 1})` : ''}${dove}`;
  }).join(', ');
}

/** I luoghi di una giornata, senza ripetizioni: "In viaggio, Officina Uno". */
export function luoghiGiornata(g) {
  const visti = [];
  for (const s of g.segmenti || []) {
    const t = testoLuogo(s.luogo);
    if (t && !visti.includes(t)) visti.push(t);
  }
  return visti.join(', ');
}

/** Formato fisso "71,67 €" anche per numeri tondi (Intl li accorcerebbe). */
export function euroFisso(n) {
  const c = Math.round((Number(n) || 0) * 100);
  const neg = c < 0 ? '−' : '';
  const a = Math.abs(c);
  const intero = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg}${intero},${String(a % 100).padStart(2, '0')} €`;
}

/** L'orario ordinario in una riga: "lun–ven 09:00–12:00, 14:00–19:00 · sab 09:00–12:00 · dom tutto straordinario". */
export function testoOrario(cfg) {
  const c = configOrario(cfg);
  const gruppi = [];
  const ordine = [1, 2, 3, 4, 5, 6, 0];
  for (const d of ordine) {
    const t = testoFasce(c.fasce[d]);
    const ultimo = gruppi[gruppi.length - 1];
    if (ultimo && ultimo.t === t) ultimo.a = d; else gruppi.push({ da: d, a: d, t });
  }
  const corto = (d) => NOMI_GIORNI[d].slice(0, 3);
  const righe = gruppi.map((g) => `${g.da === g.a ? corto(g.da) : `${corto(g.da)}–${corto(g.a)}`} ${g.t}`);
  if (c.festivi) righe.push('festivi tutto straordinario');
  return righe.join(' · ');
}

/**
 * Le tariffe che hanno fatto i conti dello straordinario nel periodo, in ordine crescente: contano
 * solo le giornate con straordinario (un cambio di tariffa in un giorno senza straordinario non
 * cambia nessun importo, quindi non fa comparire due tariffe).
 */
export function tariffeStraordinario(giornate) {
  return [...new Set(giornate.filter((g) => g.segmenti?.length && g.minutiExtra > 0).map((g) => Number(g.tariffa)))]
    .sort((a, b) => a - b);
}

/** La tariffa di una riga: "12,00 €/h". */
export const tariffaOraria = (x) => `${euroFisso(x)}/h`;

/**
 * La tariffa da stampare: quella salvata nelle giornate (è quella che ha fatto i conti), non quella
 * attuale delle impostazioni. Se nel periodo ce ne sono più di una, si dice, e la tariffa di ogni
 * giorno va nella sua riga (testoMese e il PDF la scrivono quando tariffeStraordinario ne ha più di una).
 * Senza straordinario nel periodo: la tariffa salvata nell'ultima giornata, altrimenti quella data.
 */
export function testoTariffa(giornate, altrimenti = 10) {
  const t = tariffeStraordinario(giornate);
  if (t.length > 1) return `${t.map((x) => euroFisso(x)).join(' / ')}/h (vedi righe)`;
  if (t.length) return tariffaOraria(t[0]);
  const ultima = giornate.filter((g) => g.segmenti?.length && Number.isFinite(Number(g.tariffa)))
    .sort((x, y) => String(x.data).localeCompare(String(y.data))).pop();
  return tariffaOraria(ultima ? Number(ultima.tariffa) : altrimenti);
}

/** Testo del riepilogo del mese da mandare (WhatsApp, Mail…). */
export function testoMese(giornate, { mese, tecnico = '', intestazione = '', tariffa = 10, cfg = {}, spese = [] }) {
  const [a, m] = mese.split('-').map(Number);
  const righe = delMese(giornate, mese).filter((g) => g.segmenti?.length).sort((x, y) => x.data.localeCompare(y.data));
  const s = somme(righe);
  // più tariffe nel mese: ogni giorno con straordinario dice la sua (« × 12,00 €/h»)
  const piuTariffe = tariffeStraordinario(righe).length > 1;
  const out = [`Straordinari ${MESI[m - 1]} ${a}${tecnico ? ` — ${tecnico}` : ''}${intestazione ? ` (${intestazione})` : ''}`, ''];
  for (const g of righe) {
    const d = new Date(a, m - 1, Number(g.data.slice(8, 10)));
    const perTariffa = piuTariffe && g.minutiExtra > 0 ? ` × ${tariffaOraria(g.tariffa)}` : '';
    out.push(`${GIORNI[d.getDay()].slice(0, 3)} ${dataIt(g.data)}: ${orariGiornata(g, { luoghi: true })} → lavorate ${hMM(g.minuti)}, straordinario ${hMM(g.minutiExtra)}${perTariffa} = ${euroFisso(g.importo)}${g.pagato ? ' (pagato)' : pagatoC(g) ? ` (pagati ${euroFisso(pagatoC(g) / 100)})` : ''}`);
  }
  if (!righe.length) out.push('Nessuna giornata registrata.');
  out.push('',
    `Giorni lavorati: ${s.giorni}`,
    `Ore lavorate: ${hMM(s.minuti)} (ordinarie ${hMM(s.ordinari)})`,
    `Straordinario: ${hMM(s.extra)} h (${numero(oreDecimali(s.extra))} h) × ${testoTariffa(righe, tariffa)}`,
    `Totale straordinari: ${euroFisso(s.importo)}`);
  if (s.pagato > 0) out.push(`Già pagato: ${euroFisso(s.pagato)} · Da pagare: ${euroFisso(s.daPagare)}`);
  // spese extra: a parte, con il loro totale (non si sommano agli straordinari)
  const sp = delMeseSpese(spese, mese).sort((x, y) => x.data.localeCompare(y.data));
  if (sp.length) {
    const ss = sommeSpese(sp);
    out.push('', 'Spese extra (a parte):');
    for (const x of sp) {
      const d = new Date(a, m - 1, Number(x.data.slice(8, 10)));
      out.push(`${GIORNI[d.getDay()].slice(0, 3)} ${dataIt(x.data)}: ${testoSpesa(x)}${x.rimborsata ? ' (rimborsate)' : ''}`);
    }
    out.push(`Totale spese extra: ${euroFisso(ss.totale)}`);
    if (ss.rimborsate > 0) out.push(`Già rimborsate: ${euroFisso(ss.rimborsate)} · Da rimborsare: ${euroFisso(ss.daRimborsare)}`);
  }
  out.push('', `Orario ordinario: ${testoOrario(cfg)}.`);
  return out.join('\n');
}

const cella = (v) => {
  const s = String(v ?? '');
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Cella di testo (orari, luoghi, note, nota delle spese…). Excel legge come formula una cella che
 * comincia con = + - @ (o con tab / a capo CR) anche se è tra virgolette: una nota «- trasferta»
 * diventerebbe #NOME?, «=HYPERLINK(…)» un link attivo, e il testo nel foglio della contabilità si
 * perderebbe. Davanti ci va un apostrofo, che lo fa restare testo; aprendo il CSV Excel di solito lo
 * mostra (non lo nasconde come quando lo si scrive a mano in una cella): va bene così, il testo resta
 * intero. Mai sulle colonne numeriche (ore, euro), che devono restare numeri per i conti.
 */
const cellaTesto = (v) => {
  const s = String(v ?? '');
  return cella(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
};

const eur = (n) => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');

/** Colonne del CSV con numeri (ore, euro): queste non passano da cellaTesto. */
const COLONNE_NUMERI = new Set(['ore_lavorate', 'ore_ordinarie', 'ore_straordinario', 'tariffa_eur_h', 'importo_eur', 'spese_extra_eur']);

/**
 * CSV con il punto e virgola (Excel italiano), decimali con la virgola. Le spese extra hanno le
 * loro colonne (separate dall'importo degli straordinari); un giorno con sole spese ha la sua riga.
 */
export function csv(giornate, { spese = [] } = {}) {
  const intestazione = ['data', 'giorno', 'orari', 'luoghi', 'ore_lavorate', 'ore_ordinarie', 'ore_straordinario', 'straordinario_hmm', 'tariffa_eur_h', 'importo_eur', 'pagato', 'note', 'spese_extra_eur', 'spese_nota', 'spese_rimborsate'];
  const scrivi = intestazione.map((nome) => (COLONNE_NUMERI.has(nome) ? cella : cellaTesto));
  const perData = new Map(giornate.filter((g) => g.segmenti?.length).map((g) => [g.data, g]));
  const speseDi = new Map(conImporto(spese).map((x) => [x.data, x]));
  const date = [...new Set([...perData.keys(), ...speseDi.keys()])].sort();
  const righe = date.map((data) => {
    const g = perData.get(data);
    const x = speseDi.get(data);
    const [a, m, d] = data.split('-').map(Number);
    const lavoro = g ? [
      orariGiornata(g), luoghiGiornata(g),
      numero(oreDecimali(g.minuti)), numero(oreDecimali(g.minutiOrdinari)), numero(oreDecimali(g.minutiExtra)),
      hMM(g.minutiExtra), numero(g.tariffa), eur(g.importo),
      g.pagato ? 'sì' : pagatoC(g) ? `in parte (${eur(pagatoC(g) / 100)})` : 'no', g.note || '',
    ] : ['', '', '', '', '', '', '', '', '', ''];
    return [
      dataIt(data), GIORNI[new Date(a, m - 1, d).getDay()], ...lavoro,
      x ? eur(x.importo) : '', x?.nota || '', x ? (x.rimborsata ? 'sì' : 'no') : '',
    ].map((v, i) => scrivi[i](v)).join(';');
  });
  return `\ufeff${[intestazione.join(';'), ...righe].join('\r\n')}\r\n`;
}
