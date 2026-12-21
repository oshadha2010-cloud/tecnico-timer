/* luoghi.js — dove sei: scelta del luogo (azienda riconosciuta col GPS, elenco, tipi fissi),
 * scheda di un'azienda (posizione per il riconoscimento) ed elenco nelle impostazioni.
 */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { dataIt, isoData } from '../core/calcoli.js';
import { distanza, haPosizione, linkMappe, testoDistanza } from '../core/geo.js';
import { corrisponde, luogoAzienda, luogoTipo, normale, TIPI, testoLuogo, stessoLuogo } from '../core/luoghi.js';
import { orarioMs } from '../core/orario.js';
import { apriFoglio, avviso, conferma, h, icona, metti } from './dom.js';

const FRESCA = 2 * 60 * 1000; // una posizione più vecchia non si salva come posizione di un'azienda

/**
 * La posizione del GPS solo se è di adesso: un punto di qualche ora fa (s.posizione resta in memoria)
 * direbbe «Sei da» l'azienda di prima e darebbe distanze sbagliate.
 */
const fresca = (p = s.posizione) => (p && st.adesso() - p.quando < FRESCA ? p : null);

/** Aziende ordinate: vicine prima (se so dove sono), poi alfabetico. */
function ordinate(aziende) {
  const pos = fresca();
  return [...aziende].sort((a, b) => {
    if (pos && haPosizione(a) && haPosizione(b)) return distanza(pos, a) - distanza(pos, b);
    if (pos && haPosizione(a) !== haPosizione(b)) return haPosizione(a) ? -1 : 1;
    return a.nome.localeCompare(b.nome, 'it', { sensitivity: 'base' });
  });
}

function sottotitolo(az) {
  if (!haPosizione(az)) return 'senza posizione GPS';
  const pos = fresca();
  return pos ? `a ${testoDistanza(distanza(pos, az))}` : 'posizione salvata';
}

/** In quale azienda sono, ma solo con una posizione di adesso. */
const doveSonoAdesso = () => (fresca() ? st.doveSono() : { azienda: null, dentro: [] });

function statoGps() {
  const pos = fresca();
  if (s.cercoGps && !pos) return 'Cerco la posizione…';
  if (s.erroreGps) return s.erroreGps;
  if (!pos) return '';
  const r = doveSonoAdesso();
  const prec = `±${pos.acc} m`;
  if (r.azienda) return `Sei da ${r.azienda.nome} (${prec})`;
  return `Nessuna azienda conosciuta qui (${prec})`;
}

/**
 * Foglio «Dove sei?». `cambio` (timer acceso con un luogo già scelto): chiede se il luogo nuovo
 * vale da adesso (nuovo tratto) o per tutto il tratto. `ricorda`: scegliendo un'azienda senza
 * posizione, quella attuale del GPS diventa la sua (la prossima volta la riconosce da sola).
 * onScelta(luogo, { daAdesso })
 */
