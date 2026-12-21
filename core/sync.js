/* sync.js — manda a GitHub le operazioni in coda e riporta giù quello che è cambiato.
 *
 * Per ogni file toccato: rilegge la versione attuale, ci applica sopra la coda, la riscrive
 * con lo SHA letto. Se nel frattempo qualcun altro l'ha cambiata GitHub risponde "conflitto":
 * si rilegge e si riapplica. Un'operazione esce dalla coda solo quando GitHub ha confermato.
 * Un'operazione lasciata perdere perché su GitHub c'è una versione più recente esce dalla coda
 * (riprovarla darebbe lo stesso risultato) ma finisce negli errori, non tra gli inviati.
 */

import { applica, messaggioCommit, messaggioScarto, tipoFile, TIPI_LISTA } from './archivio.js';
import { ErroreGitHub } from './github.js';

const oggettoSemplice = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Il file letto da GitHub ha la forma che l'app sa riscrivere? Se no (corretto a mano nella forma
 * sbagliata) non lo si tocca: riscrivendolo si perderebbero i dati scritti a mano, oppure la voce
 * nuova non ci finirebbe. Qui e non in applica, che resta tollerante perché la usa anche la vista.
 */
export function controllaForma(path, dati) {
  const tipo = tipoFile(path);
  const sbagliato = (cosa) => new ErroreGitHub(`${path} su GitHub non ha la forma giusta (${cosa}): va corretto a mano`, { tipo: 'dati' });
  if (!oggettoSemplice(dati)) throw sbagliato(Array.isArray(dati) ? 'è un elenco, serve un oggetto { … }' : 'serve un oggetto { … }');
  if (TIPI_LISTA.includes(tipo) && dati[tipo] != null && !Array.isArray(dati[tipo])) throw sbagliato(`«${tipo}» deve essere un elenco [ … ]`);
  if (TIPI_LISTA.includes(tipo) && dati.tolte != null && !oggettoSemplice(dati.tolte)) throw sbagliato('«tolte» deve essere un oggetto { … }');
}

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function aGruppi(elementi, quanti, lavoro) {
  const coda = [...elementi];
  const operai = Array.from({ length: Math.min(quanti, coda.length) }, async () => {
    while (coda.length) await lavoro(coda.shift());
  });
  await Promise.all(operai);
}

/**
 * @param {object} opzioni
 * @param {object} opzioni.gh        client di github.js
 * @param {object} opzioni.stato     { ramo, remoto: {path: {sha, dati, vecchi?}}, operazioni: [] } — condiviso con l'app
 * @param {Function} opzioni.persisti salva lo stato sul telefono
 * @param {Function} [opzioni.primaDiScrivere] controllo prima della prima scrittura (es. repository
 *   ancora privato): se lancia un errore non si scrive niente e la coda resta com'è
 */
export function creaSync({ gh, stato, persisti = async () => {}, attesa = pausa, primaDiScrivere = null }) {
  let inCorso = null;
  let ancora = false;
  let controllato = false;

  async function inviaFile(path, esito) {
    for (let tentativo = 1; ; tentativo++) {
      const ops = stato.operazioni.filter((o) => o.path === path);
      if (!ops.length) return;
      const attuale = await gh.leggi(path, stato.ramo);
      let dati = null;
      if (attuale) {
        try { dati = JSON.parse(attuale.testo); } catch {
          throw new ErroreGitHub(`${path} su GitHub non è JSON valido: va corretto a mano`, { tipo: 'dati' });
        }
        controllaForma(path, dati);
      }
      const scarti = [];
      const nuovo = applica(path, dati, ops, { scarti });
      const testo = `${JSON.stringify(nuovo, null, 2)}\n`;
      let sha = attuale?.sha;
      if (!attuale || attuale.testo !== testo) {
        if (primaDiScrivere && !controllato) {
          await primaDiScrivere();
          controllato = true;
        }
        try {
          const fatte = ops.filter((o) => !scarti.some((x) => x.op === o));
          ({ sha } = await gh.scrivi(path, testo, attuale?.sha, messaggioCommit(path, fatte.length ? fatte : ops, nuovo), stato.ramo));
        } catch (e) {
          if (e.tipo === 'conflitto' && tentativo < 4) { await attesa(300 * tentativo); continue; }
          throw e;
        }
      }
      // le versioni superate: se l'albero di GitHub ce ne ripropone una (lettura in ritardo), la si ignora
      const vecchi = [...(stato.remoto[path]?.vecchi || []), attuale?.sha, stato.remoto[path]?.sha]
        .filter((s) => s && s !== sha).slice(-8);
      stato.remoto[path] = { sha, dati: nuovo, vecchi, scritto: Date.now() };
      stato.operazioni = stato.operazioni.filter((o) => !ops.includes(o));
      await persisti();
      esito.inviati += ops.length - scarti.length;
      for (const { op, motivo } of scarti) esito.errori.push({ path, id: op.id, messaggio: messaggioScarto(path, op, motivo) });
      return;
    }
  }

  async function invia(esito) {
    const fatti = new Set();
    for (;;) {
      const prossima = stato.operazioni.find((o) => !fatti.has(o.path));
      if (!prossima) return;
      fatti.add(prossima.path);
      try {
        await inviaFile(prossima.path, esito);
      } catch (e) {
        if (e.tipo !== 'dati') throw e; // rete, token, permessi: inutile provare gli altri file
        esito.errori.push({ path: prossima.path, messaggio: e.message });
      }
    }
  }

  async function aggiorna(esito) {
    const albero = (await gh.albero(stato.ramo)).filter((e) => tipoFile(e.path));
    const presenti = new Set(albero.map((e) => e.path));
    const daScaricare = albero.filter((e) => {
      const noto = stato.remoto[e.path];
      return noto?.sha !== e.sha && !noto?.vecchi?.includes(e.sha);
    });
    await aGruppi(daScaricare, 4, async (e) => {
      const testo = await gh.blob(e.sha);
      try {
        const noto = stato.remoto[e.path];
        const vecchi = [...(noto?.vecchi || []), noto?.sha].filter((s) => s && s !== e.sha).slice(-8);
        stato.remoto[e.path] = { sha: e.sha, dati: JSON.parse(testo), vecchi };
        esito.scaricati++;
      } catch {
        esito.errori.push({ path: e.path, messaggio: `${e.path} non è JSON valido` });
      }
    });
    let tolti = 0;
    for (const p of Object.keys(stato.remoto)) {
      // un file appena scritto da noi può non comparire subito nell'albero: per qualche minuto si tiene
      const recente = Date.now() - (stato.remoto[p]?.scritto || 0) < 10 * 60 * 1000;
      if (!presenti.has(p) && !recente && !stato.operazioni.some((o) => o.path === p)) {
        delete stato.remoto[p];
        tolti++;
      }
    }
    esito.tolti = tolti;
    if (esito.scaricati || tolti) await persisti();
  }

  async function giro() {
    const esito = { inviati: 0, scaricati: 0, tolti: 0, errori: [] };
    await invia(esito);
    await aggiorna(esito);
    return esito;
  }

  /** Un solo giro alla volta; se arriva altro lavoro mentre gira, se ne fa un altro subito dopo. */
  function sincronizza() {
    if (inCorso) { ancora = true; return inCorso; }
    inCorso = (async () => {
      try {
        let esito;
        do {
          ancora = false;
          esito = await giro();
        } while (ancora && stato.operazioni.length);
        return esito;
      } finally {
        inCorso = null;
      }
    })();
    return inCorso;
  }

  return { sincronizza, invia: () => invia({ inviati: 0, errori: [] }), get occupato() { return !!inCorso; } };
}
