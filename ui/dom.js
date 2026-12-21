/* dom.js — attrezzi per disegnare: elementi, icone, fogli a comparsa, avvisi, condivisione.
 * I testi entrano sempre come testo (mai HTML): nomi di aziende e dettature restano innocui.
 */

export const $ = (sel, radice = document) => radice.querySelector(sel);
export const $$ = (sel, radice = document) => [...radice.querySelectorAll(sel)];

function imposta(el, attributi) {
  for (const [k, v] of Object.entries(attributi || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') Object.assign(el.style, v); // CSSOM: la CSP vieta gli attributi style
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
}

function aggiungi(el, figli) {
  for (const f of figli.flat(Infinity)) {
    if (f == null || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
}

/** Come replaceChildren, ma salta null/false (replaceChildren scriverebbe "null" come testo). */
export function metti(el, ...figli) {
  el.replaceChildren(...figli.flat(Infinity).filter((f) => f != null && f !== false)
    .map((f) => (f instanceof Node ? f : document.createTextNode(String(f)))));
  return el;
}

export function h(tag, attributi, ...figli) {
  const el = document.createElement(tag);
  imposta(el, attributi);
  aggiungi(el, figli);
  return el;
}

const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attributi, ...figli) {
  const el = document.createElementNS(NS, tag);
  imposta(el, attributi);
  aggiungi(el, figli);
  return el;
}

/* ─────────────────────────────────────────────────────────── icone */

const TRACCIATI = {
  play: 'M8 5.5v13l10.5-6.5z',
  pausa: 'M8 5v14 M16 5v14',
  stop: 'M7 7h10v10H7z',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M18.5 11a6.5 6.5 0 0 1-13 0 M12 17.5V21',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z M12 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z',
  mirino: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M12 19.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z M12 2v2.5 M12 19.5V22 M2 12h2.5 M19.5 12H22',
  regola: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  sync: 'M19.5 12a7.5 7.5 0 0 1-13 5.1 M4.5 12a7.5 7.5 0 0 1 13-5.1 M17.5 3v4h-4 M6.5 21v-4h4',
  calendario: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M3 10h18 M8 3v4 M16 3v4',
  grafico: 'M4 20h16 M7 16v-5 M12 16V6 M17 16v-8',
  palazzo: 'M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16 M15 9h3a2 2 0 0 1 2 2v10 M2.5 21h19 M8 7.5h3 M8 11.5h3 M8 15.5h3',
  cronometro: 'M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z M12 13.5V10 M9.5 2.5h5 M12 2.5V6 M18.5 6.5l1.5-1.5',
  piu: 'M12 5v14 M5 12h14',
  condividi: 'M12 3v12 M7.5 7.5 12 3l4.5 4.5 M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  documento: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h6',
  cestino: 'M4 7h16 M10 11v6 M14 11v6 M6 7l1 12.5a2 2 0 0 0 2 1.5h6a2 2 0 0 0 2-1.5L18 7 M9 7V4h6v3',
  matita: 'M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16z M13.5 6.5l4 4',
  spunta: 'M5 12.5l4.5 4.5L19 7.5',
  sinistra: 'M15 18l-6-6 6-6',
  destra: 'M9 18l6-6-6-6',
  chiudi: 'M6 6l12 12 M18 6L6 18',
  orologio: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3.5 2',
  mappa: 'M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z M9 4v13.5 M15 6.5V20',
  cerca: 'M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20.5 20.5l-5-5',
  euro: 'M17.5 6.5a7 7 0 1 0 0 11 M4 10h9 M4 14h9',
  nuvola: 'M7 18.5h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9 4.5 4.5 0 0 0 7 18.5z',
  avviso: 'M12 3.5 2.5 20h19z M12 10v4.5 M12 17.3v.2',
  campana: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0',
  luna: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  auto: 'M5 16.5h14v-4l-1.8-4.6a1.5 1.5 0 0 0-1.4-.9H8.2a1.5 1.5 0 0 0-1.4.9L5 12.5z M5 12.5h14 M7.5 19.5v-3 M16.5 19.5v-3 M8 14.5h.5 M15.5 14.5h.5',
  casa: 'M4 11 12 4l8 7 M6 9.5V20h12V9.5 M10 20v-5h4v5',
  persona: 'M12 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5z M4.5 20.5a7.5 7.5 0 0 1 15 0',
  puntini: 'M6 12h.5 M12 12h.5 M18 12h.5',
};

export function icona(nome, { classe = 'icona', pieno = false } = {}) {
  return svg('svg', { class: classe, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { d: TRACCIATI[nome] || '', fill: pieno ? 'currentColor' : 'none' }));
}

/* ───────────────────────────────────────────────────────── avvisi */

let contenitoreAvvisi = null;
export function avviso(testo, { tipo = 'info', durata = 3200, azione = null } = {}) {
  if (!contenitoreAvvisi) {
    contenitoreAvvisi = h('div', { class: 'avvisi', role: 'status', 'aria-live': 'polite' });
    document.body.append(contenitoreAvvisi);
  }
  const el = h('div', { class: `avviso avviso-${tipo}` }, h('span', {}, testo),
    azione ? h('button', { type: 'button', class: 'avviso-azione', onclick: () => { azione.fai(); el.remove(); } }, azione.testo) : null);
  contenitoreAvvisi.append(el);
  setTimeout(() => el.classList.add('via'), durata);
  setTimeout(() => el.remove(), durata + 400);
  return el;
}

/* ────────────────────────────────────────────────── fogli a comparsa */

const pila = [];
export const fogliAperti = () => pila.length;

/**
 * Apre un foglio dal basso (stile iOS). `corpo` è un elemento; ritorna { chiudi, el }.
 * Si chiude con ✕, col tasto Esc o toccando lo sfondo (se `chiudibile`).
 */
export function apriFoglio(corpo, { titolo = '', chiudibile = true, onChiudi = null, classe = '', primaDiChiudere = null } = {}) {
  const precedenteFocus = document.activeElement;
  const sfondo = h('div', { class: 'foglio-sfondo' });
  const idTitolo = `t${Math.random().toString(36).slice(2, 8)}`;
  const chiudiBtn = chiudibile
    ? h('button', { type: 'button', class: 'tondo', 'aria-label': 'Chiudi', onclick: () => chiudi() }, icona('chiudi'))
    : null;
  const foglio = h('div', { class: `foglio ${classe}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': idTitolo },
    h('div', { class: 'foglio-testa' }, h('h2', { id: idTitolo }, titolo), chiudiBtn),
    h('div', { class: 'foglio-corpo' }, corpo));
  sfondo.append(foglio);
  document.body.append(sfondo);
  document.body.classList.add('con-foglio');
  requestAnimationFrame(() => sfondo.classList.add('aperto'));
  if (chiudibile) sfondo.addEventListener('click', (e) => { if (e.target === sfondo) chiudi(); });
  let chiuso = false;
  const voce = { chiudi: () => chiudi(), chiudibile };
  pila.push(voce);
  async function chiudi(motivo = 'utente') {
    if (chiuso) return;
    // chi ha dati non salvati può chiedere conferma (solo se a chiudere è l'utente)
    if (motivo === 'utente' && primaDiChiudere && !(await primaDiChiudere())) return;
    if (chiuso) return;
    chiuso = true;
    pila.splice(pila.indexOf(voce), 1);
    sfondo.classList.remove('aperto');
    setTimeout(() => sfondo.remove(), 250);
    if (!pila.length) document.body.classList.remove('con-foglio');
    onChiudi?.(motivo);
    if (precedenteFocus?.focus && document.contains(precedenteFocus)) precedenteFocus.focus({ preventScroll: true });
  }
  return { chiudi, el: foglio, corpo: foglio.querySelector('.foglio-corpo') };
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && pila.length && pila[pila.length - 1].chiudibile) pila[pila.length - 1].chiudi();
});

/** Domanda sì/no con i bottoni grandi. */
export function conferma(domanda, { si = 'Conferma', no = 'Annulla', pericolo = false, dettaglio = '' } = {}) {
  return new Promise((risolvi) => {
    let risposta = false;
    const f = apriFoglio(h('div', { class: 'conferma' },
      dettaglio ? h('p', { class: 'nota' }, dettaglio) : null,
      h('div', { class: 'bottoni' },
        h('button', { type: 'button', class: pericolo ? 'btn btn-pericolo' : 'btn btn-primario', onclick: () => { risposta = true; f.chiudi(); } }, si),
        h('button', { type: 'button', class: 'btn', onclick: () => f.chiudi() }, no))),
    { titolo: domanda, classe: 'foglio-piccolo', onChiudi: () => risolvi(risposta) });
  });
}

/* ─────────────────────────────────────────────── file e condivisione */

/** Condivide un file col foglio di iOS (Mail, WhatsApp, Salva su File); altrimenti lo scarica. */
export async function condividiFile(dati, nomeFile, tipo, { titolo = '' } = {}) {
  const file = new File([dati], nomeFile, { type: tipo });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: titolo || nomeFile });
      return 'condiviso';
    } catch (e) {
      if (e?.name === 'AbortError') return 'annullato';
    }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: nomeFile });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'scaricato';
}

export async function condividiTesto(testo, titolo = '') {
  if (navigator.share) {
    try { await navigator.share({ title: titolo, text: testo }); return 'condiviso'; } catch (e) {
      if (e?.name === 'AbortError') return 'annullato';
    }
  }
  try { await navigator.clipboard.writeText(testo); return 'copiato'; } catch { return 'errore'; }
}

/** Esegue `fn` al massimo una volta ogni `ms` (l'ultima chiamata vince). */
export function rimanda(fn, ms = 400) {
  let t = null;
  const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  f.subito = (...a) => { clearTimeout(t); fn(...a); };
  return f;
}

export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const suIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
