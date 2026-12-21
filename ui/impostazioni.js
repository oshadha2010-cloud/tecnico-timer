/* impostazioni.js — GitHub, straordinario, orario, domande, notifiche, backup. Più il benvenuto. */

import * as st from '../stato.js';
import { s } from '../stato.js';
import { dataIt, isoData, numeroIt } from '../core/calcoli.js';
import { FASCE_PREDEFINITE, leggiAltriFestivi, leggiFasce, NOMI_GIORNI, testoAltriFestivi, testoFasce } from '../core/orario.js';
import { euroFisso, testoOrario } from '../core/report.js';
import { impostazioniPromemoria } from '../core/spese.js';
import { apriFoglio, avviso, condividiFile, conferma, h, icona, metti, standalone, suIos } from './dom.js';
import { sezioneLuoghi } from './luoghi.js';

/** Pagina di GitHub per creare il token già compilato (nome, scadenza, permessi Contents e Actions). */
export function linkNuovoToken(repo = s.config.repo) {
  const [proprietario, nome] = String(repo).split('/');
  const q = new URLSearchParams({
    name: 'Tecnico Timer iPhone',
    description: `Tecnico Timer: legge e scrive le giornate e fa partire la notifica di prova (${nome || 'repository dati'})`,
    target_name: proprietario || '',
    expires_in: 'none',
    contents: 'write',
    actions: 'write',
  });
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
}