export function scegliLuogo({ titolo = 'Dove sei?', attuale = null, suggerito = null, gps = true, ricorda = false, cambio = null, onScelta }) {
  let f = null;
  let daAdesso = true;
  let aperto = null; // tipo con nome da scrivere (privato / altro)
  const cerca = h('input', { type: 'search', class: 'campo', placeholder: 'Cerca azienda…', autocomplete: 'off', 'aria-label': 'Cerca azienda' });
  const gpsRiga = h('p', { class: 'nota pos-riga', 'aria-live': 'polite' });
  const riconosciuta = h('div', {});
  const tipi = h('div', { class: 'griglia-tipi' });
  const lista = h('div', { class: 'lista' });

  // la posizione di adesso si ricorda solo se il luogo vale da adesso (mai con «Correggo» su un tratto passato)
  const ricordaQui = () => ricorda && (!cambio || daAdesso);

  async function scegli(luogo, az = null) {
    f.chiudi('scelta');
    if (az && ricordaQui() && !haPosizione(az) && fresca() && s.posizione.acc <= 100) {
      await st.ricordaPosizione(az);
      avviso(`Posizione di ${az.nome} ricordata: la prossima volta la riconosco da sola`, { tipo: 'ok', durata: 4500 });
    }
    onScelta(luogo, { daAdesso: cambio ? daAdesso : false });
  }

  function disegnaTipi() {
    metti(tipi, TIPI.map((t) => {
      const scelto = attuale && attuale.tipo === t.tipo;
      if (aperto === t.tipo) {
        const nome = h('input', { class: 'campo', placeholder: t.tipo === 'privato' ? 'Nome (facoltativo), es. Sig. Rossi' : 'Cosa / dove (facoltativo)', value: scelto && attuale.nome !== t.nome ? attuale.nome : '', 'aria-label': `Nome per ${t.nome}` });
        setTimeout(() => nome.focus(), 50);
        return h('form', {
          class: 'tipo-nome',
          onsubmit: (e) => { e.preventDefault(); scegli(luogoTipo(t.tipo, nome.value)); },
        }, nome, h('button', { type: 'submit', class: 'btn btn-primario btn-piccolo' }, icona('spunta'), t.nome));
      }
      return h('button', {
        type: 'button', class: `btn tipo${scelto ? ' scelto' : ''}`, 'data-tipo': t.tipo,
        onclick: () => {
          if (t.conNome) { aperto = t.tipo; disegnaTipi(); return; }
          scegli(luogoTipo(t.tipo));
        },
      }, icona(t.icona), t.nome);
    }));
  }

  function disegna() {
    gpsRiga.textContent = gps ? statoGps() : '';
    gpsRiga.hidden = !gpsRiga.textContent;
    const r = gps ? doveSonoAdesso() : { azienda: null, dentro: [] };
    const qui = r.azienda ? luogoAzienda(r.azienda) : null;
    const azSuggerita = suggerito?.tipo === 'azienda' ? st.aziendaDi(suggerito.id) : null;
    metti(riconosciuta,
      qui ? h('button', {
        type: 'button', class: 'btn btn-primario btn-grande luogo-riconosciuto', id: 'luogo-qui',
        onclick: () => scegli(qui, r.azienda),
      }, icona('pin'), `Sono da ${r.azienda.nome}`) : null,
      suggerito && !stessoLuogo(suggerito, qui) ? h('button', {
        type: 'button', class: 'btn luogo-come-prima', id: 'luogo-come-prima',
        onclick: () => scegli(suggerito, azSuggerita),
      }, icona('sync'), `Come prima: ${testoLuogo(suggerito)}`) : null);
    const q = normale(cerca.value);
    const trovate = ordinate(st.vista().luoghi.filter((a) => corrisponde(a, q)));
    const nuovoNome = cerca.value.trim();
    metti(lista,
      ...trovate.map((a) => {
        const scelta = attuale?.tipo === 'azienda' && attuale.id === a.id;
        return h('button', {
          type: 'button', class: `voce${scelta ? ' scelta' : ''}`, onclick: () => scegli(luogoAzienda(a), a),
        },
        h('span', { class: 'voce-testo' }, h('span', { class: 'voce-titolo' }, a.nome), h('span', { class: 'voce-sotto' }, sottotitolo(a))),
        scelta ? icona('spunta') : null);
      }),
      trovate.length ? null : h('p', { class: 'nota' }, st.vista().luoghi.length ? 'Nessuna azienda con questo nome.' : 'Elenco delle aziende vuoto: sul Mac ./bin/tecnico-timer aziende lo copia da Repair Timer.'),
      h('button', {
        type: 'button', class: 'voce voce-nuova',
        onclick: async () => {
          const nome = nuovoNome;
          if (!nome) { cerca.focus(); avviso('Scrivi il nome nel campo «Cerca azienda», poi tocca «Nuova azienda»', { durata: 5000 }); return; }
          const p = fresca() && s.posizione.acc <= 150 ? s.posizione : null;
          const az = await st.salvaLuogo({
            nome: nome.trim(),
            ...(ricordaQui() && p ? { lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6, precisione: p.acc, posizioneDel: isoData() } : {}),
          });
          avviso(`${az.nome} aggiunta${az.lat != null ? ' con la posizione di adesso' : ''}`, { tipo: 'ok' });
          scegli(luogoAzienda(az));
        },
      }, icona('piu'), h('span', {}, nuovoNome ? `Nuova azienda «${nuovoNome}»` : 'Nuova azienda')));
  }

  const scelteCambio = cambio ? h('fieldset', { class: 'gruppo scelta-cambio' },
    h('legend', {}, `Adesso sei: ${testoLuogo(attuale) || 'luogo non indicato'}`),
    ...[[true, `Sono arrivato adesso (nuovo tratto dalle ${orarioMs(st.adesso())})`], [false, `Correggo: vale per tutto il tratto dalle ${orarioMs(cambio.da)}`]].map(([v, testo]) => {
      const radio = h('input', { type: 'radio', name: 'quando-luogo', checked: v === daAdesso, onchange: () => { daAdesso = v; } });
      return h('label', { class: 'riga-radio' }, radio, h('span', {}, testo));
    })) : null;

  cerca.addEventListener('input', disegna);
  disegnaTipi();
  disegna();
  const smetti = st.ascolta(disegna);
  f = apriFoglio(h('div', { class: 'scegli scegli-luogo' },
    scelteCambio, gpsRiga, riconosciuta,
    h('p', { class: 'titolo-campo' }, h('span', {}, 'Non da un\'azienda')), tipi,
    h('p', { class: 'titolo-campo' }, h('span', {}, 'Aziende')), cerca, lista),
  { titolo, classe: 'foglio-alto', onChiudi: () => smetti() });
  if (gps) st.aggiornaPosizione().catch(() => {});
  return f;
}

