/* pdf.js — un PDF vero, scritto a mano, senza librerie: testo, linee, riquadri, più pagine.
 *
 * Usa i font standard Helvetica e Helvetica-Bold (ogni lettore PDF li ha, niente da incorporare)
 * in codifica WinAnsi: copre italiano, € e le virgolette tipografiche; il resto passa da
 * testoWinAnsi (equivalenti, emoji tolte, «?» solo per quello che non ha). Le larghezze dei caratteri
 * (helvetica.js) servono per allineare a destra e andare a capo. Il file viene costruito come
 * stringa di byte 0–255 e restituito come Uint8Array.
 */

import { GRASSETTO, NORMALE } from './helvetica.js';

// Unicode → WinAnsi (cp1252) per i caratteri fuori da Latin-1
const CP1252 = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86],
  [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95],
  [0x2013, 0x96], [0x2014, 0x97], [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

/** Il codice WinAnsi di un carattere, o null se WinAnsi (e quindi Helvetica) non lo ha. */
function codice(carattere) {
  const c = carattere.codePointAt(0);
  if (c === 0xa0 || c === 0x202f || c === 0x2009 || c === 0x9) return 32; // spazi speciali (Intl li usa)
  if (c >= 32 && c < 127) return c;
  if (c >= 0xa1 && c <= 0xff) return c;
  return CP1252.get(c) ?? null;
}

// Equivalenti per i caratteri che WinAnsi non ha e che la scomposizione Unicode non riduce a lettere
// che ha (Ł non si scompone in L + segno, le frecce non hanno scomposizione). '' = da togliere.
const SOSTITUTI = new Map([
  ['Ł', 'L'], ['ł', 'l'], ['Đ', 'D'], ['đ', 'd'], ['Ħ', 'H'], ['ħ', 'h'], ['ı', 'i'], ['Ŧ', 'T'], ['ŧ', 't'],
  ['→', '->'], ['←', '<-'], ['↔', '<->'], ['⇒', '=>'], ['⇐', '<='], ['⇔', '<=>'],
  ['≤', '<='], ['≥', '>='], ['≈', '~'], ['≠', '!='], ['−', '-'], ['∙', '·'],
  ['\u2010', '-'], ['\u2011', '-'], ['\u2012', '-'], ['\u2015', '—'], ['′', "'"], ['″', '"'], ['‛', "'"], ['‟', '"'], ['⁄', '/'],
  ['\u2028', ' '], ['\u2029', ' '], // separatori di riga e paragrafo Unicode
  ['\u00ad', ''], // trattino morbido: invisibile, Helvetica lo stamperebbe come «-»
]);

const SOLO_ASCII = /^[\x20-\x7e]*$/;
// emoji (anche con il colore della pelle e le bandiere), selettori di variante (U+FE0F), segni che
// restano da soli, giunzioni (U+200D) e altri caratteri invisibili di formato
const DA_TOGLIERE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{M}\p{Cf}]/u;
const semplice = (c) => (codice(c) !== null ? c : SOSTITUTI.get(c));

/**
 * Il testo come lo stampa il PDF, carattere per carattere dentro WinAnsi: quello che WinAnsi ha
 * resta com'è; il resto diventa l'equivalente più vicino (Ł → L, ź → z, → → ->, ≤ → <=); emoji,
 * selettori di variante e giunzioni si tolgono; «?» solo per quello che non ha equivalenti (lettere
 * cinesi, greche…). La scomposizione NFKD (con i segni diacritici tolti) si usa solo per i caratteri
 * che WinAnsi non ha: su tutto il testo «½» diventerebbe «1⁄2» e «…» tre punti.
 * È l'unico punto che decide: larghezzaTesto, stringaPdf e aCapo lavorano tutti sul testo che passa
 * da qui, così allineamenti a destra e a capo si calcolano sul testo davvero stampato.
 * Il risultato è fatto solo di caratteri WinAnsi (tutti nel piano base): rifarlo non cambia niente.
 */
export function testoWinAnsi(testo) {
  const s = String(testo ?? '');
  if (SOLO_ASCII.test(s)) return s;
  let out = '';
  for (const ch of s.normalize('NFC')) {
    const sost = SOSTITUTI.get(ch);
    if (sost !== undefined) { out += sost; continue; }
    if (codice(ch) !== null) { out += ch; continue; }
    const pezzi = [...ch.normalize('NFKD').replace(/\p{M}/gu, '')].map(semplice);
    if (pezzi.length && pezzi.every((p) => p !== undefined)) { out += pezzi.join(''); continue; }
    if (DA_TOGLIERE.test(ch)) continue;
    out += /\p{Cc}/u.test(ch) ? ' ' : '?'; // un a capo dentro una riga diventa uno spazio
  }
  return out;
}

/** Larghezza in punti di un testo (quello stampato: testoWinAnsi). */
export function larghezzaTesto(testo, dim, grassetto = false) {
  const tabella = grassetto ? GRASSETTO : NORMALE;
  let w = 0;
  for (const ch of testoWinAnsi(testo)) w += tabella[(codice(ch) ?? 63) - 32] || 0;
  return (w * dim) / 1000;
}

