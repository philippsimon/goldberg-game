/**
 * Parsers for the downloaded open data of real areas (REQ-036, REQ-038):
 * OpenStreetMap XML (ODbL, © OpenStreetMap contributors) and LGL LoD2
 * CityGML (Datenlizenz Deutschland, © LGL, www.lgl-bw.de). Coordinates
 * become metres [east, north] relative to the centre E0, N0 (UTM 32).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { type AreaBuilding, type AreaFeature, decodeRegion, type FeatureKind } from '../src/map/area.ts';
import { latLonToUtm32 } from '../src/map/geo.ts';

export interface OsmOptions {
  /** Also import forests and fields (REQ-038 surroundings). */
  surroundings?: boolean;
  /** Keep the names of streets and paths (REQ-072). */
  names?: boolean;
}

/** Text of an XML attribute value. */
export function unescapeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

export function parseOsmFeatures(
  xml: string,
  E0: number,
  N0: number,
  near: (pts: Array<[number, number]>) => boolean,
  opts: OsmOptions = {},
): AreaFeature[] {
  const nodes = new Map<string, [number, number]>();
  for (const m of xml.matchAll(/<node id="(\d+)"[^>]*?lat="([\d.-]+)" lon="([\d.-]+)"/g)) {
    const [e, nn] = latLonToUtm32(Number(m[2]), Number(m[3]));
    nodes.set(m[1]!, [Math.round((e - E0) * 10) / 10, Math.round((nn - N0) * 10) / 10]);
  }
  const tagsOf = (body: string): Record<string, string> => {
    const tags: Record<string, string> = {};
    for (const t of body.matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)) tags[t[1]!] = t[2]!;
    return tags;
  };
  interface Way {
    refs: string[];
    tags: Record<string, string>;
  }
  const ways = new Map<string, Way>();
  for (const m of xml.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
    const body = m[2]!;
    ways.set(m[1]!, {
      refs: [...body.matchAll(/<nd ref="(\d+)"/g)].map((r) => r[1]!),
      tags: tagsOf(body),
    });
  }

  const ROAD_WIDTH: Record<string, number> = {
    primary: 8,
    secondary: 7,
    tertiary: 6.5,
    residential: 5.5,
    living_street: 5,
    unclassified: 5,
    service: 3.5,
  };
  /** Default widths of waterways in metres (REQ-039, proposed). */
  const WATERWAY_WIDTH: Record<string, number> = {
    river: 10,
    canal: 6,
    stream: 2.5,
    ditch: 1.2,
    drain: 1.2,
  };
  const PATH_WIDTH: Record<string, number> = {
    pedestrian: 4,
    track: 3,
    footway: 2,
    path: 1.8,
    cycleway: 2,
    steps: 2,
    bridleway: 2,
  };

  /** Ground kind of an area, or null if it is not imported in step 1. */
  function areaKind(tags: Record<string, string>, opts: OsmOptions): FeatureKind | null {
    if (tags.building || tags['building:part']) return 'building';
    // Water one can walk into (REQ-039).
    if (
      tags.natural === 'water' ||
      tags.landuse === 'reservoir' ||
      tags.landuse === 'basin' ||
      tags.leisure === 'swimming_pool' ||
      tags.waterway === 'riverbank'
    ) {
      return 'water';
    }
    if (tags.natural === 'sand' || tags.playground === 'sandpit' || tags.leisure === 'sandpit') {
      return 'sand';
    }
    if (tags.leisure === 'playground') return tags.surface === 'sand' ? 'sand' : 'playground';
    if (tags.leisure === 'track') return 'sport';
    if (tags.leisure === 'pitch') {
      return ['tartan', 'clay', 'asphalt', 'concrete', 'acrylic'].includes(tags.surface ?? '')
        ? 'sport'
        : 'grass';
    }
    if (
      tags.amenity === 'parking' ||
      tags.landuse === 'garages' ||
      tags.place === 'square' ||
      (tags.highway && tags.area === 'yes') ||
      tags['area:highway']
    ) {
      return 'paved';
    }
    // Trees and bushes (REQ-039).
    if (tags.landuse === 'forest' || tags.natural === 'wood') return 'forest';
    if (tags.landuse === 'orchard') return 'orchard';
    if (tags.natural === 'scrub' || tags.natural === 'heath') return 'scrub';
    if (tags.leisure === 'park') return 'park';
    if (opts.surroundings && (tags.landuse === 'farmland' || tags.landuse === 'vineyard')) {
      return 'field';
    }
    // More ground types (REQ-039).
    if (tags.landuse === 'meadow' || tags.natural === 'grassland') return 'meadow';
    if (tags.landuse === 'allotments') return 'allotments';
    if (tags.landuse === 'flowerbed') return 'flowerbed';
    if (tags.landuse === 'construction') return 'construction';
    if (
      ['grass', 'village_green', 'recreation_ground'].includes(tags.landuse ?? '') ||
      tags.leisure === 'garden'
    ) {
      return 'grass';
    }
    return null;
  }

  const RAIL_TYPES = new Set(['rail', 'light_rail', 'narrow_gauge']);

  /** Mark needle-leaved forests, tree rows and trees (REQ-039). */
  const withLeaf = (f: AreaFeature, tags: Record<string, string>): AreaFeature =>
    tags.leaf_type === 'needleleaved' && (f.kind === 'forest' || f.kind === 'tree' || f.kind === 'treerow')
      ? { ...f, conifer: true }
      : f;

  const coords = (refs: string[]): Array<[number, number]> =>
    refs.map((r) => nodes.get(r)).filter((p): p is [number, number] => p !== undefined);

  const features: AreaFeature[] = [];
  for (const way of ways.values()) {
    const t = way.tags;
    const pts = coords(way.refs);
    if (pts.length < 2 || !near(pts)) continue;
    const closed = way.refs[0] === way.refs[way.refs.length - 1];
    const kind = closed ? areaKind(t, opts) : null;
    if (kind) {
      features.push(withLeaf({ kind, rings: [pts] }, t));
      continue;
    }
    if (t.natural === 'tree_row') {
      features.push(withLeaf({ kind: 'treerow', line: pts }, t));
      continue;
    }
    const width = Number.parseFloat(t.width ?? '');
    if (t.waterway && t.waterway in WATERWAY_WIDTH && !t.tunnel && t.culvert !== 'yes') {
      features.push({
        kind: 'water',
        width: width > 0 ? width : WATERWAY_WIDTH[t.waterway]!,
        line: pts,
      });
      continue;
    }
    // Railway tracks (REQ-039): a gravel bed and two rails, standard gauge.
    if (RAIL_TYPES.has(t.railway ?? '') && !t.tunnel && t.service !== 'spur') {
      features.push({ kind: 'railbed', width: 3.2, line: pts });
      for (const side of [-1, 1]) {
        features.push({ kind: 'rail', width: 0.4, line: offsetLine(pts, (side * 1.5) / 2) });
      }
      continue;
    }
    if (!t.highway || t.tunnel === 'yes' || t.area === 'yes') continue;
    // Street names (REQ-072) only when asked, so the ground features stay
    // as they were imported.
    const named = opts.names && t.name ? { name: unescapeXml(t.name) } : {};
    if (t.highway in ROAD_WIDTH) {
      features.push({ kind: 'street', width: width > 0 ? width : ROAD_WIDTH[t.highway]!, line: pts, ...named });
    } else if (t.highway in PATH_WIDTH) {
      features.push({ kind: 'path', width: width > 0 ? width : PATH_WIDTH[t.highway]!, line: pts, ...named });
    }
  }

  /** Join member ways into closed rings (multipolygon assembly). */
  function assemble(parts: string[][]): string[][] {
    const rings: string[][] = [];
    const open = parts.map((p) => [...p]);
    while (open.length > 0) {
      let ring = open.shift()!;
      let grown = true;
      while (ring[0] !== ring[ring.length - 1] && grown) {
        grown = false;
        for (let k = 0; k < open.length; k++) {
          const p = open[k]!;
          const last = ring[ring.length - 1];
          if (p[0] === last) ring = ring.concat(p.slice(1));
          else if (p[p.length - 1] === last) ring = ring.concat([...p].reverse().slice(1));
          else continue;
          open.splice(k, 1);
          grown = true;
          break;
        }
      }
      if (ring[0] === ring[ring.length - 1]) rings.push(ring);
    }
    return rings;
  }

  for (const m of xml.matchAll(/<relation id="(\d+)"[^>]*>([\s\S]*?)<\/relation>/g)) {
    const body = m[2]!;
    const tags = tagsOf(body);
    if (tags.type !== 'multipolygon') continue;
    const kind = areaKind(tags, opts);
    if (!kind) continue;
    const members = [...body.matchAll(/<member type="way" ref="(\d+)" role="([^"]*)"/g)]
      .map((r) => ways.get(r[1]!)?.refs)
      .filter((r): r is string[] => r !== undefined);
    const rings = assemble(members).map(coords).filter((r) => r.length >= 4);
    if (rings.length > 0 && rings.some(near)) features.push(withLeaf({ kind, rings }, tags));
  }
  // Single trees (REQ-039) as one-point lines.
  for (const m of xml.matchAll(/<node id="(\d+)"[^>]*>([\s\S]*?)<\/node>/g)) {
    const tags = tagsOf(m[2]!);
    if (tags.natural !== 'tree') continue;
    const p = nodes.get(m[1]!);
    if (p && near([p])) features.push(withLeaf({ kind: 'tree', line: [p] }, tags));
  }
  return features;
}

