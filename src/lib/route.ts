/** Hash routes for the two dashboard views. Default (no or unknown hash) is Overview. */
import { useEffect, useState } from 'react';

export type View = 'overview' | 'market';

export function viewFromHash(hash: string): View {
  return hash.replace(/^#\/?/, '').toLowerCase() === 'market' ? 'market' : 'overview';
}

/** Current view, following browser back/forward. Links use plain `#overview` / `#market` hrefs. */
export function useHashView(): View {
  const [view, setView] = useState<View>(() => viewFromHash(window.location.hash));
  useEffect(() => {
    const on = () => setView(viewFromHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return view;
}