function quando(iso) {
  if (!iso) return 'mai';
  const d = new Date(iso);
  const oggi = isoData() === isoData(d);
  return `${oggi ? 'oggi' : dataIt(isoData(d))} alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
}

/* ─────────────────────────────────────────────────── collegamento */

/** Perché un repository pubblico non si collega: cosa ci finirebbe dentro e cosa fare. */
const AVVISO_PUBBLICO = (nome) => `Non collegato: ${nome} è PUBBLICO. Lì finirebbero nomi dei clienti, posizioni GPS, spese, orari e importi, visibili a chiunque. Rendilo privato su GitHub (Settings → Danger Zone → Change visibility) e poi tocca di nuovo «Collega».`;

function sezioneGitHub({ dopoCollegato = null } = {}) {
  const campoRepo = h('input', { class: 'campo', value: s.config.repo, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Repository dei dati' });
  const campoToken = h('input', {
    class: 'campo', type: 'password', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
    placeholder: s.config.token ? `collegato (…${s.config.token.slice(-4)}) — incolla per cambiarlo` : 'github_pat_…', 'aria-label': 'Token GitHub',
  });
  const esito = h('p', { class: 'nota', 'aria-live': 'polite' });
  const btn = h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), s.config.token ? 'Aggiorna collegamento' : 'Collega');

  async function collega(e) {
    e.preventDefault();
    const repo = campoRepo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
    const token = campoToken.value.trim() || s.config.token;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { esito.textContent = 'Il repository si scrive proprietario/nome.'; return; }
    if (!token) { esito.textContent = 'Incolla il token.'; campoToken.focus(); return; }
    btn.disabled = true;
    esito.textContent = 'Controllo…';
    try {
      const info = await st.verificaCollegamento({ repo, token });
      // un repository pubblico non si collega mai (lo rifiuta anche st.collega): niente «collega lo stesso»
      if (!info.privato) { esito.textContent = AVVISO_PUBBLICO(info.nome || repo); return; }
      const r = await st.collega({ repo, token, ramo: info.ramo });
      campoToken.value = ''; // salvato: dal campo si toglie (se collega lo rifiuta resta, per riprovare)
      if (s.statoSync === 'ok') {
        esito.textContent = `Collegato a ${info.nome} (privato), ramo ${info.ramo}. ${r?.scaricati ? `Scaricati ${r.scaricati} file.` : ''}`;
        avviso('GitHub collegato', { tipo: 'ok' });
        dopoCollegato?.();
      } else {
        esito.textContent = `Letto il repository, ma la sincronizzazione non è riuscita: ${s.erroreSync}`;
      }
    } catch (err) {
      esito.textContent = err.tipo === 'token' ? 'GitHub non accetta questo token: ricopialo, oppure creane uno nuovo.'
        : err.tipo === 'nontrovato' ? `Non vedo ${repo}: controlla il nome e che il token abbia accesso proprio a quel repository.`
          : err.tipo === 'rete' ? 'Nessuna connessione: riprova quando c\'è rete.'
            : err.message;
    } finally {
      btn.disabled = false;
    }
  }

  // lo stato del collegamento si aggiorna da solo mentre il foglio è aperto
  const statoEl = h('div', { class: 'stato-collegamento' });
  const disegnaStato = () => {
    statoEl.hidden = !s.config.token;
    if (!s.config.token) return;
    const coda = st.daInviare();
    btn.lastChild.textContent = 'Aggiorna collegamento';
    metti(statoEl,
      h('p', {}, `${s.config.repo} · ultima sincronizzazione: ${quando(s.ultimaSync)}${coda ? ` · ${coda} da inviare` : ' · tutto inviato'}`),
      s.statoSync === 'errore' || s.statoSync === 'offline' ? h('p', { class: 'nota avvertenza' }, s.erroreSync || 'Offline') : null,
      h('div', { class: 'riga-azioni a-capo' },
        h('button', { type: 'button', class: 'btn btn-piccolo', onclick: async () => { await st.sincronizza({ manuale: true }); avviso(s.statoSync === 'ok' ? 'Sincronizzato' : s.erroreSync || 'Non riuscito', { tipo: s.statoSync === 'ok' ? 'ok' : 'errore' }); } }, icona('sync'), 'Sincronizza ora'),
        h('button', { type: 'button', class: 'btn btn-piccolo', onclick: async () => { if (await conferma('Riscaricare tutto da GitHub?', { si: 'Riscarica', dettaglio: 'La copia sul telefono viene rifatta; quello che non è ancora stato inviato resta in coda.' })) { await st.riscaricaTutto(); avviso('Dati riscaricati', { tipo: 'ok' }); } } }, 'Riscarica tutto'),
        h('button', { type: 'button', class: 'btn btn-piccolo btn-pericolo-testo', onclick: async () => { if (await conferma('Scollegare GitHub da questo telefono?', { si: 'Scollega', pericolo: true, dettaglio: 'Il token viene dimenticato. I dati restano su GitHub e sul telefono.' })) { await st.scollega(); avviso('Scollegato'); } } }, 'Scollega')));
  };
  const smetti = st.ascolta(disegnaStato);
  disegnaStato();

  const modulo = h('form', { class: 'modulo', onsubmit: collega },
    h('p', { class: 'nota' }, 'Le giornate vanno in un repository GitHub privato: un file per anno, più lo stato del timer che serve alle notifiche. Il token resta solo su questo telefono.'),
    h('label', { class: 'etichetta-campo' }, 'Repository dei dati', campoRepo),
    h('label', { class: 'etichetta-campo' }, 'Token', campoToken),
    h('details', { class: 'aiuto' },
      h('summary', {}, 'Come creo il token (1 minuto)'),
      h('ol', {},
        h('li', {}, 'Apri ', h('a', { href: linkNuovoToken(campoRepo.value), target: '_blank', rel: 'noopener' }, 'la pagina di GitHub già compilata'), ' (serve essere entrati in GitHub).'),
        h('li', {}, 'In «Repository access» scegli «Only select repositories» e seleziona ', h('strong', {}, (campoRepo.value.split('/')[1] || 'il repository dei dati')), '.'),
        h('li', {}, 'Controlla che in «Permissions» ci siano Contents: Read and write e Actions: Read and write (serve alla notifica di prova), poi «Generate token».'),
        h('li', {}, 'Copia il token, torna qui, incollalo e tocca «Collega».'))),
    h('div', { class: 'bottoni' }, btn),
    esito,
    statoEl);
  modulo.smetti = smetti;
  return modulo;
}

/* ──────────────────────────────────────────── straordinario e orario */

function sezioneStraordinario() {
  const c = s.config;
  const tecnico = h('input', { class: 'campo', value: c.tecnico, autocapitalize: 'words', 'aria-label': 'Tecnico' });
  const intestazione = h('input', { class: 'campo', value: c.intestazione, autocapitalize: 'words', 'aria-label': 'Intestazione' });
  const tariffa = h('input', { class: 'campo', inputmode: 'decimal', value: String(c.tariffa).replace('.', ','), 'aria-label': 'Tariffa straordinario' });
  async function salva(e) {
    e.preventDefault();
    const t = numeroIt(tariffa.value);
    if (t == null || t < 0) { avviso('Scrivi la tariffa oraria dello straordinario', { tipo: 'errore' }); return; }
    await st.salvaConfig({ tecnico: tecnico.value.trim(), intestazione: intestazione.value.trim() || 'Repair Service', tariffa: t });
    avviso('Salvato', { tipo: 'ok' });
  }
  return h('form', { class: 'modulo', onsubmit: salva },
    h('div', { class: 'griglia-2' },
      h('label', { class: 'etichetta-campo' }, 'Tecnico', tecnico),
      h('label', { class: 'etichetta-campo' }, 'Intestazione resoconti', intestazione)),
    h('label', { class: 'etichetta-campo' }, 'Straordinario: € all\'ora', tariffa),
    h('p', { class: 'nota' }, 'Vale per le giornate nuove: quelle salvate tengono la loro tariffa.'),
    h('div', { class: 'bottoni' }, h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), 'Salva')));
}

function sezioneOrario() {
  const c = s.config;
  const ordine = [1, 2, 3, 4, 5, 6, 0];
  const campi = {};
  for (const d of ordine) {
    campi[d] = h('input', { class: 'campo', value: c.fasce[d]?.length ? c.fasce[d].map(([a, b]) => `${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}-${String(Math.floor(b / 60)).padStart(2, '0')}:${String(b % 60).padStart(2, '0')}`).join(', ') : '', placeholder: 'riposo (tutto straordinario)', 'aria-label': `Orario di ${NOMI_GIORNI[d]}` });
  }
  const festivi = h('input', { type: 'checkbox', class: 'interruttore', checked: c.festivi !== false, 'aria-label': 'Festivi tutto straordinario' });
  const altri = h('input', { class: 'campo', value: testoAltriFestivi(c.altriFestivi), placeholder: 'es. 15/02 (patrono)', 'aria-label': 'Altri giorni festivi' });
  const riassunto = h('p', { class: 'nota' }, `Adesso: ${testoOrario(c)}.`);
  async function salva(e) {
    e.preventDefault();
    const fasce = [];
    for (const d of [0, 1, 2, 3, 4, 5, 6]) {
      const f = leggiFasce(campi[d].value);
      if (f == null) { avviso(`Orario di ${NOMI_GIORNI[d]} non chiaro: scrivi per esempio 9-12, 14-19`, { tipo: 'errore', durata: 5000 }); campi[d].focus(); return; }
      fasce[d] = f;
    }
    const altriFestivi = leggiAltriFestivi(altri.value);
    if (altriFestivi == null) { avviso('Altri festivi non chiari: scrivi giorno/mese, per esempio 15/02, 8/9', { tipo: 'errore', durata: 6000 }); altri.focus(); return; }
    await st.salvaConfig({ fasce, festivi: festivi.checked, altriFestivi });
    riassunto.textContent = `Adesso: ${testoOrario(s.config)}.`;
    avviso('Orario salvato', { tipo: 'ok' });
  }
  return h('form', { class: 'modulo', onsubmit: salva },
    h('p', { class: 'nota' }, 'Straordinario = tutto il tempo lavorato fuori da queste fasce. Giorno vuoto = tutto straordinario.'),
    ordine.map((d) => h('label', { class: 'etichetta-campo riga-orario' }, h('span', {}, NOMI_GIORNI[d]), campi[d])),
    h('label', { class: 'riga-interruttore' }, h('span', {}, h('strong', {}, 'Festivi tutto straordinario'), h('span', { class: 'nota' }, 'Capodanno, Epifania, Pasquetta, 25 aprile, 1 maggio, 2 giugno, Ferragosto, Ognissanti, 8 dicembre, Natale, S. Stefano: hanno la precedenza sull\'orario del giorno')), festivi),
    h('label', { class: 'etichetta-campo' }, 'Altri giorni festivi (gg/mm)', altri),
    riassunto,
    h('div', { class: 'riga-azioni a-capo' },
      h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), 'Salva l\'orario'),
      h('button', {
        type: 'button', class: 'btn btn-piccolo',
        onclick: () => { for (const d of ordine) campi[d].value = FASCE_PREDEFINITE[d].length ? testoFasce(FASCE_PREDEFINITE[d]).replace(/–/g, '-') : ''; },
      }, 'Rimetti 9–12 / 14–19, sabato 9–12')));
}

function sezioneDomande() {
  const c = s.config;
  const intervallo = h('select', { class: 'campo', 'aria-label': 'Ogni quanto chiedere' }, [[30, 'ogni 30 minuti'], [60, 'ogni ora'], [90, 'ogni ora e mezza'], [120, 'ogni 2 ore']]
    .map(([v, t]) => h('option', { value: v, selected: c.intervalloMin === v }, t)));
  const avviso12 = h('input', { type: 'checkbox', class: 'interruttore', checked: c.avviso12h !== false, 'aria-label': 'Avviso soglia ore' });
  const soglia = h('select', { class: 'campo', 'aria-label': 'Soglia ore' }, [8, 9, 10, 11, 12, 13, 14].map((v) => h('option', { value: v, selected: c.sogliaOre === v }, `${v} ore`)));
  async function salva(e) {
    e.preventDefault();
    await st.salvaConfig({ intervalloMin: Number(intervallo.value), avviso12h: avviso12.checked, sogliaOre: Number(soglia.value) });
    avviso('Salvato', { tipo: 'ok' });
  }
  return h('form', { class: 'modulo', onsubmit: salva },
    h('p', { class: 'nota' }, 'A fine orario (12:00, 19:00; sabato 12:00) ti chiedo se stai ancora lavorando. Se dici sì, nello straordinario ti richiedo a intervalli. Al mattino, prima di attaccare, non chiedo niente.'),
    h('label', { class: 'etichetta-campo' }, 'Nello straordinario richiedi', intervallo),
    h('label', { class: 'riga-interruttore' }, h('span', {}, h('strong', {}, 'Avviso quando superi le ore'), h('span', { class: 'nota' }, 'Somma di tutti i tratti della giornata')), avviso12),
    h('label', { class: 'etichetta-campo' }, 'Soglia', soglia),
    h('div', { class: 'bottoni' }, h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), 'Salva')));
}

/**
 * Il promemoria lo manda GitHub Actions leggendo stato.json: la sezione mostra quello (con la coda
 * applicata), non la configurazione del telefono, che dopo una reinstallazione o su un telefono nuovo
 * può dire altro. Solo se stato.json non c'è ancora si ripiega sulla configurazione.
 */
const ORA_MIN_SPESE = '12:00';
const ORA_MAX_SPESE = '23:30';

function promemoriaAdesso() {
  const stato = st.vista().stato;
  return impostazioniPromemoria(stato || { promemoria: { attivo: s.config.promemoriaSpese, ora: s.config.oraSpese } });
}

function sezioneSpese() {
  const p = promemoriaAdesso();
  let toccata = false; // finché non la tocchi, la sezione segue stato.json (es. arriva con la prima sincronizzazione)
  const attivo = h('input', { type: 'checkbox', class: 'interruttore', checked: p.attivo, 'aria-label': 'Promemoria serale delle spese', onchange: () => { toccata = true; } });
  const ora = h('input', { type: 'time', class: 'campo', value: p.ora, 'aria-label': 'Ora del promemoria spese', oninput: () => { toccata = true; }, onchange: () => { toccata = true; } });
  async function salva(e) {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(ora.value)) { avviso('Scegli l\'ora del promemoria', { tipo: 'errore' }); return; }
    // di notte il cron non gira; la mattina dei feriali con l'ora legale il primo giro utile è alle 12:07
    if (ora.value < ORA_MIN_SPESE || ora.value > ORA_MAX_SPESE) { avviso(`Scegli un'ora tra le ${ORA_MIN_SPESE} e le ${ORA_MAX_SPESE}: fuori da questa fascia GitHub non manda il promemoria in orario`, { tipo: 'errore', durata: 6000 }); return; }
    await st.salvaConfig({ promemoriaSpese: attivo.checked, oraSpese: ora.value });
    toccata = false;
    avviso('Salvato', { tipo: 'ok' });
  }
  const modulo = h('form', { class: 'modulo', onsubmit: salva },
    h('p', { class: 'nota' }, 'Una voce al giorno con il totale di autostrada, benzina, mangiare e altro, più una nota. Resta a parte: non si somma agli straordinari.'),
    h('label', { class: 'riga-interruttore' }, h('span', {}, h('strong', {}, 'Promemoria la sera'), h('span', { class: 'nota' }, 'Solo nei giorni lavorati e se non le hai già messe (o segnato «nessuna spesa»). Col timer acceso aspetta la fine della giornata, al massimo fino alle 23.')), attivo),
    h('label', { class: 'etichetta-campo' }, `Alle (tra le ${ORA_MIN_SPESE} e le ${ORA_MAX_SPESE})`, ora),
    h('div', { class: 'bottoni' }, h('button', { type: 'submit', class: 'btn btn-primario' }, icona('spunta'), 'Salva')));
  modulo.smetti = st.ascolta(() => {
    if (toccata) return;
    const q = promemoriaAdesso();
    attivo.checked = q.attivo;
    if (ora.value !== q.ora) ora.value = q.ora;
  });
  return modulo;
}