/* ───────────────────────────────────────────────────────── scheda */

/** Scheda di un'azienda: nome e posizione per il riconoscimento. */
export function apriAzienda(az) {
  const d = { ...az };
  let cambiata = false;
  const campoNome = h('input', { class: 'campo', value: d.nome, required: true, autocapitalize: 'words', 'aria-label': 'Nome', oninput: () => { cambiata = true; } });
  const campoRaggio = h('input', { class: 'campo', inputmode: 'numeric', value: d.raggio == null ? '' : String(d.raggio), placeholder: `${s.config.raggio || 150} (predefinito)`, 'aria-label': 'Raggio in metri', oninput: () => { cambiata = true; } });
  const statoPos = h('div', { class: 'pos-stato' });
  const linkMappa = h('a', { class: 'btn btn-piccolo', target: '_blank', rel: 'noopener' }, icona('mappa'), 'Apri in Mappe');
  // «Togli posizione» resta tolta: il segno posizioneTolta impedisce a «aziende --scrivi» sul Mac di
  // ricopiare quella di Repair Timer (torna a false appena salvi una posizione con «Sono qui»)
  const btnTogli = h('button', {
    type: 'button', class: 'btn btn-piccolo btn-testo',
    onclick: () => { Object.assign(d, { lat: null, lon: null, precisione: null, posizioneTolta: true }); cambiata = true; disegnaPos(); },
  }, 'Togli posizione');

  function disegnaPos() {
    if (haPosizione(d)) {
      const pos = fresca();
      const qui = pos ? ` · sei a ${testoDistanza(distanza(pos, d))}` : '';
      metti(statoPos, icona('pin'), h('span', {}, `Posizione salvata${d.posizioneDel ? ` il ${dataIt(d.posizioneDel)}` : ''}${d.precisione ? ` (±${d.precisione} m)` : ''}${qui}`));
      statoPos.className = 'pos-stato ok';
    } else {
      metti(statoPos, icona('avviso'), h('span', {}, 'Nessuna posizione: finché non la salvi, questa azienda va scelta a mano.'));
      statoPos.className = 'pos-stato manca';
    }
    const link = linkMappe(d);
    linkMappa.hidden = !link;
    if (link) linkMappa.href = link;
    btnTogli.hidden = !haPosizione(d);
  }

  const btnQui = h('button', {
    type: 'button', class: 'btn btn-piccolo btn-primario',
    onclick: async () => {
      btnQui.disabled = true;
      let p = null;
      try {
        // il punto di questo giro (null se il GPS non risponde): mai quello rimasto in memoria da prima
        p = await st.aggiornaPosizione({ durata: 8000 });
      } finally {
        btnQui.disabled = false;
      }
      if (!fresca(p)) { avviso(s.erroreGps || 'Posizione non disponibile: riprova all\'aperto o vicino a una finestra', { tipo: 'errore', durata: 6000 }); return; }
      if (p.acc > 200 && !(await conferma(`Il GPS è impreciso (±${p.acc} m). Salvare lo stesso?`, { si: 'Salva lo stesso', dettaglio: 'All\'aperto o vicino a una finestra la precisione migliora in pochi secondi.' }))) return;
      Object.assign(d, { lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6, precisione: p.acc, posizioneDel: isoData(), posizioneTolta: false });
      cambiata = true;
      disegnaPos();
      avviso('Posizione presa: salva la scheda per tenerla', { tipo: 'ok' });
    },
  }, icona('mirino'), 'Sono qui: usa questa posizione');

  async function salva(e) {
    e.preventDefault();
    const nome = campoNome.value.trim();
    if (!nome) { avviso('Scrivi il nome', { tipo: 'errore' }); return; }
    const raggio = campoRaggio.value.trim() ? Math.max(20, Math.round(Number(campoRaggio.value.replace(',', '.')) || 0)) : null;
    await st.salvaLuogo({ ...d, nome, raggio });
    cambiata = false;
    f.chiudi('salvata');
    avviso('Scheda salvata', { tipo: 'ok' });
  }

  const usata = st.vista().giornate.some((g) => (g.segmenti || []).some((x) => x.luogo?.tipo === 'azienda' && x.luogo.id === az.id));
  const f = apriFoglio(h('form', { class: 'modulo', onsubmit: salva },
    h('label', { class: 'etichetta-campo' }, 'Nome', campoNome),
    h('fieldset', { class: 'gruppo' },
      h('legend', {}, 'Posizione per il riconoscimento'),
      statoPos,
      h('div', { class: 'riga-azioni a-capo' }, btnQui, linkMappa, btnTogli)),
    h('label', { class: 'etichetta-campo' }, 'Raggio di riconoscimento (metri)', campoRaggio),
    h('p', { class: 'nota' }, az.origine === 'repair-timer' ? 'Viene dall\'elenco di Repair Timer: ./bin/tecnico-timer aziende lo riallinea (nome e, se qui manca e non l\'hai tolta tu, posizione).' : 'Aggiunta da Tecnico Timer.'),
    h('div', { class: 'bottoni' },
      h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), 'Salva scheda'),
      az.origine !== 'repair-timer' && !usata ? h('button', {
        type: 'button', class: 'btn btn-pericolo-testo',
        onclick: async () => {
          if (!(await conferma(`Togliere ${az.nome} dall'elenco?`, { si: 'Togli', pericolo: true }))) return;
          await st.eliminaLuogo(az.id);
          f.chiudi('tolta');
          avviso('Tolta dall\'elenco');
        },
      }, icona('cestino'), 'Togli') : null)),
  {
    titolo: az.nome,
    primaDiChiudere: async () => !cambiata || conferma('Chiudere senza salvare?', { si: 'Chiudi senza salvare', pericolo: true }),
  });
  disegnaPos();
}

