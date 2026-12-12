/**
 * Parsers for the downloaded open data of real areas (REQ-036, REQ-038):
 * OpenStreetMap XML (ODbL, © OpenStreetMap contributors) and LGL LoD2
 * CityGML (Datenlizenz Deutschland, © LGL, www.lgl-bw.de). Coordinates
 * become metres [east, north] relative to the centre E0, N0 (UTM 32).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AreaBuilding, AreaFeature, FeatureKind } from '../src/map/area.ts';
import { latLonToUtm32 } from '../src/map/geo.ts';

export interface OsmOptions {
  /** Also import forests and fields (REQ-038 surroundings). */
  surroundings?: boolean;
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
    if (
      ['grass', 'meadow', 'village_green', 'recreation_ground', 'allotments', 'flowerbed'].includes(
        tags.landuse ?? '',
      ) ||
      tags.leisure === 'garden' ||
      tags.natural === 'grassland'
    ) {
      return 'grass';
    }
    return null;
  }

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
    if (!t.highway || t.tunnel === 'yes' || t.area === 'yes') continue;
    if (t.highway in ROAD_WIDTH) {
      features.push({ kind: 'street', width: width > 0 ? width : ROAD_WIDTH[t.highway]!, line: pts });
    } else if (t.highway in PATH_WIDTH) {
      features.push({ kind: 'path', width: width > 0 ? width : PATH_WIDTH[t.highway]!, line: pts });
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
      // The building itself, then each BuildingPart, carries its own data.
      m[2]!.split('<bldg:BuildingPart ').forEach((part, k) => {
        const grounds = [
          ...part.matchAll(/<bldg:GroundSurface[\s\S]*?<gml:posList[^>]*>([^<]+)</g),
        ].map((g) => g[1]!.trim().split(/\s+/).map(Number));
        if (grounds.length === 0) return;
        const roofZ = [
          ...part.matchAll(/<bldg:RoofSurface[\s\S]*?<gml:posList[^>]*>([^<]+)</g),
        ].flatMap((g) => g[1]!.trim().split(/\s+/).map(Number).filter((_, i) => i % 3 === 2));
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
        buildings.push({
          id: k === 0 ? m[1]! : `${m[1]!}#${k}`,
          ground: round(Math.min(...zs)),
          eaves: round(Math.min(...roofZ)),
          ridge: round(Math.max(...roofZ)),
          roof: Number(roof),
          rings,
        });
      });
    }
  }
  return buildings;
}
