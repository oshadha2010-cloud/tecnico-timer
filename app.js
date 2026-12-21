/* app.js — avvio: carica lo stato, disegna le schermate, tiene vivi timer, domande e GitHub. */

import * as st from './stato.js';
import { s } from './stato.js';
import { $, $$, avviso, fogliAperti, h, icona, metti, standalone, suIos } from './ui/dom.js';
import { battito, disegnaTimer } from './ui/timer.js';
import { disegnaCalendario } from './ui/calendario.js';
import { disegnaResoconti } from './ui/resoconti.js';
import { apriBenvenuto, apriImpostazioni } from './ui/impostazioni.js';
import { controllaDomanda } from './ui/domanda.js';
import { apriSpese } from './ui/spese.js';

/** Dalla notifica del promemoria: ?spese=AAAA-MM-GG apre le spese di quel giorno. */
function apriSpeseDa(url) {
  let data = null;
  try { data = new URL(url, location.href).searchParams.get('spese'); } catch { /* indirizzo strano */ }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data || '')) return false;
  mostra('timer');
  apriSpese(data);
  return true;
}

const SCHERMATE = {
  timer: { disegna: disegnaTimer, titolo: 'Oggi', icona: 'cronometro' },
  calendario: { disegna: disegnaCalendario, titolo: 'Calendario', icona: 'calendario' },
  resoconti: { disegna: disegnaResoconti, titolo: 'Resoconti', icona: 'euro' },
};

let attiva = 'timer';
let rimandato = false;

const campoAttivoIn = (el) => {
  const a = document.activeElement;
  return !!a && el?.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
};

function disegnaTesta() {
  const badge = $('#stato-sync');
  const coda = st.daInviare();
  const stati = {
    scollegato: ['grigio', 'Non collegato'],
    mai: ['grigio', coda ? `${coda} da inviare` : 'Collegato'],
    'in-corso': ['blu', 'Sincronizzo…'],
    ok: coda ? ['ambra', `${coda} da inviare`] : ['verde', 'Su GitHub'],
    offline: ['grigio', coda ? `Offline · ${coda} in coda` : 'Offline'],
    errore: ['rosso', 'Errore GitHub'],
  };
  const [colore, testo] = stati[s.statoSync] || ['grigio', ''];
  badge.className = `stato-sync ${colore}`;
  metti(badge, h('span', { class: 'pallino', 'aria-hidden': 'true' }), h('span', {}, testo));
  badge.setAttribute('aria-label', `Sincronizzazione: ${testo}${s.erroreSync ? `. ${s.erroreSync}` : ''}`);
}

function disegna() {
  if (!s.pronto) return;
  disegnaTesta();
  const el = document.getElementById(`schermata-${attiva}`);
  if (campoAttivoIn(el)) { rimandato = true; return; } // mai ridisegnare sotto le dita
  rimandato = false;
  SCHERMATE[attiva].disegna(el);
}

document.addEventListener('focusout', () => {
  if (!rimandato) return;
  setTimeout(() => {
    if (rimandato && !campoAttivoIn(document.getElementById(`schermata-${attiva}`))) disegna();
  }, 60);
});