/* ───────────────────────────────────────────────────── notifiche */

function sezioneNotifiche() {
  const el = h('div', { class: 'modulo', id: 'sezione-notifiche' });
  const disegna = () => {
    const n = st.statoNotifiche();
    const ultime = [...st.vista().registro].sort((a, b) => b.quando - a.quando).slice(0, 4);
    metti(el,
      h('p', { class: n.attive ? '' : 'nota avvertenza' }, n.attive
        ? 'Notifiche attive su questo telefono: GitHub controlla ogni quarto d\'ora se c\'è una domanda da farti (può arrivare con qualche minuto di ritardo).'
        : n.ok
          ? (n.permesso === 'denied' ? 'Notifiche negate: Impostazioni dell\'iPhone → Notifiche → Tecnico Timer → Consenti notifiche.' : 'Notifiche non attive su questo telefono.')
          : n.motivo),
      h('div', { class: 'riga-azioni a-capo' },
        n.ok && !n.attive ? h('button', {
          type: 'button', class: 'btn btn-primario', id: 'attiva-notifiche',
          onclick: async () => {
            try { await st.attivaNotifiche(); avviso('Notifiche attive', { tipo: 'ok' }); } catch (e) { avviso(e.message, { tipo: 'errore', durata: 7000 }); }
            disegna();
          },
        }, icona('campana'), 'Attiva le notifiche') : null,
        n.attive ? h('button', {
          type: 'button', class: 'btn btn-piccolo', id: 'prova-notifica',
          onclick: async () => {
            try { await st.provaNotifica(); avviso('Chiesta a GitHub: la notifica di prova arriva in circa un minuto (anche ad app chiusa).', { tipo: 'ok', durata: 7000 }); } catch (e) { avviso(e.message, { tipo: 'errore', durata: 7000 }); }
          },
        }, icona('campana'), 'Manda una notifica di prova') : null),
      ultime.length ? h('div', {},
        h('p', { class: 'nota' }, h('strong', {}, 'Ultime mandate da GitHub')),
        h('ul', { class: 'elenco-notifiche' }, ultime.map((x) => h('li', { class: 'nota' },
          `${quando(new Date(x.quando).toISOString())} · ${x.tipo} · ${(x.esiti || []).map((e) => (e.ok ? 'consegnata' : `errore ${e.status}${e.scaduta ? ' (iscrizione scaduta: riattiva)' : ''}`)).join(', ') || 'nessun telefono'}`)))) : null);
  };
  const smetti = st.ascolta(disegna);
  disegna();
  el.smetti = smetti;
  return el;
}

