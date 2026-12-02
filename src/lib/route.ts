/** Hash routes for the dashboard views. Default (no or unknown hash) is Live Learning. */
import { useEffect, useState } from 'react';

export type View = 'learn' | 'overview' | 'market' | 'swing';

const VIEWS: readonly View[] = ['learn', 'overview', 'market', 'swing'];

export function viewFromHash(hash: string): View {
  const h = hash.replace(/^#\/?/, '').toLowerCase();
  return (VIEWS as readonly string[]).includes(h) ? (h as View) : 'learn';
}

/** Current view, following browser back/forward. Links use plain `#learn` / `#overview` / `#market` / `#swing` hrefs. */
export function useHashView(): View {
  const [view, setView] = useState<View>(() => viewFromHash(window.location.hash));
  useEffect(() => {
    const on = () => setView(viewFromHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return view;
}
