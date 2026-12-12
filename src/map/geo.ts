/**
 * Geographic helpers for importing real areas (REQ-036): WGS84 latitude
 * and longitude to ETRS89 / UTM zone 32N metres (the grid of the LGL
 * terrain model; ETRS89 and WGS84 differ by well under a metre here).
 * Standard transverse Mercator series (Snyder, Map Projections, 1987).
 */

const A = 6378137.0;
const F = 1 / 298.257222101; // GRS80
const K0 = 0.9996;
const CENTRAL_MERIDIAN = 9;

export function latLonToUtm32(lat: number, lon: number): [number, number] {
  const e2 = F * (2 - F);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const lam = ((lon - CENTRAL_MERIDIAN) * Math.PI) / 180;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const n = A / Math.sqrt(1 - e2 * sin * sin);
  const t = Math.tan(phi) ** 2;
  const c = ep2 * cos * cos;
  const a = cos * lam;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const m =
    A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi));
  const easting =
    500000 +
    K0 *
      n *
      (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * a ** 5) / 120);
  const northing =
    K0 *
    (m +
      n *
        Math.tan(phi) *
        ((a * a) / 2 +
          ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * a ** 6) / 720));
  return [easting, northing];
}