/* ───────────────────────────────────────────────────────── backup */

function sezioneBackup() {
  const input = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const dati = JSON.parse(await file.text());
      if (dati.app !== 'tecnico-timer' || !dati.sinc) throw new Error('non è un backup di Tecnico Timer');
      if (!(await conferma('Caricare il backup?', {
        si: 'Carica', pericolo: true,
        dettaglio: `Backup del ${dataIt(String(dati.creato).slice(0, 10))}: sostituisce la copia sul telefono. Le operazioni non inviate del backup tornano in coda.`,
      }))) return;
      Object.assign(s.sinc, { remoto: dati.sinc.remoto || {}, operazioni: dati.sinc.operazioni || [] });
      // il promemoria spese sta in stato.json (lo legge GitHub Actions): quello del backup, confrontato con
      // la copia vecchia del backup, scriverebbe un'impostazione superata sopra quella di adesso
      const { promemoriaSpese, oraSpese, ...config } = dati.config || {};
      await st.salvaConfig({ ...config, token: s.config.token, repo: s.config.repo, dispositivo: s.config.dispositivo });
      await st.salva('sinc');
      st.invalida();
      st.emetti();
      avviso('Backup caricato', { tipo: 'ok' });
      st.sincronizza();
    } catch (e) {
      avviso(`Backup non valido: ${e.message}`, { tipo: 'errore', durata: 5000 });
    } finally {
      input.value = '';
    }
  });
  return h('div', { class: 'modulo' },
    h('p', { class: 'nota' }, 'I dati stanno su GitHub; il backup è una copia in più (per esempio prima di cambiare telefono). Il token non viene salvato nel file.'),
    h('div', { class: 'riga-azioni a-capo' },
      h('button', {
        type: 'button', class: 'btn btn-piccolo',
        onclick: () => {
          const { token, ...config } = s.config;
          const dati = { app: 'tecnico-timer', versione: 1, creato: new Date().toISOString(), config, sinc: { remoto: s.sinc.remoto, operazioni: s.sinc.operazioni } };
          condividiFile(JSON.stringify(dati, null, 1), `tecnico-timer-backup-${isoData()}.json`, 'application/json');
        },
      }, icona('condividi'), 'Salva un backup'),
      h('button', { type: 'button', class: 'btn btn-piccolo', onclick: () => input.click() }, 'Carica un backup'),
      input));
}