export function mostra(nome) {
  if (!SCHERMATE[nome]) return;
  attiva = nome;
  for (const k of Object.keys(SCHERMATE)) document.getElementById(`schermata-${k}`).hidden = k !== nome;
  for (const b of $$('.scheda')) {
    const sua = b.dataset.schermata === nome;
    b.classList.toggle('attiva', sua);
    if (sua) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  rimandato = false;
  SCHERMATE[nome].disegna(document.getElementById(`schermata-${nome}`));
  window.scrollTo(0, 0);
}

function costruisciSchede() {
  metti($('#schede'), ...Object.entries(SCHERMATE).map(([k, v]) => h('button', {
    type: 'button', class: `scheda${k === attiva ? ' attiva' : ''}`, dataset: { schermata: k },
    'aria-current': k === attiva ? 'page' : null,
    onclick: () => mostra(k),
  }, icona(v.icona), h('span', {}, v.titolo))));
}

function bannerInstallazione() {
  if (standalone() || !suIos()) return;
  let chiuso = false;
  try { chiuso = localStorage.getItem('tecnico-timer:banner-chiuso') === '1'; } catch { /* memoria bloccata */ }
  if (chiuso) return;
  const banner = h('div', { class: 'banner' },
    h('span', {}, 'Per averla come app (e ricevere le notifiche): tocca ', h('strong', {}, 'Condividi'), ' e poi ', h('strong', {}, 'Aggiungi alla schermata Home'), '.'),
    h('button', {
      type: 'button', class: 'tondo piccolo', 'aria-label': 'Chiudi',
      onclick: () => { banner.remove(); try { localStorage.setItem('tecnico-timer:banner-chiuso', '1'); } catch { /* niente */ } },
    }, icona('chiudi')));
  $('main').prepend(banner);
}

function registraServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const primaInstallazione = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => { /* senza SW l'app va lo stesso, solo non offline */ });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (primaInstallazione) return;
    if (fogliAperti() || campoAttivoIn(document.body)) {
      avviso('È pronta una versione nuova dell\'app', { durata: 12000, azione: { testo: 'Ricarica', fai: () => location.reload() } });
    } else location.reload();
  });
  // tocco su una notifica con l'app già aperta
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.tipo === 'spese' && apriSpeseDa(e.data.url)) { st.sincronizza(); return; }
    if (e.data?.tipo === 'domanda') { mostra('timer'); st.sincronizza(); controllaDomanda({ forza: true }); }
  });
}

async function avvio() {
  costruisciSchede();
  $('#impostazioni').replaceChildren(icona('regola'));
  $('#impostazioni').addEventListener('click', () => apriImpostazioni());
  $('#stato-sync').addEventListener('click', async () => {
    if (s.statoSync === 'scollegato') { apriImpostazioni(); return; }
    if (s.statoSync === 'errore') {
      avviso(s.erroreSync || 'Errore di sincronizzazione', { tipo: 'errore', durata: 7000, azione: { testo: 'Impostazioni', fai: () => apriImpostazioni() } });
      return;
    }
    const esito = await st.sincronizza({ manuale: true });
    if (esito) avviso(esito.inviati ? `Inviati ${esito.inviati} a GitHub` : 'Tutto aggiornato', { tipo: 'ok' });
    else if (s.statoSync === 'offline') avviso('Nessuna connessione: resta tutto in coda sul telefono');
  });

  await st.carica();
  st.ascolta(disegna);
  disegna();
  bannerInstallazione();
  registraServiceWorker();

  if (!s.config.benvenutoFatto) apriBenvenuto();
  st.sincronizza().then(() => controllaDomanda());
  st.aggiornaIscrizione().catch(() => { /* senza rete o senza permesso: riprova al prossimo avvio */ });
  if (new URLSearchParams(location.search).has('spese')) {
    const url = location.href;
    history.replaceState(null, '', location.pathname);
    if (s.config.benvenutoFatto) apriSpeseDa(url);
  } else if (new URLSearchParams(location.search).has('domanda')) {
    history.replaceState(null, '', location.pathname);
    controllaDomanda({ forza: true });
  }

  setInterval(() => { battito(); controllaDomanda(); }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    disegna();
    controllaDomanda();
    // su iPhone tornare dallo sfondo non ricarica la pagina: si guarda qui se c'è una versione nuova
    navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    const ultima = s.ultimaSync ? Date.parse(s.ultimaSync) : 0;
    if (st.daInviare() || Date.now() - ultima > 60 * 1000) st.sincronizza();
  });
  window.addEventListener('online', () => st.sincronizza());
}

avvio().catch((e) => {
  console.error(e);
  document.body.append(h('p', { class: 'errore-avvio' }, `Errore all'avvio: ${e.message}`));
});