/** Nelle impostazioni: l'elenco delle aziende con la ricerca. */
export function sezioneLuoghi() {
  const el = h('div', { class: 'modulo', id: 'sezione-luoghi' });
  const cerca = h('input', { type: 'search', class: 'campo', placeholder: 'Cerca azienda…', autocomplete: 'off', 'aria-label': 'Cerca azienda' });
  const lista = h('div', { class: 'lista' });
  const intro = h('p', { class: 'nota' });
  const disegna = () => {
    const tutte = st.vista().luoghi;
    const conGps = tutte.filter(haPosizione).length;
    intro.textContent = `${tutte.length} aziende, ${conGps} con la posizione GPS. L'elenco arriva da Repair Timer (sul Mac: ./bin/tecnico-timer aziende); quelle nuove si aggiungono da «Dove sei?». La prima volta che sei da un'azienda senza posizione, sceglila: la posizione di quel momento diventa la sua.`;
    const q = normale(cerca.value);
    metti(lista, ordinate(tutte.filter((a) => corrisponde(a, q))).map((a) => h('button', { type: 'button', class: 'voce', onclick: () => apriAzienda(a) },
      h('span', { class: `pallino ${haPosizione(a) ? 'ok' : 'manca'}`, 'aria-hidden': 'true' }),
      h('span', { class: 'voce-testo' }, h('span', { class: 'voce-titolo' }, a.nome), h('span', { class: 'voce-sotto' }, sottotitolo(a))),
      icona('destra'))));
  };
  cerca.addEventListener('input', disegna);
  metti(el, intro, cerca, lista);
  el.smetti = st.ascolta(disegna);
  disegna();
  return el;
}

/** Riga «📍 luogo · cambia» per la scheda Oggi e per l'editor. */
export function bottoneLuogo(luogo, onclick, { id = null, vuoto = 'Dove sei? Scegli il luogo' } = {}) {
  return h('button', { type: 'button', class: `btn btn-luogo${luogo ? '' : ' manca'}`, id, onclick },
    icona(luogo ? (luogo.tipo === 'azienda' ? 'palazzo' : TIPI.find((t) => t.tipo === luogo.tipo)?.icona || 'pin') : 'pin'),
    h('span', { class: 'btn-luogo-testo' }, luogo ? testoLuogo(luogo) : vuoto));
}