async function versioneApp() {
  try {
    const testo = await (await fetch('sw.js', { cache: 'no-store' })).text();
    return /VERSIONE = "([^"]+)"/.exec(testo)?.[1] || '?';
  } catch {
    try {
      const nomi = await caches.keys();
      return nomi.find((n) => n.startsWith('tecnico-timer')) || 'offline';
    } catch { return '?'; }
  }
}

export function apriImpostazioni(sezione = '') {
  const versione = h('span', {}, '…');
  versioneApp().then((v) => { versione.textContent = v; });
  const github = sezioneGitHub();
  const notifiche = sezioneNotifiche();
  const luoghi = sezioneLuoghi();
  const spese = sezioneSpese();
  const corpo = h('div', { class: 'impostazioni' },
    h('section', { class: 'gruppo' }, h('h3', {}, 'Notifiche'), notifiche),
    h('section', { class: 'gruppo' }, h('h3', {}, 'Straordinario'), sezioneStraordinario()),
    h('section', { class: 'gruppo' }, h('h3', {}, 'Orario ordinario'), sezioneOrario()),
    h('section', { class: 'gruppo' }, h('h3', {}, 'Domande «stai ancora lavorando?»'), sezioneDomande()),
    h('section', { class: 'gruppo', id: 'sezione-spese' }, h('h3', {}, 'Spese extra'), spese),
    h('section', { class: 'gruppo' }, h('h3', {}, 'Aziende e luoghi'), luoghi),
    h('section', { class: 'gruppo' }, h('h3', {}, 'GitHub'), github),
    h('section', { class: 'gruppo' }, h('h3', {}, 'Backup'), sezioneBackup()),
    h('section', { class: 'gruppo' }, h('h3', {}, 'Informazioni'),
      h('p', { class: 'nota' }, 'Tecnico Timer · versione ', versione, '. ',
        standalone() ? 'Installata nella Home.' : suIos() ? 'Per installarla: Condividi → Aggiungi alla schermata Home.' : '')));
  const f = apriFoglio(corpo, { titolo: 'Impostazioni', classe: 'foglio-alto', onChiudi: () => { github.smetti(); notifiche.smetti(); luoghi.smetti(); spese.smetti(); } });
  if (sezione === 'notifiche') notifiche.scrollIntoView?.({ block: 'start' });
  if (sezione === 'luoghi') luoghi.scrollIntoView?.({ block: 'start' });
  return f;
}

