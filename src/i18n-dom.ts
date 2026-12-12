/**
 * Shows the page's own texts in the chosen language (REQ-067): elements
 * marked data-lang show only for their language; texts and labels
 * written "Deutsch / English" show the chosen half.
 */

import { currentLang, tr } from './settings.ts';

const originals = new WeakMap<Node, string>();
const ATTRS = ['aria-label', 'title'] as const;

export function translatePage(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-lang]')) el.hidden = el.dataset.lang !== currentLang();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('#menu, #debug, script, style')) continue;
    if (!originals.has(n)) {
      if (!(n.textContent ?? '').includes(' / ')) continue;
      originals.set(n, n.textContent!.trim());
    }
    n.textContent = tr(originals.get(n)!);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[aria-label], [title]')) {
    for (const a of ATTRS) {
      const key = `orig${a.replace('-', '')}`;
      const v = el.dataset[key] ?? el.getAttribute(a);
      if (v === null || !v.includes(' / ')) continue;
      el.dataset[key] = v;
      el.setAttribute(a, tr(v));
    }
  }
  document.documentElement.lang = currentLang();
}
