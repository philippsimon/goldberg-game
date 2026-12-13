/**
 * Street names (REQ-072): the named streets and paths of the map as
 * centre lines with a width, metres [east, north] around the map centre,
 * and a lookup of the street a point lies on.
 */

export interface NamedStreet {
  name: string;
  /** Full width, metres. */
  width: number;
  line: Array<[number, number]>;
}

/** Side of the lookup cells, metres. */
const CELL = 32;

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  name: string;
}

export class StreetNames {
  private readonly cells = new Map<string, Segment[]>();

  constructor(streets: NamedStreet[]) {
    for (const s of streets) {
      for (let k = 0; k + 1 < s.line.length; k++) {
        const [ax, az] = s.line[k]!;
        const [bx, bz] = s.line[k + 1]!;
        const seg: Segment = { ax, az, bx, bz, half: s.width / 2, name: s.name };
        const pad = seg.half;
        for (let j = Math.floor((Math.min(az, bz) - pad) / CELL); j <= Math.floor((Math.max(az, bz) + pad) / CELL); j++) {
          for (let i = Math.floor((Math.min(ax, bx) - pad) / CELL); i <= Math.floor((Math.max(ax, bx) + pad) / CELL); i++) {
            const key = `${i},${j}`;
            const list = this.cells.get(key);
            if (list) list.push(seg);
            else this.cells.set(key, [seg]);
          }
        }
      }
    }
  }

  /**
   * Name of the street whose width covers the point (east, north), the
   * nearest centre line if several do; null off every named street.
   */
  nameAt(east: number, north: number): string | null {
    const list = this.cells.get(`${Math.floor(east / CELL)},${Math.floor(north / CELL)}`);
    if (!list) return null;
    let best: string | null = null;
    let bestD = Infinity;
    for (const s of list) {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((east - s.ax) * dx + (north - s.az) * dz) / len2)) : 0;
      const d = Math.hypot(east - (s.ax + t * dx), north - (s.az + t * dz));
      if (d <= s.half && d < bestD) {
        best = s.name;
        bestD = d;
      }
    }
    return best;
  }
}