export function parseLod2Buildings(
  lod2Dir: string,
  E0: number,
  N0: number,
  near: (pts: Array<[number, number]>) => boolean,
): AreaBuilding[] {
  const buildings: AreaBuilding[] = [];
  const round = (v: number) => Math.round(v * 100) / 100;
  const gmls = readdirSync(lod2Dir, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.toLowerCase().endsWith('.gml'),
  );
  for (const file of gmls) {
    const gml = readFileSync(join(lod2Dir, file), 'utf8');
    for (const m of gml.matchAll(
      /<bldg:Building gml:id="([^"]+)">([\s\S]*?)<\/bldg:Building>\s*<\/core:cityObjectMember>/g,
    )) {
      // Building use (ALKIS code, REQ-041), from the part or the building.
      const buildingUse = /<bldg:function>([^<]+)</.exec(m[2]!)?.[1];
      // The building itself, then each BuildingPart, carries its own data.
      m[2]!.split('<bldg:BuildingPart ').forEach((part, k) => {
        const grounds = [
          ...part.matchAll(/<bldg:GroundSurface[\s\S]*?<gml:posList[^>]*>([^<]+)</g),
        ].map((g) => g[1]!.trim().split(/\s+/).map(Number));
        if (grounds.length === 0) return;
        // Each roof surface polygon (REQ-041): [east, north, height].
        const roofPolys = [
          ...part.matchAll(/<bldg:RoofSurface[\s\S]*?<gml:posList[^>]*>([^<]+)</g),
        ].map((g) => g[1]!.trim().split(/\s+/).map(Number));
        const roofZ = roofPolys.flatMap((v) => v.filter((_, i) => i % 3 === 2));
        if (roofZ.length === 0) return;
        const rings = grounds.map((v) => {
          const ring: Array<[number, number]> = [];
          for (let i = 0; i + 2 < v.length; i += 3) {
            ring.push([round(v[i]! - E0), round(v[i + 1]! - N0)]);
          }
          return ring;
        });
        const zs = grounds.flatMap((v) => v.filter((_, i) => i % 3 === 2));
        if (!near(rings.flat())) return;
        const roof = /<bldg:roofType[^>]*>(\d+)</.exec(part)?.[1] ?? '1000';
        const use = /<bldg:function>([^<]+)</.exec(part)?.[1] ?? buildingUse;
        const b: AreaBuilding = {
          id: k === 0 ? m[1]! : `${m[1]!}#${k}`,
          ground: round(Math.min(...zs)),
          eaves: round(Math.min(...roofZ)),
          ridge: round(Math.max(...roofZ)),
          roof: Number(roof),
          rings,
        };
        if (use) b.use = use;
        // Pitched roofs keep their surfaces; flat roofs need only heights.
        if (b.roof !== 1000) {
          b.roofs = roofPolys.map((v) => {
            const poly: Array<[number, number, number]> = [];
            for (let i = 0; i + 2 < v.length; i += 3) {
              poly.push([round(v[i]! - E0), round(v[i + 1]! - N0), round(v[i + 2]!)]);
            }
            return poly;
          });
        }
        buildings.push(b);
      });
    }
  }
  return buildings;
}

