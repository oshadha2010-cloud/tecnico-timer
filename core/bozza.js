/* bozza.js — dagli orari scritti nell'editor della giornata ai tratti salvati (puro, per i test). */

import { isoData } from './calcoli.js';
import { localeDaMs } from './orario.js';

export const giornoDopo = (iso) => { const [a, m, g] = iso.split('-').map(Number); return isoData(new Date(a, m - 1, g + 1)); };

/**
 * Dagli orari "HH:MM" della bozza ai tratti salvati; una fine prima dell'inizio è il giorno dopo.
 * `inCorso` = { da, a } in ms del tratto col timer acceso: i tratti a mano non possono sovrapporsi.
 */
export function segmentiDaBozza(b, { inCorso = null } = {}) {
  const out = [];
  for (const x of b.segmenti) {
    if (!/^\d{2}:\d{2}$/.test(x.da) || !/^\d{2}:\d{2}$/.test(x.a)) return { errore: 'Ogni tratto vuole inizio e fine' };
    if (x.lungo) return { errore: `Il tratto dalle ${x.da} durava 24 ore o più: correggi inizio o fine` };
    if (x.da === x.a) return { errore: `Il tratto ${x.da}–${x.a} dura zero minuti` };
    const giorno = x.dopo ? giornoDopo(b.data) : b.data;
    const da = `${giorno}T${x.da}`;
    const a = x.a > x.da ? `${giorno}T${x.a}` : `${giornoDopo(giorno)}T${x.a}`;
    const seg = { da, a };
    if (x.luogo) seg.luogo = x.luogo;
    if (x.pos) seg.pos = x.pos;
    out.push(seg);
  }
  out.sort((p, q) => p.da.localeCompare(q.da));
  const fmt = (t) => `${t.da.slice(11)}–${t.a.slice(11)}`;
  for (let i = 1; i < out.length; i++) {
    if (out[i].da < out[i - 1].a) return { errore: `I tratti ${fmt(out[i - 1])} e ${fmt(out[i])} si sovrappongono` };
  }
  if (inCorso) {
    const ic = { da: localeDaMs(inCorso.da), a: localeDaMs(Math.max(inCorso.da, inCorso.a)) };
    const x = out.find((t) => t.da < ic.a && t.a > ic.da);
    if (x) return { errore: `Il tratto ${fmt(x)} si sovrappone a quello in corso dalle ${ic.da.slice(11)}` };
  }
  return { segmenti: out };
}