/** Stringa PDF: i byte fuori dall'ASCII come ottali, così il file resta di testo leggibile. */
function stringaPdf(testo) {
  let s = '';
  for (const ch of testoWinAnsi(testo)) {
    const c = codice(ch) ?? 63;
    if (c === 40 || c === 41 || c === 92) s += `\\${String.fromCharCode(c)}`;
    else if (c < 127) s += String.fromCharCode(c);
    else s += `\\${c.toString(8).padStart(3, '0')}`;
  }
  return `(${s})`;
}

/** Testo per i metadati: UTF-16BE esadecimale con BOM, vale per qualunque carattere. */
function stringaInfo(testo) {
  let hex = 'FEFF';
  for (let i = 0; i < testo.length; i++) hex += testo.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

const n = (x) => String(Math.round(x * 100) / 100);
const colore = (c) => c.map((v) => n(v)).join(' ');

export class DocumentoPdf {
  constructor({ larghezza = 595.28, altezza = 841.89, margine = 42, piede = 28 } = {}) {
    this.W = larghezza;
    this.H = altezza;
    this.m = margine;
    this.piede = piede; // spazio in basso riservato al piè di pagina
    this.pagine = [];
    this.nuovaPagina();
  }

  get destra() { return this.W - this.m; }
  get larghezzaUtile() { return this.W - 2 * this.m; }

  nuovaPagina() {
    this.op = [];
    this.pagine.push(this.op);
    this.y = this.H - this.m;
    this.onNuovaPagina?.(this);
  }

  /** Se sotto non c'è posto per `altezza` punti, gira pagina. Ritorna true se ha girato. */
  serve(altezza) {
    if (this.y - altezza < this.m + this.piede) {
      this.nuovaPagina();
      return true;
    }
    return false;
  }

  testo(x, y, s, { dim = 10, grassetto = false, colore: c = [0.1, 0.12, 0.16], allinea = 'sinistra' } = {}) {
    const t = testoWinAnsi(s);
    if (!t) return;
    let xx = x;
    if (allinea === 'destra') xx = x - larghezzaTesto(t, dim, grassetto);
    else if (allinea === 'centro') xx = x - larghezzaTesto(t, dim, grassetto) / 2;
    this.op.push(`BT /${grassetto ? 'F2' : 'F1'} ${n(dim)} Tf ${colore(c)} rg ${n(xx)} ${n(y)} Td ${stringaPdf(t)} Tj ET`);
  }

  linea(x1, y1, x2, y2, { spessore = 0.5, colore: c = [0.82, 0.84, 0.88] } = {}) {
    this.op.push(`${colore(c)} RG ${n(spessore)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
  }

  riquadro(x, y, w, h, c = [0.95, 0.96, 0.98]) {
    this.op.push(`${colore(c)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`);
  }

  /**
   * Spezza un testo in righe che stanno in `larghezza` punti (le parole troppo lunghe si tagliano).
   * Le righe escono già come le stampa il PDF (testoWinAnsi): emoji tolte, Ł → L, e così via.
   */
  aCapo(s, larghezza, dim, grassetto = false) {
    const righe = [];
    for (const paragrafo of String(s ?? '').split(/\r\n|\r|\n/).map(testoWinAnsi)) {
      let riga = '';
      for (const parola of paragrafo.split(/\s+/).filter(Boolean)) {
        const prova = riga ? `${riga} ${parola}` : parola;
        if (larghezzaTesto(prova, dim, grassetto) <= larghezza) { riga = prova; continue; }
        if (riga) righe.push(riga);
        let resto = parola;
        while (larghezzaTesto(resto, dim, grassetto) > larghezza) {
          let k = resto.length - 1;
          while (k > 1 && larghezzaTesto(resto.slice(0, k), dim, grassetto) > larghezza) k--;
          righe.push(resto.slice(0, k));
          resto = resto.slice(k);
        }
        riga = resto;
      }
      righe.push(riga);
    }
    while (righe.length > 1 && righe[righe.length - 1] === '') righe.pop();
    return righe;
  }

  /** Disegna qualcosa su ogni pagina a documento finito (numeri di pagina, piè). */
  suOgniPagina(fn) {
    const salvato = this.op;
    this.pagine.forEach((ops, i) => { this.op = ops; fn(i + 1, this.pagine.length); });
    this.op = salvato;
  }

  bytes({ titolo = '', autore = '' } = {}) {
    const oggetti = [];
    const kids = [];
    const nPagine = this.pagine.length;
    // 1 catalogo, 2 pagine, 3-4 font, 5 info, poi coppie pagina/contenuto
    oggetti[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    oggetti[2] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    oggetti[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    oggetti[4] = `<< /Title ${stringaInfo(titolo)} /Author ${stringaInfo(autore)} /Producer ${stringaInfo('Repair Timer')} >>`;
    this.pagine.forEach((ops, i) => {
      const nPag = 6 + i * 2;
      const nCont = nPag + 1;
      kids.push(`${nPag} 0 R`);
      const flusso = ops.join('\n');
      oggetti[nPag - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(this.W)} ${n(this.H)}] `
        + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${nCont} 0 R >>`;
      oggetti[nCont - 1] = `<< /Length ${flusso.length} >>\nstream\n${flusso}\nendstream`;
    });
    oggetti[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${nPagine} >>`;

    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const posizioni = [];
    oggetti.forEach((o, i) => {
      posizioni.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${oggetti.length + 1}\n0000000000 65535 f \n`;
    for (const p of posizioni) out += `${String(p).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${oggetti.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const byte = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) byte[i] = out.charCodeAt(i) & 0xff;
    return byte;
  }
}
