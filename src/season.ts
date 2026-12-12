/**
 * Season of the game (REQ-063, REQ-064): winter brings snowballs and
 * snow plates. December to February by the device's date (proposed);
 * `?season=winter` or `?season=summer` overrides it for testing.
 */

export type Season = 'summer' | 'winter';

export function seasonFor(date: Date, search = ''): Season {
  const forced = new URLSearchParams(search).get('season');
  if (forced === 'winter' || forced === 'summer') return forced;
  const month = date.getMonth();
  return month === 11 || month <= 1 ? 'winter' : 'summer';
}
