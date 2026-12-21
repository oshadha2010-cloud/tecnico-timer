/* github.js — il minimo delle API REST di GitHub per usare un repository privato come database.
 *
 * Il token (fine-grained, solo quel repository, solo "Contents") resta sul telefono e viaggia
 * soltanto verso api.github.com nell'intestazione Authorization. `fetch` è iniettabile:
 * nei test parla con un GitHub finto. Che il repository sia privato lo controlla stato.js
 * (al collegamento e prima della prima scrittura di ogni sessione), con info().
 */

export class ErroreGitHub extends Error {
  constructor(messaggio, { status = 0, tipo = 'errore', dettaglio = '' } = {}) {
    super(messaggio);
    this.name = 'ErroreGitHub';
    this.status = status;
    this.tipo = tipo; // rete | token | permessi | limite | nontrovato | conflitto | dati | pubblico | errore
    this.dettaglio = dettaglio;
  }
}

/** UTF-8 → base64, a blocchi (String.fromCharCode su un array enorme sfonda lo stack). */
export function b64DaTesto(testo) {
  const byte = new TextEncoder().encode(String(testo));
  let bin = '';
  for (let i = 0; i < byte.length; i += 0x8000) bin += String.fromCharCode.apply(null, byte.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function testoDaB64(b64) {
  const bin = atob(String(b64 || '').replace(/\s/g, ''));
  const byte = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) byte[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(byte);
}

const percorsoUrl = (path) => String(path).split('/').map(encodeURIComponent).join('/');

function classifica(risposta, messaggio, metodo) {
  const s = risposta.status;
  const m = messaggio || risposta.statusText || '';
  if (s === 401) return new ErroreGitHub('Token non valido o scaduto: creane uno nuovo', { status: s, tipo: 'token', dettaglio: m });
  if (s === 403 || s === 429) {
    if (s === 429 || risposta.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(m)) {
      return new ErroreGitHub('Troppe richieste a GitHub: riprova fra qualche minuto', { status: s, tipo: 'limite', dettaglio: m });
    }
    return new ErroreGitHub(metodo === 'GET'
      ? 'Il token non può leggere questo repository'
      : 'Il token non può scrivere: serve il permesso «Contents: Read and write»', { status: s, tipo: 'permessi', dettaglio: m });
  }
  if (s === 404) return new ErroreGitHub('Repository non trovato, oppure il token non ha accesso a quel repository', { status: s, tipo: 'nontrovato', dettaglio: m });
  if (s === 409 || (s === 422 && /sha/i.test(m))) return new ErroreGitHub('Il file è cambiato nel frattempo', { status: s, tipo: 'conflitto', dettaglio: m });
  if (s === 422) return new ErroreGitHub(`GitHub ha rifiutato i dati: ${m}`, { status: s, tipo: 'dati', dettaglio: m });
  if (s >= 500) return new ErroreGitHub('GitHub non risponde bene in questo momento', { status: s, tipo: 'rete', dettaglio: m });
  return new ErroreGitHub(`Errore GitHub ${s}: ${m}`, { status: s, tipo: 'errore', dettaglio: m });
}

/**
 * @param {{token:string, repo:string, api?:string, fetch?:Function, timeoutMs?:number}} opzioni
 *   repo = "proprietario/nome"
 */
export function creaGitHub({ token, repo, api = 'https://api.github.com', fetch: f, timeoutMs = 20000 }) {
  const chiamaFetch = f || ((...a) => globalThis.fetch(...a));
  const [proprietario, nome] = String(repo || '').split('/');
  if (!proprietario || !nome) throw new ErroreGitHub('Repository da scrivere come proprietario/nome', { tipo: 'dati' });
  const base = `${String(api).replace(/\/$/, '')}/repos/${encodeURIComponent(proprietario)}/${encodeURIComponent(nome)}`;

  async function chiama(metodo, url, corpo) {
    const ctrl = new AbortController();
    const scadenza = setTimeout(() => ctrl.abort(), timeoutMs);
    let r;
    try {
      r = await chiamaFetch(url, {
        method: metodo,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          ...(corpo ? { 'Content-Type': 'application/json' } : {}),
        },
        body: corpo ? JSON.stringify(corpo) : undefined,
        cache: 'no-store', // subito dopo una scrittura la cache HTTP darebbe la versione vecchia
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new ErroreGitHub('Nessuna connessione con GitHub', { tipo: 'rete', dettaglio: String(e?.message || e) });
    } finally {
      clearTimeout(scadenza);
    }
    if (r.ok) return r.status === 204 ? null : r.json();
    let messaggio = '';
    try { messaggio = (await r.json()).message || ''; } catch { /* corpo non JSON */ }
    throw classifica(r, messaggio, metodo);
  }

  const gh = {
    repo: `${proprietario}/${nome}`,

    /** Nome, visibilità e ramo principale del repository (verifica anche che il token lo veda). */
    info: () => chiama('GET', base),

    /** Tutti i file del ramo, con lo SHA del contenuto: dice cosa è cambiato senza scaricarlo. */
    async albero(ramo) {
      try {
        const r = await chiama('GET', `${base}/git/trees/${encodeURIComponent(ramo)}?recursive=1`);
        return (r.tree || []).filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha }));
      } catch (e) {
        if (e.status === 409) return []; // repository ancora vuoto
        throw e;
      }
    },

    /** Contenuto di un file dato il suo SHA (fino a 100 MB). */
    async blob(sha) {
      const r = await chiama('GET', `${base}/git/blobs/${encodeURIComponent(sha)}`);
      return testoDaB64(r.content || '');
    },

    /** Versione attuale di un file, o null se non esiste. */
    async leggi(path, ramo) {
      let r;
      try {
        r = await chiama('GET', `${base}/contents/${percorsoUrl(path)}?ref=${encodeURIComponent(ramo)}`);
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
      if (Array.isArray(r) || r.type !== 'file') throw new ErroreGitHub(`${path} non è un file`, { tipo: 'dati' });
      // oltre 1 MB l'API dei contenuti non manda il testo: lo si prende dal blob
      const testo = r.encoding === 'base64' && (r.content || r.size === 0) ? testoDaB64(r.content) : await gh.blob(r.sha);
      return { sha: r.sha, testo };
    },

    /** Fa partire un workflow di GitHub Actions (serve il permesso «Actions: Read and write»). */
    avviaWorkflow: (file, ramo, inputs = {}) =>
      chiama('POST', `${base}/actions/workflows/${encodeURIComponent(file)}/dispatches`, { ref: ramo, inputs }),

    /** Crea o aggiorna un file. Senza lo SHA giusto GitHub rifiuta (conflitto): nessuna sovrascrittura cieca. */
    async scrivi(path, testo, sha, messaggio, ramo) {
      const r = await chiama('PUT', `${base}/contents/${percorsoUrl(path)}`, {
        message: messaggio,
        content: b64DaTesto(testo),
        branch: ramo,
        ...(sha ? { sha } : {}),
      });
      return { sha: r.content?.sha, commit: r.commit?.sha };
    },
  };
  return gh;
}