/**
 * A polyline moved sideways by `d` metres (positive: to the left),
 * mitring the joints; used for the two rails of a track (REQ-039).
 */
export function offsetLine(
  pts: ReadonlyArray<readonly [number, number]>,
  d: number,
): Array<[number, number]> {
  const normal = (a: readonly [number, number], b: readonly [number, number]): [number, number] => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
  };
  const round = (v: number) => Math.round(v * 100) / 100;
  return pts.map((p, k) => {
    const n0 = k > 0 ? normal(pts[k - 1]!, p) : null;
    const n1 = k + 1 < pts.length ? normal(p, pts[k + 1]!) : null;
    let nx = (n0?.[0] ?? 0) + (n1?.[0] ?? 0);
    let nz = (n0?.[1] ?? 0) + (n1?.[1] ?? 0);
    const len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    // Mitre: keep the offset distance at the joint, capped at sharp bends.
    const ref = n0 ?? n1!;
    const scale = 1 / Math.max(0.5, nx * ref[0] + nz * ref[1]);
    return [round(p[0] + nx * d * scale), round(p[1] + nz * d * scale)];
  });
}

/**
 * Test for points near the toy-brick region (REQ-047): whether metres
 * [east, north] from the centre lie within `margin` metres (square
 * neighbourhood) of the region in `path` (maps/<name>/region.bin.gz).
 */