/* ─────────────────────────────────────────────────────── benvenuto */

export function apriBenvenuto() {
  const tecnico = h('input', { class: 'campo', value: s.config.tecnico, autocapitalize: 'words', 'aria-label': 'Tecnico' });
  const tariffa = h('input', { class: 'campo', inputmode: 'decimal', value: String(s.config.tariffa).replace('.', ','), 'aria-label': 'Tariffa straordinario' });
  const passo1 = h('form', {
    class: 'modulo',
    onsubmit: async (e) => {
      e.preventDefault();
      const t = numeroIt(tariffa.value);
      if (t == null || t <= 0) { avviso('Scrivi la tariffa oraria dello straordinario', { tipo: 'errore' }); tariffa.focus(); return; }
      await st.salvaConfig({ tecnico: tecnico.value.trim(), tariffa: t });
      passo1.hidden = true;
      passo2.hidden = false;
    },
  },
  h('p', {}, 'Ogni mattina tocchi «Inizio lavoro». L\'app conta le ore fuori dall\'orario ordinario e quanto valgono; a fine orario ti chiede se stai ancora lavorando, e così via anche dopo le 19.'),
  h('p', { class: 'nota' }, `Orario ordinario: ${testoOrario(s.config)}. Si cambia nelle impostazioni.`),
  h('div', { class: 'griglia-2' },
    h('label', { class: 'etichetta-campo' }, 'Tecnico', tecnico),
    h('label', { class: 'etichetta-campo' }, 'Straordinario €/ora', tariffa)),
  h('div', { class: 'bottoni' }, h('button', { type: 'submit', class: 'btn btn-primario btn-grande' }, 'Avanti')));

  const github = sezioneGitHub({ dopoCollegato: () => { passo2.hidden = true; passo3.hidden = false; } });
  const passo2 = h('div', { hidden: true },
    h('h3', {}, 'Collega il database su GitHub'),
    github,
    h('div', { class: 'bottoni' }, h('button', { type: 'button', class: 'btn btn-testo', onclick: () => { passo2.hidden = true; passo3.hidden = false; } }, 'Più tardi: per ora salva solo sul telefono')));

  const notifiche = sezioneNotifiche();
  const passo3 = h('div', { hidden: true },
    h('h3', {}, 'Notifiche'),
    h('p', { class: 'nota' }, 'Servono per la domanda «stai ancora lavorando?» ad app chiusa. iOS chiede il permesso: tocca «Consenti».'),
    notifiche,
    h('div', { class: 'bottoni' }, h('button', { type: 'button', class: 'btn btn-primario btn-grande', onclick: () => fine() }, 'Fatto')));

  let f = null;
  async function fine() {
    await st.salvaConfig({ benvenutoFatto: true });
    f.chiudi('fatto');
  }
  f = apriFoglio(h('div', {}, passo1, passo2, passo3), {
    titolo: 'Benvenuto in Tecnico Timer', classe: 'foglio-alto',
    onChiudi: () => { github.smetti(); notifiche.smetti(); if (!s.config.benvenutoFatto) st.salvaConfig({ benvenutoFatto: true }); },
  });
  return f;
}

