/* geo.js — in quale azienda sono? Distanze sul globo e riconoscimento per raggio.
 *
 * Ogni azienda ha un punto (lat/lon) e un raggio in metri. Il GPS del telefono ha la sua
 * incertezza (acc): dentro un capannone è facile che sia ±30-60 m, col solo segnale di cella
 * anche ±1 km. Un'azienda è "qui" se il cerchio dell'incertezza tocca il suo cerchio;
 * se ne toccano due, vince la più vicina e le altre restano come alternative a un tocco.
 */

const R_TERRA = 6371008.8; // metri, raggio medio

const rad = (g) => (g * Math.PI) / 180;

/** Distanza in metri tra due punti {lat, lon} (formula dell'emisenoverso). */
export function distanza(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_TERRA * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const haPosizione = (az) => Number.isFinite(az?.lat) && Number.isFinite(az?.lon);

/**
 * @param {{lat:number, lon:number, acc?:number}} pos   posizione del telefono
 * @param {object[]} aziende                             con lat/lon/raggio (le altre si ignorano)
 * @returns {{azienda:object|null, distanza:number|null, dentro:object[], vicine:object[], imprecisa:boolean}}
 */
export function riconosci(pos, aziende, { raggio = 150, tolleranzaMax = 150 } = {}) {
  const vuoto = { azienda: null, distanza: null, dentro: [], vicine: [], imprecisa: false };
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) return vuoto;
  const acc = Number.isFinite(pos.acc) ? pos.acc : 0;
  const vicine = (aziende || [])
    .filter(haPosizione)
    .map((az) => ({ azienda: az, distanza: distanza(pos, az) }))
    .sort((x, y) => x.distanza - y.distanza);
  // l'incertezza aiuta fino a un certo punto: con ±1 km tutto sarebbe "qui"
  const margine = Math.min(acc, tolleranzaMax);
  const dentro = vicine.filter((v) => v.distanza <= (Number(v.azienda.raggio) || raggio) + margine);
  return {
    azienda: dentro[0]?.azienda ?? null,
    distanza: dentro[0]?.distanza ?? null,
    dentro,
    vicine: vicine.slice(0, 6),
    imprecisa: acc > 200,
  };
}

/** "35 m", "1,2 km", "18 km" */
export function testoDistanza(m) {
  if (!Number.isFinite(m)) return '';
  if (m < 1000) return `${Math.max(1, Math.round(m / 5) * 5)} m`;
  if (m < 10000) return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  return `${Math.round(m / 1000)} km`;
}

/** Link che apre Mappe di Apple (sull'iPhone) o Google Maps (altrove) su un punto o un indirizzo. */
export function linkMappe(az) {
  if (haPosizione(az)) return `https://maps.apple.com/?ll=${az.lat},${az.lon}&q=${encodeURIComponent(az.nome || 'Azienda')}`;
  if (az?.indirizzo) return `https://maps.apple.com/?q=${encodeURIComponent(az.indirizzo)}`;
  return null;
}
