/** Switchable debug overlay text (REQ-032), kept pure for tests. */

export interface DebugStats {
  fps: number;
  frameMs: number;
  drawnTriangles: number;
  studChunks: number;
  quality: string;
  /** Lowest frames per second in the last 60 seconds (null: not yet). */
  minFps?: number | null;
  /** Average frames per second the automatic quality judges (REQ-070). */
  avgFps?: number | null;
  /** Player position: x and z in studs from the map centre, y in plates. */
  position?: { x: number; y: number; z: number };
  /** The slowest frame of the last 60 seconds and its biggest parts. */
  slowest?: string;
}

/** True when `?debug=1` (or `true`) asks for the overlay at start. */
export function debugFromQuery(search: string): boolean {
  const value = new URLSearchParams(search).get('debug');
  return value === '1' || value === 'true';
}

/** The overlay lines, short enough for a phone-sized corner. */
export function formatDebugStats(s: DebugStats): string {
  const tris =
    s.drawnTriangles >= 1000
      ? `${Math.round(s.drawnTriangles / 1000)}k`
      : String(Math.round(s.drawnTriangles));
  return [
    `FPS ${Math.round(s.fps)}` +
      (s.minFps === undefined ? '' : ` (min 60 s: ${s.minFps ?? '–'}` +
        (s.avgFps ? `, avg ${Math.round(s.avgFps)}` : '') + ')'),
    ...(s.slowest ? [s.slowest] : []),
    `${s.frameMs.toFixed(1)} ms`,
    `${tris} tris`,
    `studs ${s.studChunks} chunks`,
    `quality ${s.quality}`,
    ...(s.position
      ? [`pos x ${Math.round(s.position.x)} z ${Math.round(s.position.z)} y ${Math.round(s.position.y)}`]
      : []),
  ].join('\n');
}