export function regionTest(path: string, margin: number): (east: number, north: number) => boolean {
  const region = decodeRegion(gunzipSync(readFileSync(path)));
  const { samples: n, step } = region;
  const r = Math.ceil(margin / step);
  // Box dilation, rows then columns.
  const rows = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    const nextOf = new Int32Array(n);
    let next = 1 << 30;
    for (let i = n - 1; i >= 0; i--) {
      if (region.cells[j * n + i]) next = i;
      nextOf[i] = next;
    }
    let last = -Infinity;
    for (let i = 0; i < n; i++) {
      if (region.cells[j * n + i]) last = i;
      if (i - last <= r || nextOf[i]! - i <= r) rows[j * n + i] = 1;
    }
  }
  const near = new Uint8Array(n * n);
  for (let i = 0; i < n; i++) {
    let last = -Infinity;
    const nextOf = new Int32Array(n);
    let next = 1 << 30;
    for (let j = n - 1; j >= 0; j--) {
      if (rows[j * n + i]) next = j;
      nextOf[j] = next;
    }
    for (let j = 0; j < n; j++) {
      if (rows[j * n + i]) last = j;
      if (j - last <= r || nextOf[j]! - j <= r) near[j * n + i] = 1;
    }
  }
  const h = (n - 1) / 2;
  return (east, north) => {
    const i = Math.round(east / step + h);
    const j = Math.round(north / step + h);
    return i >= 0 && j >= 0 && i < n && j < n && near[j * n + i] === 1;
  };
}
