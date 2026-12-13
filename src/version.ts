/**
 * The app version and build time (REQ-074), set by the build from
 * package.json's version field; 'dev' when run without the build (tests).
 */

declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILT__: string | undefined;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const APP_BUILT: string = typeof __APP_BUILT__ === 'string' ? __APP_BUILT__ : '';

/** "Version 0.1.0 · 13.12.2026" (German date) or "· 2026-12-13". */
export function versionLabel(version: string, built: string, lang: 'de' | 'en'): string {
  const d = built ? new Date(built) : null;
  const ok = d !== null && !Number.isNaN(d.getTime());
  const date = !ok
    ? ''
    : lang === 'de'
      ? ` · ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
      : ` · ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `Version ${version}${date}`;
}

/** Whether version `b` is newer than `a` (major.minor.patch numbers). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  if (pa.length !== 3 || pb.length !== 3 || [...pa, ...pb].some((n) => !Number.isInteger(n))) return false;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pb[i]! > pa[i]!;
  return false;
}

/**
 * The published version, from version.json next to the page, bypassing
 * caches; null when unknown (offline, development server).
 */
export async function publishedVersion(): Promise<{ version: string; built: string } | null> {
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const v = (await r.json()) as { version?: unknown; built?: unknown };
    return typeof v.version === 'string' ? { version: v.version, built: typeof v.built === 'string' ? v.built : '' } : null;
  } catch {
    return null;
  }
}

/** The page address with a fresh ?v=, so the browser loads the new page. */
export function reloadUrl(href: string, version: string): string {
  const url = new URL(href);
  url.searchParams.set('v', version);
  return url.toString();
}
