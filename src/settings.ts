/**
 * Player settings (REQ-067): language, debug display, graphics quality
 * shadow strengths (REQ-080) and sound (REQ-106), kept in the browser's local storage on this device only (no
 * personal data, REQ-008). Texts in the code are written "Deutsch /
 * English"; `tr` picks the chosen half (REQ-007: German by default).
 */

export type Lang = 'de' | 'en';
export type QualityChoice = 'auto' | 'high' | 'low';

export interface Settings {
  lang: Lang;
  debug: boolean;
  quality: QualityChoice;
  /** Corner shading strength in percent, 0 = off (REQ-077, REQ-080). */
  cornerShade: number;
  /** Sun shadow strength in percent, 0 = off (REQ-080). */
  sunShade: number;
  /** Sound on, or muted (REQ-106). */
  sound: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'de',
  debug: false,
  quality: 'auto',
  cornerShade: 100,
  sunShade: 100,
  sound: true,
};

/** A percentage from storage: whole, 0 to 100, else the default. */
function percent(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : fallback;
}
const KEY = 'goldberg-settings';

/** Minimal storage interface (localStorage, or a stub in tests). */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Read settings; anything unknown or broken falls back to the defaults. */
export function loadSettings(store: Store | null): Settings {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>;
    return {
      lang: raw.lang === 'en' ? 'en' : 'de',
      debug: raw.debug === true,
      quality: raw.quality === 'high' || raw.quality === 'low' ? raw.quality : 'auto',
      cornerShade: percent(raw.cornerShade, DEFAULT_SETTINGS.cornerShade),
      sunShade: percent(raw.sunShade, DEFAULT_SETTINGS.sunShade),
      sound: raw.sound !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(store: Store | null, s: Settings): void {
  try {
    store?.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage may be blocked (private mode); settings then last a visit.
  }
}

let lang: Lang = 'de';

export function currentLang(): Lang {
  return lang;
}

export function setLang(l: Lang): void {
  lang = l;
}

/** Pick by language. */
export function t(de: string, en: string): string {
  return lang === 'de' ? de : en;
}

/**
 * The chosen half of a "Deutsch / English" text; a text without exactly
 * one " / " stays as it is.
 */
export function tr(text: string): string {
  const parts = text.split(' / ');
  if (parts.length !== 2) return text;
  if (lang === 'de') return parts[0]!;
  // English halves were written lower case after the German; shown
  // alone they start with a capital like the German.
  const en = parts[1]!;
  const de = parts[0]!.trimStart();
  return de[0] && de[0] !== de[0].toLowerCase() ? en.replace(/^(\s*)(\p{Ll})/u, (_, s: string, c: string) => s + c.toUpperCase()) : en;
}
